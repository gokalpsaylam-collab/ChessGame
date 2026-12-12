/**
 * Match service – the authority for online games.
 *
 * Every command runs under an in-process lock (per player, then per match), is checked
 * for membership, side, turn, version and legality, and is saved in ONE transaction
 * together with its response (idempotency by request id). Only after COMMIT is the new
 * state pushed to both players. Clocks are server-side: the side to move's time runs
 * from `turn_started_at`, through disconnects and server restarts.
 */
import { createHash, createHmac, randomUUID, randomInt } from 'node:crypto';
import { ChessEngine, STARTING_FEN, type Color, type Square } from '../src/core/ChessEngine';
import { canStillMate } from '../src/core/rules';
import { RATING, rate } from '../src/core/balance';
import { withTx, type Db, type Tx } from './db';
import { log } from './log';
import { PHRASE_GAP_MS } from '../src/online/phrases';
import { INVITE_ALPHABET, INVITE_CODE_LEN, TIME_CONTROLS, WATCH_CODE_LEN, normalizeInviteCode, shownName, type Command, type ColorPref, type TcId } from './validate';

export type MatchStatus = 'open' | 'pending' | 'active' | 'finished' | 'cancelled';

export interface MatchRow {
  id: string;
  kind: 'invite' | 'queue';
  status: MatchStatus;
  invite_expires_at: Date | null;
  creator_id: string;
  opponent_id: string | null;
  color_pref: ColorPref;
  white_id: string | null;
  black_id: string | null;
  tc_initial_ms: number;
  tc_increment_ms: number;
  start_fen: string;
  moves: string[];
  version: number;
  clock_w_ms: number;
  clock_b_ms: number;
  turn_started_at: Date | null;
  ready_creator: boolean;
  ready_opponent: boolean;
  draw_offer_by: Color | null;
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  reason: string | null;
  rematch_creator: boolean;
  rematch_opponent: boolean;
  rematch_of: string | null;
  next_match_id: string | null;
  /** Ranked (queue) match: finishing it changes both players' ratings. */
  rated: boolean;
  rating: RatingChange | null;
  /** sha256 of the watch code (the code itself is derived from the id with the server secret). */
  watch_code_hash: Buffer | null;
  /** Each player can close the match to spectators; it is open only while neither has. */
  watch_closed_creator: boolean;
  watch_closed_opponent: boolean;
  /** Lag compensation used so far by each side (ms), capped per game. */
  lag_used_w_ms: number;
  lag_used_b_ms: number;
  created_at: Date;
  started_at: Date | null;
  ended_at: Date | null;
}

export interface PlayerInfo {
  id: string;
  name: string;
  civ: string;
}

/** One leaderboard row: the player's public name, civilization id, chosen avatar (if sent) and score;
 *  on the Ranked board also the number of rated games. */
export interface BoardRow {
  name: string;
  civ: string;
  avatar: string | null;
  score: number;
  games?: number;
}
/** A player's own place on a board: rank 1 = first, out of `of` listed players. */
export interface Standing {
  ranked: { rank: number; of: number; score: number; games: number } | null;
  achievement: { rank: number; of: number; score: number } | null;
}
/** Leaderboard rows as stored in the server cache: the player id stays on the server (see app.ts). */
export interface Leaderboard {
  ranked: (BoardRow & { id: string })[];
  achievement: (BoardRow & { id: string })[];
}

/** A player's ranked rating: current MMR, the highest ever reached and the number of rated games. */
export interface Rating {
  mmr: number;
  peak: number;
  games: number;
  /** Rated results (aborted matches excluded); wins + losses + draws = games. */
  wins: number;
  losses: number;
  draws: number;
}

/** What a rated match did to both ratings (or that it was aborted before both sides moved). */
export type RatingChange = { w: { before: number; after: number }; b: { before: number; after: number } } | { aborted: true };

export interface MatchView {
  id: string;
  kind: 'invite' | 'queue';
  status: MatchStatus;
  version: number;
  tc: { id: string; initialMs: number; incrementMs: number };
  you: Color | null;
  /** 'spectator': a read-only view for someone watching (no seat, no ids, no codes). */
  role: 'creator' | 'opponent' | 'spectator';
  creator: PlayerInfo & { online: boolean };
  opponent: (PlayerInfo & { online: boolean }) | null;
  white: string | null;
  black: string | null;
  ready: { you: boolean; opponent: boolean };
  startFen: string;
  moves: { uci: string; san: string }[];
  fen: string;
  turn: Color;
  clocks: { w: number; b: number; running: Color | null };
  serverNow: number;
  drawOffer: Color | null;
  claims: string[];
  result: string | null;
  reason: string | null;
  rematch: { you: boolean; opponent: boolean };
  nextMatchId: string | null;
  /** Ranked match (from the queue). */
  rated: boolean;
  /** Set once a rated match has ended. */
  rating: RatingChange | null;
  /** The viewer's rating now (rated matches). */
  myRating?: Rating;
  inviteCode?: string;
  inviteExpiresAt?: number;
  /** Players only, while the match is pending or live: the code to share with spectators, whether
   *  watching is open (neither player closed it), whether this player allows it, and how many watch now. */
  watch?: { code: string; open: boolean; youAllow: boolean; count: number };
  /** Spectators only: how far behind the live game their view runs. */
  delayMs?: number;
  /** Players only, while the opponent is disconnected in a live game: from when (server ms) the
   *  player may claim the game (match.claimAbandon). */
  abandon?: { claimAt: number };
}

export interface Ack {
  type: 'ack';
  requestId: string;
  ok: boolean;
  error?: string;
  match?: MatchView | null;
  queued?: string | null;
  /** session.sync: the player's rating. */
  rating?: Rating;
  /** match.watch: the match now watched and how far behind its pictures run. */
  watching?: string;
  delayMs?: number;
}

export class CommandError extends Error {
  constructor(
    readonly code: string,
    readonly matchId?: string,
  ) {
    super(code);
  }
}

export interface ServiceOptions {
  inviteSecret: string;
  now?: () => number;
  /** How long a paired (queue) match may wait for both "ready" before it is called off. */
  readyTimeoutMs?: number;
  inviteTtlMs?: number;
  /** Grace before a disconnected player is taken out of the pairing queue. */
  queueGraceMs?: number;
  /** How far spectators' view runs behind the live game (default 3 s). */
  spectateDelayMs?: number;
  /** Most spectators one match takes (default 50). */
  maxSpectators?: number;
  /** Lag compensation: most given back on one move, and in all per side and game (defaults 1 s and 10 s). */
  lagMaxMs?: number;
  lagBudgetMs?: number;
  /** How long an opponent must be gone before the game can be claimed (default 45 s). */
  abandonMs?: number;
}

type Listener = (playerId: string, msg: unknown) => void;

const LIVE: MatchStatus[] = ['open', 'pending', 'active'];
const sha256 = (s: string) => createHash('sha256').update(s).digest();
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const tcId = (r: Pick<MatchRow, 'tc_initial_ms' | 'tc_increment_ms'>) => `${r.tc_initial_ms / 60000}+${r.tc_increment_ms / 1000}`;

/** Simple keyed async mutex (one server process). */
class Locks {
  private tails = new Map<string, Promise<void>>();
  async run<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
    const sorted = [...new Set(keys)].sort();
    const releases: (() => void)[] = [];
    try {
      for (const k of sorted) releases.push(await this.acquire(k));
      return await fn();
    } finally {
      for (const r of releases.reverse()) r();
    }
  }
  private async acquire(key: string): Promise<() => void> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => next);
    this.tails.set(key, tail);
    await prev;
    return () => {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    };
  }
}

