/**
 * Online client – the guest session, the WebSocket and the command protocol.
 *
 * Every command carries a unique request id. A command sent while the socket is down is
 * kept and re-sent with the SAME id after reconnecting, so the server's idempotency turns
 * a retry into "the same result" rather than a second move. The socket reconnects with
 * backoff; on every (re)connect the server sends a `welcome` with the player's live match.
 */
import { isNative, onlineBase, staticSite } from '../platform/native';
import type { PaddleSetup } from './webCheckout';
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
  /** What others see beside the name: portrait ("turkish-2"), rank, MMR (after the first rated game) and the stars
   *  opponents gave (from five givers on; `place`: 1–10 on the sportsmanship board). */
  avatar?: string;
  title?: string;
  /** The profile frame, when it is one of the two finest (laurel, crown). */
  frame?: string;
  mmr?: number;
  fair?: Fair;
}
export interface Fair {
  score: number;
  votes: number;
  place?: number;
}

export interface FriendInfo extends PlayerInfo {
  state: 'online' | 'playing' | 'offline';
  /** Here, but does not want to be invited now. */
  busy?: boolean;
  game?: { kind: 'ranked' | 'friend'; tc: string; canWatch: boolean };
  /** Minutes since they were here (absent when they hide it). */
  lastSeen?: number;
}
export interface FriendList {
  code: string | null;
  hidden: boolean;
  /** Seen online, but friends cannot invite the player. */
  busy?: boolean;
  friends: FriendInfo[];
  requests: PlayerInfo[];
  /** Own requests without an answer (absent from an older server). */
  sent?: PlayerInfo[];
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

export type SignInProvider = 'google' | 'apple';

/** The signed-in account, as the server shows it to its owner. */
export interface AccountInfo {
  /** Google or Apple: how the player signs in. */
  provider: SignInProvider;
  /** The address of the Google or Apple account (Apple's forwarding one when the player hides theirs); null when none was given. */
  email: string | null;
  since: number;
  /** Every sign-in that leads to this account (Google, Apple or both), the first one first. */
  methods: { provider: SignInProvider; email: string | null }[];
  /** The wanted name was somebody else's: the account has a similar free one, and may choose another once. */
  nameOpen?: boolean;
}

/** An account the player proved to be theirs too, before it is joined to the one signed in to. */
export interface OtherAccount {
  name: string;
  matches: number;
  points: number;
  mmr: number | null;
}

/** How a sign-in attempt stands (POST /api/auth/oauth/poll). */
export type OAuthPoll =
  | { result: 'pending' | 'account_created' | 'signed_in' | 'linked' }
  /** Connecting: this Google or Apple sign-in has an account of its own; joinAccounts(id) makes the two one. */
  | { result: 'other_account'; id: string; other: OtherAccount };

/** One finished game in the player's archive. */
export interface ArchivedGame {
  id: string;
  endedAt: number;
  kind: 'invite' | 'queue';
  rated: boolean;
  tc: string;
  you: Color;
  opponent: { id: string; name: string; civ: string; avatar?: string; deleted?: boolean };
  result: '1-0' | '0-1' | '1/2-1/2';
  reason: string | null;
  plies: number;
  rating?: { before: number; after: number };
  /** Opened games only. */
  startFen?: string;
  moves?: { uci: string; san: string }[];
}

/** An account call's answer: ok with the server's body, or the server's error code (and its extra fields). */
export type ApiResult<T = Record<string, unknown>> = { ok: true; body: T } | { ok: false; error: string };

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
  /** session.sync: this player as others see them. */
  me?: PlayerInfo;
  /** match.watch: the match now watched, and the spectator delay. */
  watching?: string;
  delayMs?: number;
}

