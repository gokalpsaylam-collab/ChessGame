/**
 * Accounts, the account's cloud save, the match archive, blocking and reporting.
 *
 * An account is a Google or Apple identity (server/oauth.ts): no password, address or phone number of ours.
 * The first sign-in with an identity turns the guest the device already plays as into the account, so its
 * rating, achievements and games stay. Signing in with it on another device moves that device to the account
 * (and its progress: the cloud save). Each identity belongs to one account.
 *
 * Ranked games need an account (MatchService: queue.join). Guests keep friend games and spectating.
 * Codes, tokens and addresses never reach the log or an error report.
 */
import { createHash, randomUUID } from 'node:crypto';
import { withTx, type Db, type Tx } from './db';
import { OAuth, OAuthError, isProvider, randomToken, type Provider } from './oauth';
import { SharedRateLimiter } from './rateLimit';
import { log } from './log';
import { achievementPoints, mergeCloudSaves, normalizeCloudSave, type CloudSave } from '../src/online/cloudSave';
import type { MatchService } from './matchService';
import type { Social } from './social';
import { shownName } from './validate';
import { ChessEngine } from '../src/core/ChessEngine';

export const MAX_BLOCKS = 500;
export const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** The name a deleted account leaves on its old games (clients show their own word for it). */
export const DELETED_NAME = 'Deleted';
/** A sign-in attempt lives 10 minutes; one IP address may start 30 in 10 minutes. */
export const OAUTH_MINUTES = 10;
export const OAUTH_STARTS_PER_IP = 30;