export class MatchService {
  private locks = new Locks();
  private engines = new Map<string, ChessEngine>();
  private engineStart = new Map<string, string>();
  private players = new Map<string, PlayerInfo>();
  private online = new Map<string, number>();
  /** When each player's last socket closed (cleared when one comes back). */
  private awaySince = new Map<string, number>();
  private readonly lagMaxMs: number;
  private readonly lagBudgetMs: number;
  private readonly abandonMs: number;
  private flagTimers = new Map<string, NodeJS.Timeout>();
  private readyTimers = new Map<string, NodeJS.Timeout>();
  private queue = new Map<string, { tc: TcId; since: number }>();
  private queueDrop = new Map<string, NodeJS.Timeout>();
  private sweepTimer: NodeJS.Timeout | null = null;
  private listener: Listener = () => undefined;
  private readonly now: () => number;
  private readonly readyTimeoutMs: number;
  private readonly inviteTtlMs: number;
  private readonly queueGraceMs: number;
  private closed = false;

  constructor(
    private db: Db,
    private opts: ServiceOptions,
  ) {
    this.now = opts.now ?? Date.now;
    this.readyTimeoutMs = opts.readyTimeoutMs ?? 30_000;
    this.inviteTtlMs = opts.inviteTtlMs ?? 30 * 60_000;
    this.queueGraceMs = opts.queueGraceMs ?? 5_000;
    this.spectateDelayMs = opts.spectateDelayMs ?? 3_000;
    this.maxSpectators = opts.maxSpectators ?? 50;
    this.lagMaxMs = opts.lagMaxMs ?? 1_000;
    this.lagBudgetMs = opts.lagBudgetMs ?? 10_000;
    this.abandonMs = opts.abandonMs ?? 45_000;
  }

  /** Who watches which match (in memory: a spectator who reconnects simply watches again). */
  private readonly spectators = new Map<string, Set<string>>();
  private readonly watching = new Map<string, string>();
  private readonly spectateDelayMs: number;
  private readonly maxSpectators: number;

  /** When each player last sent a quick phrase (for PHRASE_GAP_MS). */
  private readonly lastSaid = new Map<string, number>();

