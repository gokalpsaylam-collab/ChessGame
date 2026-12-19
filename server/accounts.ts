/**
 * Accounts, the account's cloud save, the match archive, blocking and reporting.
 *
 * Phase 1 (no verification codes): an account is an e-mail address AND a phone number and a password;
 * signing in takes either of them. Each address and each number belongs to one account. Accounts made
 * before both were required may add the missing one later. Signing up turns the guest the device already plays as into the account, so
 * its rating, achievements and games stay. Signing in on another device moves that device to the
 * account (and its progress: the cloud save). Changing an address or the password and deleting the
 * account need the password.
 *
 * Ranked games need an account (MatchService: queue.join). Guests keep friend games and spectating.
 * Passwords, numbers and addresses never reach the log or an error report.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { withTx, type Db, type Tx } from './db';
import { resetMail, type Mailer } from './mailer';
import { SharedRateLimiter } from './rateLimit';
import { log } from './log';
import { hashPassword, maskEmail, maskPhone, parseIdentifier, passwordProblem, verifyPassword, type IdKind } from './auth';
import { achievementPoints, mergeCloudSaves, normalizeCloudSave, type CloudSave } from '../src/online/cloudSave';
import type { MatchService } from './matchService';
import { shownName } from './validate';
import { ChessEngine } from '../src/core/ChessEngine';

export const MAX_BLOCKS = 500;
export const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** The name a deleted account leaves on its old games (clients show their own word for it). */
export const DELETED_NAME = 'Deleted';
/** Wrong passwords one address may take in 15 minutes, and one IP address in 10 minutes. */
export const LOGIN_TRIES_PER_ACCOUNT = 10;
export const LOGIN_TRIES_PER_IP = 30;
/** A reset code lives 15 minutes and takes 5 wrong tries; an address gets 3 codes an hour, an IP 10. */
export const RESET_CODE_MINUTES = 15;
export const RESET_CODE_TRIES = 5;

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
  secret: string;
  now?: () => number;
  signupsPerHour?: number;
  loginsPerIp?: number;
  /** POSTed {event: 'player_report', reason, open} on each new report, so the operator hears of it at once
   *  (no names, ids, addresses or report text). */
  reportWebhookUrl?: string;
  /** Sends the password reset e-mail; without it the reset is unavailable (players write to support). */
  mailer?: Mailer;
}

export interface AccountInfo {
  /** Masked: "g•••@gmail.com" / "+90 ••• ••• 45 67" (null when the account has none). */
  email: string | null;
  phone: string | null;
  since: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const tcName = (initial: number, inc: number) => `${initial / 60000}+${inc / 1000}`;
const region = (b: Record<string, unknown>) => (typeof b.region === 'string' ? b.region.toUpperCase() : undefined);

export class Accounts {
  private readonly now: () => number;
  private readonly loginId: SharedRateLimiter;
  private readonly loginIp: SharedRateLimiter;
  private readonly signupIp: SharedRateLimiter;
  private readonly reportLimit: SharedRateLimiter;
  private readonly resetIp: SharedRateLimiter;
  private readonly resetAddress: SharedRateLimiter;

  constructor(private o: AccountsOptions) {
    this.now = o.now ?? Date.now;
    this.loginId = new SharedRateLimiter(o.db, o.secret, 'login_id', LOGIN_TRIES_PER_ACCOUNT, LOGIN_TRIES_PER_ACCOUNT / 900);
    const ipTries = Math.max(1, o.loginsPerIp ?? LOGIN_TRIES_PER_IP);
    this.loginIp = new SharedRateLimiter(o.db, o.secret, 'login_ip', ipTries, ipTries / 600);
    const signups = Math.max(1, o.signupsPerHour ?? 10);
    this.signupIp = new SharedRateLimiter(o.db, o.secret, 'signup_ip', signups, signups / 3600);
    this.reportLimit = new SharedRateLimiter(o.db, o.secret, 'report', 20, 20 / 86_400);
    this.resetIp = new SharedRateLimiter(o.db, o.secret, 'reset_ip', 10, 10 / 3600);
    this.resetAddress = new SharedRateLimiter(o.db, o.secret, 'reset_id', 3, 3 / 3600);
  }

  /** Whether a forgotten password can be reset by e-mail (the server has a mailer). */
  get canReset(): boolean {
    return !!this.o.mailer;
  }

  // ───────────────────────── who ─────────────────────────

  async account(playerId: string, q: Db | Tx = this.o.db) {
    const r = await q.query<{ phone: string | null; email: string | null; account_at: Date | null; password_hash: string | null }>(
      'SELECT phone, email, account_at, password_hash FROM players WHERE id = $1',
      [playerId],
    );
    const x = r.rows[0];
    if (!x?.account_at || !x.password_hash) return null;
    return { phone: x.phone, email: x.email, since: x.account_at.getTime(), passwordHash: x.password_hash };
  }

  /** What /api/session shows: the masked addresses, never the full ones. */
  async publicAccount(playerId: string): Promise<AccountInfo | null> {
    const a = await this.account(playerId);
    return a ? { email: a.email ? maskEmail(a.email) : null, phone: a.phone ? maskPhone(a.phone) : null, since: a.since } : null;
  }

