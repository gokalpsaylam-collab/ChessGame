/**
 * Online client – the guest session, the WebSocket and the command protocol.
 *
 * Every command carries a unique request id. A command sent while the socket is down is
 * kept and re-sent with the SAME id after reconnecting, so the server's idempotency turns
 * a retry into "the same result" rather than a second move. The socket reconnects with
 * backoff; on every (re)connect the server sends a `welcome` with the player's live match.
 */
import { isNative, onlineBase } from '../platform/native';
import { isQuickPhrase, type QuickPhrase } from './phrases';

/** In the iOS app the session travels as a bearer token (kept with the saved data), not as a cookie:
 *  the app's page (capacitor://localhost) and the server are different sites. */
const TOKEN_KEY = 'cc.online.token';

export type NetStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'unavailable';
export type Color = 'w' | 'b';

export interface PlayerInfo {
  id: string;
  name: string;
  civ: string;
  online?: boolean;
}

export interface MatchView {
  id: string;
  kind: 'invite' | 'queue';
  status: 'open' | 'pending' | 'active' | 'finished' | 'cancelled';
  version: number;
  tc: { id: string; initialMs: number; incrementMs: number };
  you: Color | null;
  /** 'spectator': watching someone else's game (read only, delayed). */
  role: 'creator' | 'opponent' | 'spectator';
  creator: PlayerInfo;
  opponent: PlayerInfo | null;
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
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  reason: string | null;
  rematch: { you: boolean; opponent: boolean };
  nextMatchId: string | null;
  /** Ranked (queue) match: the server rates it when it ends. */
  rated?: boolean;
  /** Both ratings before/after (or aborted), once a rated match has ended. */
  rating?: { w: { before: number; after: number }; b: { before: number; after: number } } | { aborted: true } | null;
  /** The viewer's rating now (rated matches). */
  myRating?: Rating;
  inviteCode?: string;
  inviteExpiresAt?: number;
  /** Players: the code spectators watch with, whether watching is open, whether you allow it, how many watch. */
  watch?: { code: string; open: boolean; youAllow: boolean; count: number };
  /** Spectators: how far the view runs behind the game. */
  delayMs?: number;
  /** Players: the opponent is disconnected; from claimAt (server ms) the game can be claimed. */
  abandon?: { claimAt: number };
}

/** Ranked rating as the server keeps it. */
export interface Rating {
  mmr: number;
  peak: number;
  games: number;
  /** Rated record (aborted games excluded); older servers may not send it. */
  wins?: number;
  losses?: number;
  draws?: number;
}

export interface Ack {
  type: 'ack';
  requestId: string;
  ok: boolean;
  error?: string;
  match?: MatchView | null;
  queued?: string | null;
  rating?: Rating;
  /** match.watch: the match now watched, and the spectator delay. */
  watching?: string;
  delayMs?: number;
}

type ServerMsg =
  | Ack
  | { type: 'welcome'; you: PlayerInfo; match: MatchView | null; queued: string | null; serverNow: number; rating?: Rating }
  | { type: 'state'; match: MatchView }
  | { type: 'presence'; matchId: string; online: boolean; claimAt?: number | null; serverNow?: number }
  | { type: 'phrase'; matchId: string; phrase: string }
  | { type: 'spectators'; matchId: string; count: number }
  | { type: 'watch_end'; matchId: string; reason: string };

export type ClientEvent =
  | { type: 'status'; status: NetStatus }
  | { type: 'welcome'; you: PlayerInfo; match: MatchView | null; queued: string | null; rating?: Rating }
  | { type: 'state'; match: MatchView; receivedAt: number }
  /** The opponent's connection changed; while they are gone, claimAt (server ms) says from when the game can be claimed. */
  | { type: 'presence'; matchId: string; online: boolean; claimAt?: number | null; serverNow?: number }
  /** The opponent picked a quick phrase (an id from QUICK_PHRASES; anything else is dropped). */
  | { type: 'phrase'; matchId: string; phrase: QuickPhrase }
  /** How many people watch the player's match now. */
  | { type: 'spectators'; matchId: string; count: number }
  /** A player closed the watched match to spectators. */
  | { type: 'watch_end'; matchId: string; reason: string };

const newRequestId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