  /** Where state pushes go (the WebSocket layer). */
  onPush(l: Listener): void {
    this.listener = l;
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** After a (re)start: rebuild live matches, restart their clocks, finish the ones that ran out meanwhile. */
  async restore(): Promise<{ active: number; finished: number }> {
    const rows = (await this.db.query<MatchRow>(`SELECT * FROM matches WHERE status IN ('pending','active')`)).rows;
    let finished = 0;
    for (const row of rows) {
      // matches started before spectators existed get their watch code now
      if (!row.watch_code_hash) await this.db.query('UPDATE matches SET watch_code_hash = $2 WHERE id = $1', [row.id, sha256(this.watchCode(row.id))]);
      if (row.status === 'active') {
        this.engineFor(row);
        // nobody is connected yet after a restart: the abandon wait starts now
        for (const pid of [row.white_id, row.black_id]) if (pid && !this.online.has(pid) && !this.awaySince.has(pid)) this.awaySince.set(pid, this.now());
        if (this.remaining(row).left <= 0) {
          if (await this.flagCheck(row.id)) finished++;
        } else this.scheduleFlag(row);
      } else if (row.kind === 'queue') this.scheduleReadyTimeout(row, false);
    }
    await this.sweepInvites();
    this.sweepTimer = setInterval(() => void this.sweepInvites().catch(() => undefined), 60_000);
    this.sweepTimer.unref();
    log('restore', { n: rows.length });
    return { active: rows.length - finished, finished };
  }

  close(): void {
    this.closed = true;
    for (const t of [...this.flagTimers.values(), ...this.readyTimers.values(), ...this.queueDrop.values()]) clearTimeout(t);
    this.flagTimers.clear();
    this.readyTimers.clear();
    this.queueDrop.clear();
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  // ───────────────────────── sessions & presence ─────────────────────────

  async playerByToken(token: string): Promise<PlayerInfo | null> {
    const r = await this.db.query<PlayerInfo>('UPDATE players SET last_seen_at = now() WHERE token_hash = $1 RETURNING id, name, civ', [sha256(token)]);
    const p = r.rows[0] ?? null;
    if (p) this.players.set(p.id, p);
    return p;
  }

  async createPlayer(token: string, name: string, civ: string, avatar: string | null = null): Promise<PlayerInfo> {
    const r = await this.db.query<PlayerInfo>('INSERT INTO players (token_hash, name, civ, avatar) VALUES ($1, $2, $3, $4) RETURNING id, name, civ', [sha256(token), name, civ, avatar]);
    this.players.set(r.rows[0].id, r.rows[0]);
    return r.rows[0];
  }

  async updatePlayer(id: string, name: string, civ: string, avatar: string | null = null): Promise<PlayerInfo> {
    const r = await this.db.query<PlayerInfo>('UPDATE players SET name = $2, civ = $3, avatar = $4 WHERE id = $1 RETURNING id, name, civ', [id, name, civ, avatar]);
    this.players.set(id, r.rows[0]);
    return r.rows[0];
  }

  /** The player's achievement points, as the game counted them (never more than the catalog holds). */
  async setAchievementPoints(id: string, points: number): Promise<void> {
    await this.db.query('UPDATE players SET ach_points = $2 WHERE id = $1', [id, points]);
  }

  /** The main menu's two boards: the ten best ratings (rated players only) and the ten highest achievement totals.
   *  Only the public name, civilization, avatar, score and game count leave the server – never an id or a token. */
  async leaderboard(limit = 10): Promise<Leaderboard> {
    const q = (sql: string) =>
      this.db.query<{ id: string; name: string; civ: string; avatar: string | null; score: string | number; games?: string | number }>(sql, [limit]).then((r) =>
        r.rows.map((x) => ({ id: x.id, name: shownName(x.name), civ: x.civ, avatar: x.avatar ?? null, score: Number(x.score), ...(x.games != null ? { games: Number(x.games) } : {}) })),
      );
    const [ranked, achievement] = await Promise.all([
      q('SELECT id, name, civ, avatar, mmr AS score, rated_games AS games FROM players WHERE rated_games > 0 ORDER BY mmr DESC, rated_games DESC, created_at ASC LIMIT $1'),
      q('SELECT id, name, civ, avatar, ach_points AS score FROM players WHERE ach_points > 0 ORDER BY ach_points DESC, created_at ASC LIMIT $1'),
    ]);
    return { ranked, achievement };
  }

  /** The player's own place on both boards (same order as `leaderboard`), out of how many are listed there;
   *  null on a board the player is not on yet (no rated game / no achievement points). */
  async standing(id: string): Promise<Standing> {
    const r = await this.db.query<{ mmr: number; rated_games: number; ach_points: number; rrank: string; rof: string; arank: string; aof: string }>(
      `SELECT me.mmr, me.rated_games, me.ach_points,
         (SELECT count(*) FROM players o WHERE o.rated_games > 0 AND (o.mmr > me.mmr OR (o.mmr = me.mmr AND (o.rated_games > me.rated_games
           OR (o.rated_games = me.rated_games AND o.created_at < me.created_at))))) AS rrank,
         (SELECT count(*) FROM players WHERE rated_games > 0) AS rof,
         (SELECT count(*) FROM players o WHERE o.ach_points > 0 AND (o.ach_points > me.ach_points OR (o.ach_points = me.ach_points AND o.created_at < me.created_at))) AS arank,
         (SELECT count(*) FROM players WHERE ach_points > 0) AS aof
       FROM players me WHERE me.id = $1`,
      [id],
    );
    const x = r.rows[0];
    if (!x) return { ranked: null, achievement: null };
    return {
      ranked: x.rated_games > 0 ? { rank: Number(x.rrank) + 1, of: Number(x.rof), score: x.mmr, games: x.rated_games } : null,
      achievement: x.ach_points > 0 ? { rank: Number(x.arank) + 1, of: Number(x.aof), score: x.ach_points } : null,
    };
  }

  /** A socket of this player connected; returns the welcome payload. */
  async connected(playerId: string): Promise<{ match: MatchView | null; queued: string | null; rating: Rating }> {
    this.online.set(playerId, (this.online.get(playerId) ?? 0) + 1);
    this.awaySince.delete(playerId);
    const drop = this.queueDrop.get(playerId);
    if (drop) {
      clearTimeout(drop);
      this.queueDrop.delete(playerId);
    }
    const live = await this.liveMatchOf(playerId);
    if (live) this.pushPresence(live, playerId);
    return { match: live ? await this.view(live, playerId) : null, queued: this.queue.get(playerId)?.tc ?? null, rating: await this.ratingOf(playerId) };
  }

  /** A socket closed. Clocks keep running; a searching player leaves the queue after a short grace. */
  async disconnected(playerId: string): Promise<void> {
    const n = (this.online.get(playerId) ?? 1) - 1;
    if (n > 0) return void this.online.set(playerId, n);
    this.online.delete(playerId);
    this.awaySince.set(playerId, this.now());
    this.stopWatching(playerId);
    if (this.queue.has(playerId) && !this.closed) {
      const t = setTimeout(() => {
        this.queueDrop.delete(playerId);
        if (!this.online.has(playerId)) this.queue.delete(playerId);
      }, this.queueGraceMs);
      t.unref();
      this.queueDrop.set(playerId, t);
    }
    const live = await this.liveMatchOf(playerId).catch(() => null);
    if (live) this.pushPresence(live, playerId);
  }

  private pushPresence(row: MatchRow, playerId: string): void {
    const otherId = row.creator_id === playerId ? row.opponent_id : row.creator_id;
    if (!otherId) return;
    const claimAt = row.status === 'active' ? this.claimAt(playerId) : null;
    this.listener(otherId, { type: 'presence', matchId: row.id, online: this.online.has(playerId), claimAt, serverNow: this.now() });
  }

  /** From when a game against this (disconnected) player can be claimed; null while they are connected. */
  private claimAt(playerId: string): number | null {
    if (this.online.has(playerId)) return null;
    let since = this.awaySince.get(playerId);
    if (since === undefined) this.awaySince.set(playerId, (since = this.now()));
    return since + this.abandonMs;
  }

  /** Lag compensation for one move: the gap between the server's and the player's own thinking time,
   *  at most lagMaxMs per move and lagBudgetMs per game and side. Without elapsedMs: none. */
  private lagComp(row: MatchRow, color: Color, elapsedMs: number | undefined): number {
    if (elapsedMs === undefined || !row.turn_started_at) return 0;
    const gap = this.now() - row.turn_started_at.getTime() - elapsedMs;
    return Math.max(0, Math.min(gap, this.lagMaxMs, this.lagLeft(row, color)));
  }

  private lagLeft(row: MatchRow, color: Color): number {
    return Math.max(0, this.lagBudgetMs - (color === 'w' ? row.lag_used_w_ms : row.lag_used_b_ms));
  }

  /** How long after the clock shows zero the flag waits for a move still on its way. */
  private flagGrace(row: MatchRow): number {
    return Math.min(this.lagMaxMs, this.lagLeft(row, this.engineFor(row).turn()));
  }

  isQueued(playerId: string): string | null {
    return this.queue.get(playerId)?.tc ?? null;
  }

  // ───────────────────────── command entry ─────────────────────────

  async handle(playerId: string, cmd: Command): Promise<Ack> {
    const matchId = 'matchId' in cmd ? cmd.matchId : undefined;
    const keys = [`p:${playerId}`];
    if (matchId) keys.push(`m:${matchId}`);
    try {
      if (cmd.type === 'room.join') return await this.joinRoom(playerId, cmd.requestId, cmd.code);
      const ack = await this.locks.run(keys, () => this.dispatch(playerId, cmd));
      if (cmd.type === 'queue.join' && ack.ok) void this.tryPair();
      return ack;
    } catch (err) {
      if (err instanceof CommandError) {
        const match = err.matchId ? await this.safeView(err.matchId, playerId) : undefined;
        if (err.code !== 'stale_version') log('rejected', { matchId: err.matchId, code: err.code });
        return { type: 'ack', requestId: cmd.requestId, ok: false, error: err.code, match };
      }
      if (matchId) this.engines.delete(matchId); // cache may be ahead of the rolled-back row
      log('command_failed', { matchId, code: 'internal' });
      return { type: 'ack', requestId: cmd.requestId, ok: false, error: 'internal' };
    }
  }

  private async dispatch(playerId: string, cmd: Command): Promise<Ack> {
    const ack = (match: MatchView | null, extra: Partial<Ack> = {}): Ack => ({ type: 'ack', requestId: cmd.requestId, ok: true, match, ...extra });
    switch (cmd.type) {
      case 'session.sync': {
        const live = await this.liveMatchOf(playerId);
        return ack(live ? await this.view(live, playerId) : null, { queued: this.isQueued(playerId), rating: await this.ratingOf(playerId) });
      }
      case 'match.sync': {
        const row = await this.load(this.db, cmd.matchId);
        this.member(row, playerId);
        return ack(await this.view(row, playerId));
      }
      case 'queue.join':
        return this.idempotent(playerId, cmd.requestId, null, async (tx) => {
          if (await this.liveMatchOf(playerId, tx)) throw new CommandError('already_in_match');
          if (this.queue.has(playerId)) throw new CommandError('already_queued');
          this.queue.set(playerId, { tc: cmd.tc, since: this.now() });
          return { result: ack(null, { queued: cmd.tc }) };
        });
      case 'queue.leave':
        this.queue.delete(playerId);
        return ack(null, { queued: null });
      case 'room.create':
        return this.idempotent(playerId, cmd.requestId, null, async (tx) => {
          if (await this.liveMatchOf(playerId, tx)) throw new CommandError('already_in_match');
          if (this.queue.has(playerId)) throw new CommandError('already_queued');
          const tc = TIME_CONTROLS[cmd.tc];
          let row: MatchRow | null = null;
          for (let attempt = 0; !row && attempt < 5; attempt++) {
            const id = randomUUID();
            const res = await tx.query<MatchRow>(
              `INSERT INTO matches (id, kind, status, invite_code_hash, invite_expires_at, creator_id, color_pref, tc_initial_ms, tc_increment_ms, start_fen, clock_w_ms, clock_b_ms, watch_code_hash)
               VALUES ($1, 'invite', 'open', $2, $3, $4, $5, $6, $7, $8, $6, $6, $9) ON CONFLICT (invite_code_hash) DO NOTHING RETURNING *`,
              [id, sha256(this.inviteCode(id)), new Date(this.now() + this.inviteTtlMs), playerId, cmd.color, tc.initialMs, tc.incrementMs, STARTING_FEN, sha256(this.watchCode(id))],
            );
            row = res.rows[0] ?? null;
          }
          if (!row) throw new Error('invite collision');
          log('room_created', { matchId: row.id });
          return { result: ack(await this.view(row, playerId)), row };
        });
      case 'match.leave':
        return this.withMatch(playerId, cmd, false, async (row, tx, me) => {
          if (row.status === 'active' || row.status === 'finished' || row.status === 'cancelled') {
            if (row.status === 'active') throw new CommandError('match_active', row.id);
            return row; // nothing to leave
          }
          if (row.kind === 'invite' && me === 'opponent') {
            // the friend steps out: the room is open again for the same link
            return this.save(tx, row, { opponent_id: null, status: 'open', ready_creator: false, ready_opponent: false });
          }
          const reason = row.kind === 'queue' ? 'opponent_left' : 'cancelled';
          this.clearTimer(this.readyTimers, row.id);
          log('room_closed', { matchId: row.id, code: reason });
          return this.save(tx, row, { status: 'cancelled', reason, ended_at: new Date(this.now()) });
        });
      case 'match.ready':
        return this.withMatch(playerId, cmd, true, async (row, tx, me) => {
          if (row.status !== 'open' && row.status !== 'pending') throw new CommandError('not_waiting', row.id);
          const patch: Partial<MatchRow> = me === 'creator' ? { ready_creator: true } : { ready_opponent: true };
          const both = (me === 'creator' || row.ready_creator) && (me === 'opponent' || row.ready_opponent);
          if (row.status === 'pending' && row.opponent_id && both) Object.assign(patch, this.startPatch(row));
          return this.save(tx, row, patch);
        });
      case 'match.say': {
        // passed straight to the opponent: not stored, and the phrase is not logged
        const row = await this.load(this.db, cmd.matchId);
        const me = this.member(row, playerId);
        if (row.status !== 'pending' && row.status !== 'active' && row.status !== 'finished') throw new CommandError('not_now');
        const now = this.now();
        if (now - (this.lastSaid.get(playerId) ?? -Infinity) < PHRASE_GAP_MS) throw new CommandError('too_soon');
        this.lastSaid.set(playerId, now);
        if (this.lastSaid.size > 10_000) for (const [id, at] of this.lastSaid) if (now - at >= PHRASE_GAP_MS) this.lastSaid.delete(id);
        const otherId = me === 'creator' ? row.opponent_id : row.creator_id;
        if (otherId) this.listener(otherId, { type: 'phrase', matchId: row.id, phrase: cmd.phrase });
        return ack(null);
      }
      case 'match.watch':
        return this.watch(playerId, cmd.code, ack);
      case 'match.unwatch': {
        if (this.watching.get(playerId) === cmd.matchId) this.stopWatching(playerId);
        return ack(null);
      }
      case 'match.spectators':
        return this.withMatch(playerId, cmd, false, async (row, tx, me, after) => {
          const key = me === 'creator' ? 'watch_closed_creator' : 'watch_closed_opponent';
          if (row[key] === !cmd.allow) return row;
          const saved = await this.save(tx, row, { [key]: !cmd.allow });
          // closing sends everyone watching away at once
          if (!cmd.allow) after.push(() => this.endWatching(row.id, 'closed'));
          return saved;
        });
      case 'match.move':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          const eng = this.engineFor(row);
          if (eng.turn() !== color) throw new CommandError('not_your_turn', row.id);
          const { left } = this.remaining(row);
          // the network's share of the time since the last move goes back to the player (capped)
          const comp = this.lagComp(row, color, cmd.elapsedMs);
          // a move that arrives after the flag fell loses on time (the finish is committed, the move is not)
          if (left + comp <= 0) return { row: await this.finishOnTime(tx, row), error: 'time_expired' };
          const from = cmd.from as Square;
          const to = cmd.to as Square;
          if (eng.needsPromotion(from, to) && !cmd.promotion) throw new CommandError('promotion_required', row.id);
          if (!eng.needsPromotion(from, to) && cmd.promotion) throw new CommandError('illegal_move', row.id);
          const mv = eng.move(from, to, cmd.promotion);
          if (!mv) throw new CommandError('illegal_move', row.id);
          const now = this.now();
          const patch: Partial<MatchRow> = {
            moves: [...row.moves, mv.lan],
            turn_started_at: new Date(now),
            draw_offer_by: null,
            [color === 'w' ? 'clock_w_ms' : 'clock_b_ms']: left + comp + row.tc_increment_ms,
          };
          if (comp > 0) patch[color === 'w' ? 'lag_used_w_ms' : 'lag_used_b_ms'] = (color === 'w' ? row.lag_used_w_ms : row.lag_used_b_ms) + comp;
          const over = eng.gameOver();
          if (over) Object.assign(patch, this.endPatch(over.winner, over.reason, now));
          return this.save(tx, row, patch);
        });
      case 'match.resign':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(other(color), 'resignation', this.now()) });
        });
      case 'match.offerDraw':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          if (row.draw_offer_by === other(color)) return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(null, 'agreement', this.now()) });
          if (row.draw_offer_by === color) throw new CommandError('draw_already_offered', row.id);
          return this.save(tx, row, { draw_offer_by: color });
        });
      case 'match.acceptDraw':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          if (row.draw_offer_by !== other(color)) throw new CommandError('no_draw_offer', row.id);
          return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(null, 'agreement', this.now()) });
        });
      case 'match.declineDraw':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          if (row.draw_offer_by !== other(color)) throw new CommandError('no_draw_offer', row.id);
          return this.save(tx, row, { draw_offer_by: null });
        });
      case 'match.claimDraw':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          const eng = this.engineFor(row);
          if (eng.turn() !== color) throw new CommandError('not_your_turn', row.id);
          if (!eng.availableDrawClaims().includes(cmd.claim)) throw new CommandError('claim_unavailable', row.id);
          return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(null, cmd.claim, this.now()) });
        });
      case 'match.claimAbandon':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          const at = this.claimAt(color === 'w' ? row.black_id! : row.white_id!);
          if (at === null) throw new CommandError('opponent_online', row.id);
          if (this.now() < at) throw new CommandError('claim_too_early', row.id);
          // a win only if this side could still mate (as on a flag fall); otherwise, or when asked, a draw
          const win = cmd.outcome === 'win' && canStillMate(this.engineFor(row).pieces(), color);
          return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(win ? color : null, win ? 'abandoned' : 'abandoned_draw', this.now()) });
        });
      case 'match.rematch':
        return this.withMatch(playerId, cmd, false, async (row, tx, me, after) => {
          if (row.status !== 'finished') throw new CommandError('not_finished', row.id);
          if (row.next_match_id) return row;
          const patch: Partial<MatchRow> = me === 'creator' ? { rematch_creator: true } : { rematch_opponent: true };
          const both = (me === 'creator' || row.rematch_creator) && (me === 'opponent' || row.rematch_opponent);
          if (both) {
            for (const pid of [row.creator_id, row.opponent_id!]) {
              if (await this.liveMatchOf(pid, tx)) throw new CommandError('opponent_unavailable', row.id);
              this.queue.delete(pid);
            }
            const next = await this.createRematch(tx, row);
            patch.next_match_id = next.id;
            after.push(() => {
              this.scheduleFlag(next);
              this.moveSpectators(row.id, next);
              void this.broadcast(next);
            });
          }
          return this.save(tx, row, patch);
        });
      default:
        throw new CommandError('unknown_type');
    }
  }

  // ───────────────────────── invites ─────────────────────────

  /** The room's invite code: derived from the match id with the server secret, so only its hash needs storing. */
  inviteCode(matchId: string): string {
    const mac = createHmac('sha256', this.opts.inviteSecret).update(matchId).digest();
    let out = '';
    for (let i = 0; i < INVITE_CODE_LEN; i++) out += INVITE_ALPHABET[mac[i] % INVITE_ALPHABET.length];
    return out;
  }

  /** The match's watch code: derived like the invite code but from its own domain, so one never reveals the other. */
  watchCode(matchId: string): string {
    const mac = createHmac('sha256', this.opts.inviteSecret).update(`watch:${matchId}`).digest();
    let out = '';
    for (let i = 0; i < WATCH_CODE_LEN; i++) out += INVITE_ALPHABET[mac[i] % INVITE_ALPHABET.length];
    return out;
  }

  // ───────────────────────── spectators ─────────────────────────

  private async watch(playerId: string, rawCode: string, ack: (m: MatchView | null, extra?: Partial<Ack>) => Ack): Promise<Ack> {
    const code = normalizeInviteCode(rawCode, WATCH_CODE_LEN);
    // a wrong code and a match that is over look the same from outside
    if (!code) throw new CommandError('watch_invalid');
    const found = await this.db.query<MatchRow>(`SELECT * FROM matches WHERE watch_code_hash = $1 AND status IN ('pending','active') ORDER BY created_at DESC LIMIT 1`, [sha256(code)]);
    const row = found.rows[0];
    if (!row) throw new CommandError('watch_invalid');
    if (row.creator_id === playerId || row.opponent_id === playerId) throw new CommandError('watch_own_match');
    if (row.watch_closed_creator || row.watch_closed_opponent) throw new CommandError('watch_closed');
    if (await this.liveMatchOf(playerId)) throw new CommandError('already_in_match');
    const set = this.spectators.get(row.id);
    if (!set?.has(playerId) && (set?.size ?? 0) >= this.maxSpectators) throw new CommandError('watch_full');
    this.stopWatching(playerId);
    const watchers = set ?? new Set<string>();
    watchers.add(playerId);
    this.spectators.set(row.id, watchers);
    this.watching.set(playerId, row.id);
    log('watch', { matchId: row.id });
    this.pushCount(row);
    // the first picture runs behind the game like every later one
    void this.feedSpectators(row, [playerId]);
    return ack(null, { watching: row.id, delayMs: this.spectateDelayMs });
  }

  /** The spectator's view: both seats from white's side, no ids, no codes, nothing only a player may see. */
  private async spectatorView(row: MatchRow): Promise<MatchView> {
    const v = await this.view(row, null);
    const alias = (id: string | null) => (id === row.creator_id ? 'creator' : id && id === row.opponent_id ? 'opponent' : null);
    v.creator = { ...v.creator, id: 'creator' };
    if (v.opponent) v.opponent = { ...v.opponent, id: 'opponent' };
    v.white = alias(row.white_id);
    v.black = alias(row.black_id);
    v.delayMs = this.spectateDelayMs;
    return v;
  }

  /** Sends the match as it is now to its spectators, after the spectator delay. */
  private async feedSpectators(row: MatchRow, only?: string[]): Promise<void> {
    const ids = only ?? [...(this.spectators.get(row.id) ?? [])];
    if (!ids.length) return;
    const match = await this.spectatorView(row);
    const t = setTimeout(() => {
      for (const sid of ids) if (this.watching.get(sid) === row.id) this.listener(sid, { type: 'state', match });
    }, this.spectateDelayMs);
    t.unref();
  }

  private pushCount(row: MatchRow): void {
    const count = this.spectators.get(row.id)?.size ?? 0;
    for (const pid of [row.creator_id, row.opponent_id]) if (pid) this.listener(pid, { type: 'spectators', matchId: row.id, count });
  }

  /** The spectator stops watching (left, disconnected or watching another match). */
  private stopWatching(playerId: string): void {
    const matchId = this.watching.get(playerId);
    if (!matchId) return;
    this.watching.delete(playerId);
    const set = this.spectators.get(matchId);
    set?.delete(playerId);
    if (set && !set.size) this.spectators.delete(matchId);
    void this.load(this.db, matchId).then((row) => this.pushCount(row), () => undefined);
  }

  /** Sends every spectator of a match away (a player closed it to them). */
  private endWatching(matchId: string, reason: 'closed'): void {
    const set = this.spectators.get(matchId);
    if (!set) return;
    this.spectators.delete(matchId);
    for (const sid of set) {
      this.watching.delete(sid);
      this.listener(sid, { type: 'watch_end', matchId, reason });
    }
    void this.load(this.db, matchId).then((row) => this.pushCount(row), () => undefined);
  }

  /** A rematch: whoever watched the last game watches the next one, unless a player closed it. */
  private moveSpectators(fromId: string, next: MatchRow): void {
    const set = this.spectators.get(fromId);
    if (!set) return;
    this.spectators.delete(fromId);
    if (next.watch_closed_creator || next.watch_closed_opponent) {
      for (const sid of set) {
        this.watching.delete(sid);
        this.listener(sid, { type: 'watch_end', matchId: fromId, reason: 'closed' });
      }
      return;
    }
    this.spectators.set(next.id, set);
    for (const sid of set) this.watching.set(sid, next.id);
    this.pushCount(next);
  }

  private async joinRoom(playerId: string, requestId: string, rawCode: string): Promise<Ack> {
    const fail = (error: string, match?: MatchView): Ack => ({ type: 'ack', requestId, ok: false, error, match });
    const code = normalizeInviteCode(rawCode);
    if (!code) return fail('invite_invalid');
    const found = await this.db.query<{ id: string }>('SELECT id FROM matches WHERE invite_code_hash = $1', [sha256(code)]);
    if (!found.rowCount) {
      log('rejected', { code: 'invite_invalid' });
      return fail('invite_invalid');
    }
    const matchId = found.rows[0].id;
    try {
      return await this.locks.run([`p:${playerId}`, `m:${matchId}`], () =>
        this.idempotent(playerId, requestId, matchId, async (tx, after) => {
          const row = await this.load(tx, matchId, true);
          if (row.creator_id === playerId) throw new CommandError('own_room', row.id);
          if (row.opponent_id === playerId) return { result: { type: 'ack', requestId, ok: true, match: await this.view(row, playerId) } };
          if (row.status === 'cancelled') throw new CommandError(row.reason === 'expired' ? 'invite_expired' : 'room_cancelled');
          if (row.status !== 'open' || row.opponent_id) throw new CommandError('room_full');
          if (row.invite_expires_at && row.invite_expires_at.getTime() <= this.now()) throw new CommandError('invite_expired');
          if (await this.liveMatchOf(playerId, tx)) throw new CommandError('already_in_match');
          if (this.queue.has(playerId)) throw new CommandError('already_queued');
          // atomic claim of the free seat
          const res = await tx.query<MatchRow>(
            `UPDATE matches SET opponent_id = $2, status = 'pending', ready_creator = false, ready_opponent = false, version = version + 1, updated_at = now()
             WHERE id = $1 AND status = 'open' AND opponent_id IS NULL RETURNING *`,
            [matchId, playerId],
          );
          if (!res.rowCount) throw new CommandError('room_full');
          const saved = res.rows[0];
          log('room_joined', { matchId });
          after.push(() => void this.broadcast(saved));
          return { result: { type: 'ack', requestId, ok: true, match: await this.view(saved, playerId) }, row: saved };
        }),
      );
    } catch (err) {
      if (err instanceof CommandError) {
        log('rejected', { matchId, code: err.code });
        const visible = err.code === 'own_room' ? await this.safeView(matchId, playerId) : undefined;
        return fail(err.code, visible);
      }
      log('command_failed', { matchId, code: 'internal' });
      return fail('internal');
    }
  }

  /** Open rooms whose invite ran out are closed. */
  async sweepInvites(): Promise<number> {
    const r = await this.db.query<{ id: string }>(
      `UPDATE matches SET status = 'cancelled', reason = 'expired', version = version + 1, ended_at = now(), updated_at = now()
       WHERE status = 'open' AND invite_expires_at <= $1 RETURNING id`,
      [new Date(this.now())],
    );
    for (const { id } of r.rows) {
      const row = await this.load(this.db, id);
      void this.broadcast(row);
    }
    return r.rowCount ?? 0;
  }

  // ───────────────────────── matchmaking ─────────────────────────

  private pairing = false;
  /** Pairs waiting players with the same time control, oldest first. */
  async tryPair(): Promise<void> {
    if (this.pairing) return;
    this.pairing = true;
    try {
      for (;;) {
        const pair = this.nextPair();
        if (!pair) return;
        const [a, b, tc] = pair;
        this.queue.delete(a);
        this.queue.delete(b);
        try {
          await this.locks.run([`p:${a}`, `p:${b}`], () =>
            withTx(this.db, async (tx) => {
              for (const pid of [a, b]) if (await this.liveMatchOf(pid, tx)) throw new CommandError(pid);
              const t = TIME_CONTROLS[tc];
              const id = randomUUID();
              const res = await tx.query<MatchRow>(
                `INSERT INTO matches (id, kind, status, creator_id, opponent_id, color_pref, tc_initial_ms, tc_increment_ms, start_fen, clock_w_ms, clock_b_ms, rated, watch_code_hash)
                 VALUES ($6, 'queue', 'pending', $1, $2, 'random', $3, $4, $5, $3, $3, true, $7) RETURNING *`,
                [a, b, t.initialMs, t.incrementMs, STARTING_FEN, id, sha256(this.watchCode(id))],
              );
              const row = res.rows[0];
              log('paired', { matchId: row.id });
              return row;
            }).then((row) => {
              this.scheduleReadyTimeout(row);
              void this.broadcast(row);
            }),
          );
        } catch (err) {
          // whoever is still free goes back to the front of the queue
          const busy = err instanceof CommandError ? err.code : null;
          for (const pid of [a, b]) if (pid !== busy && this.online.has(pid)) this.queue.set(pid, { tc, since: 0 });
          if (!busy) return;
        }
      }
    } finally {
      this.pairing = false;
    }
  }

  private nextPair(): [string, string, TcId] | null {
    const byTc = new Map<TcId, string[]>();
    for (const [pid, q] of [...this.queue].sort((x, y) => x[1].since - y[1].since)) {
      const list = byTc.get(q.tc) ?? [];
      list.push(pid);
      if (list.length === 2) return [list[0], list[1], q.tc];
      byTc.set(q.tc, list);
    }
    return null;
  }

  /** `fresh`: just paired (full wait); otherwise (restore) the wait counts from creation. */
  private scheduleReadyTimeout(row: MatchRow, fresh = true): void {
    if (this.closed) return;
    this.clearTimer(this.readyTimers, row.id);
    const since = fresh ? this.now() : Math.min(this.now(), row.created_at.getTime());
    const wait = Math.min(this.readyTimeoutMs, Math.max(0, since + this.readyTimeoutMs - this.now()));
    const t = setTimeout(() => {
      this.readyTimers.delete(row.id);
      void this.locks
        .run([`m:${row.id}`], () =>
          withTx(this.db, async (tx) => {
            const cur = await this.load(tx, row.id, true);
            if (cur.status !== 'pending') return null;
            log('room_closed', { matchId: row.id, code: 'not_ready' });
            return this.saveRaw(tx, cur, { status: 'cancelled', reason: 'opponent_left', ended_at: new Date(this.now()) });
          }),
        )
        .then((saved) => saved && this.broadcast(saved))
        .catch(() => undefined);
    }, wait);
    t.unref();
    this.readyTimers.set(row.id, t);
  }

  // ───────────────────────── clocks ─────────────────────────

  /** Time left for the side to move right now. */
  remaining(row: MatchRow): { side: Color; left: number } {
    const side = this.engineFor(row).turn();
    const stored = side === 'w' ? row.clock_w_ms : row.clock_b_ms;
    if (row.status !== 'active' || !row.turn_started_at) return { side, left: stored };
    return { side, left: stored - (this.now() - row.turn_started_at.getTime()) };
  }

  private scheduleFlag(row: MatchRow): void {
    this.clearTimer(this.flagTimers, row.id);
    if (row.status !== 'active' || this.closed) return;
    const { left } = this.remaining(row);
    const t = setTimeout(() => void this.flagCheck(row.id).catch(() => undefined), Math.min(2 ** 31 - 1, Math.max(0, left + this.flagGrace(row)) + 25));
    t.unref();
    this.flagTimers.set(row.id, t);
  }

  /** Ends the match on time if the side to move has run out. */
  async flagCheck(matchId: string): Promise<boolean> {
    this.flagTimers.delete(matchId);
    const saved = await this.locks.run([`m:${matchId}`], () =>
      withTx(this.db, async (tx) => {
        const row = await this.load(tx, matchId, true);
        if (row.status !== 'active') return null;
        // a move may still be on its way: the flag waits for its lag compensation too
        if (this.remaining(row).left + this.flagGrace(row) > 0) {
          this.scheduleFlag(row);
          return null;
        }
        return this.finishOnTime(tx, row);
      }),
    );
    if (saved) {
      this.clearTimer(this.flagTimers, matchId);
      await this.broadcast(saved);
    }
    return !!saved;
  }

  /** Flag fall: the opponent wins unless they cannot mate any more (then it is a draw). */
  private async finishOnTime(tx: Tx, row: MatchRow): Promise<MatchRow> {
    const eng = this.engineFor(row);
    const side = eng.turn();
    const winner = other(side);
    const mate = canStillMate(eng.pieces(), winner);
    log('match_over', { matchId: row.id, code: mate ? 'timeout' : 'timeout_insufficient' });
    const saved = await this.saveRaw(tx, row, {
      [side === 'w' ? 'clock_w_ms' : 'clock_b_ms']: 0,
      ...this.endPatch(mate ? winner : null, mate ? 'timeout' : 'timeout_insufficient', this.now()),
    });
    return saved;
  }

  // ───────────────────────── helpers ─────────────────────────

  /** Runs a command once per (player, request id): a repeat returns the stored response. */
  private async idempotent(
    playerId: string,
    requestId: string,
    matchId: string | null,
    fn: (tx: Tx, after: (() => void)[]) => Promise<{ result: Ack; row?: MatchRow }>,
  ): Promise<Ack> {
    const hooks: (() => void)[] = [];
    const out = await withTx(this.db, async (tx) => {
      const prev = await tx.query<{ response: Ack }>('SELECT response FROM match_commands WHERE player_id = $1 AND request_id = $2', [playerId, requestId]);
      if (prev.rowCount) return { result: prev.rows[0].response, replay: true };
      const { result, row } = await fn(tx, hooks);
      await tx.query('INSERT INTO match_commands (player_id, request_id, match_id, response) VALUES ($1, $2, $3, $4)', [playerId, requestId, row?.id ?? matchId, result]);
      return { result, replay: false };
    });
    if (!out.replay) for (const h of hooks) h();
    // a replay returns the response as first given; the client then re-syncs from pushes
    return out.result;
  }

  /** Common path for match commands: load, check membership & version, mutate, save, push. */
  private withMatch(
    playerId: string,
    cmd: Extract<Command, { matchId: string }>,
    checkVersion: boolean,
    fn: (row: MatchRow, tx: Tx, me: 'creator' | 'opponent', after: (() => void)[]) => Promise<MatchRow | { row: MatchRow; error: string }>,
  ): Promise<Ack> {
    return this.idempotent(playerId, cmd.requestId, cmd.matchId, async (tx, after) => {
      const row = await this.load(tx, cmd.matchId, true);
      const me = this.member(row, playerId);
      if (checkVersion && 'version' in cmd && cmd.version !== row.version) throw new CommandError('stale_version', row.id);
      const out = await fn(row, tx, me, after);
      const saved = 'error' in out ? out.row : out;
      const error = 'error' in out ? out.error : undefined;
      if (saved !== row) {
        if (saved.status === 'finished' && row.status !== 'finished') log('match_over', { matchId: saved.id, code: saved.reason ?? undefined });
        after.push(() => {
          if (saved.status === 'active') this.scheduleFlag(saved);
          else {
            this.clearTimer(this.flagTimers, saved.id);
            if (saved.status !== 'pending') this.clearTimer(this.readyTimers, saved.id);
          }
          void this.broadcast(saved);
        });
      }
      const view = await this.view(saved, playerId);
      return { result: error ? { type: 'ack', requestId: cmd.requestId, ok: false, error, match: view } : { type: 'ack', requestId: cmd.requestId, ok: true, match: view }, row: saved };
    });
  }

  private member(row: MatchRow, playerId: string): 'creator' | 'opponent' {
    if (row.creator_id === playerId) return 'creator';
    if (row.opponent_id === playerId) return 'opponent';
    throw new CommandError('not_a_member');
  }

  private activeSide(row: MatchRow, playerId: string): Color {
    if (row.status !== 'active') throw new CommandError('not_active', row.id);
    if (row.white_id === playerId) return 'w';
    if (row.black_id === playerId) return 'b';
    throw new CommandError('not_a_member');
  }

  private startPatch(row: MatchRow): Partial<MatchRow> {
    const creatorWhite = row.color_pref === 'w' ? true : row.color_pref === 'b' ? false : randomInt(2) === 0;
    const now = new Date(this.now());
    log('match_started', { matchId: row.id });
    return {
      status: 'active',
      white_id: creatorWhite ? row.creator_id : row.opponent_id,
      black_id: creatorWhite ? row.opponent_id : row.creator_id,
      clock_w_ms: row.tc_initial_ms,
      clock_b_ms: row.tc_initial_ms,
      turn_started_at: now,
      started_at: now,
    };
  }

  /** Charges the running clock up to now (a game ending without a move). */
  private clockStopPatch(row: MatchRow): Partial<MatchRow> {
    const { side, left } = this.remaining(row);
    return { [side === 'w' ? 'clock_w_ms' : 'clock_b_ms']: Math.max(0, left) };
  }

  private endPatch(winner: Color | null, reason: string, now: number): Partial<MatchRow> {
    return { status: 'finished', result: winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2', reason, ended_at: new Date(now), draw_offer_by: null };
  }

  private async createRematch(tx: Tx, row: MatchRow): Promise<MatchRow> {
    const now = new Date(this.now());
    const id = randomUUID();
    // the rematch keeps each player's choice about spectators (and gets its own watch code)
    const res = await tx.query<MatchRow>(
      `INSERT INTO matches (id, kind, status, creator_id, opponent_id, color_pref, white_id, black_id, tc_initial_ms, tc_increment_ms, start_fen,
         clock_w_ms, clock_b_ms, turn_started_at, started_at, ready_creator, ready_opponent, rematch_of, rated, watch_code_hash, watch_closed_creator, watch_closed_opponent)
       VALUES ($12, $1, 'active', $2, $3, 'random', $4, $5, $6, $7, $8, $6, $6, $9, $9, true, true, $10, $11, $13, $14, $15) RETURNING *`,
      [row.kind, row.creator_id, row.opponent_id, row.black_id, row.white_id, row.tc_initial_ms, row.tc_increment_ms, row.start_fen, now, row.id, row.rated,
        id, sha256(this.watchCode(id)), row.watch_closed_creator, row.watch_closed_opponent],
    );
    log('rematch', { matchId: res.rows[0].id });
    return res.rows[0];
  }

  private async save(tx: Tx, row: MatchRow, patch: Partial<MatchRow>): Promise<MatchRow> {
    return this.saveRaw(tx, row, patch);
  }

  /** Writes a patch guarded by the version it was computed from (optimistic concurrency) and bumps it. */
  private async saveRaw(tx: Tx, row: MatchRow, patch: Partial<MatchRow>): Promise<MatchRow> {
    // a rated match that finishes now: both ratings change in this same transaction
    if (row.rated && row.status !== 'finished' && patch.status === 'finished' && !row.rating) patch = { ...patch, rating: await this.rateMatch(tx, row, patch) };
    const keys = Object.keys(patch) as (keyof MatchRow)[];
    const sets = keys.map((k, i) => `${k} = $${i + 3}`);
    const res = await tx.query<MatchRow>(
      `UPDATE matches SET ${[...sets, 'version = version + 1', 'updated_at = now()'].join(', ')} WHERE id = $1 AND version = $2 RETURNING *`,
      [row.id, row.version, ...keys.map((k) => patch[k])],
    );
    if (!res.rowCount) throw new CommandError('stale_version', row.id);
    const saved = res.rows[0];
    if (patch.moves === undefined && saved.status !== 'active') this.engines.delete(saved.id);
    return saved;
  }

  /**
   * Elo for a finished rated match (core/balance.ts RATING): both players' rows are locked, updated
   * and the change is returned for the match row. Fewer than `abortPlies` moves = aborted, no change.
   */
  private async rateMatch(tx: Tx, row: MatchRow, patch: Partial<MatchRow>): Promise<RatingChange> {
    const moves = patch.moves ?? row.moves;
    const result = patch.result ?? row.result;
    if (moves.length < RATING.abortPlies || !row.white_id || !row.black_id || !result) {
      log('rating', { matchId: row.id, code: 'aborted' });
      return { aborted: true };
    }
    const r = await tx.query<{ id: string; mmr: number; peak_mmr: number; rated_games: number }>(
      'SELECT id, mmr, peak_mmr, rated_games FROM players WHERE id = ANY($1) ORDER BY id FOR UPDATE',
      [[row.white_id, row.black_id]],
    );
    const by = new Map(r.rows.map((x) => [x.id, x]));
    const w = by.get(row.white_id)!;
    const b = by.get(row.black_id)!;
    const sw: 0 | 0.5 | 1 = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
    const wAfter = rate(w.mmr, b.mmr, sw, w.rated_games);
    const bAfter = rate(b.mmr, w.mmr, (1 - sw) as 0 | 0.5 | 1, b.rated_games);
    for (const [p, after] of [[w, wAfter], [b, bAfter]] as const)
      await tx.query('UPDATE players SET mmr = $2, peak_mmr = GREATEST(peak_mmr, $2), rated_games = rated_games + 1 WHERE id = $1', [p.id, after]);
    log('rating', { matchId: row.id, code: 'rated' });
    return { w: { before: w.mmr, after: wAfter }, b: { before: b.mmr, after: bAfter } };
  }

  /** A player's current rating. */
  async ratingOf(playerId: string, q: Db | Tx = this.db): Promise<Rating> {
    const r = await q.query<{ mmr: number; peak_mmr: number; rated_games: number; wins: number; losses: number; draws: number }>(
      `SELECT p.mmr, p.peak_mmr, p.rated_games, s.wins, s.losses, s.draws FROM players p,
         (SELECT count(*) FILTER (WHERE (white_id = $1 AND result = '1-0') OR (black_id = $1 AND result = '0-1'))::int AS wins,
                 count(*) FILTER (WHERE (white_id = $1 AND result = '0-1') OR (black_id = $1 AND result = '1-0'))::int AS losses,
                 count(*) FILTER (WHERE result = '1/2-1/2')::int AS draws
            FROM matches WHERE rated AND status = 'finished' AND rating ? 'w' AND (white_id = $1 OR black_id = $1)) s
       WHERE p.id = $1`,
      [playerId],
    );
    const x = r.rows[0];
    return x
      ? { mmr: x.mmr, peak: x.peak_mmr, games: x.rated_games, wins: x.wins, losses: x.losses, draws: x.draws }
      : { mmr: RATING.start, peak: RATING.start, games: 0, wins: 0, losses: 0, draws: 0 };
  }

  private async load(q: Db | Tx, id: string, forUpdate = false): Promise<MatchRow> {
    const r = await q.query<MatchRow>(`SELECT * FROM matches WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`, [id]);
    if (!r.rowCount) throw new CommandError('not_found');
    return r.rows[0];
  }

  private async liveMatchOf(playerId: string, q: Db | Tx = this.db): Promise<MatchRow | null> {
    const r = await q.query<MatchRow>(
      `SELECT * FROM matches WHERE status = ANY($2) AND (creator_id = $1 OR opponent_id = $1) ORDER BY created_at DESC LIMIT 1`,
      [playerId, LIVE],
    );
    return r.rows[0] ?? null;
  }

  /** The rules engine for a match, rebuilt by replaying every move (so repetition counts survive a restart). */
  engineFor(row: MatchRow): ChessEngine {
    let eng = this.engines.get(row.id);
    if (!eng || eng.history().length !== row.moves.length || this.engineStart.get(row.id) !== row.start_fen) {
      eng = new ChessEngine(row.start_fen);
      for (const uci of row.moves) if (!eng.moveUci(uci)) throw new Error('corrupt move list');
      if (row.status === 'active') {
        this.engines.set(row.id, eng);
        this.engineStart.set(row.id, row.start_fen);
      }
    }
    return eng;
  }

  private async playerInfo(id: string): Promise<PlayerInfo> {
    const cached = this.players.get(id);
    if (cached) return cached;
    const r = await this.db.query<PlayerInfo>('SELECT id, name, civ FROM players WHERE id = $1', [id]);
    const p = r.rows[0] ?? { id, name: 'Guest', civ: 'turkish' };
    this.players.set(id, p);
    return p;
  }

  /** A player's view of the match (playerId null: the spectator's, see spectatorView). */
  async view(row: MatchRow, playerId: string | null): Promise<MatchView> {
    const eng = this.engineFor(row);
    const role = playerId === null ? 'spectator' : row.creator_id === playerId ? 'creator' : 'opponent';
    const you: Color | null = row.white_id === playerId ? 'w' : row.black_id === playerId ? 'b' : null;
    const creator = await this.playerInfo(row.creator_id);
    const opp = row.opponent_id ? await this.playerInfo(row.opponent_id) : null;
    const { side, left } = this.remaining(row);
    const clocks = { w: row.clock_w_ms, b: row.clock_b_ms, running: row.status === 'active' ? side : null };
    if (row.status === 'active') clocks[side] = Math.max(0, left);
    const v: MatchView = {
      id: row.id,
      kind: row.kind,
      status: row.status,
      version: row.version,
      tc: { id: tcId(row), initialMs: row.tc_initial_ms, incrementMs: row.tc_increment_ms },
      you,
      role,
      creator: { ...creator, name: shownName(creator.name), online: this.online.has(creator.id) },
      opponent: opp ? { ...opp, name: shownName(opp.name), online: this.online.has(opp.id) } : null,
      white: row.white_id,
      black: row.black_id,
      ready: role !== 'opponent' ? { you: row.ready_creator, opponent: row.ready_opponent } : { you: row.ready_opponent, opponent: row.ready_creator },
      startFen: row.start_fen,
      moves: eng.history().map((m) => ({ uci: m.lan, san: m.san })),
      fen: eng.fen(),
      turn: eng.turn(),
      clocks,
      serverNow: this.now(),
      drawOffer: row.draw_offer_by,
      claims: row.status === 'active' && you === eng.turn() ? eng.availableDrawClaims() : [],
      result: row.result,
      reason: row.reason,
      rematch: role !== 'opponent' ? { you: row.rematch_creator, opponent: row.rematch_opponent } : { you: row.rematch_opponent, opponent: row.rematch_creator },
      nextMatchId: row.next_match_id,
      rated: !!row.rated,
      rating: row.rating ?? null,
    };
    if (playerId === null) return v;
    if (row.rated) v.myRating = await this.ratingOf(playerId);
    if (role === 'creator' && row.kind === 'invite' && row.status === 'open') {
      v.inviteCode = this.inviteCode(row.id);
      v.inviteExpiresAt = row.invite_expires_at?.getTime();
    }
    if (row.status === 'pending' || row.status === 'active') {
      const youAllow = !(role === 'creator' ? row.watch_closed_creator : row.watch_closed_opponent);
      v.watch = { code: this.watchCode(row.id), open: !row.watch_closed_creator && !row.watch_closed_opponent, youAllow, count: this.spectators.get(row.id)?.size ?? 0 };
    }
    if (row.status === 'active' && you) {
      const at = this.claimAt(you === 'w' ? row.black_id! : row.white_id!);
      if (at !== null) v.abandon = { claimAt: at };
    }
    return v;
  }

  private async safeView(matchId: string, playerId: string): Promise<MatchView | undefined> {
    try {
      const row = await this.load(this.db, matchId);
      this.member(row, playerId);
      return await this.view(row, playerId);
    } catch {
      return undefined;
    }
  }

  /** Pushes the committed state to every member (each gets their own view). */
  async broadcast(row: MatchRow): Promise<void> {
    for (const pid of [row.creator_id, row.opponent_id]) {
      if (!pid) continue;
      try {
        this.listener(pid, { type: 'state', match: await this.view(row, pid) });
      } catch {
        /* a failed push is recovered by the client's sync */
      }
    }
    await this.feedSpectators(row).catch(() => undefined);
  }

  private clearTimer(map: Map<string, NodeJS.Timeout>, id: string): void {
    const t = map.get(id);
    if (t) clearTimeout(t);
    map.delete(id);
  }
}
