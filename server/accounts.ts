/**
 * Accounts, the match archive, blocking and reporting.
 *
 * An account is a player with a phone number (one account per number) and one e-mail address
 * (one per account), each proven with a code. Signing up turns the guest the device already plays
 * as into the account, so its rating, achievements and games stay. Signing in uses a code to
 * either address. Changing an address or deleting the account needs a code to BOTH: a recycled
 * phone number alone cannot take an account over.
 *
 *   login   sms   → known number: signed in (and an e-mail notice); new number: proven for sign-up
 *           email → known address: signed in; unknown: the message says so instead of a code
 *   signup  email → the proven number and this address become the account
 *   change  sms|email → the new address (code) + the other current address (confirm code)
 *   delete  → codes to the phone and the e-mail
 *
 * Ranked games need an account (MatchService: queue.join). Guests keep friend games and spectating.
 * Codes, numbers and addresses never reach the log or an error report.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { withTx, type Db, type Tx } from './db';
import { SharedRateLimiter } from './rateLimit';
import { log } from './log';
import { report } from './report';
import { maskEmail, maskPhone, normalizeEmail, normalizePhone, type Channel, type Delivery, type Lang } from './auth';
import type { MatchService } from './matchService';
import { shownName } from './validate';
import { ChessEngine } from '../src/core/ChessEngine';

export type Purpose = 'login' | 'signup' | 'change' | 'delete';
export const PURPOSES: readonly Purpose[] = ['login', 'signup', 'change', 'delete'];

export const CODE_TTL_MS = 10 * 60_000;
export const CODE_ATTEMPTS = 5;
export const RESEND_GAP_MS = 60_000;
export const SENDS_PER_HOUR = 5;
/** A proven number waits this long for its e-mail address. */
export const SIGNUP_WINDOW_MS = 15 * 60_000;
export const MAX_BLOCKS = 500;
export const REPORT_REASONS = ['cheating', 'abuse', 'name', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** The name a deleted account leaves on its old games (clients show their own word for it). */
export const DELETED_NAME = 'Deleted';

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
  delivery: Delivery;
  secret: string;
  now?: () => number;
  /** ISO countries an SMS may go to (empty = any). */
  smsCountries?: string[];
  /** Most SMS the whole service sends in a day (cost guard against SMS pumping). */
  smsDailyCap?: number;
  /** Codes one IP address may ask for in an hour (default 10). */
  ipCodesPerHour?: number;
}

export interface AccountInfo {
  phone: string;
  email: string;
  since: number;
}

type Outcome = { signIn: string; previous: string } | { next: 'email' } | { done: 'account_created' | 'changed' | 'deleted' };

interface Target {
  channel: Channel;
  dest: string;
  /** Change / delete: the second code goes here. */
  confirm?: { channel: Channel; dest: string };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const tcName = (initial: number, inc: number) => `${initial / 60000}+${inc / 1000}`;

export class Accounts {
  private readonly now: () => number;
  private readonly sendIp: SharedRateLimiter;
  private readonly sendPlayer: SharedRateLimiter;
  private readonly verifyIp: SharedRateLimiter;
  private readonly smsDay: SharedRateLimiter;
  private readonly reportLimit: SharedRateLimiter;

  constructor(private o: AccountsOptions) {
    this.now = o.now ?? Date.now;
    // the limiters run on wall-clock time like every other shared limiter
    const perIp = Math.max(1, o.ipCodesPerHour ?? 10);
    this.sendIp = new SharedRateLimiter(o.db, o.secret, 'auth_ip', perIp, perIp / 3600);
    this.sendPlayer = new SharedRateLimiter(o.db, o.secret, 'auth_player', 6, 6 / 3600);
    this.verifyIp = new SharedRateLimiter(o.db, o.secret, 'auth_verify', 30, 30 / 600);
    const cap = Math.max(1, o.smsDailyCap ?? 2000);
    this.smsDay = new SharedRateLimiter(o.db, o.secret, 'sms_day', cap, cap / 86_400);
    this.reportLimit = new SharedRateLimiter(o.db, o.secret, 'report', 20, 20 / 86_400);
  }

