/**
 * Friends and sportsmanship (server/migrations/014_social.sql, 015_busy.sql).
 *
 * Stars: after a finished game each player with an account may give the opponent 1–5 stars, once per game
 * (a second tap within the week changes it). Farming does little: a giver counts ONCE in a player's mean, whatever
 * the number of games, and may rate the same player in three games a week. A mean is shown from five givers on.
 * Nobody learns who gave what.
 *
 * Friends: a request (to someone met in a game, or by their friend code) and its acceptance. A declined request
 * can be sent again after 30 days; meanwhile, and when either side blocked the other, the sender is only told
 * "sent" and still sees it among the requests they sent. Whoever declined may ask the other themselves. Friends see each other online or playing unless the player hides it, may watch each other's games
 * while those are open to spectators, and may be invited to a private room.
 */
import { randomInt } from 'node:crypto';
import { withTx, type Db, type Tx } from './db';
import { log } from './log';
import { AccountError } from './accounts';
import type { MatchService, PlayerInfo } from './matchService';
import { INVITE_ALPHABET, normalizeInviteCode } from './validate';
import { RATING } from '../src/core/balance';

export const MIN_VOTES = 5;
export const RATE_DAYS = 7;
export const RATES_PER_WEEK = 3;
export const MAX_FRIENDS = 200;
export const REQUESTS_PER_DAY = 30;
export const DECLINED_DAYS = 30;
/** The board's order: `PRIOR` votes of `PRIOR_STARS` are added to everyone's. */
const PRIOR = 5;
const PRIOR_STARS = 4;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface FriendInfo extends PlayerInfo {
  state: 'online' | 'playing' | 'offline';
  /** Here, but not to be invited (absent otherwise; older clients then still show them online). */
  busy?: true;
  /** Playing: what, and whether it is open to spectators. */
  game?: { kind: 'ranked' | 'friend'; tc: string; canWatch: boolean };
  /** Offline: minutes since they were last here (absent when they hide it). */
  lastSeen?: number;
}

const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);

export class Social {
  private readonly now: () => number;
  constructor(private o: { db: Db; service: MatchService; now?: () => number }) {
    this.now = o.now ?? Date.now;
  }

  private player(v: unknown, me: string): string {
    if (typeof v !== 'string' || !UUID.test(v) || v === me) throw new AccountError('bad_player');
    return v;
  }

  private async needAccount(id: string, code = 'account_required'): Promise<void> {
    const r = await this.o.db.query('SELECT 1 FROM players WHERE id = $1 AND account_at IS NOT NULL AND deleted_at IS NULL', [id]);
    if (!r.rowCount) throw new AccountError(code, 403);
  }

  // ───────────────────────── stars ─────────────────────────