export class AccountError extends Error {
  constructor(
    readonly code: string,
    readonly status = 400,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export interface AccountsOptions {
  db: Db;
  service: MatchService;
  /** Friends and stars: what they know of a player goes with the account. */
  social?: () => Social;
  secret: string;
  now?: () => number;
  /** Sign in with Google / Apple; without it there are no accounts on this server. */
  oauth?: OAuth;
  /** POSTed {event: 'player_report', reason, open} on each new report, so the operator hears of it at once
   *  (no names, ids, addresses or report text). */
  reportWebhookUrl?: string;
}

export interface AccountInfo {
  /** How the player signs in. */
  provider: Provider;
  /** The address the provider gave (null: none). Only its owner's session ever gets it. */
  email: string | null;
  since: number;
}

/** What the callback page tells the player (and the device reads by polling). */
export interface OAuthOutcome {
  client: 'web' | 'app';
  lang: string;
  error: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const tcName = (initial: number, inc: number) => `${initial / 60000}+${inc / 1000}`;
const sha = (x: string) => createHash('sha256').update(x).digest();

export class Accounts {
  private readonly now: () => number;
  private readonly startIp: SharedRateLimiter;
  private readonly reportLimit: SharedRateLimiter;

  constructor(private o: AccountsOptions) {
    this.now = o.now ?? Date.now;
    this.startIp = new SharedRateLimiter(o.db, o.secret, 'oauth_ip', OAUTH_STARTS_PER_IP, OAUTH_STARTS_PER_IP / 600);
    this.reportLimit = new SharedRateLimiter(o.db, o.secret, 'report', 20, 20 / 86_400);
  }

  /** Which sign-in methods are currently enabled. */
  providers(): Record<Provider, boolean> {
    return this.o.oauth?.providers() ?? { google: false, apple: false };
  }

  // ───────────────────────── who ─────────────────────────

  async account(playerId: string, q: Db | Tx = this.o.db) {
    const r = await q.query<{ account_at: Date; provider: Provider; email: string | null }>(
      `SELECT p.account_at, i.provider, i.email FROM players p JOIN oauth_identities i ON i.player_id = p.id
        WHERE p.id = $1 AND p.account_at IS NOT NULL ORDER BY i.created_at LIMIT 1`,
      [playerId],
    );
    const x = r.rows[0];
    return x ? { provider: x.provider, email: x.email, since: x.account_at.getTime() } : null;
  }

  // ───────────────────────── sign in with Google / Apple ─────────────────────────

  /** POST /api/auth/oauth/start {provider, client, lang}: the provider's page to open, and the attempt's id the
   *  device polls with. */
  async startOAuth(playerId: string, ip: string, body: Record<string, unknown>): Promise<{ id: string; url: string }> {
    const oauth = this.o.oauth;
    const provider = body.provider;
    if (!oauth || !isProvider(provider) || !oauth.has(provider)) throw new AccountError('provider_unavailable', 503);
    if (await this.account(playerId)) throw new AccountError('already_signed_in');
    if (!(await this.startIp.take(ip))) throw new AccountError('rate_limited', 429);
    const client = body.client === 'app' ? 'app' : 'web';
    const lang = body.lang === 'tr' ? 'tr' : 'en';
    const id = randomUUID();
    const state = randomToken();
    const nonce = randomToken(16);
    const verifier = randomToken(48);
    await this.o.db.query('DELETE FROM oauth_states WHERE expires_ms < $1', [this.now() - 3_600_000]);
    await this.o.db.query(
      `INSERT INTO oauth_states (id, state_hash, provider, player_id, client, lang, nonce, verifier, expires_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, sha(state), provider, playerId, client, lang, nonce, verifier, this.now() + OAUTH_MINUTES * 60_000],
    );
    log('oauth_started', { code: provider });
    return { id, url: oauth.authUrl(provider, state, nonce, verifier) };
  }

  /** The provider's callback (/auth/:provider/callback): finds the attempt by its state, proves the identity, and
   *  records which player it signs in to. Never throws for the player's mistakes: the page says what happened. */
  async finishOAuth(provider: Provider, params: { state?: string; code?: string; error?: string }): Promise<OAuthOutcome | null> {
    if (!params.state || params.state.length > 200) return null;
    const r = await this.o.db.query<{ id: string; provider: string; player_id: string; client: 'web' | 'app'; lang: string; nonce: string; verifier: string; expires_ms: string; done: boolean }>(
      'SELECT id, provider, player_id, client, lang, nonce, verifier, expires_ms, done FROM oauth_states WHERE state_hash = $1',
      [sha(params.state)],
    );
    const st = r.rows[0];
    if (!st || st.provider !== provider) return null;
    const out = (error: string | null): OAuthOutcome => ({ client: st.client, lang: st.lang, error });
    const fail = async (error: string) => {
      await this.o.db.query('UPDATE oauth_states SET done = true, error = $2 WHERE id = $1', [st.id, error]);
      log('oauth_failed', { code: error });
      return out(error);
    };
    if (st.done) return out('used');
    if (Number(st.expires_ms) < this.now()) return fail('expired');
    if (params.error || !params.code) return fail('cancelled');
    let claims;
    try {
      claims = await this.o.oauth!.exchange(provider, params.code, st.verifier, st.nonce);
    } catch (e) {
      return fail(e instanceof OAuthError ? 'provider_refused' : 'provider_unreachable');
    }
    try {
      const result = await withTx(this.o.db, async (tx) => {
        const known = await tx.query<{ player_id: string; banned: boolean; deleted: boolean }>(
          `SELECT i.player_id, p.banned_at IS NOT NULL AS banned, p.deleted_at IS NOT NULL AS deleted
             FROM oauth_identities i JOIN players p ON p.id = i.player_id WHERE i.provider = $1 AND i.subject = $2 FOR UPDATE OF i`,
          [provider, claims.sub],
        );
        const k = known.rows[0];
        if (k && !k.deleted) {
          if (k.banned) throw new AccountError('banned', 403);
          if (claims.email) await tx.query('UPDATE oauth_identities SET email = $3 WHERE provider = $1 AND subject = $2', [provider, claims.sub, claims.email]);
          return { player: k.player_id, created: false };
        }
        if (k) await tx.query('DELETE FROM oauth_identities WHERE provider = $1 AND subject = $2', [provider, claims.sub]);
        // a new identity: the guest that started the attempt becomes the account
        const g = await tx.query<{ deleted_at: Date | null; banned_at: Date | null }>('SELECT deleted_at, banned_at FROM players WHERE id = $1 FOR UPDATE', [st.player_id]);
        if (!g.rows[0] || g.rows[0].deleted_at) throw new AccountError('no_session', 401);
        if (g.rows[0].banned_at) throw new AccountError('banned', 403);
        if (await this.account(st.player_id, tx)) throw new AccountError('already_signed_in');
        await tx.query('INSERT INTO oauth_identities (provider, subject, player_id, email) VALUES ($1, $2, $3, $4)', [provider, claims.sub, st.player_id, claims.email]);
        await tx.query('UPDATE players SET account_at = now() WHERE id = $1', [st.player_id]);
        return { player: st.player_id, created: true };
      });
      await this.o.db.query('UPDATE oauth_states SET done = true, result_player = $2, created = $3 WHERE id = $1', [st.id, result.player, result.created]);
      log(result.created ? 'account_created' : 'oauth_signed_in', { code: provider });
      return out(null);
    } catch (e) {
      if (e instanceof AccountError) return fail(e.code);
      throw e;
    }
  }

  /** POST /api/auth/oauth/poll {id}: how the device's attempt went. 'done' is read once (the row goes). */
  async pollOAuth(playerId: string, id: unknown): Promise<{ status: 'pending' } | { status: 'error'; error: string } | { status: 'done'; player: string; created: boolean }> {
    if (typeof id !== 'string' || !UUID.test(id)) throw new AccountError('not_found', 404);
    const r = await this.o.db.query<{ done: boolean; error: string | null; result_player: string | null; created: boolean; expires_ms: string }>(
      'SELECT done, error, result_player, created, expires_ms FROM oauth_states WHERE id = $1 AND player_id = $2',
      [id, playerId],
    );
    const st = r.rows[0];
    if (!st) throw new AccountError('not_found', 404);
    if (!st.done) return Number(st.expires_ms) < this.now() ? { status: 'error', error: 'expired' } : { status: 'pending' };
    await this.o.db.query('DELETE FROM oauth_states WHERE id = $1', [id]);
    if (st.error || !st.result_player) return { status: 'error', error: st.error ?? 'generic' };
    return { status: 'done', player: st.result_player, created: st.created };
  }

  /** POST /api/account/delete: the session alone (an account and a guest alike). */
  async deleteAccount(playerId: string): Promise<void> {
    await this.deletePlayer(playerId);
  }

  /** The guest the device played as before signing in, if nothing points at it (no games): removed. */
  async dropGuest(playerId: string): Promise<void> {
    await this.o.db
      .query(
        `DELETE FROM players p WHERE p.id = $1 AND p.account_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.creator_id = $1 OR m.opponent_id = $1)
           AND NOT EXISTS (SELECT 1 FROM match_commands c WHERE c.player_id = $1)`,
        [playerId],
      )
      .catch(() => undefined);
  }

  /** Deletes the player: personal data goes (name, Google/Apple link, old addresses, save, sessions, blocks); old games
   *  stay for the opponents' archives under the name "Deleted"; the boards no longer list them. */
  async deletePlayer(playerId: string): Promise<void> {
    await withTx(this.o.db, async (tx) => {
      if (await this.o.service.hasLiveMatch(playerId, tx)) throw new AccountError('finish_match_first', 409);
      await tx.query(
        `UPDATE players SET name = $2, avatar = NULL, phone = NULL, email = NULL, password_hash = NULL, account_at = NULL, deleted_at = now(),
           cloud_save = NULL, cloud_saved_at = NULL, ach_points = 0, last_phrase_ms = NULL WHERE id = $1`,
        [playerId, DELETED_NAME],
      );
      await tx.query('DELETE FROM sessions WHERE player_id = $1', [playerId]);
      await tx.query('DELETE FROM blocks WHERE player_id = $1', [playerId]);
      // nobody is left to act on; reports the player sent stay until they are reviewed, without the name
      await tx.query('DELETE FROM reports WHERE reported_id = $1', [playerId]);
      await this.o.social?.().forget(tx, playerId);
      await tx.query('DELETE FROM oauth_identities WHERE player_id = $1', [playerId]);
      await tx.query('DELETE FROM oauth_states WHERE player_id = $1', [playerId]);
      // the store's transaction stays (so it cannot be used again, and for refunds), without the player
      await tx.query('UPDATE purchases SET player_id = NULL WHERE player_id = $1', [playerId]);
    });
    await this.o.service.forget(playerId);
    this.o.service.fairChanged();
    this.o.service.endSessions(playerId);
    log('account_deleted');
  }

  /** What the privacy policy says is not kept for good (hourly, server/app.ts): the answers kept for repeated commands
   *  (two days), reviewed reports (180 days), and guests whose device has not come back for 180 days (their session is
   *  gone, so nobody can delete them any more). Accounts, and old accounts that still have an address, are never touched. */
  async retention(): Promise<{ commands: number; reports: number; guests: number }> {
    const db = this.o.db;
    const commands = await db.query(`DELETE FROM match_commands WHERE created_at < now() - interval '2 days'`);
    const reports = await db.query(`DELETE FROM reports WHERE handled_at < now() - interval '180 days'`);
    const old = await db.query<{ id: string }>(
      `SELECT p.id FROM players p
        WHERE p.account_at IS NULL AND p.deleted_at IS NULL AND p.email IS NULL AND p.phone IS NULL AND p.last_seen_at < now() - interval '180 days'
          AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.player_id = p.id)
        ORDER BY p.last_seen_at LIMIT 200`,
    );
    let guests = 0;
    for (const { id } of old.rows) {
      try {
        await this.deletePlayer(id);
        guests++;
      } catch (e) {
        if (!(e instanceof AccountError)) throw e; // a game still open: next time
      }
    }
    return { commands: commands.rowCount ?? 0, reports: reports.rowCount ?? 0, guests };
  }

  // ───────────────────────── cloud save ─────────────────────────

  private async writeSave(tx: Tx, playerId: string, save: CloudSave): Promise<void> {
    await tx.query('UPDATE players SET cloud_save = $2, cloud_saved_at = now(), ach_points = GREATEST(ach_points, $3) WHERE id = $1', [playerId, JSON.stringify(save), achievementPoints(save)]);
  }

  /** GET /api/account/save */
  async getSave(playerId: string): Promise<{ save: CloudSave | null; savedAt: number | null }> {
    if (!(await this.account(playerId))) throw new AccountError('account_required', 403);
    const r = await this.o.db.query<{ cloud_save: unknown; cloud_saved_at: Date | null }>('SELECT cloud_save, cloud_saved_at FROM players WHERE id = $1', [playerId]);
    const x = r.rows[0];
    return { save: x?.cloud_save ? normalizeCloudSave(x.cloud_save) : null, savedAt: x?.cloud_saved_at?.getTime() ?? null };
  }

  /** POST /api/account/save {save, replace?}: joined with the stored save (or, with `replace`, put in its
   *  place: a profile reset). Returns what is stored now, which the device takes over. */
  async putSave(playerId: string, body: Record<string, unknown>): Promise<{ save: CloudSave; savedAt: number }> {
    const incoming = normalizeCloudSave(body.save);
    if (!incoming) throw new AccountError('bad_save');
    return withTx(this.o.db, async (tx) => {
      const r = await tx.query<{ cloud_save: unknown; account_at: Date | null }>('SELECT cloud_save, account_at FROM players WHERE id = $1 FOR UPDATE', [playerId]);
      if (!r.rows[0]?.account_at) throw new AccountError('account_required', 403);
      const stored = r.rows[0].cloud_save ? normalizeCloudSave(r.rows[0].cloud_save) : null;
      const save = stored && body.replace !== true ? mergeCloudSaves(stored, incoming) : incoming;
      // an account keeps the civilization of its first save, also through a profile reset
      if (stored) save.profile = { ...save.profile, civ: stored.profile.civ };
      if (body.replace === true) await tx.query('UPDATE players SET ach_points = 0 WHERE id = $1', [playerId]);
      await this.writeSave(tx, playerId, save);
      this.o.service.forgetName(playerId);
      return { save, savedAt: this.now() };
    });
  }

  // ───────────────────────── archive ─────────────────────────

  private async archiveRows(playerId: string, opts: { before?: number; limit: number; id?: string }) {
    const r = await this.o.db.query<{
      id: string; kind: string; rated: boolean; tc_initial_ms: number; tc_increment_ms: number; result: string; reason: string | null;
      ended_at: Date; started_at: Date | null; white_id: string; black_id: string; rating: unknown; plies: number; start_fen: string; moves: string[];
      wname: string; wciv: string; wavatar: string | null; wdel: Date | null; bname: string; bciv: string; bavatar: string | null; bdel: Date | null;
    }>(
      `SELECT m.id, m.kind, m.rated, m.tc_initial_ms, m.tc_increment_ms, m.result, m.reason, m.ended_at, m.started_at, m.white_id, m.black_id, m.rating,
              cardinality(m.moves) AS plies, m.start_fen, ${opts.id ? 'm.moves' : `'{}'::text[] AS moves`},
              w.name AS wname, w.civ AS wciv, w.avatar AS wavatar, w.deleted_at AS wdel, b.name AS bname, b.civ AS bciv, b.avatar AS bavatar, b.deleted_at AS bdel
         FROM matches m JOIN players w ON w.id = m.white_id JOIN players b ON b.id = m.black_id
        WHERE m.status = 'finished' AND NOT m.archive_purged AND (m.white_id = $1 OR m.black_id = $1)
          AND ($2::timestamptz IS NULL OR m.ended_at < $2) AND ($4::uuid IS NULL OR m.id = $4)
        ORDER BY m.ended_at DESC, m.id DESC LIMIT $3`,
      [playerId, opts.before ? new Date(opts.before) : null, opts.limit, opts.id ?? null],
    );
    return r.rows.map((x) => {
      const you = x.white_id === playerId ? 'w' : 'b';
      const opp = you === 'w' ? { id: x.black_id, name: x.bname, civ: x.bciv, avatar: x.bavatar, del: x.bdel } : { id: x.white_id, name: x.wname, civ: x.wciv, avatar: x.wavatar, del: x.wdel };
      const rating = x.rating as { w?: { before: number; after: number }; b?: { before: number; after: number } } | null;
      const mine = rating?.[you];
      return {
        row: x,
        item: {
          id: x.id,
          endedAt: x.ended_at.getTime(),
          kind: x.kind as 'invite' | 'queue',
          rated: x.rated,
          tc: tcName(x.tc_initial_ms, x.tc_increment_ms),
          you,
          opponent: { id: opp.id, name: opp.del ? DELETED_NAME : shownName(opp.name), civ: opp.civ, ...(opp.avatar && !opp.del ? { avatar: opp.avatar } : {}), ...(opp.del ? { deleted: true } : {}) },
          result: x.result,
          reason: x.reason,
          plies: x.plies,
          ...(mine ? { rating: { before: mine.before, after: mine.after } } : {}),
        },
      };
    });
  }

  /** GET /api/matches: the player's finished games, newest first (`before`: endedAt of the last one shown). */
  async archive(playerId: string, before?: number, limit = 20) {
    const rows = await this.archiveRows(playerId, { before, limit: Math.max(1, Math.min(50, limit)) });
    return { matches: rows.map((r) => r.item), more: rows.length === limit };
  }

  /** GET /api/matches/:id: one finished game with its moves (participants only). */
  async archived(playerId: string, matchId: string) {
    if (!UUID.test(matchId)) throw new AccountError('not_found', 404);
    const [x] = await this.archiveRows(playerId, { limit: 1, id: matchId });
    if (!x) throw new AccountError('not_found', 404);
    const eng = new ChessEngine(x.row.start_fen);
    for (const m of x.row.moves) if (!eng.moveUci(m)) break;
    return { match: { ...x.item, startFen: x.row.start_fen, startedAt: x.row.started_at?.getTime() ?? null, moves: eng.history().map((m) => ({ uci: m.lan, san: m.san })) } };
  }

  /** GET /api/account/export: everything kept about the player, in one JSON file (their own copy). */
  async exportData(playerId: string) {
    const r = await this.o.db.query<{ name: string; civ: string; avatar: string | null; created_at: Date; mmr: number; peak_mmr: number; rated_games: number; ach_points: number }>(
      'SELECT name, civ, avatar, created_at, mmr, peak_mmr, rated_games, ach_points FROM players WHERE id = $1',
      [playerId],
    );
    const p = r.rows[0];
    if (!p) throw new AccountError('no_session', 401);
    const acc = await this.account(playerId);
    const games: unknown[] = [];
    for (let before: number | undefined; ; ) {
      const page = await this.archiveRows(playerId, { before, limit: 200, id: undefined });
      for (const x of page) {
        const full = await this.archived(playerId, x.item.id);
        games.push(full.match);
      }
      if (page.length < 200) break;
      before = page[page.length - 1].item.endedAt;
    }
    const sessions = await this.o.db.query<{ n: number }>('SELECT count(*)::int AS n FROM sessions WHERE player_id = $1', [playerId]);
    const blocks = await this.blocks(playerId);
    const reports = await this.o.db.query<{ n: number }>('SELECT count(*)::int AS n FROM reports WHERE reporter_id = $1', [playerId]);
    return {
      exportedAt: new Date(this.now()).toISOString(),
      player: {
        id: playerId,
        name: p.name,
        civ: p.civ,
        avatar: p.avatar,
        createdAt: p.created_at.toISOString(),
        rating: { mmr: p.mmr, peak: p.peak_mmr, games: p.rated_games },
        achievementPoints: p.ach_points,
        account: acc ? { provider: acc.provider, email: acc.email, since: new Date(acc.since).toISOString() } : null,
      },
      devicesSignedIn: sessions.rows[0].n,
      games,
      blocked: blocks.blocked.map((b) => ({ name: b.name })),
      reportsSent: reports.rows[0].n,
      progress: acc ? (await this.getSave(playerId)).save : null,
    };
  }

  // ───────────────────────── blocks & reports ─────────────────────────

  /** Played a (finished or live) match together: the only way to know someone's id. */
  private async metIn(a: string, b: string, matchId?: string): Promise<boolean> {
    const r = await this.o.db.query(
      `SELECT 1 FROM matches WHERE ((creator_id = $1 AND opponent_id = $2) OR (creator_id = $2 AND opponent_id = $1)) AND ($3::uuid IS NULL OR id = $3) LIMIT 1`,
      [a, b, matchId ?? null],
    );
    return !!r.rowCount;
  }

  async blocks(playerId: string) {
    const r = await this.o.db.query<{ id: string; name: string; civ: string; deleted_at: Date | null }>(
      'SELECT p.id, p.name, p.civ, p.deleted_at FROM blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = $1 ORDER BY b.created_at DESC',
      [playerId],
    );
    return { blocked: r.rows.map((x) => ({ id: x.id, name: x.deleted_at ? DELETED_NAME : shownName(x.name), civ: x.civ })) };
  }

  async block(playerId: string, other: unknown): Promise<void> {
    if (typeof other !== 'string' || !UUID.test(other) || other === playerId) throw new AccountError('bad_player');
    if (!(await this.metIn(playerId, other))) throw new AccountError('not_found', 404);
    const n = await this.o.db.query<{ n: number }>('SELECT count(*)::int AS n FROM blocks WHERE player_id = $1', [playerId]);
    if (n.rows[0].n >= MAX_BLOCKS) throw new AccountError('too_many_blocks');
    await this.o.db.query('INSERT INTO blocks (player_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [playerId, other]);
    await this.o.db.query('DELETE FROM friendships WHERE a_id = LEAST($1::uuid, $2::uuid) AND b_id = GREATEST($1::uuid, $2::uuid)', [playerId, other]);
    // whoever is blocked leaves the queue pairing as it is; a pending pairing is not undone
    log('blocked');
  }

  async unblock(playerId: string, other: string): Promise<void> {
    if (!UUID.test(other)) throw new AccountError('bad_player');
    await this.o.db.query('DELETE FROM blocks WHERE player_id = $1 AND blocked_id = $2', [playerId, other]);
  }

  /** POST /api/reports: the reporter played this match against the reported player. One report per match and player. */
  async report(playerId: string, body: Record<string, unknown>): Promise<void> {
    const other = body.playerId;
    const matchId = body.matchId;
    const reason = REPORT_REASONS.find((x) => x === body.reason);
    if (typeof other !== 'string' || !UUID.test(other) || other === playerId) throw new AccountError('bad_player');
    if (typeof matchId !== 'string' || !UUID.test(matchId)) throw new AccountError('bad_match');
    if (!reason) throw new AccountError('bad_reason');
    if (!(await this.metIn(playerId, other, matchId))) throw new AccountError('not_found', 404);
    if (!(await this.reportLimit.take(playerId))) throw new AccountError('rate_limited', 429);
    const ins = await this.o.db.query('INSERT INTO reports (reporter_id, reported_id, match_id, reason) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [playerId, other, matchId, reason]);
    if (body.block === true) await this.block(playerId, other);
    log('reported', { matchId, code: reason });
    if (ins.rowCount && this.o.reportWebhookUrl) void this.tellOperator(reason);
  }

  /** A new report reached the server: the operator reviews it with `npm run admin -- reports`. */
  private async tellOperator(reason: ReportReason): Promise<void> {
    try {
      const open = await this.o.db.query<{ n: number }>('SELECT count(*)::int AS n FROM reports WHERE handled_at IS NULL');
      await fetch(this.o.reportWebhookUrl!, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event: 'player_report', reason, open: open.rows[0].n, text: `New player report (${reason}); ${open.rows[0].n} open. Review: npm run admin -- reports` }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      log('report_notice_failed');
    }
  }
}