  get available(): { sms: boolean; email: boolean } {
    return { sms: this.o.delivery.sms, email: this.o.delivery.email };
  }

  // ───────────────────────── who ─────────────────────────

  async account(playerId: string, q: Db | Tx = this.o.db): Promise<(AccountInfo & { phoneRaw: string; emailRaw: string }) | null> {
    const r = await q.query<{ phone: string | null; email: string | null; account_at: Date | null }>('SELECT phone, email, account_at FROM players WHERE id = $1', [playerId]);
    const x = r.rows[0];
    if (!x?.phone || !x.email || !x.account_at) return null;
    return { phone: maskPhone(x.phone), email: maskEmail(x.email), since: x.account_at.getTime(), phoneRaw: x.phone, emailRaw: x.email };
  }

  /** What /api/session shows: the masked addresses, never the full ones. */
  async publicAccount(playerId: string): Promise<AccountInfo | null> {
    const a = await this.account(playerId);
    return a ? { phone: a.phone, email: a.email, since: a.since } : null;
  }

  // ───────────────────────── codes ─────────────────────────

  private hash(channel: Channel, dest: string, purpose: Purpose, code: string): Buffer {
    return createHmac('sha256', this.o.secret).update(`code:${channel}:${dest}:${purpose}:${code}`).digest();
  }

  /** Where a request's code(s) go, after every rule about who may ask for what. */
  private async target(playerId: string, body: Record<string, unknown>, purpose: Purpose): Promise<Target> {
    const channel = body.channel === 'sms' || body.channel === 'email' ? body.channel : null;
    const acc = await this.account(playerId);
    const dest = (ch: Channel): string => {
      if (ch === 'sms') {
        const p = normalizePhone(body.to);
        if (!p) throw new AccountError('invalid_phone');
        if (this.o.smsCountries?.length && !this.o.smsCountries.includes(p.country)) throw new AccountError('sms_country');
        return p.e164;
      }
      const e = normalizeEmail(body.to);
      if (!e) throw new AccountError('invalid_email');
      return e;
    };
    switch (purpose) {
      case 'login':
        if (!channel) throw new AccountError('bad_channel');
        if (acc) throw new AccountError('already_signed_in');
        return { channel, dest: dest(channel) };
      case 'signup': {
        if (acc) throw new AccountError('already_signed_in');
        const r = await this.o.db.query<{ pending_phone: string | null; pending_phone_until_ms: string | null }>('SELECT pending_phone, pending_phone_until_ms FROM players WHERE id = $1', [playerId]);
        const p = r.rows[0];
        if (!p?.pending_phone || Number(p.pending_phone_until_ms) < this.now()) throw new AccountError('signup_expired');
        const email = dest('email');
        if (await this.taken('email', email, playerId)) throw new AccountError('email_taken');
        return { channel: 'email', dest: email };
      }
      case 'change': {
        if (!acc) throw new AccountError('account_required', 403);
        if (!channel) throw new AccountError('bad_channel');
        const d = dest(channel);
        if (d === (channel === 'sms' ? acc.phoneRaw : acc.emailRaw)) throw new AccountError('same_address');
        if (await this.taken(channel === 'sms' ? 'phone' : 'email', d, playerId)) throw new AccountError(channel === 'sms' ? 'phone_taken' : 'email_taken');
        // the other address confirms it is the owner asking
        const confirm = channel === 'sms' ? { channel: 'email' as const, dest: acc.emailRaw } : { channel: 'sms' as const, dest: acc.phoneRaw };
        return { channel, dest: d, confirm };
      }
      case 'delete':
        if (!acc) throw new AccountError('account_required', 403);
        return { channel: 'sms', dest: acc.phoneRaw, confirm: { channel: 'email', dest: acc.emailRaw } };
    }
  }