  private async needPassword(playerId: string, pw: unknown) {
    const acc = await this.account(playerId);
    if (!acc) throw new AccountError('account_required', 403);
    if (!(await this.loginId.take(`player:${playerId}`))) throw new AccountError('rate_limited', 429);
    if (!(await verifyPassword(pw, acc.passwordHash))) throw new AccountError('wrong_password', 403);
    return acc;
  }

  /** A unique index refused the address: someone else took it meanwhile. */
  private async unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === '23505') throw new AccountError(err.constraint === 'players_email_key' ? 'email_taken' : 'phone_taken', 409);
      throw e;
    }
  }

  // ───────────────────────── sign up / in ─────────────────────────

  /** POST /api/auth/signup {email, phone, password, region?, save?}: this guest becomes an account. An account
   *  always has both an e-mail address and a phone number (signing in takes either). */
  async signup(playerId: string, ip: string, body: Record<string, unknown>): Promise<void> {
    if (await this.account(playerId)) throw new AccountError('already_signed_in');
    const email = typeof body.email === 'string' && body.email.includes('@') ? parseIdentifier(body.email, region(body)) : null;
    if (!email || email.kind !== 'email') throw new AccountError('invalid_email');
    const phone = typeof body.phone === 'string' && !body.phone.includes('@') ? parseIdentifier(body.phone, region(body)) : null;
    if (!phone || phone.kind !== 'phone') throw new AccountError('invalid_phone');
    const weak = passwordProblem(body.password);
    if (weak) throw new AccountError(weak);
    if (!(await this.signupIp.take(ip))) throw new AccountError('rate_limited', 429);
    const hash = await hashPassword(body.password as string);
    const save = body.save === undefined ? null : normalizeCloudSave(body.save);
    await this.unique(() =>
      withTx(this.o.db, async (tx) => {
        const r = await tx.query<{ account_at: Date | null; deleted_at: Date | null }>('SELECT account_at, deleted_at FROM players WHERE id = $1 FOR UPDATE', [playerId]);
        if (!r.rows[0] || r.rows[0].deleted_at) throw new AccountError('no_session', 401);
        if (r.rows[0].account_at) throw new AccountError('already_signed_in');
        await tx.query('UPDATE players SET email = $2, phone = $3, password_hash = $4, account_at = now() WHERE id = $1', [playerId, email.value, phone.value, hash]);
        if (save) await this.writeSave(tx, playerId, save);
      }),
    );
    log('account_created');
  }

  /** POST /api/auth/login {id, password}: the account's id (the caller moves the device's session to it). */
  async login(ip: string, body: Record<string, unknown>): Promise<string> {
    const id = parseIdentifier(body.id, region(body));
    if (!(await this.loginIp.take(ip))) throw new AccountError('rate_limited', 429);
    if (id && !(await this.loginId.take(`${id.kind}:${id.value}`))) throw new AccountError('rate_limited', 429);
    const r = id
      ? await this.o.db.query<{ id: string; password_hash: string | null; banned: boolean }>(`SELECT id, password_hash, banned_at IS NOT NULL AS banned FROM players WHERE ${id.kind} = $1 AND deleted_at IS NULL`, [id.value])
      : null;
    const acc = r?.rows[0];
    // the same answer (and the same time) for an unknown address and a wrong password
    const ok = await verifyPassword(body.password, acc?.password_hash);
    if (!acc || !ok) {
      log('sign_in_failed');
      throw new AccountError('bad_credentials', 401);
    }
    // only after the right password: a banned account is not revealed to someone guessing
    if (acc.banned) throw new AccountError('banned', 403);
    log('signed_in', { code: id!.kind });
    return acc.id;
  }

  // ───────────────────────── forgotten password ─────────────────────────

  private codeHash(playerId: string, code: string): Buffer {
    return createHmac('sha256', this.o.secret).update(`reset:${playerId}:${code}`).digest();
  }

  /** POST /api/auth/reset {email, lang?}: mails a 6-digit code when the address belongs to an account. The
   *  answer is the same whether it does or not, so the form does not reveal who has an account. */
  async requestReset(ip: string, body: Record<string, unknown>): Promise<void> {
    if (!this.o.mailer) throw new AccountError('reset_unavailable', 503);
    const id = typeof body.email === 'string' && body.email.includes('@') ? parseIdentifier(body.email) : null;
    if (!id || id.kind !== 'email') throw new AccountError('invalid_email');
    if (!(await this.resetIp.take(ip))) throw new AccountError('rate_limited', 429);
    if (!(await this.resetAddress.take(`email:${id.value}`))) throw new AccountError('rate_limited', 429);
    await this.o.db.query('DELETE FROM password_resets WHERE expires_at < now()');
    const r = await this.o.db.query<{ id: string }>('SELECT id FROM players WHERE email = $1 AND account_at IS NOT NULL AND deleted_at IS NULL', [id.value]);
    const playerId = r.rows[0]?.id;
    if (!playerId) {
      log('reset_requested', { code: 'none' });
      return;
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.o.db.query(
      `INSERT INTO password_resets (player_id, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))
       ON CONFLICT (player_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0, created_at = now()`,
      [playerId, this.codeHash(playerId, code), RESET_CODE_MINUTES],
    );
    try {
      await this.o.mailer({ to: id.value, ...resetMail(body.lang === 'tr' ? 'tr' : 'en', code, RESET_CODE_MINUTES) });
      log('reset_requested', { code: 'sent' });
    } catch {
      // the same answer as for any address; the operator sees the failure in the log
      log('reset_mail_failed');
    }
  }

  /** POST /api/auth/reset/confirm {email, code, password}: sets the new password and signs every device
   *  out. The caller then signs in with the new password. */
  async confirmReset(ip: string, body: Record<string, unknown>): Promise<string> {
    if (!this.o.mailer) throw new AccountError('reset_unavailable', 503);
    const id = typeof body.email === 'string' && body.email.includes('@') ? parseIdentifier(body.email) : null;
    if (!id || id.kind !== 'email') throw new AccountError('invalid_email');
    const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
    if (!/^\d{6}$/.test(code)) throw new AccountError('bad_code');
    const weak = passwordProblem(body.password);
    if (weak) throw new AccountError(weak);
    if (!(await this.loginIp.take(ip))) throw new AccountError('rate_limited', 429);
    const hash = await hashPassword(body.password as string);
    const playerId = await withTx(this.o.db, async (tx) => {
      const r = await tx.query<{ id: string; code_hash: Buffer; attempts: number; live: boolean }>(
        `SELECT p.id, r.code_hash, r.attempts, r.expires_at > now() AS live
           FROM players p JOIN password_resets r ON r.player_id = p.id
          WHERE p.email = $1 AND p.account_at IS NOT NULL AND p.deleted_at IS NULL FOR UPDATE OF r`,
        [id.value],
      );
      const x = r.rows[0];
      if (!x || !x.live || x.attempts >= RESET_CODE_TRIES) {
        if (x) await tx.query('DELETE FROM password_resets WHERE player_id = $1', [x.id]);
        return null;
      }
      const want = this.codeHash(x.id, code);
      if (!timingSafeEqual(want, x.code_hash)) {
        await tx.query('UPDATE password_resets SET attempts = attempts + 1 WHERE player_id = $1', [x.id]);
        return null;
      }
      await tx.query('UPDATE players SET password_hash = $2 WHERE id = $1', [x.id, hash]);
      await tx.query('DELETE FROM password_resets WHERE player_id = $1', [x.id]);
      await tx.query('DELETE FROM sessions WHERE player_id = $1', [x.id]);
      return x.id;
    });
    if (!playerId) {
      log('reset_failed');
      throw new AccountError('bad_code');
    }
    this.o.service.endSessions(playerId);
    log('password_reset');
    return playerId;
  }

  /** POST /api/account/contact {kind, value, password}: adds or changes the e-mail or the phone. */
  async setContact(playerId: string, body: Record<string, unknown>): Promise<void> {
    const kind: IdKind | null = body.kind === 'email' || body.kind === 'phone' ? body.kind : null;
    if (!kind) throw new AccountError('bad_kind');
    const id = parseIdentifier(kind === 'phone' && typeof body.value === 'string' && body.value.includes('@') ? '' : body.value, region(body));
    if (!id || id.kind !== kind) throw new AccountError(kind === 'email' ? 'invalid_email' : 'invalid_phone');
    const acc = await this.needPassword(playerId, body.password);
    if (acc[kind] === id.value) throw new AccountError('same_address');
    await this.unique(() => this.o.db.query(`UPDATE players SET ${kind} = $2 WHERE id = $1`, [playerId, id.value]));
    log('account_changed', { code: kind });
  }

  /** POST /api/account/password {password, newPassword}: other devices are signed out. */
  async setPassword(playerId: string, body: Record<string, unknown>): Promise<void> {
    await this.needPassword(playerId, body.password);
    const weak = passwordProblem(body.newPassword);
    if (weak) throw new AccountError(weak);
    await this.o.db.query('UPDATE players SET password_hash = $2 WHERE id = $1', [playerId, await hashPassword(body.newPassword as string)]);
    log('password_changed');
  }

  /** POST /api/account/delete {password}: an account needs its password, a guest only its session. */
  async deleteAccount(playerId: string, body: Record<string, unknown>): Promise<void> {
    if (await this.account(playerId)) await this.needPassword(playerId, body.password);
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

  /** Deletes the player: personal data goes (name, addresses, password, save, sessions, blocks); old games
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
      await tx.query('DELETE FROM password_resets WHERE player_id = $1', [playerId]);
    });
    await this.o.service.forget(playerId);
    this.o.service.endSessions(playerId);
    log('account_deleted');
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
      if (body.replace === true) await tx.query('UPDATE players SET ach_points = 0 WHERE id = $1', [playerId]);
      await this.writeSave(tx, playerId, save);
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
        account: acc ? { phone: acc.phone, email: acc.email, since: new Date(acc.since).toISOString() } : null,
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