/** One row of a main-menu board: the player's public name, civilization id and score. */
export interface BoardRow {
  name: string;
  civ: string;
  /** The avatar the player chose ("turkish-2"); absent until their game has sent one. */
  avatar?: string;
  score: number;
  /** Ranked board: rated games played. */
  games?: number;
  /** This row is the asking player (set by the server from the session). */
  you?: boolean;
}
/** The asking player's own place on one board: rank among `of` listed players. */
export interface Standing {
  rank: number;
  of: number;
  score: number;
  games?: number;
}
export interface Boards {
  ranked: BoardRow[];
  achievement: BoardRow[];
  /** Only with a session: the player's place on each board (null while they are not on that board). */
  me?: { ranked: Standing | null; achievement: Standing | null };
}

export class OnlineClient {
  status: NetStatus = 'idle';
  me: PlayerInfo | null = null;
  private ws: WebSocket | null = null;
  private listeners = new Set<(e: ClientEvent) => void>();
  private inflight = new Map<string, { payload: string; resolve: (a: Ack) => void; reject: (e: Error) => void; timer: number }>();
  private retry = 0;
  private retryTimer = 0;
  private wanted = false;
  private profile: { name: string; civ: string; avatar?: string | null } = { name: 'Guest', civ: 'turkish' };

  /** @param base  origin of the online service ('' = this page's origin)
   *  @param tokenAuth  send the session as a bearer token instead of the cookie (the iOS app) */
  constructor(private base = '', private tokenAuth = false) {}