  private async taken(col: 'phone' | 'email', value: string, except: string): Promise<boolean> {
    const r = await this.o.db.query(`SELECT 1 FROM players WHERE ${col} = $1 AND id <> $2`, [value, except]);
    return !!r.rowCount;
  }

  /** POST /api/auth/code */
  async requestCode(playerId: string, ip: string, body: Record<string, unknown>): Promise<{ ok: true; ttlMs: number; resendMs: number; to: string; confirmTo?: string }> {
    const purpose = PURPOSES.find((p) => p === body.purpose);
    if (!purpose) throw new AccountError('bad_purpose');
    const lang: Lang = body.lang === 'tr' ? 'tr' : 'en';
    const t = await this.target(playerId, body, purpose);
    const legs = [{ channel: t.channel, dest: t.dest }, ...(t.confirm ? [t.confirm] : [])];
    for (const leg of legs) if (!this.o.delivery[leg.channel]) throw new AccountError('accounts_unavailable', 503);
    // a resend too soon is answered before any limiter is spent
    for (const leg of legs) await this.checkGap(leg.channel, leg.dest, purpose);
    if (!(await this.sendIp.take(ip)) || !(await this.sendPlayer.take(playerId))) throw new AccountError('rate_limited', 429);
    for (const leg of legs) if (leg.channel === 'sms' && !(await this.smsDay.take('all'))) throw new AccountError('accounts_busy', 503);

    // an e-mail sign-in for an address without an account: a notice instead of a code (nobody learns from the answer)
    const known = purpose === 'login' && t.channel === 'email' ? await this.taken('email', t.dest, '00000000-0000-0000-0000-000000000000') : true;
    for (const leg of legs) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const stored = known ? code : String(randomInt(0, 1_000_000)).padStart(6, '0') + 'x'; // a code nobody receives
      await this.storeCode(leg.channel, leg.dest, purpose, playerId, stored);
      try {
        await this.o.delivery.send(known ? { channel: leg.channel, to: leg.dest, kind: 'code', code, lang } : { channel: leg.channel, to: leg.dest, kind: 'no_account', lang });
      } catch (err) {
        await this.o.db.query('DELETE FROM auth_codes WHERE channel = $1 AND dest = $2 AND purpose = $3', [leg.channel, leg.dest, purpose]);
        report('code_delivery_failed', err, undefined, leg.channel);
        throw new AccountError('delivery_failed', 502);
      }
    }
    log('auth_code', { code: `${purpose}_${t.channel}` });
    return {
      ok: true,
      ttlMs: CODE_TTL_MS,
      resendMs: RESEND_GAP_MS,
      to: t.channel === 'sms' ? maskPhone(t.dest) : maskEmail(t.dest),
      ...(t.confirm ? { confirmTo: t.confirm.channel === 'sms' ? maskPhone(t.confirm.dest) : maskEmail(t.confirm.dest) } : {}),
    };
  }

  private async checkGap(channel: Channel, dest: string, purpose: Purpose): Promise<void> {
    const r = await this.o.db.query<{ sent_ms: string; window_ms: string; sends: number }>('SELECT sent_ms, window_ms, sends FROM auth_codes WHERE channel = $1 AND dest = $2 AND purpose = $3', [channel, dest, purpose]);
    const x = r.rows[0];
    if (!x) return;
    const t = this.now();
    const wait = Number(x.sent_ms) + RESEND_GAP_MS - t;
    if (wait > 0) throw new AccountError('too_soon', 429, { retryMs: wait });
    if (t - Number(x.window_ms) < 3_600_000 && x.sends >= SENDS_PER_HOUR) throw new AccountError('too_soon', 429, { retryMs: Number(x.window_ms) + 3_600_000 - t });
  }

