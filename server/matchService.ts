/**
 * Match service – the authority for online games.
 *
 * Every command runs under a lock (per player, then per match: in process, and as a
 * PostgreSQL advisory lock inside its transaction, so several server processes can share
 * one database), is checked for membership, side, turn, version and legality, and is saved
 * in ONE transaction together with its response (idempotency by request id). Only after
 * COMMIT is the new state pushed to both players. Clocks are server-side: the side to
 * move's time runs from `turn_started_at`, through disconnects and server restarts.
 *
 * Cluster: what one process cannot know alone lives in the database (who is connected and
 * since when gone, the pairing queue, spectators, shared rate limits). Pushes reach players
 * connected to another process over LISTEN/NOTIFY (only match ids and small notices travel:
 * never a view, an invite or a watch code). Every process sweeps for flags and stale
 * processes, so a crashed process's games still end on time.
 */
import { createHash, createHmac, randomUUID, randomInt } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ChessEngine, STARTING_FEN, type Color, type Square } from '../src/core/ChessEngine';
import { canStillMate } from '../src/core/rules';
import { LEVEL_STEP, RATING, rate, tierOpen, topTier } from '../src/core/balance';
import { withTx, type Db, type Tx } from './db';
import { log } from './log';
import { report } from './report';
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
  /** What others see beside the name: portrait ("turkish-2"), rank, MMR (after the first rated game) and the
   *  opponents' stars (shown from five givers on; `place` 1–10 on the sportsmanship board). */
  avatar?: string;
  title?: string;
  /** The profile frame, when it is one of the two finest. */
  frame?: string;
  mmr?: number;
  fair?: { score: number; votes: number; place?: number };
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
  fair: { rank: number; of: number; score: number; votes: number } | null;
}
/** Leaderboard rows as stored in the server cache: the player id stays on the server (see app.ts). */
export interface Leaderboard {
  ranked: (BoardRow & { id: string })[];
  achievement: (BoardRow & { id: string })[];
  /** Sportsmanship: the mean of the stars, with the number of givers. */
  fair: (BoardRow & { id: string; votes: number })[];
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
  /** session.sync: the player's rating, and the player as others see them. */
  rating?: Rating;
  me?: PlayerInfo;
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
  /** Cluster: how often this process says it is alive, and after how long without it the others drop it (5 s / 15 s). */
  heartbeatMs?: number;
  nodeTimeoutMs?: number;
  /** How often every process looks for flags that fell and pairings left behind (default 1 s; 0 = off). */
  sweepMs?: number;
  /** Finished games keep their moves this long (default 365 days); after it only the result stays. */
  archiveDays?: number;
}

type Listener = (playerId: string, msg: unknown) => void;

const round2 = (x: number) => Math.round(x * 100) / 100;
/** SQL: on the sportsmanship board (accounts with enough givers, see server/social.ts). */
const FAIR_LISTED = 'fair_weight IS NOT NULL AND account_at IS NOT NULL AND deleted_at IS NULL AND banned_at IS NULL';
/** A rank the save's points and the highest MMR do not reach is shown as the one they do. */
const RANKS = ['recruit', 'novice', 'tactician', 'sentinel', 'regent', 'sovereign'];
/** The two finest frames are seen by everyone (others only on the own profile), once the rating has earned them. */
export const earnedFrame = (id: string | null, peak: number): string | null => ((id === 'laurel' && tierOpen(4, 1, peak)) || (id === 'crown' && tierOpen(5, 1, peak)) ? id : null);

export function earnedTitle(id: string, points: unknown, peak: number): string {
  const want = Math.max(0, RANKS.indexOf(id));
  // without a save the level is not known, the rating always is
  if (!points || typeof points !== 'object') return RANKS[want < 2 || tierOpen(want, 1, peak) ? want : topTier(1, peak)];
  const total = Object.values(points).reduce((s: number, n) => s + (Number(n) || 0), 0);
  const level = Math.floor((1 + Math.sqrt(1 + (8 * total) / (2 * LEVEL_STEP))) / 2);
  return RANKS[tierOpen(want, level, peak) ? want : topTier(level, peak)];
}

const LIVE: MatchStatus[] = ['open', 'pending', 'active'];
const sha256 = (s: string) => createHash('sha256').update(s).digest();
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const tcId = (r: Pick<MatchRow, 'tc_initial_ms' | 'tc_increment_ms'>) => `${r.tc_initial_ms / 60000}+${r.tc_increment_ms / 1000}`;
/** Jitter allowed on top of the measured round trip when giving time back for the network. */
const LAG_SLACK_MS = 100;

/** The keys of the lock a command holds: its transaction takes the same ones as advisory locks. */
const lockScope = new AsyncLocalStorage<string[]>();
/** Advisory lock key of the pairing queue. */
const PAIR_LOCK = 'pairing';

/** Keyed async mutex inside one process; across processes the same keys are PostgreSQL advisory locks (see MatchService.tx). */
class Locks {
  private tails = new Map<string, Promise<void>>();
  async run<T>(keys: string[], fn: () => Promise<T>): Promise<T> {
    const sorted = [...new Set(keys)].sort();
    const releases: (() => void)[] = [];
    try {
      for (const k of sorted) releases.push(await this.acquire(k));
      return await lockScope.run(sorted, fn);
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
  private players = new Map<string, { p: PlayerInfo; at: number }>();
  /** Open sockets per player on THIS process (the database has every process's). */
  private local = new Map<string, number>();
  /** This process in server_nodes. */
  readonly nodeId = randomUUID();
  private readonly heartbeatMs: number;
  private readonly nodeTimeoutMs: number;
  private readonly sweepMs: number;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private flagSweepTimer: NodeJS.Timeout | null = null;
  private bus: Tx | null = null;
  /** Counters for /metrics (this process). */
  readonly stats = { commands: 0, rejected: 0, failed: 0, pushedRemote: 0, lagClaimsCapped: 0 };
  private readonly lagMaxMs: number;
  private readonly lagBudgetMs: number;
  private readonly abandonMs: number;
  private flagTimers = new Map<string, NodeJS.Timeout>();
  private readyTimers = new Map<string, NodeJS.Timeout>();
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
    this.heartbeatMs = opts.heartbeatMs ?? 5_000;
    this.nodeTimeoutMs = opts.nodeTimeoutMs ?? 15_000;
    this.sweepMs = opts.sweepMs ?? 1_000;
  }

  private readonly spectateDelayMs: number;
  private readonly maxSpectators: number;

  /** Where state pushes go (the WebSocket layer). */
  onPush(l: Listener): void {
    this.listener = l;
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** After a (re)start: join the cluster, rebuild live matches, restart their clocks, finish the ones that ran out meanwhile. */
  async restore(): Promise<{ active: number; finished: number }> {
    await this.db.query('INSERT INTO server_nodes (id, heartbeat_ms) VALUES ($1, $2)', [this.nodeId, this.now()]);
    await this.listenBus();
    const peers = await this.db.query(`SELECT 1 FROM server_nodes n WHERE id <> $1 AND ${this.alive('n', 2)}`, [this.nodeId, this.nodeTimeoutMs]);
    if (!peers.rowCount) await this.coldStart();
    const rows = (await this.db.query<MatchRow>(`SELECT * FROM matches WHERE status IN ('pending','active')`)).rows;
    let finished = 0;
    for (const row of rows) {
      // matches started before spectators existed get their watch code now
      if (!row.watch_code_hash) await this.db.query('UPDATE matches SET watch_code_hash = $2 WHERE id = $1', [row.id, sha256(this.watchCode(row.id))]);
      if (row.status === 'active') {
        this.engineFor(row);
        // players nobody has seen yet: their abandon wait starts now
        for (const pid of [row.white_id, row.black_id]) if (pid && !(await this.isOnline(pid))) await this.markAway(pid);
        if (this.remaining(row).left <= 0) {
          if (await this.flagCheck(row.id)) finished++;
        } else this.scheduleFlag(row);
      } else if (row.kind === 'queue') this.scheduleReadyTimeout(row, false);
    }
    await this.sweepInvites();
    this.sweepTimer = setInterval(() => void this.sweepInvites().catch((e) => report('sweep_failed', e)), 60_000);
    this.sweepTimer.unref();
    this.heartbeatTimer = setInterval(() => void this.heartbeat().catch((e) => report('heartbeat_failed', e)), this.heartbeatMs);
    this.heartbeatTimer.unref();
    if (this.sweepMs > 0) {
      this.flagSweepTimer = setInterval(() => void this.sweepClocks().catch((e) => report('sweep_failed', e)), this.sweepMs);
      this.flagSweepTimer.unref();
    }
    log('restore', { n: rows.length });
    return { active: rows.length - finished, finished };
  }

  /**
   * The first process up after every process was down (a crash, a full stop, a restore from backup):
   * nobody could move or reconnect meanwhile, so the running clocks pause for the outage — measured
   * from the last sign of life a stopped process left — and the abandon wait starts now.
   */
  private async coldStart(): Promise<void> {
    await withTx(this.db, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('cold_start', 0))");
      // the last sign of life: a heartbeat or a move, whichever came later (at most a heartbeat's time goes to the players)
      const last = await tx.query<{ ms: string | null }>(
        `SELECT GREATEST((SELECT max(heartbeat_ms) FROM server_nodes WHERE id <> $1),
                         (SELECT (extract(epoch FROM max(turn_started_at)) * 1000)::bigint FROM matches WHERE status = 'active'))::text AS ms
          WHERE EXISTS (SELECT 1 FROM server_nodes WHERE id <> $1)`,
        [this.nodeId],
      );
      if (!last.rowCount) last.rows.push({ ms: null });
      const down = last.rows[0].ms === null ? 0 : this.now() - Number(last.rows[0].ms);
      if (down > 0) {
        const r = await tx.query(`UPDATE matches SET turn_started_at = turn_started_at + ($1::bigint * interval '1 millisecond') WHERE status = 'active' AND turn_started_at IS NOT NULL`, [down]);
        log('clocks_paused', { n: r.rowCount ?? 0 });
      }
      // the stopped processes' sockets and spectators go with them
      await tx.query('DELETE FROM server_nodes WHERE id <> $1', [this.nodeId]);
      await tx.query('UPDATE player_away SET since_ms = $1', [this.now()]);
    });
  }