  /** POST /api/ratings {matchId, stars}: for the opponent of that game. */
  async rate(me: string, body: Record<string, unknown>): Promise<void> {
    const { matchId, stars } = body;
    if (typeof matchId !== 'string' || !UUID.test(matchId)) throw new AccountError('bad_match');
    if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5) throw new AccountError('bad_stars');
    await this.needAccount(me);
    await withTx(this.o.db, async (tx) => {
      const m = await tx.query<{ creator_id: string; opponent_id: string; ended_at: Date; plies: number }>(
        `SELECT creator_id, opponent_id, ended_at, cardinality(moves) AS plies FROM matches WHERE id = $1 AND status = 'finished' AND (creator_id = $2 OR opponent_id = $2)`,
        [matchId, me],
      );
      const g = m.rows[0];
      if (!g) throw new AccountError('not_found', 404);
      // a game nobody really played says nothing about the opponent
      if (g.plies < RATING.abortPlies) throw new AccountError('too_short');
      if (this.now() - g.ended_at.getTime() > RATE_DAYS * DAY) throw new AccountError('too_late');
      const other = g.creator_id === me ? g.opponent_id : g.creator_id;
      // one star at a time for this player: the mean below sees every vote
      const p = await tx.query<{ deleted_at: Date | null }>('SELECT deleted_at FROM players WHERE id = $1 FOR UPDATE', [other]);
      if (!p.rows[0] || p.rows[0].deleted_at) throw new AccountError('not_found', 404);
      const week = await tx.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM opponent_ratings WHERE rater_id = $1 AND rated_id = $2 AND match_id <> $3 AND created_ms > $4',
        [me, other, matchId, this.now() - 7 * DAY],
      );
      if (week.rows[0].n >= RATES_PER_WEEK) throw new AccountError('rated_enough', 429);
      await tx.query(
        `INSERT INTO opponent_ratings (match_id, rater_id, rated_id, stars, created_ms) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (match_id, rater_id) DO UPDATE SET stars = $4`,
        [matchId, me, other, stars, this.now()],
      );
      await this.recount(tx, other);
    });
    this.o.service.fairChanged();
    log('opponent_rated');
  }

  /** The player's mean, votes and board weight from the stars as they are now. */
  private async recount(tx: Tx, id: string): Promise<void> {
    await tx.query(
      `UPDATE players SET fair_votes = s.n, fair_score = s.mean,
              fair_weight = CASE WHEN s.n >= $2 THEN (s.mean * s.n + $3::float8 * $4) / (s.n + $3) END
         FROM (SELECT count(*)::int AS n, avg(m) AS mean FROM (SELECT avg(stars)::float8 AS m FROM opponent_ratings WHERE rated_id = $1 GROUP BY rater_id) x) s
        WHERE id = $1`,
      [id, MIN_VOTES, PRIOR, PRIOR_STARS],
    );
  }

  // ───────────────────────── friends ─────────────────────────

  /** GET /api/friends */
  async list(me: string): Promise<{ code: string | null; hidden: boolean; busy: boolean; friends: FriendInfo[]; requests: PlayerInfo[]; sent: PlayerInfo[] }> {
    const own = await this.o.db.query<{ account_at: Date | null; presence_hidden: boolean; presence_busy: boolean }>('SELECT account_at, presence_hidden, presence_busy FROM players WHERE id = $1', [me]);
    if (!own.rows[0]?.account_at) return { code: null, hidden: false, busy: false, friends: [], requests: [], sent: [] };
    const r = await this.o.db.query<{ id: string; status: string; requested_by: string; hidden: boolean; busy: boolean; seen: Date; banned: boolean }>(
      `SELECT p.id, f.status, f.requested_by, p.presence_hidden AS hidden, p.presence_busy AS busy, p.last_seen_at AS seen, p.banned_at IS NOT NULL AS banned
         FROM friendships f JOIN players p ON p.id = CASE WHEN f.a_id = $1 THEN f.b_id ELSE f.a_id END
        WHERE (f.a_id = $1 OR f.b_id = $1) AND p.deleted_at IS NULL
          AND (f.status <> 'declined' OR (f.requested_by = $1 AND f.updated_ms > $2 AND NOT f.taken_back)) ORDER BY f.updated_ms DESC`,
      [me, this.now() - DECLINED_DAYS * DAY],
    );
    const ids = r.rows.filter((x) => x.status === 'accepted').map((x) => x.id);
    const [online, games] = await Promise.all([this.o.service.onlineSet(ids), this.o.service.gamesOf(ids)]);
    const friends: FriendInfo[] = [];
    const requests: PlayerInfo[] = [];
    const sent: PlayerInfo[] = [];
    for (const x of r.rows) {
      const info = await this.o.service.publicInfo(x.id);
      if (x.status !== 'accepted') {
        if (x.requested_by === me) sent.push(info);
        else if (!x.banned) requests.push(info);
        continue;
      }
      const here = online.has(x.id) && !x.hidden && !x.banned;
      const game = here ? games.get(x.id) : undefined;
      friends.push({
        ...info,
        state: game ? 'playing' : here ? 'online' : 'offline',
        ...(game ? { game } : {}),
        ...(here && x.busy ? { busy: true as const } : {}),
        ...(!here && !x.hidden ? { lastSeen: Math.max(0, Math.round((Date.now() - x.seen.getTime()) / 60_000)) } : {}),
      });
    }
    return { code: await this.code(me), hidden: own.rows[0].presence_hidden, busy: own.rows[0].presence_busy, friends, requests, sent };
  }

  private async code(me: string): Promise<string> {
    for (let i = 0; ; i++) {
      const c = Array.from({ length: 8 }, () => INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)]).join('');
      try {
        const r = await this.o.db.query<{ friend_code: string }>('UPDATE players SET friend_code = COALESCE(friend_code, $2) WHERE id = $1 RETURNING friend_code', [me, c]);
        const v = r.rows[0].friend_code;
        return `${v.slice(0, 4)}-${v.slice(4)}`;
      } catch (e) {
        if ((e as { code?: string }).code !== '23505' || i > 4) throw e;
      }
    }
  }

  /** POST /api/friends {playerId} (met in a game, or whose request came) or {code}. 'accepted' when the other had already asked. */
  async request(me: string, body: Record<string, unknown>): Promise<'sent' | 'accepted' | 'already'> {
    await this.needAccount(me);
    let other: string;
    if (body.code !== undefined) {
      const c = typeof body.code === 'string' ? normalizeInviteCode(body.code.trim()) : null;
      const r = c ? await this.o.db.query<{ id: string }>('SELECT id FROM players WHERE friend_code = $1 AND deleted_at IS NULL', [c]) : null;
      if (!r?.rows[0]) throw new AccountError('friend_code_invalid', 404);
      other = r.rows[0].id;
      if (other === me) throw new AccountError('friend_code_own');
    } else {
      other = this.player(body.playerId, me);
      const met = await this.o.db.query(
        `SELECT 1 FROM matches WHERE (creator_id = $1 AND opponent_id = $2) OR (creator_id = $2 AND opponent_id = $1)
         UNION ALL SELECT 1 FROM friendships WHERE a_id = LEAST($1::uuid, $2::uuid) AND b_id = GREATEST($1::uuid, $2::uuid) LIMIT 1`,
        [me, other],
      );
      if (!met.rowCount) throw new AccountError('not_found', 404);
      await this.needAccount(other, 'friend_guest');
    }
    const [a, b] = pair(me, other);
    const out = await withTx(this.o.db, async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`f:${a}|${b}`]);
      // the sender never learns of a block
      const blocked = await tx.query<{ mine: boolean }>('SELECT player_id = $1 AS mine FROM blocks WHERE (player_id = $1 AND blocked_id = $2) OR (player_id = $2 AND blocked_id = $1)', [me, other]);
      if (blocked.rows.some((x) => x.mine)) return 'quiet' as const;
      if (blocked.rowCount) {
        await tx.query(
          `INSERT INTO friendships (a_id, b_id, status, requested_by, updated_ms) VALUES ($1, $2, 'declined', $3, $4)
           ON CONFLICT (a_id, b_id) DO UPDATE SET status = 'declined', requested_by = $3, updated_ms = $4, taken_back = false`,
          [a, b, me, this.now()],
        );
        return 'quiet' as const;
      }
      const cur = (await tx.query<{ status: string; requested_by: string; updated_ms: string }>('SELECT status, requested_by, updated_ms FROM friendships WHERE a_id = $1 AND b_id = $2', [a, b])).rows[0];
      if (cur?.status === 'accepted') return 'already' as const;
      if (cur?.requested_by === me && (cur.status === 'pending' || Number(cur.updated_ms) > this.now() - DECLINED_DAYS * DAY)) {
        await tx.query('UPDATE friendships SET taken_back = false WHERE a_id = $1 AND b_id = $2', [a, b]);
        return 'quiet' as const;
      }
      if (cur?.status === 'pending') {
        await this.room(tx, me, other);
        await tx.query("UPDATE friendships SET status = 'accepted', updated_ms = $3 WHERE a_id = $1 AND b_id = $2", [a, b, this.now()]);
        return 'accepted' as const;
      }
      const day = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM friendships WHERE requested_by = $1 AND updated_ms > $2', [me, this.now() - DAY]);
      if (day.rows[0].n >= REQUESTS_PER_DAY) throw new AccountError('rate_limited', 429);
      await this.room(tx, me);
      await tx.query(
        `INSERT INTO friendships (a_id, b_id, status, requested_by, updated_ms) VALUES ($1, $2, 'pending', $3, $4)
         ON CONFLICT (a_id, b_id) DO UPDATE SET status = 'pending', requested_by = $3, updated_ms = $4, taken_back = false`,
        [a, b, me, this.now()],
      );
      return 'sent' as const;
    });
    if (out === 'quiet') return 'sent';
    if (out !== 'already') {
      this.o.service.send(other, { type: 'friends' });
      log('friend_request', { code: out });
    }
    return out;
  }

  /** Neither list goes past MAX_FRIENDS. */
  private async room(tx: Tx, ...ids: string[]): Promise<void> {
    for (const id of ids) {
      const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM friendships WHERE (a_id = $1 OR b_id = $1) AND status = 'accepted'", [id]);
      if (n.rows[0].n >= MAX_FRIENDS) throw new AccountError('friends_full');
    }
  }

  /** POST /api/friends/respond {playerId, accept} */
  async respond(me: string, body: Record<string, unknown>): Promise<void> {
    const other = this.player(body.playerId, me);
    const [a, b] = pair(me, other);
    await withTx(this.o.db, async (tx) => {
      if (body.accept === true) await this.room(tx, me, other);
      const r = await tx.query("UPDATE friendships SET status = $4, updated_ms = $5 WHERE a_id = $1 AND b_id = $2 AND status = 'pending' AND requested_by = $3", [
        a, b, other, body.accept === true ? 'accepted' : 'declined', this.now(),
      ]);
      if (!r.rowCount) throw new AccountError('not_found', 404);
    });
    if (body.accept === true) this.o.service.send(other, { type: 'friends' });
  }

  /** DELETE /api/friends/:id: ends the friendship for both (or takes back an own request). */
  async remove(me: string, other: string): Promise<void> {
    const [a, b] = pair(me, this.player(other, me));
    const r = await this.o.db.query("DELETE FROM friendships WHERE a_id = $1 AND b_id = $2 AND (status = 'accepted' OR (status = 'pending' AND requested_by = $3))", [a, b, me]);
    if (r.rowCount) this.o.service.send(other, { type: 'friends' });
    else await this.o.db.query("UPDATE friendships SET taken_back = true WHERE a_id = $1 AND b_id = $2 AND status = 'declined' AND requested_by = $3", [a, b, me]);
  }

  /** POST /api/friends/privacy {hidden?, busy?}: friends see the player as offline; friends cannot invite the player.
   *  What is not sent stays as it is. */
  async setPrivacy(me: string, body: { hidden?: unknown; busy?: unknown }): Promise<void> {
    const { hidden, busy } = body;
    const ok = (v: unknown) => v === undefined || typeof v === 'boolean';
    if (!ok(hidden) || !ok(busy) || (hidden === undefined && busy === undefined)) throw new AccountError('bad_body');
    await this.o.db.query('UPDATE players SET presence_hidden = COALESCE($2, presence_hidden), presence_busy = COALESCE($3, presence_busy) WHERE id = $1', [me, hidden ?? null, busy ?? null]);
  }

  /** The player deleted the account: friendships and every star given or received go. */
  async forget(tx: Tx, id: string): Promise<void> {
    await tx.query('DELETE FROM friendships WHERE a_id = $1 OR b_id = $1', [id]);
    const touched = await tx.query<{ rated_id: string }>('SELECT DISTINCT rated_id FROM opponent_ratings WHERE rater_id = $1 ORDER BY rated_id', [id]);
    await tx.query('DELETE FROM opponent_ratings WHERE rater_id = $1 OR rated_id = $1', [id]);
    for (const { rated_id } of touched.rows) await this.recount(tx, rated_id);
    await tx.query('UPDATE players SET title = NULL, friend_code = NULL, presence_hidden = false, presence_busy = false, fair_score = NULL, fair_votes = 0, fair_weight = NULL WHERE id = $1', [id]);
  }

  /** Two accounts of one person are joined (Accounts.joinAccounts): the friends and stars of `from` become `to`'s. */
  async join(tx: Tx, from: string, to: string): Promise<void> {
    const rows = await tx.query<{ other: string; status: string; requested_by: string; updated_ms: string; taken_back: boolean }>(
      `DELETE FROM friendships WHERE a_id = $1 OR b_id = $1 RETURNING CASE WHEN a_id = $1 THEN b_id ELSE a_id END AS other, status, requested_by, updated_ms, taken_back`,
      [from],
    );
    for (const f of rows.rows) {
      if (f.other === to) continue;
      const [a, b] = pair(to, f.other);
      // where both had one with the same player, the friendship counts before a request, a request before a refusal
      await tx.query(
        `INSERT INTO friendships (a_id, b_id, status, requested_by, updated_ms, taken_back) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (a_id, b_id) DO UPDATE SET status = $3, requested_by = $4, updated_ms = $5, taken_back = $6
           WHERE array_position(ARRAY['accepted', 'pending', 'declined'], $3::text) < array_position(ARRAY['accepted', 'pending', 'declined'], friendships.status)`,
        [a, b, f.status, f.requested_by === from ? to : f.requested_by, f.updated_ms, f.taken_back],
      );
    }
    const rated = await tx.query<{ rated_id: string }>('SELECT DISTINCT rated_id FROM opponent_ratings WHERE rater_id = $1', [from]);
    // stars the two gave each other are nobody's opinion of an opponent
    await tx.query('DELETE FROM opponent_ratings WHERE (rater_id = $1 AND rated_id = $2) OR (rater_id = $2 AND rated_id = $1)', [from, to]);
    await tx.query('UPDATE opponent_ratings SET rater_id = $2 WHERE rater_id = $1', [from, to]);
    await tx.query('UPDATE opponent_ratings SET rated_id = $2 WHERE rated_id = $1', [from, to]);
    for (const id of [...new Set([to, ...rated.rows.map((x) => x.rated_id)])].sort()) if (id !== from) await this.recount(tx, id);
    await tx.query('UPDATE players SET friend_code = NULL, presence_hidden = false, presence_busy = false, fair_score = NULL, fair_votes = 0, fair_weight = NULL WHERE id = $1', [from]);
  }

  /** For the player's own data export. */
  async exported(me: string): Promise<Record<string, unknown>> {
    const l = await this.list(me);
    const r = await this.o.db.query<{ given: { stars: number; at: string }[] | null; score: number | null; votes: number }>(
      `SELECT (SELECT json_agg(json_build_object('match', match_id, 'stars', stars, 'at', to_timestamp(created_ms / 1000.0))) FROM opponent_ratings WHERE rater_id = $1) AS given,
              fair_score AS score, fair_votes AS votes FROM players WHERE id = $1`,
      [me],
    );
    const x = r.rows[0];
    return {
      friendCode: l.code,
      onlineStatusHidden: l.hidden,
      busy: l.busy,
      friends: l.friends.map((f) => ({ name: f.name })),
      friendRequests: l.requests.map((f) => ({ name: f.name })),
      friendRequestsSent: l.sent.map((f) => ({ name: f.name })),
      starsReceived: { average: x?.score ?? null, players: x?.votes ?? 0 },
      starsGiven: x?.given ?? [],
    };
  }
}