  private async storeCode(channel: Channel, dest: string, purpose: Purpose, playerId: string, code: string): Promise<void> {
    const t = this.now();
    await this.o.db.query(
      `INSERT INTO auth_codes AS a (channel, dest, purpose, player_id, code_hash, expires_ms, attempts, sent_ms, window_ms, sends)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $7, 1)
       ON CONFLICT (channel, dest, purpose) DO UPDATE SET player_id = $4, code_hash = $5, expires_ms = $6, attempts = 0, sent_ms = $7,
         window_ms = CASE WHEN $7 - a.window_ms >= 3600000 THEN $7 ELSE a.window_ms END,
         sends = CASE WHEN $7 - a.window_ms >= 3600000 THEN 1 ELSE a.sends + 1 END`,
      [channel, dest, purpose, playerId, this.hash(channel, dest, purpose, code), t + CODE_TTL_MS, t],
    );
  }

  /** Checks one code under the row lock; a wrong code spends one of its tries. Never consumes it. */
  private async checkCode(tx: Tx, playerId: string, channel: Channel, dest: string, purpose: Purpose, code: unknown): Promise<void> {
    const r = await tx.query<{ player_id: string; code_hash: Buffer; expires_ms: string; attempts: number }>(
      'SELECT player_id, code_hash, expires_ms, attempts FROM auth_codes WHERE channel = $1 AND dest = $2 AND purpose = $3 FOR UPDATE',
      [channel, dest, purpose],
    );
    const x = r.rows[0];
    // a code asked for on another device does not work here
    if (!x || x.player_id !== playerId || Number(x.expires_ms) < this.now()) throw new AccountError('invalid_code');
    if (x.attempts >= CODE_ATTEMPTS) throw new AccountError('too_many_attempts');
    const ok = typeof code === 'string' && /^\d{6}$/.test(code) && timingSafeEqual(this.hash(channel, dest, purpose, code), x.code_hash);
    if (!ok) {
      await tx.query('UPDATE auth_codes SET attempts = attempts + 1 WHERE channel = $1 AND dest = $2 AND purpose = $3', [channel, dest, purpose]);
      throw new AccountError(x.attempts + 1 >= CODE_ATTEMPTS ? 'too_many_attempts' : 'invalid_code', 400, { attemptsLeft: CODE_ATTEMPTS - x.attempts - 1 });
    }
  }

  /** POST /api/auth/verify */
  async verify(playerId: string, ip: string, body: Record<string, unknown>): Promise<Outcome> {
    const purpose = PURPOSES.find((p) => p === body.purpose);
    if (!purpose) throw new AccountError('bad_purpose');
    if (!(await this.verifyIp.take(ip))) throw new AccountError('rate_limited', 429);
    // the same rules as when the code was asked for (the address may have been taken meanwhile)
    const t = await this.target(playerId, body, purpose);
    // wrong tries must stay counted even when the answer is an error: checks commit on their own
    const checked = await withTx(this.o.db, async (tx) => {
      try {
        await this.checkCode(tx, playerId, t.channel, t.dest, purpose, body.code);
        if (t.confirm) await this.checkCode(tx, playerId, t.confirm.channel, t.confirm.dest, purpose, body.confirmCode);
      } catch (e) {
        return e as AccountError;
      }
      await tx.query('DELETE FROM auth_codes WHERE purpose = $1 AND ((channel = $2 AND dest = $3) OR (channel = $4 AND dest = $5))', [
        purpose,
        t.channel,
        t.dest,
        t.confirm?.channel ?? '',
        t.confirm?.dest ?? '',
      ]);
      return null;
    });
    if (checked) throw checked;
    return this.complete(playerId, purpose, t, body.lang === 'tr' ? 'tr' : 'en');
  }