  private get token(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  }
  private set token(v: string | null) {
    try { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY); } catch { /* not kept: a new guest next time */ }
  }

  on(l: (e: ClientEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Creates (or refreshes) the guest session cookie, then opens the socket. */
  connect(name: string, civ: string, avatar: string | null = null): Promise<boolean> {
    this.profile = { name, civ, avatar };
    this.wanted = true;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return Promise.resolve(true);
    this.pending ??= this.doConnect().finally(() => (this.pending = null));
    return this.pending;
  }

  private pending: Promise<boolean> | null = null;

  private async doConnect(): Promise<boolean> {
    this.setStatus(this.status === 'idle' || this.status === 'unavailable' ? 'connecting' : 'reconnecting');
    try {
      // the app without an online server address in its build: no online play
      if (this.tokenAuth && !this.base) throw new Error('no_server');
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      const token = this.tokenAuth ? this.token : null;
      if (token) headers.authorization = `Bearer ${token}`;
      const res = await fetch(`${this.base}/api/session`, {
        method: 'POST',
        credentials: this.tokenAuth ? 'omit' : 'same-origin',
        headers,
        body: JSON.stringify(this.profile),
      });
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      this.me = body.player;
      this.noSession = false;
      if (this.tokenAuth && typeof body.token === 'string') this.token = body.token;
    } catch {
      this.setStatus('unavailable');
      this.scheduleReconnect();
      return false;
    }
    this.open();
    return true;
  }

  /** The main menu's boards from the server (null while it cannot be reached). */
  async leaderboard(): Promise<Boards | null> {
    try {
      if (this.tokenAuth && !this.base) return null;
      // the session (cookie on the web, bearer in the app) only lets the server mark this player's own rows
      const res = await fetch(`${this.base}/api/leaderboard`, this.tokenAuth ? { credentials: 'omit', headers: this.token ? { authorization: `Bearer ${this.token}` } : {} } : { credentials: 'same-origin' });
      if (!res.ok) return null;
      const body = (await res.json()) as Boards;
      const rows = (v: unknown): BoardRow[] =>
        Array.isArray(v) ? v.filter((r): r is BoardRow => !!r && typeof r.name === 'string' && typeof r.civ === 'string' && Number.isFinite(r.score)).map((r) => ({
              name: r.name,
              civ: r.civ,
              ...(typeof r.avatar === 'string' && /^[a-z]+-[1-9]$/.test(r.avatar) ? { avatar: r.avatar } : {}),
              score: r.score,
              ...(Number.isFinite(r.games) ? { games: r.games } : {}),
              ...(r.you === true ? { you: true } : {}),
            }))
        : [];
      const int = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
      const place = (v: unknown): Standing | null => {
        const x = v as Partial<Standing> | null;
        if (!x || !int(x.rank) || !int(x.of) || x.rank < 1 || x.rank > x.of || !Number.isFinite(x.score)) return null;
        return { rank: x.rank, of: x.of, score: x.score!, ...(int(x.games) ? { games: x.games } : {}) };
      };
      const me = body?.me && typeof body.me === 'object' ? { ranked: place(body.me.ranked), achievement: place(body.me.achievement) } : undefined;
      return { ranked: rows(body?.ranked), achievement: rows(body?.achievement), ...(me ? { me } : {}) };
    } catch {
      return null;
    }
  }

  private reportedPoints: number | null = null;
  private noSession = false;
  /** Sends the profile's achievement points for the board. Only a player who already has an online
   *  session is listed: this never creates one. Unchanged totals are not sent again. */
  async reportAchievementPoints(points: number): Promise<void> {
    if (this.noSession || this.reportedPoints === points || (this.tokenAuth && (!this.base || !this.token))) return;
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.tokenAuth) headers.authorization = `Bearer ${this.token}`;
      const res = await fetch(`${this.base}/api/progress`, {
        method: 'POST',
        credentials: this.tokenAuth ? 'omit' : 'same-origin',
        headers,
        body: JSON.stringify({ achievementPoints: points }),
      });
      if (res.status === 401) this.noSession = true;
      if (res.ok) this.reportedPoints = points;
    } catch {
      /* offline: sent again next time */
    }
  }

  disconnect(): void {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    this.ws?.close();
    this.ws = null;
    this.setStatus('idle');
  }

  /** Sends a command; resolves with the server's ack (re-sent after a reconnect with the same id). */
  send(cmd: Record<string, unknown> & { type: string }, timeoutMs = 15_000): Promise<Ack> {
    const requestId = newRequestId();
    const payload = JSON.stringify({ ...cmd, requestId });
    return new Promise<Ack>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.inflight.delete(requestId);
        reject(new Error('timeout'));
      }, timeoutMs);
      this.inflight.set(requestId, { payload, resolve, reject, timer });
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(payload);
    });
  }

  private open(): void {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = this.base ? this.base.replace(/^http/, 'ws') + '/ws' : `${proto}//${location.host}/ws`;
    let ws: WebSocket;
    try {
      const token = this.tokenAuth ? this.token : null;
      // a browser WebSocket cannot carry headers: the app's token rides in the subprotocol list
      ws = token ? new WebSocket(url, ['cc.v1', `cc.auth.${token}`]) : new WebSocket(url);
    } catch {
      this.setStatus('unavailable');
      return this.scheduleReconnect();
    }
    this.ws = ws;
    ws.onmessage = (e) => this.onMessage(JSON.parse(String(e.data)) as ServerMsg);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.wanted) return;
      this.setStatus('reconnecting');
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (!this.wanted) return;
    clearTimeout(this.retryTimer);
    const delay = Math.min(8000, 500 * 2 ** this.retry++) + Math.random() * 300;
    // a new session request also covers an expired cookie
    this.retryTimer = window.setTimeout(() => void this.connect(this.profile.name, this.profile.civ, this.profile.avatar), delay);
  }

  private onMessage(msg: ServerMsg): void {
    if (msg.type === 'welcome') {
      this.retry = 0;
      this.me = msg.you;
      this.setStatus('online');
      this.emit({ type: 'welcome', you: msg.you, match: msg.match, queued: msg.queued, rating: msg.rating });
      // anything sent while offline goes out again with its original request id
      for (const f of this.inflight.values()) this.ws?.send(f.payload);
      return;
    }
    if (msg.type === 'ack') {
      const f = this.inflight.get(msg.requestId);
      if (!f) return;
      clearTimeout(f.timer);
      this.inflight.delete(msg.requestId);
      f.resolve(msg);
      if (msg.match) this.emit({ type: 'state', match: msg.match, receivedAt: performance.now() });
      return;
    }
    if (msg.type === 'state') this.emit({ type: 'state', match: msg.match, receivedAt: performance.now() });
    if (msg.type === 'presence') this.emit(msg);
    if (msg.type === 'phrase' && typeof msg.matchId === 'string' && isQuickPhrase(msg.phrase)) this.emit({ type: 'phrase', matchId: msg.matchId, phrase: msg.phrase });
    if (msg.type === 'spectators' && typeof msg.matchId === 'string' && Number.isInteger(msg.count) && msg.count >= 0) this.emit({ type: 'spectators', matchId: msg.matchId, count: msg.count });
    if (msg.type === 'watch_end' && typeof msg.matchId === 'string') this.emit({ type: 'watch_end', matchId: msg.matchId, reason: String(msg.reason) });
  }

  private setStatus(s: NetStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.emit({ type: 'status', status: s });
  }

  private emit(e: ClientEvent): void {
    this.listeners.forEach((l) => l(e));
  }
}

/** Shared instance (one connection per tab). */
// the web game talks to its own origin; the app to the server named in its build
export const online = isNative() ? new OnlineClient(onlineBase(), true) : new OnlineClient();