  /** Leaves the cluster: timers stop, this process's sockets and spectators go with its row
   *  (the last process keeps its row, without sockets: the next cold start pauses the clocks from then). */
  async close(): Promise<void> {
    this.closed = true;
    for (const t of [...this.flagTimers.values(), ...this.readyTimers.values(), ...this.queueDrop.values()]) clearTimeout(t);
    this.flagTimers.clear();
    this.readyTimers.clear();
    this.queueDrop.clear();
    for (const t of [this.sweepTimer, this.heartbeatTimer, this.flagSweepTimer]) if (t) clearInterval(t);
    if (this.bus) {
      const bus = this.bus;
      this.bus = null;
      await bus.query('UNLISTEN *').catch(() => undefined);
      bus.release();
    }
    const others = await this.db.query(`SELECT 1 FROM server_nodes n WHERE id <> $1 AND ${this.alive('n', 2)}`, [this.nodeId, this.nodeTimeoutMs]).catch(() => null);
    if (others && !others.rowCount) {
      // stopped, not alive: the row only says when the cluster stopped
      await this.db.query("UPDATE server_nodes SET heartbeat_ms = $2, heartbeat_at = '-infinity' WHERE id = $1", [this.nodeId, this.now()]).catch(() => undefined);
      await this.db.query('DELETE FROM player_sockets WHERE node_id = $1', [this.nodeId]).catch(() => undefined);
      await this.db.query('DELETE FROM spectators WHERE node_id = $1', [this.nodeId]).catch(() => undefined);
    } else await this.db.query('DELETE FROM server_nodes WHERE id = $1', [this.nodeId]).catch(() => undefined);
  }

  /** Test hook: stops this process as a crash would (no goodbye: its rows stay until the others time it out). */
  crash(): void {
    this.closed = true;
    this.local.clear();
    for (const t of [...this.flagTimers.values(), ...this.readyTimers.values(), ...this.queueDrop.values()]) clearTimeout(t);
    for (const t of [this.sweepTimer, this.heartbeatTimer, this.flagSweepTimer]) if (t) clearInterval(t);
    if (this.bus) {
      this.bus.release();
      this.bus = null;
    }
  }

  // ───────────────────────── cluster ─────────────────────────