  private async complete(playerId: string, purpose: Purpose, t: Target, lang: Lang): Promise<Outcome> {
    const db = this.o.db;
    if (purpose === 'login') {
      const col = t.channel === 'sms' ? 'phone' : 'email';
      const r = await db.query<{ id: string; email: string }>(`SELECT id, email FROM players WHERE ${col} = $1 AND deleted_at IS NULL`, [t.dest]);
      const acc = r.rows[0];
      if (acc) {
        if (await this.o.service.hasLiveMatch(playerId)) throw new AccountError('finish_match_first', 409);
        log('signed_in', { code: t.channel });
        if (t.channel === 'sms' && this.o.delivery.email)
          void this.o.delivery.send({ channel: 'email', to: acc.email, kind: 'new_login', lang }).catch((e) => report('notice_failed', e, undefined, 'new_login'));
        return { signIn: acc.id, previous: playerId };
      }
      if (t.channel === 'email') throw new AccountError('no_account', 404);
      await db.query('UPDATE players SET pending_phone = $2, pending_phone_until_ms = $3 WHERE id = $1', [playerId, t.dest, this.now() + SIGNUP_WINDOW_MS]);
      return { next: 'email' };
    }
    if (purpose === 'signup') {
      await this.unique(() =>
        withTx(db, async (tx) => {
          const r = await tx.query<{ pending_phone: string | null; pending_phone_until_ms: string | null; account_at: Date | null }>(
            'SELECT pending_phone, pending_phone_until_ms, account_at FROM players WHERE id = $1 FOR UPDATE',
            [playerId],
          );
          const p = r.rows[0];
          if (p?.account_at) throw new AccountError('already_signed_in');
          if (!p?.pending_phone || Number(p.pending_phone_until_ms) < this.now()) throw new AccountError('signup_expired');
          await tx.query('UPDATE players SET phone = pending_phone, email = $2, account_at = now(), pending_phone = NULL, pending_phone_until_ms = NULL WHERE id = $1', [playerId, t.dest]);
        }),
      );
      log('account_created');
      return { done: 'account_created' };
    }
    if (purpose === 'change') {
      await this.unique(() => db.query(`UPDATE players SET ${t.channel === 'sms' ? 'phone' : 'email'} = $2 WHERE id = $1`, [playerId, t.dest]));
      log('account_changed', { code: t.channel });
      return { done: 'changed' };
    }
    await this.deletePlayer(playerId);
    return { done: 'deleted' };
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

  /** Deletes the player: personal data goes (name, addresses, sessions, blocks); old games stay for the
   *  opponents' archives under the name "Deleted"; the ratings board no longer lists them. */
  async deletePlayer(playerId: string): Promise<void> {
    await withTx(this.o.db, async (tx) => {
      if (await this.o.service.hasLiveMatch(playerId, tx)) throw new AccountError('finish_match_first', 409);
      await tx.query(
        `UPDATE players SET name = $2, avatar = NULL, phone = NULL, email = NULL, account_at = NULL, deleted_at = now(),
           pending_phone = NULL, pending_phone_until_ms = NULL, ach_points = 0, last_phrase_ms = NULL WHERE id = $1`,
        [playerId, DELETED_NAME],
      );
      await tx.query('DELETE FROM sessions WHERE player_id = $1', [playerId]);
      await tx.query('DELETE FROM blocks WHERE player_id = $1', [playerId]);
      await tx.query('DELETE FROM auth_codes WHERE player_id = $1', [playerId]);
    });
    await this.o.service.forget(playerId);
    this.o.service.endSessions(playerId);
    log('account_deleted');
  }

  /** A guest has no addresses to prove: deleting it needs only its session. */
  async deleteGuest(playerId: string): Promise<void> {
    if (await this.account(playerId)) throw new AccountError('codes_required', 403);
    await this.deletePlayer(playerId);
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
        account: acc ? { phone: acc.phoneRaw, email: acc.emailRaw, since: new Date(acc.since).toISOString() } : null,
      },
      devicesSignedIn: sessions.rows[0].n,
      games,
      blocked: blocks.blocked.map((b) => ({ name: b.name })),
      reportsSent: reports.rows[0].n,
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
    await this.o.db.query('INSERT INTO reports (reporter_id, reported_id, match_id, reason) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [playerId, other, matchId, reason]);
    if (body.block === true) await this.block(playerId, other);
    log('reported', { matchId, code: reason });
  }
}