type ServerMsg =
  | Ack
  | { type: 'welcome'; you: PlayerInfo; match: MatchView | null; queued: string | null; serverNow: number; rating?: Rating; me?: PlayerInfo }
  | { type: 'state'; match: MatchView }
  | { type: 'presence'; matchId: string; online: boolean; claimAt?: number | null; serverNow?: number }
  | { type: 'phrase'; matchId: string; phrase: string }
  | { type: 'spectators'; matchId: string; count: number }
  | { type: 'watch_end'; matchId: string; reason: string }
  | { type: 'friends' }
  | { type: 'save'; by?: string }
  | { type: 'friend_invite'; matchId: string; tc: string; from: PlayerInfo }
  | { type: 'session_end' }
  | { type: 'banned' };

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
  /** The friend list changed (a request, an answer, a friend gone). */
  | { type: 'friends' }
  /** A friend calls this player to their room. */
  | { type: 'friend_invite'; matchId: string; tc: string; from: PlayerInfo }
  /** A player closed the watched match to spectators. */
  | { type: 'watch_end'; matchId: string; reason: string }
  /** Signed in, signed up, changed, signed out or deleted: the account as it is now (null: a guest).
   *  `name`: after signing in, the account's own name (the game takes it over). */
  | { type: 'account'; account: AccountInfo | null; name?: string }
  /** Another device of this player sent new progress to the account. */
  | { type: 'save' }
  /** Every player was removed from the server at `at` (ms) and this device has not been told yet. */
  | { type: 'reset'; at: number };

/** The last reset of every player this device knows of (ms): progress from before it was dropped here. */
const RESET_KEY = 'chess-civilizations.reset.v1';
let knownReset: number | null | undefined;
function getReset(): number | null {
  if (knownReset === undefined) {
    knownReset = null;
    try {
      knownReset = Number(localStorage.getItem(RESET_KEY)) || null;
    } catch {
      /* no storage */
    }
  }
  return knownReset;
}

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
  /** The ten opponents rated best to play with, in the server's order. */
  fair: (BoardRow & { votes: number })[];
  /** Only with a session: the player's place on each board (null while they are not on that board). */
  me?: { ranked: Standing | null; achievement: Standing | null; fair: (Standing & { votes: number }) | null };
}

export class OnlineClient {
  status: NetStatus = 'idle';
  /** The game's operator closed online play for this player (the server answers "banned"). */
  banned = false;
  me: PlayerInfo | null = null;
  /** This player as others see them (null before the server told). */
  card: PlayerInfo | null = null;
  /** The rank the profile shows: sent with the session. */
  title: string | null = null;
  /** The account this device is signed in to (undefined until the server has answered once). */
  account: AccountInfo | null | undefined = undefined;
  private ws: WebSocket | null = null;
  private listeners = new Set<(e: ClientEvent) => void>();
  private inflight = new Map<string, { payload: string; resolve: (a: Ack) => void; reject: (e: Error) => void; timer: number }>();
  private retry = 0;
  private retryTimer = 0;
  private wanted = false;
  private profile: { name: string; civ: string; avatar?: string | null } = { name: 'Guest', civ: 'turkish' };
  /** Tells this page's own saves from the player's other devices'. */
  private readonly device = newRequestId().toLowerCase();

  /** @param base  origin of the online service ('' = this page's origin)
   *  @param tokenAuth  send the session as a bearer token instead of the cookie (the iOS app) */
  constructor(private base = '', private tokenAuth = false) {}