  /** One transaction, holding the advisory locks of the command's lock scope (the same keys, in the same order). */
  private tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const keys = lockScope.getStore() ?? [];
    return withTx(this.db, async (tx) => {
      for (const k of keys) await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [k]);
      return fn(tx);
    });
  }

  /** SQL: the process behind a row is alive. */
  private alive(alias: string, param: number): string {
    return `${alias}.heartbeat_at > now() - ($${param}::int * interval '1 millisecond')`;
  }

  private async listenBus(): Promise<void> {
    const c = await this.db.connect();
    c.on('notification', (n) => {
      if (n.channel !== 'cc_bus' || !n.payload) return;
      try {
        void this.onBus(JSON.parse(n.payload)).catch((e) => report('bus_failed', e));
      } catch {
        /* not ours */
      }
    });
    c.on('error', () => {
      // the listening connection broke: open a new one (a missed push is recovered by the clients' sync)
      if (this.bus !== c) return;
      this.bus = null;
      c.release(true);
      if (!this.closed) setTimeout(() => void this.listenBus().catch((e) => report('bus_failed', e)), 1000).unref();
    });
    await c.query('LISTEN cc_bus');
    this.bus = c;
  }

  /** Tells the other processes; they act on what reaches them, this one has already. */
  private notify(ev: { k: 'match'; id: string } | { k: 'to'; p: string; m: unknown }): void {
    if (this.closed) return;
    void this.db.query('SELECT pg_notify($1, $2)', ['cc_bus', JSON.stringify({ n: this.nodeId, ...ev })]).catch((e) => report('bus_failed', e));
  }

  private async onBus(ev: { n: string; k: string; id?: string; p?: string; m?: unknown }): Promise<void> {
    if (ev.n === this.nodeId || this.closed) return;
    if (ev.k === 'to' && ev.p && this.local.has(ev.p)) {
      this.stats.pushedRemote++;
      this.listener(ev.p, ev.m);
    } else if (ev.k === 'match' && ev.id) {
      const row = await this.load(this.db, ev.id).catch(() => null);
      if (row) await this.deliver(row);
    }
  }

  /** A message to one player wherever they are connected. */
  send(playerId: string, msg: unknown): void {
    if (this.local.has(playerId)) this.listener(playerId, msg);
    this.notify({ k: 'to', p: playerId, m: msg });
  }

  private async heartbeat(): Promise<void> {
    if (this.closed) return;
    const r = await this.db.query('UPDATE server_nodes SET heartbeat_at = now(), heartbeat_ms = $2 WHERE id = $1', [this.nodeId, this.now()]);
    if (this.closed) return;
    if (!r.rowCount) {
      // the others took this process for dead (a long pause): come back with its sockets
      await this.db.query('INSERT INTO server_nodes (id, heartbeat_ms) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING', [this.nodeId, this.now()]);
      for (const [pid, n] of this.local)
        await this.db.query('INSERT INTO player_sockets (player_id, node_id, n) VALUES ($1, $2, $3) ON CONFLICT (player_id, node_id) DO UPDATE SET n = $3', [pid, this.nodeId, n]).catch(() => undefined);
      log('node_rejoined');
    }
    await this.dropDeadNodes();
  }

  /** Processes that stopped beating: their players count as gone from now, their spectators leave. */
  async dropDeadNodes(): Promise<number> {
    const out = await withTx(this.db, async (tx) => {
      const lock = await tx.query<{ ok: boolean }>("SELECT pg_try_advisory_xact_lock(hashtextextended('node_sweep', 0)) AS ok");
      if (!lock.rows[0].ok) return null;
      const dead = (await tx.query<{ id: string }>(`SELECT id FROM server_nodes n WHERE id <> $1 AND NOT ${this.alive('n', 2)}`, [this.nodeId, this.nodeTimeoutMs])).rows.map((r) => r.id);
      if (!dead.length) return null;
      const players = (await tx.query<{ player_id: string }>('SELECT DISTINCT player_id FROM player_sockets WHERE node_id = ANY($1::uuid[])', [dead])).rows.map((r) => r.player_id);
      const watched = (await tx.query<{ match_id: string }>('SELECT DISTINCT match_id FROM spectators WHERE node_id = ANY($1::uuid[])', [dead])).rows.map((r) => r.match_id);
      await tx.query('DELETE FROM server_nodes WHERE id = ANY($1::uuid[])', [dead]);
      return { n: dead.length, players, watched };
    });
    if (!out) return 0;
    log('node_lost', { n: out.n });
    for (const pid of out.players) {
      if (await this.isOnline(pid)) continue;
      await this.markAway(pid);
      const live = await this.liveMatchOf(pid);
      if (live) await this.pushPresence(live, pid);
    }
    for (const id of out.watched) await this.pushCount(await this.load(this.db, id)).catch(() => undefined);
    return out.n;
  }

  /** Every process, every sweepMs: flags that fell (also in games whose process crashed), queue matches nobody readied, pairings. */
  async sweepClocks(): Promise<void> {
    if (this.closed) return;
    // the side to move: white when the start position's side and the number of moves agree
    const due = await this.db.query<{ id: string }>(
      `SELECT id FROM matches WHERE status = 'active' AND turn_started_at IS NOT NULL AND
         turn_started_at + ((CASE WHEN (split_part(start_fen, ' ', 2) = 'w') = (cardinality(moves) % 2 = 0)
              THEN clock_w_ms + LEAST($2::int, GREATEST(0, $3::int - lag_used_w_ms))
              ELSE clock_b_ms + LEAST($2::int, GREATEST(0, $3::int - lag_used_b_ms)) END) * interval '1 millisecond') <= $1`,
      [new Date(this.now()), this.lagMaxMs, this.lagBudgetMs],
    );
    for (const { id } of due.rows) await this.flagCheck(id).catch((e) => report('flag_failed', e, id));
    const stale = await this.db.query<{ id: string }>(
      `SELECT id FROM matches WHERE status = 'pending' AND kind = 'queue' AND created_at <= $1`,
      [new Date(this.now() - this.readyTimeoutMs)],
    );
    for (const { id } of stale.rows) if (!this.readyTimers.has(id)) await this.readyTimeout(id).catch((e) => report('ready_failed', e, id));
    // searching players who have been gone longer than the grace (their process may have crashed)
    await this.db.query(
      `DELETE FROM match_queue q WHERE NOT EXISTS (SELECT 1 FROM player_sockets s JOIN server_nodes n ON n.id = s.node_id WHERE s.player_id = q.player_id AND ${this.alive('n', 1)})
         AND NOT EXISTS (SELECT 1 FROM player_away a WHERE a.player_id = q.player_id AND a.since_ms > $2)`,
      [this.nodeTimeoutMs, this.now() - this.queueGraceMs],
    );
    await this.tryPair();
  }

  /** Processes alive now (this one included). */
  async nodesAlive(): Promise<number> {
    const r = await this.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM server_nodes n WHERE ${this.alive('n', 1)}`, [this.nodeTimeoutMs]);
    return r.rows[0].n;
  }

  /** Numbers for /metrics: the whole cluster's, from the database. */
  async counts(): Promise<{ open: number; pending: number; active: number; queued: number; spectators: number; online: number }> {
    const r = await this.db.query<{ open: number; pending: number; active: number; queued: number; spectators: number; online: number }>(
      `SELECT (SELECT count(*)::int FROM matches WHERE status = 'open') AS open,
              (SELECT count(*)::int FROM matches WHERE status = 'pending') AS pending,
              (SELECT count(*)::int FROM matches WHERE status = 'active') AS active,
              (SELECT count(*)::int FROM match_queue) AS queued,
              (SELECT count(*)::int FROM spectators) AS spectators,
              (SELECT count(DISTINCT player_id)::int FROM player_sockets s JOIN server_nodes n ON n.id = s.node_id WHERE ${this.alive('n', 1)}) AS online`,
      [this.nodeTimeoutMs],
    );
    return r.rows[0];
  }

  /** Players (of these ids) with a socket on a live process. */
  async onlineSet(ids: (string | null)[]): Promise<Set<string>> {
    const want = ids.filter((x): x is string => !!x);
    if (!want.length) return new Set();
    const r = await this.db.query<{ player_id: string }>(
      `SELECT DISTINCT s.player_id FROM player_sockets s JOIN server_nodes n ON n.id = s.node_id WHERE s.player_id = ANY($1::uuid[]) AND ${this.alive('n', 2)}`,
      [want, this.nodeTimeoutMs],
    );
    return new Set(r.rows.map((x) => x.player_id));
  }

  private async isOnline(playerId: string): Promise<boolean> {
    if (this.local.has(playerId)) return true;
    return (await this.onlineSet([playerId])).has(playerId);
  }

  /** Notes that the player is gone (keeps an earlier time). */
  private async markAway(playerId: string): Promise<number> {
    const r = await this.db.query<{ since_ms: string }>(
      'INSERT INTO player_away (player_id, since_ms) VALUES ($1, $2) ON CONFLICT (player_id) DO UPDATE SET since_ms = player_away.since_ms RETURNING since_ms',
      [playerId, this.now()],
    );
    return Number(r.rows[0].since_ms);
  }

  private async queuedTc(playerId: string, q: Db | Tx = this.db): Promise<TcId | null> {
    const r = await q.query<{ tc: TcId }>('SELECT tc FROM match_queue WHERE player_id = $1', [playerId]);
    return r.rows[0]?.tc ?? null;
  }

  // ───────────────────────── sessions & presence ─────────────────────────

  async playerByToken(token: string): Promise<PlayerInfo | null> {
    const r = await this.db.query<PlayerInfo>(
      `WITH s AS (UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1 RETURNING player_id)
       UPDATE players p SET last_seen_at = now() FROM s WHERE p.id = s.player_id AND p.deleted_at IS NULL RETURNING p.id, p.name, p.civ`,
      [sha256(token)],
    );
    const p = r.rows[0] ?? null;
    return p;
  }

  /** The operator banned this player (scripts/admin.ts ban): no online play until unbanned. */
  async isBanned(id: string): Promise<boolean> {
    const r = await this.db.query<{ b: boolean }>('SELECT banned_at IS NOT NULL AS b FROM players WHERE id = $1', [id]);
    return r.rows[0]?.b ?? false;
  }

  async createPlayer(token: string, name: string, civ: string, avatar: string | null = null): Promise<PlayerInfo> {
    const r = await this.db.query<PlayerInfo>(
      `WITH p AS (INSERT INTO players (name, civ, avatar) VALUES ($2, $3, $4) RETURNING id, name, civ),
            s AS (INSERT INTO sessions (token_hash, player_id) SELECT $1, id FROM p)
       SELECT * FROM p`,
      [sha256(token), name, civ, avatar],
    );
    return r.rows[0];
  }

  async updatePlayer(id: string, name: string, civ: string, avatar: string | null = null, title: string | null = null): Promise<PlayerInfo> {
    // a name the operator replaced (scripts/admin.ts rename) stays: the player's own renames are ignored
    // an account's name and civilization are the ones in its save (chosen once); an avatar of another civilization falls to the emblem
    const r = await this.db.query<PlayerInfo>(
      `UPDATE players SET name = CASE WHEN name_locked OR COALESCE(cloud_save->'profile'->>'username', '') <> '' THEN name ELSE $2 END, civ = COALESCE(cloud_save->'profile'->>'civ', $3),
              avatar = CASE WHEN COALESCE(cloud_save->'profile'->>'civ', $3) = $3 THEN $4 END, title = COALESCE($5, title) WHERE id = $1 RETURNING id, name, civ`,
      [id, name, civ, avatar, title],
    );
    this.players.delete(id);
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
      this.db.query<{ id: string; name: string; civ: string; avatar: string | null; score: string | number; games?: string | number; votes?: number }>(sql, [limit]).then((r) =>
        r.rows.map((x) => ({ id: x.id, name: shownName(x.name), civ: x.civ, avatar: x.avatar ?? null, score: Number(x.score), ...(x.games != null ? { games: Number(x.games) } : {}), votes: x.votes ?? 0 })),
      );
    const [ranked, achievement, fair] = await Promise.all([
      q('SELECT id, name, civ, avatar, mmr AS score, rated_games AS games FROM players WHERE rated_games > 0 AND deleted_at IS NULL AND banned_at IS NULL ORDER BY mmr DESC, rated_games DESC, created_at ASC LIMIT $1'),
      q('SELECT id, name, civ, avatar, ach_points AS score FROM players WHERE ach_points > 0 AND deleted_at IS NULL AND banned_at IS NULL ORDER BY ach_points DESC, created_at ASC LIMIT $1'),
      q(`SELECT id, name, civ, avatar, fair_score AS score, fair_votes AS votes FROM players WHERE ${FAIR_LISTED} ORDER BY fair_weight DESC, fair_votes DESC, created_at ASC LIMIT $1`),
    ]);
    return { ranked, achievement, fair };
  }

  /** The player's own place on both boards (same order as `leaderboard`), out of how many are listed there;
   *  null on a board the player is not on yet (no rated game / no achievement points). */
  async standing(id: string): Promise<Standing> {
    const r = await this.db.query<{ mmr: number; rated_games: number; ach_points: number; fair_score: number | null; fair_votes: number; listed: boolean; frank: string; fof: string; rrank: string; rof: string; arank: string; aof: string }>(
      `SELECT me.mmr, me.rated_games, me.ach_points, me.fair_score, me.fair_votes,
         (me.fair_weight IS NOT NULL AND me.account_at IS NOT NULL) AS listed,
         (SELECT count(*) FROM players WHERE ${FAIR_LISTED} AND (fair_weight > me.fair_weight OR (fair_weight = me.fair_weight AND (fair_votes > me.fair_votes
           OR (fair_votes = me.fair_votes AND created_at < me.created_at))))) AS frank,
         (SELECT count(*) FROM players WHERE ${FAIR_LISTED}) AS fof,
         (SELECT count(*) FROM players o WHERE o.rated_games > 0 AND o.deleted_at IS NULL AND (o.mmr > me.mmr OR (o.mmr = me.mmr AND (o.rated_games > me.rated_games
           OR (o.rated_games = me.rated_games AND o.created_at < me.created_at))))) AS rrank,
         (SELECT count(*) FROM players WHERE rated_games > 0 AND deleted_at IS NULL) AS rof,
         (SELECT count(*) FROM players o WHERE o.ach_points > 0 AND o.deleted_at IS NULL AND (o.ach_points > me.ach_points OR (o.ach_points = me.ach_points AND o.created_at < me.created_at))) AS arank,
         (SELECT count(*) FROM players WHERE ach_points > 0 AND deleted_at IS NULL) AS aof
       FROM players me WHERE me.id = $1`,
      [id],
    );
    const x = r.rows[0];
    if (!x) return { ranked: null, achievement: null, fair: null };
    return {
      ranked: x.rated_games > 0 ? { rank: Number(x.rrank) + 1, of: Number(x.rof), score: x.mmr, games: x.rated_games } : null,
      achievement: x.ach_points > 0 ? { rank: Number(x.arank) + 1, of: Number(x.aof), score: x.ach_points } : null,
      fair: x.listed ? { rank: Number(x.frank) + 1, of: Number(x.fof), score: round2(x.fair_score!), votes: x.fair_votes } : null,
    };
  }

  /** A socket of this player connected; returns the welcome payload. */
  async connected(playerId: string): Promise<{ match: MatchView | null; queued: string | null; rating: Rating; me: PlayerInfo }> {
    this.local.set(playerId, (this.local.get(playerId) ?? 0) + 1);
    await this.db.query(
      'INSERT INTO player_sockets (player_id, node_id, n) VALUES ($1, $2, 1) ON CONFLICT (player_id, node_id) DO UPDATE SET n = player_sockets.n + 1',
      [playerId, this.nodeId],
    );
    await this.db.query('DELETE FROM player_away WHERE player_id = $1', [playerId]);
    const drop = this.queueDrop.get(playerId);
    if (drop) {
      clearTimeout(drop);
      this.queueDrop.delete(playerId);
    }
    const live = await this.liveMatchOf(playerId);
    if (live) await this.pushPresence(live, playerId);
    const queued = await this.queuedTc(playerId);
    if (queued) void this.tryPair();
    return { match: live ? await this.view(live, playerId) : null, queued, rating: await this.ratingOf(playerId), me: await this.publicInfo(playerId) };
  }

  /** A socket closed. Clocks keep running; a searching player leaves the queue after a short grace. */
  async disconnected(playerId: string): Promise<void> {
    if (this.closed) return; // a crashed process says nothing; the others time it out
    const n = (this.local.get(playerId) ?? 1) - 1;
    if (n > 0) this.local.set(playerId, n);
    else this.local.delete(playerId);
    await this.db.query(
      n > 0 ? 'UPDATE player_sockets SET n = $3 WHERE player_id = $1 AND node_id = $2' : 'DELETE FROM player_sockets WHERE player_id = $1 AND node_id = $2',
      n > 0 ? [playerId, this.nodeId, n] : [playerId, this.nodeId],
    );
    if (n > 0) return;
    // spectating ends with the last socket through this process
    await this.stopWatching(playerId);
    if (await this.isOnline(playerId)) return; // still connected through another process
    await this.markAway(playerId);
    await this.db.query('UPDATE players SET last_seen_at = now() WHERE id = $1', [playerId]);
    if (!this.closed && (await this.queuedTc(playerId))) {
      const t = setTimeout(() => {
        this.queueDrop.delete(playerId);
        void this.isOnline(playerId)
          .then((on) => (on ? undefined : this.db.query('DELETE FROM match_queue WHERE player_id = $1', [playerId])))
          .catch(() => undefined);
      }, this.queueGraceMs);
      t.unref();
      this.queueDrop.set(playerId, t);
    }
    const live = await this.liveMatchOf(playerId).catch(() => null);
    if (live) await this.pushPresence(live, playerId);
  }

  private async pushPresence(row: MatchRow, playerId: string): Promise<void> {
    const otherId = row.creator_id === playerId ? row.opponent_id : row.creator_id;
    if (!otherId) return;
    const online = await this.isOnline(playerId);
    const claimAt = row.status === 'active' && !online ? await this.claimAt(playerId) : null;
    this.send(otherId, { type: 'presence', matchId: row.id, online, claimAt, serverNow: this.now() });
  }

  /** From when a game against this (disconnected) player can be claimed; null while they are connected. */
  private async claimAt(playerId: string, online?: boolean): Promise<number | null> {
    if (online ?? (await this.isOnline(playerId))) return null;
    return (await this.markAway(playerId)) + this.abandonMs;
  }

  /** Lag compensation for one move: the gap between the server's and the player's own thinking time,
   *  but never more than the round trip the server measured on the player's socket (plus a little slack
   *  for jitter): the client's figure alone could claim any gap. Also at most lagMaxMs per move and
   *  lagBudgetMs per game and side. Without elapsedMs or a measured round trip: none. */
  private lagComp(row: MatchRow, color: Color, elapsedMs: number | undefined, rttMs: number | undefined): number {
    if (elapsedMs === undefined || rttMs === undefined || !row.turn_started_at) return 0;
    const gap = this.now() - row.turn_started_at.getTime() - elapsedMs;
    const comp = Math.max(0, Math.min(gap, rttMs + LAG_SLACK_MS, this.lagMaxMs, this.lagLeft(row, color)));
    // claims well past the measured line: counted (no player, match or session in it) to spot modified clients
    if (gap > rttMs + LAG_SLACK_MS + 500) this.stats.lagClaimsCapped++;
    return comp;
  }

  private lagLeft(row: MatchRow, color: Color): number {
    return Math.max(0, this.lagBudgetMs - (color === 'w' ? row.lag_used_w_ms : row.lag_used_b_ms));
  }

  /** How long after the clock shows zero the flag waits for a move still on its way. */
  private flagGrace(row: MatchRow): number {
    return Math.min(this.lagMaxMs, this.lagLeft(row, this.engineFor(row).turn()));
  }

  // ───────────────────────── command entry ─────────────────────────

  /** net.rttMs: the round trip measured on the socket the command came in on (lag compensation). */
  async handle(playerId: string, cmd: Command, net: { rttMs?: number } = {}): Promise<Ack> {
    const matchId = 'matchId' in cmd ? cmd.matchId : undefined;
    const keys = [`p:${playerId}`];
    if (matchId) keys.push(`m:${matchId}`);
    this.stats.commands++;
    try {
      if (cmd.type === 'room.join') return await this.joinRoom(playerId, cmd.requestId, cmd.code);
      if (cmd.type === 'friend.join') {
        const row = await this.load(this.db, cmd.matchId).catch(() => null);
        if (!row || row.kind !== 'invite' || !(await this.friends(playerId, row.creator_id))) throw new CommandError('invite_invalid');
        return await this.joinRoom(playerId, cmd.requestId, this.inviteCode(row.id));
      }
      const ack = await this.locks.run(keys, () => this.dispatch(playerId, cmd, net));
      if (cmd.type === 'queue.join' && ack.ok) void this.tryPair();
      return ack;
    } catch (err) {
      if (err instanceof CommandError) {
        const match = err.matchId ? await this.safeView(err.matchId, playerId) : undefined;
        if (err.code !== 'stale_version') log('rejected', { matchId: err.matchId, code: err.code });
        this.stats.rejected++;
        return { type: 'ack', requestId: cmd.requestId, ok: false, error: err.code, match };
      }
      if (matchId) this.engines.delete(matchId); // cache may be ahead of the rolled-back row
      this.stats.failed++;
      log('command_failed', { matchId, code: 'internal' });
      report('command_failed', err, matchId, cmd.type.replace('.', '_'));
      return { type: 'ack', requestId: cmd.requestId, ok: false, error: 'internal' };
    }
  }

  private async dispatch(playerId: string, cmd: Command, net: { rttMs?: number }): Promise<Ack> {
    const ack = (match: MatchView | null, extra: Partial<Ack> = {}): Ack => ({ type: 'ack', requestId: cmd.requestId, ok: true, match, ...extra });
    switch (cmd.type) {
      case 'session.sync': {
        const live = await this.liveMatchOf(playerId);
        return ack(live ? await this.view(live, playerId) : null, { queued: await this.queuedTc(playerId), rating: await this.ratingOf(playerId), me: await this.publicInfo(playerId) });
      }
      case 'match.sync': {
        const row = await this.load(this.db, cmd.matchId);
        this.member(row, playerId);
        return ack(await this.view(row, playerId));
      }
      case 'queue.join':
        return this.idempotent(playerId, cmd.requestId, null, async (tx) => {
          if (await this.liveMatchOf(playerId, tx)) throw new CommandError('already_in_match');
          // ranked games need an account (a Google or Apple identity): no fresh guests to farm a rating
          const acc = await tx.query('SELECT 1 FROM players WHERE id = $1 AND account_at IS NOT NULL', [playerId]);
          if (!acc.rowCount) throw new CommandError('account_required');
          const ins = await tx.query('INSERT INTO match_queue (player_id, tc, since_ms) VALUES ($1, $2, $3) ON CONFLICT (player_id) DO NOTHING', [playerId, cmd.tc, this.now()]);
          if (!ins.rowCount) throw new CommandError('already_queued');
          return { result: ack(null, { queued: cmd.tc }) };
        });
      case 'queue.leave':
        await this.db.query('DELETE FROM match_queue WHERE player_id = $1', [playerId]);
        return ack(null, { queued: null });
      case 'room.create':
        return this.idempotent(playerId, cmd.requestId, null, async (tx) => {
          if (await this.liveMatchOf(playerId, tx)) throw new CommandError('already_in_match');
          if (await this.queuedTc(playerId, tx)) throw new CommandError('already_queued');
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
        // no version check: readiness only touches the sender's own seat, and two players pressing at once
        // (or one on a slow line, whose view is a step behind) must both count
        return this.withMatch(playerId, cmd, false, async (row, tx, me) => {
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
        // one phrase per PHRASE_GAP_MS, whichever process the player's sockets use
        const said = await this.db.query(
          'UPDATE players SET last_phrase_ms = $2 WHERE id = $1 AND (last_phrase_ms IS NULL OR $2 - last_phrase_ms >= $3) RETURNING id',
          [playerId, this.now(), PHRASE_GAP_MS],
        );
        if (!said.rowCount) throw new CommandError('too_soon');
        const otherId = me === 'creator' ? row.opponent_id : row.creator_id;
        if (otherId && !(await this.blocked(playerId, otherId))) this.send(otherId, { type: 'phrase', matchId: row.id, phrase: cmd.phrase });
        return ack(null);
      }
      case 'match.watch':
        return this.watch(playerId, cmd.code, ack);
      case 'friend.watch': {
        // a friend's game, without its code; friendless, hidden or idle players all look the same
        const row = (await this.friends(playerId, cmd.playerId)) && !(await this.hidden(cmd.playerId)) ? await this.liveMatchOf(cmd.playerId) : null;
        if (!row || row.status !== 'active') throw new CommandError('friend_not_playing');
        return this.watchMatch(playerId, row, ack);
      }
      case 'friend.invite': {
        // a friend who is here is told of this player's open room; they join it with friend.join
        const row = await this.load(this.db, cmd.matchId);
        if (row.creator_id !== playerId) throw new CommandError('not_a_member');
        if (row.status !== 'open') throw new CommandError('not_waiting', row.id);
        if (!(await this.friends(playerId, cmd.playerId)) || (await this.hidden(cmd.playerId)) || !(await this.isOnline(cmd.playerId))) throw new CommandError('friend_offline');
        if (await this.liveMatchOf(cmd.playerId)) throw new CommandError('friend_busy');
        if (await this.busy(cmd.playerId)) throw new CommandError('friend_dnd');
        this.send(cmd.playerId, { type: 'friend_invite', matchId: row.id, tc: tcId(row), from: await this.publicInfo(playerId) });
        return ack(null);
      }
      case 'match.unwatch': {
        await this.stopWatching(playerId, cmd.matchId);
        return ack(null);
      }
      case 'match.spectators':
        return this.withMatch(playerId, cmd, false, async (row, tx, me, after) => {
          const key = me === 'creator' ? 'watch_closed_creator' : 'watch_closed_opponent';
          if (row[key] === !cmd.allow) return row;
          const saved = await this.save(tx, row, { [key]: !cmd.allow });
          // closing sends everyone watching away at once
          if (!cmd.allow) after.push(() => void this.endWatching(row.id, 'closed').catch(() => undefined));
          return saved;
        });
      case 'match.move':
        return this.withMatch(playerId, cmd, true, async (row, tx) => {
          const color = this.activeSide(row, playerId);
          const eng = this.engineFor(row);
          if (eng.turn() !== color) throw new CommandError('not_your_turn', row.id);
          const { left } = this.remaining(row);
          // the network's share of the time since the last move goes back to the player (capped)
          const comp = this.lagComp(row, color, cmd.elapsedMs, net.rttMs);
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
          const at = await this.claimAt(color === 'w' ? row.black_id! : row.white_id!);
          if (at === null) throw new CommandError('opponent_online', row.id);
          if (this.now() < at) throw new CommandError('claim_too_early', row.id);
          // a win only if this side could still mate (as on a flag fall); otherwise, or when asked, a draw
          const win = cmd.outcome === 'win' && canStillMate(this.engineFor(row).fen(), color);
          return this.save(tx, row, { ...this.clockStopPatch(row), ...this.endPatch(win ? color : null, win ? 'abandoned' : 'abandoned_draw', this.now()) });
        });
      case 'match.rematch':
        return this.withMatch(playerId, cmd, false, async (row, tx, me, after) => {
          if (row.status !== 'finished') throw new CommandError('not_finished', row.id);
          if (row.next_match_id) return row;
          if (row.opponent_id && (await this.blocked(row.creator_id, row.opponent_id, tx))) throw new CommandError('opponent_unavailable', row.id);
          const patch: Partial<MatchRow> = me === 'creator' ? { rematch_creator: true } : { rematch_opponent: true };
          const both = (me === 'creator' || row.rematch_creator) && (me === 'opponent' || row.rematch_opponent);
          if (both) {
            for (const pid of [row.creator_id, row.opponent_id!]) {
              if (await this.liveMatchOf(pid, tx)) throw new CommandError('opponent_unavailable', row.id);
              await tx.query('DELETE FROM match_queue WHERE player_id = $1', [pid]);
            }
            const next = await this.createRematch(tx, row);
            patch.next_match_id = next.id;
            after.push(() => {
              this.scheduleFlag(next);
              void this.moveSpectators(row.id, next)
                .catch(() => undefined)
                .then(() => this.broadcast(next));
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
    return this.watchMatch(playerId, row, ack);
  }

  private async watchMatch(playerId: string, row: MatchRow, ack: (m: MatchView | null, extra?: Partial<Ack>) => Ack): Promise<Ack> {
    if (row.creator_id === playerId || row.opponent_id === playerId) throw new CommandError('watch_own_match');
    if (row.watch_closed_creator || row.watch_closed_opponent) throw new CommandError('watch_closed');
    // a player who blocked you (or whom you blocked) is not watchable: it looks like a wrong code
    if ((await this.blocked(playerId, row.creator_id)) || (row.opponent_id && (await this.blocked(playerId, row.opponent_id)))) throw new CommandError('watch_invalid');
    if (await this.liveMatchOf(playerId)) throw new CommandError('already_in_match');
    const before = await this.db.query<{ match_id: string }>('SELECT match_id FROM spectators WHERE player_id = $1', [playerId]);
    const already = before.rows[0]?.match_id === row.id;
    // the limit counts every process's spectators; the seat is taken under the match's lock
    const taken = await this.locks.run([`m:${row.id}`], () =>
      this.tx(async (tx) => {
        if (!already && (await this.spectatorCount(row.id, tx)) >= this.maxSpectators) return false;
        await tx.query(
          'INSERT INTO spectators (player_id, match_id, node_id) VALUES ($1, $2, $3) ON CONFLICT (player_id) DO UPDATE SET match_id = $2, node_id = $3',
          [playerId, row.id, this.nodeId],
        );
        return true;
      }),
    );
    if (!taken) throw new CommandError('watch_full');
    const left = before.rows[0]?.match_id;
    if (left && left !== row.id) await this.pushCount(await this.load(this.db, left)).catch(() => undefined);
    log('watch', { matchId: row.id });
    await this.pushCount(row);
    // the first picture runs behind the game like every later one
    void this.feedSpectators(row, [playerId]);
    return ack(null, { watching: row.id, delayMs: this.spectateDelayMs });
  }

  /** Spectators of a match on live processes. */
  private async spectatorCount(matchId: string, q: Db | Tx = this.db): Promise<number> {
    const r = await q.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM spectators s JOIN server_nodes n ON n.id = s.node_id WHERE s.match_id = $1 AND ${this.alive('n', 2)}`,
      [matchId, this.nodeTimeoutMs],
    );
    return r.rows[0].n;
  }

  /** This process's spectators of a match (each process feeds the ones connected through it). */
  private async localSpectators(matchId: string): Promise<string[]> {
    const r = await this.db.query<{ player_id: string }>('SELECT player_id FROM spectators WHERE match_id = $1 AND node_id = $2', [matchId, this.nodeId]);
    return r.rows.map((x) => x.player_id);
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

  /** Sends the match as it is now to this process's spectators, after the spectator delay. */
  private async feedSpectators(row: MatchRow, only?: string[]): Promise<void> {
    const ids = only ?? (await this.localSpectators(row.id));
    if (!ids.length) return;
    const match = await this.spectatorView(row);
    const t = setTimeout(() => {
      // still watching this match when the picture is due
      void this.localSpectators(row.id)
        .then((now) => {
          for (const sid of ids) if (now.includes(sid)) this.listener(sid, { type: 'state', match });
        })
        .catch(() => undefined);
    }, this.spectateDelayMs);
    t.unref();
  }

  private async pushCount(row: MatchRow): Promise<void> {
    const count = await this.spectatorCount(row.id);
    for (const pid of [row.creator_id, row.opponent_id]) if (pid) this.send(pid, { type: 'spectators', matchId: row.id, count });
  }

  /** The spectator stops watching (left, disconnected or watching another match); only `matchId` when given. */
  private async stopWatching(playerId: string, matchId?: string): Promise<void> {
    const r = await this.db.query<{ match_id: string }>(
      matchId ? 'DELETE FROM spectators WHERE player_id = $1 AND match_id = $2 RETURNING match_id' : 'DELETE FROM spectators WHERE player_id = $1 AND node_id = $2 RETURNING match_id',
      [playerId, matchId ?? this.nodeId],
    );
    const left = r.rows[0]?.match_id;
    if (left) await this.pushCount(await this.load(this.db, left)).catch(() => undefined);
  }

  /** Sends every spectator of a match away (a player closed it to them). */
  private async endWatching(matchId: string, reason: 'closed'): Promise<void> {
    const r = await this.db.query<{ player_id: string }>('DELETE FROM spectators WHERE match_id = $1 RETURNING player_id', [matchId]);
    if (!r.rowCount) return;
    for (const { player_id } of r.rows) this.send(player_id, { type: 'watch_end', matchId, reason });
    await this.pushCount(await this.load(this.db, matchId)).catch(() => undefined);
  }

  /** A rematch: whoever watched the last game watches the next one, unless a player closed it. */
  private async moveSpectators(fromId: string, next: MatchRow): Promise<void> {
    if (next.watch_closed_creator || next.watch_closed_opponent) return this.endWatching(fromId, 'closed');
    const r = await this.db.query('UPDATE spectators SET match_id = $2 WHERE match_id = $1', [fromId, next.id]);
    if (r.rowCount) await this.pushCount(next);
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
          if (await this.queuedTc(playerId, tx)) throw new CommandError('already_queued');
          // blocked either way: the code just does not work (nobody learns who blocked whom)
          if (await this.blocked(playerId, row.creator_id, tx)) throw new CommandError('invite_invalid');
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
    // shared rate-limit buckets untouched for ten minutes are full again: drop them (wall clock, as the limiter)
    await this.db.query('DELETE FROM rate_buckets WHERE at_ms < $1', [Date.now() - 600_000]);
    // housekeeping: sessions nobody used for half a year, and the archive past its retention
    await this.db.query(`DELETE FROM sessions WHERE last_seen_at < now() - interval '180 days'`);
    await this.purgeArchive();
    return r.rowCount ?? 0;
  }

  /** Finished games older than the retention period lose their moves; the result and rating stay (records, Elo). */
  async purgeArchive(): Promise<number> {
    const days = this.opts.archiveDays ?? 365;
    const r = await this.db.query(
      `UPDATE matches SET moves = '{}', archive_purged = true
        WHERE status IN ('finished', 'cancelled') AND NOT archive_purged AND ended_at < $1`,
      [new Date(this.now() - days * 86_400_000)],
    );
    return r.rowCount ?? 0;
  }

  // ───────────────────────── matchmaking ─────────────────────────

  private pairing = false;
  /** Pairs connected players waiting with the same time control, oldest first. One process pairs at a time
   *  (an advisory lock); the players' own locks are taken as for any command of theirs. */
  async tryPair(): Promise<void> {
    if (this.pairing || this.closed) return;
    this.pairing = true;
    try {
      for (let round = 0; round < 100; round++) {
        const made = await this.tx(async (tx) => {
          await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [PAIR_LOCK]);
          const q = await tx.query<{ player_id: string; tc: TcId }>(
            `SELECT q.player_id, q.tc FROM match_queue q
              WHERE EXISTS (SELECT 1 FROM player_sockets s JOIN server_nodes n ON n.id = s.node_id WHERE s.player_id = q.player_id AND ${this.alive('n', 1)})
              ORDER BY q.since_ms, q.player_id`,
            [this.nodeTimeoutMs],
          );
          const ids = q.rows.map((x) => x.player_id);
          const blocks = ids.length < 2 ? { rows: [] } : await tx.query<{ a: string; b: string }>(
            'SELECT player_id AS a, blocked_id AS b FROM blocks WHERE player_id = ANY($1::uuid[]) AND blocked_id = ANY($1::uuid[])',
            [ids],
          );
          const apart = new Set(blocks.rows.flatMap((x) => [`${x.a}|${x.b}`, `${x.b}|${x.a}`]));
          const byTc = new Map<TcId, string[]>();
          let pair: [string, string, TcId] | null = null;
          for (const x of q.rows) {
            const list = byTc.get(x.tc) ?? [];
            // the oldest waiting player this one may meet (players who blocked each other never meet)
            const mate = list.find((y) => !apart.has(`${y}|${x.player_id}`));
            if (mate) {
              pair = [mate, x.player_id, x.tc];
              break;
            }
            list.push(x.player_id);
            byTc.set(x.tc, list);
          }
          if (!pair) return null;
          const [a, b, tc] = pair;
          for (const k of [`p:${a}`, `p:${b}`].sort()) await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [k]);
          // someone already playing leaves the queue; the other keeps their place
          let busy = false;
          for (const pid of [a, b])
            if (await this.liveMatchOf(pid, tx)) {
              await tx.query('DELETE FROM match_queue WHERE player_id = $1', [pid]);
              busy = true;
            }
          if (busy) return 'retry' as const;
          const del = await tx.query('DELETE FROM match_queue WHERE player_id = ANY($1::uuid[])', [[a, b]]);
          if (del.rowCount !== 2) return 'retry' as const;
          const t = TIME_CONTROLS[tc];
          const id = randomUUID();
          const res = await tx.query<MatchRow>(
            `INSERT INTO matches (id, kind, status, creator_id, opponent_id, color_pref, tc_initial_ms, tc_increment_ms, start_fen, clock_w_ms, clock_b_ms, rated, watch_code_hash)
             VALUES ($6, 'queue', 'pending', $1, $2, 'random', $3, $4, $5, $3, $3, true, $7) RETURNING *`,
            [a, b, t.initialMs, t.incrementMs, STARTING_FEN, id, sha256(this.watchCode(id))],
          );
          log('paired', { matchId: id });
          return res.rows[0];
        });
        if (made === null) return;
        if (made === 'retry') continue;
        this.scheduleReadyTimeout(made);
        await this.broadcast(made);
      }
    } finally {
      this.pairing = false;
    }
  }

  /** `fresh`: just paired (full wait); otherwise (restore) the wait counts from creation. */
  private scheduleReadyTimeout(row: MatchRow, fresh = true): void {
    if (this.closed) return;
    this.clearTimer(this.readyTimers, row.id);
    const since = fresh ? this.now() : Math.min(this.now(), row.created_at.getTime());
    const wait = Math.min(this.readyTimeoutMs, Math.max(0, since + this.readyTimeoutMs - this.now()));
    const t = setTimeout(() => {
      this.readyTimers.delete(row.id);
      void this.readyTimeout(row.id).catch(() => undefined);
    }, wait);
    t.unref();
    this.readyTimers.set(row.id, t);
  }

  /** A paired match still waiting for "ready": called off. */
  private async readyTimeout(matchId: string): Promise<void> {
    const saved = await this.locks.run([`m:${matchId}`], () =>
      this.tx(async (tx) => {
        const cur = await this.load(tx, matchId, true);
        if (cur.status !== 'pending') return null;
        log('room_closed', { matchId, code: 'not_ready' });
        return this.saveRaw(tx, cur, { status: 'cancelled', reason: 'opponent_left', ended_at: new Date(this.now()) });
      }),
    );
    if (saved) await this.broadcast(saved);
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
    const t = setTimeout(() => void this.flagCheck(row.id).catch((e) => report('flag_failed', e, row.id)), Math.min(2 ** 31 - 1, Math.max(0, left + this.flagGrace(row)) + 25));
    t.unref();
    this.flagTimers.set(row.id, t);
  }

  /** Ends the match on time if the side to move has run out. */
  async flagCheck(matchId: string): Promise<boolean> {
    this.flagTimers.delete(matchId);
    const saved = await this.locks.run([`m:${matchId}`], () =>
      this.tx(async (tx) => {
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
    const mate = canStillMate(eng.fen(), winner);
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
    const out = await this.tx(async (tx) => {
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

  private async friends(a: string, b: string): Promise<boolean> {
    const r = await this.db.query("SELECT 1 FROM friendships WHERE a_id = LEAST($1::uuid, $2::uuid) AND b_id = GREATEST($1::uuid, $2::uuid) AND status = 'accepted'", [a, b]);
    return !!r.rowCount;
  }

  /** The player hides being online from friends (or is banned). */
  private async hidden(id: string): Promise<boolean> {
    const r = await this.db.query<{ h: boolean }>('SELECT presence_hidden OR banned_at IS NOT NULL AS h FROM players WHERE id = $1', [id]);
    return r.rows[0]?.h ?? true;
  }

  /** The player set "Busy": online for friends, but not to be invited. */
  private async busy(id: string): Promise<boolean> {
    const r = await this.db.query<{ b: boolean }>('SELECT presence_busy AS b FROM players WHERE id = $1', [id]);
    return r.rows[0]?.b ?? false;
  }

  /** The games these players are in now, for their friends' lists. */
  async gamesOf(ids: string[]): Promise<Map<string, { kind: 'ranked' | 'friend'; tc: string; canWatch: boolean }>> {
    const out = new Map<string, { kind: 'ranked' | 'friend'; tc: string; canWatch: boolean }>();
    if (!ids.length) return out;
    const r = await this.db.query<MatchRow>("SELECT * FROM matches WHERE status = 'active' AND (creator_id = ANY($1::uuid[]) OR opponent_id = ANY($1::uuid[]))", [ids]);
    for (const m of r.rows)
      for (const id of [m.creator_id, m.opponent_id])
        if (id && ids.includes(id)) out.set(id, { kind: m.kind === 'queue' ? 'ranked' : 'friend', tc: tcId(m), canWatch: !m.watch_closed_creator && !m.watch_closed_opponent });
    return out;
  }

  /** Either player blocked the other. */
  private async blocked(a: string, b: string, q: Db | Tx = this.db): Promise<boolean> {
    const r = await q.query('SELECT 1 FROM blocks WHERE (player_id = $1 AND blocked_id = $2) OR (player_id = $2 AND blocked_id = $1) LIMIT 1', [a, b]);
    return !!r.rowCount;
  }

  /** The player's open, pending or active match (accounts: no sign-in, sign-out or deletion in the middle of one). */
  hasLiveMatch(playerId: string, q: Db | Tx = this.db): Promise<boolean> {
    return this.liveMatchOf(playerId, q).then((r) => !!r);
  }

  /** Takes the player out of the pairing queue and away from any match they watch. */
  async forget(playerId: string): Promise<void> {
    await this.db.query('DELETE FROM match_queue WHERE player_id = $1', [playerId]);
    const r = await this.db.query<{ match_id: string }>('DELETE FROM spectators WHERE player_id = $1 RETURNING match_id', [playerId]);
    for (const { match_id } of r.rows) await this.pushCount(await this.load(this.db, match_id)).catch(() => undefined);
    this.players.delete(playerId);
  }

  /** Every socket of the player, on every process, is closed (signed out everywhere, or the account was deleted). */
  endSessions(playerId: string): void {
    this.send(playerId, { type: 'session_end' });
  }

  /** A changed name drops out of the cache on this process (others refresh within 10 s). */
  forgetName(playerId: string): void {
    this.players.delete(playerId);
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

  private fairTop: { at: number; ids: string[] } | null = null;
  /** Somebody received a star: means and places are read anew. */
  fairChanged(): void {
    this.fairTop = null;
    this.players.clear();
  }

  /** The ten best-rated opponents, in order (they carry the laurel); read at most every 10 s. */
  private async fairPlaces(): Promise<string[]> {
    const t = this.now();
    if (!this.fairTop || t - this.fairTop.at >= 10_000 || t < this.fairTop.at) {
      const r = await this.db.query<{ id: string }>(`SELECT id FROM players WHERE ${FAIR_LISTED} ORDER BY fair_weight DESC, fair_votes DESC, created_at ASC LIMIT 10`);
      this.fairTop = { at: t, ids: r.rows.map((x) => x.id) };
    }
    return this.fairTop.ids;
  }

  /** The player as everyone sees them (the stored name filtered). */
  async publicInfo(id: string): Promise<PlayerInfo> {
    const p = await this.playerInfo(id);
    return { ...p, name: shownName(p.name) };
  }

  /** What others see of a player, cached briefly (another process may have changed it). */
  private async playerInfo(id: string): Promise<PlayerInfo> {
    const cached = this.players.get(id);
    if (cached && this.now() - cached.at < 10_000 && this.now() >= cached.at) return cached.p;
    const r = await this.db.query<{ id: string; name: string; civ: string; avatar: string | null; title: string | null; frame: string | null; mmr: number; peak_mmr: number; rated_games: number; fair_score: number | null; fair_votes: number; listed: boolean; points: unknown }>(
      `SELECT id, name, civ, avatar, COALESCE(cloud_save->'profile'->'ranks'->civ->>'titleId', title) AS title, cloud_save->'profile'->'ranks'->civ->>'frameId' AS frame, mmr, peak_mmr, rated_games, fair_score, fair_votes,
              fair_weight IS NOT NULL AS listed, cloud_save->'progress'->'points' AS points FROM players WHERE id = $1`,
      [id],
    );
    const x = r.rows[0];
    let p: PlayerInfo = { id, name: 'Guest', civ: 'turkish' };
    if (x) {
      const place = x.listed ? (await this.fairPlaces()).indexOf(id) + 1 : 0;
      p = {
        id,
        name: x.name,
        civ: x.civ,
        ...(x.avatar ? { avatar: x.avatar } : {}),
        ...(x.title ? { title: earnedTitle(x.title, x.points, x.peak_mmr) } : {}),
        ...(earnedFrame(x.frame, x.peak_mmr) ? { frame: x.frame! } : {}),
        ...(x.rated_games > 0 ? { mmr: x.mmr } : {}),
        ...(x.listed ? { fair: { score: round2(x.fair_score!), votes: x.fair_votes, ...(place ? { place } : {}) } } : {}),
      };
    }
    this.players.set(id, { p, at: this.now() });
    if (this.players.size > 20_000) this.players.clear();
    return p;
  }

  /** A player's view of the match (playerId null: the spectator's, see spectatorView). */
  async view(row: MatchRow, playerId: string | null, shared?: { online: Set<string>; count: number }): Promise<MatchView> {
    const eng = this.engineFor(row);
    const role = playerId === null ? 'spectator' : row.creator_id === playerId ? 'creator' : 'opponent';
    const you: Color | null = row.white_id === playerId ? 'w' : row.black_id === playerId ? 'b' : null;
    const creator = await this.playerInfo(row.creator_id);
    const opp = row.opponent_id ? await this.playerInfo(row.opponent_id) : null;
    // a rated game that just ended: the new MMR beside both names at once
    const now = (p: PlayerInfo): PlayerInfo => (row.rating && 'w' in row.rating ? { ...p, mmr: row.rating[row.white_id === p.id ? 'w' : 'b'].after } : p);
    const online = shared?.online ?? (await this.onlineSet([row.creator_id, row.opponent_id]));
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
      creator: { ...now(creator), name: shownName(creator.name), online: online.has(creator.id) },
      opponent: opp ? { ...now(opp), name: shownName(opp.name), online: online.has(opp.id) } : null,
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
      v.watch = { code: this.watchCode(row.id), open: !row.watch_closed_creator && !row.watch_closed_opponent, youAllow, count: shared?.count ?? (await this.spectatorCount(row.id)) };
    }
    if (row.status === 'active' && you) {
      const oppId = you === 'w' ? row.black_id! : row.white_id!;
      const at = await this.claimAt(oppId, online.has(oppId));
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

  /** Pushes the committed state to every member (each gets their own view), through every process. */
  async broadcast(row: MatchRow): Promise<void> {
    this.notify({ k: 'match', id: row.id });
    await this.deliver(row);
  }

  /** The state to the members and spectators connected through this process. */
  private async deliver(row: MatchRow): Promise<void> {
    // ratings changed: the next game shows the new ones
    if (row.status === 'finished') for (const pid of [row.creator_id, row.opponent_id]) if (pid) this.players.delete(pid);
    const members = [row.creator_id, row.opponent_id].filter((pid): pid is string => !!pid && this.local.has(pid));
    // what both views share, asked once
    const shared = members.length
      ? await Promise.all([this.onlineSet([row.creator_id, row.opponent_id]), this.spectatorCount(row.id)]).then(([online, count]) => ({ online, count }))
      : undefined;
    for (const pid of members) {
      try {
        this.listener(pid, { type: 'state', match: await this.view(row, pid, shared) });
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