  /** False when this build has no game server at all (a static web copy or an app built without
   *  an address): the menus then leave out online play instead of showing it as unreachable. */
  get available(): boolean {
    return !(this.tokenAuth && !this.base);
  }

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
      if (!(await this.openSession())) return false;
    } catch {
      this.setStatus('unavailable');
      this.scheduleReconnect();
      return false;
    }
    this.open();
    return true;
  }

  /** Creates or refreshes this device's session with the profile's name (throws when the server cannot be reached; false: banned). */
  private async openSession(): Promise<boolean> {
    // the app without an online server address in its build: no online play
    if (this.tokenAuth && !this.base) throw new Error('no_server');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const token = this.tokenAuth ? this.token : null;
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${this.base}/api/session`, {
      method: 'POST',
      credentials: this.tokenAuth ? 'omit' : 'same-origin',
      headers,
      body: JSON.stringify({ ...this.profile, ...(this.title ? { title: this.title } : {}) }),
    });
    if (res.status === 403) {
      const err = await res.json().catch(() => null);
      if (err?.error === 'banned') {
        // no retry loop: asking again only gets the same answer (the next visit asks once more)
        this.banned = true;
        this.setStatus('unavailable');
        this.emit({ type: 'status', status: 'unavailable' });
        return false;
      }
    }
    if (!res.ok) throw new Error(String(res.status));
    this.banned = false;
    const body = await res.json();
    this.noteReset(body.resetAt);
    this.me = body.player;
    this.noSession = false;
    if (this.tokenAuth && typeof body.token === 'string') this.token = body.token;
    const acc = validAccount(body.account);
    if (JSON.stringify(acc) !== JSON.stringify(this.account)) {
      this.account = acc;
      this.emit({ type: 'account', account: acc });
    }
    return true;
  }

  /** The server told when every player was last removed: before anything else happens with this device's progress. */
  private noteReset(at: unknown): void {
    if (typeof at !== 'number' || !Number.isFinite(at) || at === getReset()) return;
    this.emit({ type: 'reset', at });
    knownReset = at;
    try {
      localStorage.setItem(RESET_KEY, String(at));
    } catch {
      /* known for this page */
    }
    this.reportedPoints = null;
  }

  /** Who this device's session belongs to, without creating one or renaming the player. */
  async checkSession(): Promise<boolean> {
    if (this.tokenAuth && !this.token) return false;
    const r = await this.call<{ player?: PlayerInfo; account?: unknown }>('GET', '/api/session');
    if (!r.ok || !r.body.player) return false;
    this.me = r.body.player;
    this.noSession = false;
    const acc = validAccount(r.body.account);
    if (JSON.stringify(acc) !== JSON.stringify(this.account)) {
      this.account = acc;
      this.emit({ type: 'account', account: acc });
    }
    return true;
  }

  /** The session alone, without the socket: a guest's for signing in before there is a profile, and the profile's
   *  name once it is made. False when the server cannot be reached. */
  async nameSession(name: string, civ: string, avatar: string | null = null): Promise<boolean> {
    this.profile = { name, civ, avatar };
    try {
      return await this.openSession();
    } catch {
      return false;
    }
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
      const withVotes = <T>(src: unknown, x: T | null): (T & { votes: number }) | null => {
        const votes = (src as { votes?: unknown } | null)?.votes;
        return x && int(votes) ? { ...x, votes } : null;
      };
      const fair = (Array.isArray(body?.fair) ? body.fair : []).flatMap((r) => withVotes(r, rows([r])[0] ?? null) ?? []);
      const me = body?.me && typeof body.me === 'object' ? { ranked: place(body.me.ranked), achievement: place(body.me.achievement), fair: withVotes(body.me.fair, place(body.me.fair)) } : undefined;
      return { ranked: rows(body?.ranked), achievement: rows(body?.achievement), fair, ...(me ? { me } : {}) };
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
        body: JSON.stringify({ achievementPoints: points, ...(getReset() ? { reset: getReset() } : {}) }),
      });
      if (res.status === 401) this.noSession = true;
      if (res.ok) this.reportedPoints = points;
    } catch {
      /* offline: sent again next time */
    }
  }

  // ───────────────────────── accounts, archive, blocks ─────────────────────────

  /** A JSON call to the server with this device's session. */
  private async call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
    if (this.tokenAuth && !this.base) return { ok: false, error: 'no_server' };
    try {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (this.tokenAuth && this.token) headers.authorization = `Bearer ${this.token}`;
      const res = await fetch(`${this.base}${path}`, {
        method,
        credentials: this.tokenAuth ? 'omit' : 'same-origin',
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      this.noteReset(data.resetAt); // the session's answers carry it, also "no session" after a reset
      if (!res.ok) {
        return { ok: false, error: typeof data.error === 'string' ? data.error : `http_${res.status}` };
      }
      return { ok: true, body: data as T };
    } catch {
      return { ok: false, error: 'offline' };
    }
  }

  /** Makes sure this device has a session on the server (a guest one if need be). */
  async ensureSession(name: string, civ: string, avatar: string | null = null): Promise<boolean> {
    if (this.me) return true;
    return this.connect(name, civ, avatar);
  }

  /** The shop: the civilization the server holds and the changes bought but not used yet (server/shop.ts). */
  shop(): Promise<ApiResult<{ civ: string; credits: number; google?: boolean }>> {
    return this.call('GET', '/api/shop');
  }

  /** Where the pack is sold, and the web page's own checkout. Only for the page beside its server: the apps sell through their stores. */
  async webShop(): Promise<{ google: boolean; paddle: PaddleSetup | null }> {
    const r = this.tokenAuth ? null : await this.call<{ google?: boolean; paddle?: PaddleSetup | null }>('GET', '/api/shop/web');
    return r?.ok ? { google: !!r.body.google, paddle: r.body.paddle ?? null } : { google: false, paddle: null };
  }

  /** Spends one bought change on another civilization. */
  changeCivilization(civ: string): Promise<ApiResult<{ civ: string; credits: number }>> {
    return this.call('POST', '/api/shop/use', { civ });
  }

  /** A failed availability check is distinct from a disabled method. */
  async providers(): Promise<ApiResult<Record<SignInProvider, boolean>>> {
    const r = await this.call<{ google?: unknown; apple?: unknown }>('GET', '/api/auth/providers');
    if (!r.ok) return r;
    const { apple, google } = r.body ?? {};
    if (typeof apple !== 'boolean' || typeof google !== 'boolean') return { ok: false, error: 'generic' };
    return { ok: true, body: { apple, google } };
  }

  /** Starts signing in with Google or Apple: the provider's page to open, and the id to poll with.
   *  `client`: 'web' = a popup that closes itself, 'app' = the system browser (it offers the way back).
   *  `link`: connects the provider to the account this device is signed in to. */
  startSignIn(provider: SignInProvider, client: 'web' | 'app', lang: 'tr' | 'en', link = false): Promise<ApiResult<{ id: string; url: string }>> {
    return this.call<{ id: string; url: string }>('POST', '/api/auth/oauth/start', { provider, client, lang, ...(link ? { link } : {}) });
  }

  /** Joins the account found by an attempt (other_account) to the one this device is signed in to. */
  async joinAccounts(id: string): Promise<ApiResult> {
    const r = await this.call<{ account?: unknown }>('POST', '/api/auth/oauth/join', { id });
    if (r.ok) this.setAccount(validAccount(r.body.account));
    return r;
  }

  private setAccount(acc: AccountInfo | null): void {
    this.account = acc;
    this.emit({ type: 'account', account: acc });
  }

  /** How the attempt stands. Done: this guest became the account (account_created), or this device moved to an
   *  existing account (signed_in: a new session, the socket reconnects as it). */
  async pollSignIn(id: string): Promise<ApiResult<OAuthPoll>> {
    const r = await this.call<{ result: string; token?: string; player?: PlayerInfo; account?: unknown; other?: OtherAccount }>('POST', '/api/auth/oauth/poll', { id });
    if (!r.ok) return r;
    const b = r.body;
    if (b.result === 'account_created') {
      this.setAccount(validAccount(b.account));
      return { ok: true, body: { result: 'account_created' } };
    }
    if (b.result === 'linked') {
      this.setAccount(validAccount(b.account));
      return { ok: true, body: { result: 'linked' } };
    }
    if (b.result === 'other_account' && b.other) return { ok: true, body: { result: 'other_account', id, other: b.other } };
    if (b.result !== 'signed_in') return { ok: true, body: { result: 'pending' } };
    if (this.tokenAuth && typeof b.token === 'string') this.token = b.token;
    this.account = validAccount(b.account);
    // another player now: their board entry gets this device's points too
    this.noSession = false;
    this.reportedPoints = null;
    if (b.player) {
      this.me = b.player;
      this.card = null;
      this.profile = { ...this.profile, name: b.player.name };
      this.emit({ type: 'account', account: this.account, name: b.player.name });
      this.reconnect();
    } else this.emit({ type: 'account', account: this.account });
    return { ok: true, body: { result: 'signed_in' } };
  }

  /** Deletes the account or the guest (the session is enough; the window asks first). */
  async deleteAccount(): Promise<ApiResult> {
    const r = await this.call('POST', '/api/account/delete', {});
    if (r.ok) this.forgetSession();
    return r;
  }

  /** The account's progress on the server (null: none stored yet). */
  async loadSave(): Promise<ApiResult<{ save: unknown; savedAt: number | null }>> {
    return this.call('GET', '/api/account/save');
  }

  /** Sends this device's progress; the server joins it with what it has and answers with the result. */
  async storeSave(save: unknown, replace = false): Promise<ApiResult<{ save: unknown; savedAt: number; nameOpen?: boolean }>> {
    return this.call('POST', '/api/account/save', { save, device: this.device, ...(replace ? { replace } : {}), ...(getReset() ? { reset: getReset() } : {}) });
  }

  /** Whether nobody's account has the name yet; null when the server did not say. Makes no session. */
  async nameFree(name: string): Promise<boolean | null> {
    const late = new Promise<null>((done) => setTimeout(() => done(null), 4000));
    const r = await Promise.race([this.call<{ free?: boolean }>('POST', '/api/name', { name }), late]);
    return r?.ok && typeof r.body.free === 'boolean' ? r.body.free : null;
  }

  /** An account whose wanted name was taken (`nameOpen`) chooses its own, once. */
  async chooseName(name: string): Promise<ApiResult> {
    const r = await this.call('POST', '/api/account/name', { name });
    if (r.ok) this.account = validAccount(r.body.account) ?? this.account;
    return r;
  }

  /** The answer to a save says whether the account's name is one it was given (see `nameOpen`). */
  noteNameOpen(open: boolean): void {
    if (this.account) this.account = { ...this.account, nameOpen: open };
  }

  /** Signs this device out (or every device); this device carries on as a new guest. */
  async logout(all = false): Promise<ApiResult> {
    const r = await this.call('POST', '/api/auth/logout', { all });
    if (r.ok) this.forgetSession();
    return r;
  }

  /** Everything the server keeps about the player, as JSON text. */
  async exportData(): Promise<string | null> {
    const r = await this.call('GET', '/api/account/export');
    return r.ok ? JSON.stringify(r.body, null, 2) : null;
  }

  archive(before?: number): Promise<ApiResult<{ matches: ArchivedGame[]; more: boolean }>> {
    return this.call('GET', `/api/matches?limit=20${before ? `&before=${before}` : ''}`);
  }

  async archived(id: string): Promise<ArchivedGame | null> {
    const r = await this.call<{ match: ArchivedGame }>('GET', `/api/matches/${encodeURIComponent(id)}`);
    return r.ok ? r.body.match : null;
  }

  blocks(): Promise<ApiResult<{ blocked: { id: string; name: string; civ: string }[] }>> {
    return this.call('GET', '/api/blocks');
  }

  block(playerId: string): Promise<ApiResult> {
    return this.call('POST', '/api/blocks', { playerId });
  }

  unblock(playerId: string): Promise<ApiResult> {
    return this.call('DELETE', `/api/blocks/${encodeURIComponent(playerId)}`);
  }

  // ───────── friends and stars (server/social.ts) ─────────
  friends(): Promise<ApiResult<FriendList>> {
    return this.call('GET', '/api/friends');
  }
  /** Sends a request to a player, or to the owner of a friend code (or accepts theirs). */
  addFriend(who: { playerId: string } | { code: string }): Promise<ApiResult<{ result: 'sent' | 'accepted' | 'already' }>> {
    return this.call('POST', '/api/friends', who);
  }
  answerFriend(playerId: string, accept: boolean): Promise<ApiResult> {
    return this.call('POST', '/api/friends/respond', { playerId, accept });
  }
  removeFriend(playerId: string): Promise<ApiResult> {
    return this.call('DELETE', `/api/friends/${encodeURIComponent(playerId)}`);
  }
  /** What friends see: hidden = offline, busy = online without invitations. */
  setPresence(hidden: boolean, busy: boolean): Promise<ApiResult> {
    return this.call('POST', '/api/friends/privacy', { hidden, busy });
  }
  /** 1–5 stars for the opponent of a finished game; sending again changes them. */
  rateOpponent(matchId: string, stars: number): Promise<ApiResult> {
    return this.call('POST', '/api/ratings', { matchId, stars });
  }

  report(req: { playerId: string; matchId: string; reason: 'cheating' | 'abuse' | 'name' | 'other'; block?: boolean }): Promise<ApiResult> {
    return this.call('POST', '/api/reports', req);
  }

  /** The session is gone (signed out, deleted, or ended from another device): carry on as a new guest. */
  private forgetSession(): void {
    if (this.tokenAuth) this.token = null;
    this.me = null;
    this.card = null;
    this.account = null;
    this.reportedPoints = null;
    this.emit({ type: 'account', account: null });
    this.reconnect();
  }

  /** Drops the socket and opens a new one with the session as it is now (only if online play was wanted). */
  private reconnect(): void {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    if (this.wanted) {
      this.setStatus('reconnecting');
      void this.connect(this.profile.name, this.profile.civ, this.profile.avatar);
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
    if (this.banned) return this.setStatus('unavailable');
    clearTimeout(this.retryTimer);
    const delay = Math.min(8000, 500 * 2 ** this.retry++) + Math.random() * 300;
    // a new session request also covers an expired cookie
    this.retryTimer = window.setTimeout(() => void this.connect(this.profile.name, this.profile.civ, this.profile.avatar), delay);
  }

  private onMessage(msg: ServerMsg): void {
    if (msg.type === 'welcome') {
      this.retry = 0;
      this.me = msg.you;
      if (msg.me) this.card = msg.me;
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
      if (msg.me) this.card = msg.me;
      f.resolve(msg);
      if (msg.match) this.emit({ type: 'state', match: msg.match, receivedAt: performance.now() });
      return;
    }
    if (msg.type === 'state') this.emit({ type: 'state', match: msg.match, receivedAt: performance.now() });
    if (msg.type === 'presence') this.emit(msg);
    if (msg.type === 'phrase' && typeof msg.matchId === 'string' && isQuickPhrase(msg.phrase)) this.emit({ type: 'phrase', matchId: msg.matchId, phrase: msg.phrase });
    if (msg.type === 'spectators' && typeof msg.matchId === 'string' && Number.isInteger(msg.count) && msg.count >= 0) this.emit({ type: 'spectators', matchId: msg.matchId, count: msg.count });
    if (msg.type === 'watch_end' && typeof msg.matchId === 'string') this.emit({ type: 'watch_end', matchId: msg.matchId, reason: String(msg.reason) });
    if (msg.type === 'friends') this.emit({ type: 'friends' });
    if (msg.type === 'save' && msg.by !== this.device) this.emit({ type: 'save' });
    if (msg.type === 'friend_invite' && typeof msg.matchId === 'string' && typeof msg.from?.name === 'string') this.emit(msg);
    // signed out everywhere (or deleted) from another device: this one is a guest again
    if (msg.type === 'session_end') this.forgetSession();
    // the operator banned this player: the server closes the socket next; no reconnecting
    if (msg.type === 'banned') this.banned = true;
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

function validAccount(v: unknown): AccountInfo | null {
  const a = v as Partial<AccountInfo> | null;
  if (!a || !Number.isFinite(a.since) || (a.provider !== 'google' && a.provider !== 'apple')) return null;
  const email = typeof a.email === 'string' ? a.email : null;
  const methods = (Array.isArray(a.methods) ? a.methods : []).flatMap((m) => (m?.provider === 'google' || m?.provider === 'apple' ? [{ provider: m.provider, email: typeof m.email === 'string' ? m.email : null }] : []));
  return { provider: a.provider, email, since: a.since!, methods: methods.length ? methods : [{ provider: a.provider, email }], ...(a.nameOpen === true ? { nameOpen: true } : {}) };
}

/** Shared instance (one connection per tab). */
// the web game talks to its own origin; the app to the server named in its build
// the apps and a static web copy reach the server by its address (bearer token); the web game beside its server uses the cookie
export const online = isNative() || staticSite() ? new OnlineClient(onlineBase(), true) : new OnlineClient();
