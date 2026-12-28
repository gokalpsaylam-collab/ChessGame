/**
 * HTTP + WebSocket front of the online service.
 *
 *   POST /api/session   create or refresh the guest session (HttpOnly cookie `cc_session`)
 *   GET  /api/session   who am I (401 without a valid cookie)
 *   OPTIONS /api/session  CORS preflight, answered for the app origins only
 *   GET  /health        liveness + database check (+ this process's id and how many processes are alive)
 *   GET  /metrics       Prometheus text: matches, queue, connections, commands, errors (METRICS_TOKEN bearer, or loopback only)
 *   GET  /ws            WebSocket; authenticated by the session cookie, Origin-checked
 *
 * Accounts (server/accounts.ts; every call needs the session, changes need the page's own origin):
 *   GET  /api/auth/providers   {google, apple} → current sign-in availability
 *   POST /api/auth/oauth/start {provider, client: 'web'|'app', lang, link?, sheet?} → {id, url}: open the url (a popup, or the
 *                              system browser), then poll with the id
 *   POST /api/auth/oauth/poll  {id} → {result: 'pending'} | the error | {result: 'account_created', account}
 *                              (this guest became the account) | {result: 'signed_in', player, account, token?}
 *                              (this device moved to an existing account: a new session)
 *   GET  /auth/google/callback, POST /auth/apple/callback   the providers' return (no session: a small page)
 *   POST /api/auth/logout      {all?} → this device (or every device) signed out
 *   POST /api/account/delete   the account (or the guest) is deleted
 *   GET|POST /api/account/save the account's progress (POST {save, replace?} merges and returns the result)
 *   POST /api/name             {name} → {free}: whether an account has the name already (no session needed)
 *   POST /api/account/name     {name}: an account whose name was taken when it was made chooses its own, once
 *   GET  /api/account/export   everything kept about the player, as JSON
 *   GET  /api/matches          the player's finished games (?before=<endedAt>&limit=)
 *   GET  /api/matches/:id      one of them with its moves
 *   GET|POST /api/friends, DELETE /api/friends/:id, POST /api/friends/respond|privacy   friends (server/social.ts)
 *   POST /api/ratings          {matchId, stars} → the opponent's sportsmanship
 *   GET|POST /api/blocks, DELETE /api/blocks/:id   blocked players
 *   POST /api/reports          {playerId, matchId, reason, block?}
 *   /api/shop…                 the civilization change: state, redeem, use, the stores' notices (server/shop.ts)
 *
 * The iOS app (Capacitor) runs on its own origin (capacitor://localhost), a different site from the
 * server, so cookies do not work for it. For the origins listed in `appOrigins` only: CORS is allowed,
 * a new session's token is returned in the body (no cookie), and the token comes back as
 * `Authorization: Bearer …` on /api/session and as the WebSocket subprotocol `cc.auth.<token>` next
 * to `cc.v1` (browsers cannot set headers on a WebSocket). Tokens are never logged.
 *   anything else       the built client from dist/ (production)
 */
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type { Db } from './db';
import { MatchService, type Leaderboard, type ServiceOptions } from './matchService';
import { Accounts, AccountError, type OAuthOutcome } from './accounts';
import { Shop, type PaddleOptions } from './shop';
import { Social } from './social';
import { OAuth, isProvider, type OAuthOptions } from './oauth';
import { RateLimiter, SharedRateLimiter } from './rateLimit';
import { report, reportStats } from './report';
import { parseCommand, cleanName, cleanCiv, cleanAvatar, cleanTitle } from './validate';
import { log } from './log';
import { ACHIEVEMENTS } from '../src/progress/achievements';

/** The most achievement points the catalog can give: a reported total above it is refused. */
const MAX_ACH_POINTS = ACHIEVEMENTS.reduce((s, a) => s + a.tiers.reduce((t, x) => t + x.points, 0), 0);
const BOARD_TTL_MS = 10_000;

export interface AppOptions extends ServiceOptions {
  db: Db;
  /** Exact origins allowed to open the WebSocket; empty = same host as the request only. */
  allowedOrigins?: string[];
  /** Exact origins of the native app (e.g. capacitor://localhost) that use bearer tokens instead of the cookie. */
  appOrigins?: string[];
  secureCookies?: boolean;
  /** Use X-Forwarded-For for the client IP (only behind a trusted reverse proxy). */
  trustProxy?: boolean;
  staticDir?: string | null;
  /** Bearer token for /metrics; without it /metrics answers loopback requests only. */
  metricsToken?: string;
  /** Sign in with Google / Apple (server/oauth.ts); without it there are no accounts. */
  oauth?: OAuthOptions;
  /** Google Play's licence key and Paddle's checkout (server/shop.ts: storesFromEnv); without them only the App Store sells. */
  googleKey?: string;
  paddle?: PaddleOptions;
  /** Tests only: the root certificate App Store purchases must be signed under (Apple's by default). */
  appleRoot?: string;
  /** Where a new player report is announced (see Accounts). */
  reportWebhookUrl?: string;
  /** Tests only: use this round-trip time instead of the one measured on the socket. */
  fixedRttMs?: number;
}

const COOKIE = 'cc_session';
/** Pings every 5 s for the round-trip time; a socket silent for 25 s is dropped. */
const PING_MS = 5_000;
const LIVENESS_MS = 25_000;

/** Round-trip time of one socket: the median of the last few pings (one slow or lost ping does not count). */
export class RttMeter {
  private seq = 0;
  private sent = new Map<number, number>();
  private samples: number[] = [];
  constructor(private readonly clock: () => number = () => performance.now()) {}
  /** Payload for the next ping. */
  ping(): Buffer {
    const id = ++this.seq;
    this.sent.set(id, this.clock());
    // pings that never came back are forgotten
    for (const k of this.sent.keys()) if (k < id - 8) this.sent.delete(k);
    const b = Buffer.alloc(4);
    b.writeUInt32BE(id);
    return b;
  }
  pong(data: Buffer): void {
    if (data.length !== 4) return;
    const id = data.readUInt32BE(0);
    const at = this.sent.get(id);
    if (at === undefined) return; // unknown or repeated: a pong cannot claim a ping it was not sent
    this.sent.delete(id);
    this.samples.push(this.clock() - at);
    if (this.samples.length > 5) this.samples.shift();
  }
  /** Median round trip in ms; undefined before the first pong. */
  estimate(): number | undefined {
    if (!this.samples.length) return undefined;
    const s = [...this.samples].sort((a, b) => a - b);
    return Math.round(s[Math.floor(s.length / 2)]);
  }
}
const sha = (s: string) => createHash('sha256').update(s).digest();
const PROTOCOL = 'cc.v1';
const AUTH_PROTOCOL = 'cc.auth.';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

function readCookie(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 2048): Promise<unknown> {
  const raw = await readRaw(req, limit);
  return raw ? JSON.parse(raw) : {};
}

async function readRaw(req: IncomingMessage, limit: number): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error('too_large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const PAGE_TEXT = {
  en: { ok: 'You are signed in.', back: 'Go back to the game.', closeWeb: 'You can close this window.', open: 'Open Chess Civilizations', failed: 'Sign-in did not work.', again: 'Go back to the game and try again.' },
  tr: { ok: 'Giriş yapıldı.', back: 'Oyuna geri dönebilirsin.', closeWeb: 'Bu pencereyi kapatabilirsin.', open: 'Chess Civilizations\'ı aç', failed: 'Giriş tamamlanamadı.', again: 'Oyuna dönüp yeniden dene.' },
};

/** The page the provider returns to: a line for the player; a popup closes itself, the app's browser offers the
 *  way back (the app learns the result by polling). */
function callbackPage(res: ServerResponse, o: OAuthOutcome | null): void {
  // the app's own sheet (iOS) closes itself on this address; the app then asks how it went
  if (o?.sheet) {
    res.writeHead(303, { location: 'chesscivilizations://signin', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
    return void res.end();
  }
  const t = PAGE_TEXT[o?.lang === 'tr' ? 'tr' : 'en'];
  const ok = !!o && !o.error;
  const web = o?.client === 'web';
  const body = `<!doctype html><html lang="${o?.lang === 'tr' ? 'tr' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Chess Civilizations</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#120d09;color:#f3e6c8;font:18px/1.45 Georgia,serif;text-align:center}
main{padding:28px;max-width:420px}h1{font-size:24px;color:#e6c98a;margin:0 0 10px}a{display:inline-block;margin-top:18px;padding:14px 22px;border-radius:26px;background:#c79a4a;color:#1b1206;text-decoration:none;font-weight:700}</style></head>
<body><main><h1>${ok ? t.ok : t.failed}</h1><p>${ok ? (web ? t.closeWeb : t.back) : t.again}</p>${web ? '' : `<a href="chesscivilizations://signin">${t.open}</a>`}</main>
${web ? '<script>setTimeout(function(){window.close()},900)</script>' : ''}</body></html>`;
  res.writeHead(ok ? 200 : 400, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
  });
  res.end(body);
}

export interface App {
  server: Server;
  service: MatchService;
  accounts: Accounts;
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
  crash(): Promise<void>;
}

export function createApp(opts: AppOptions): App {
  const service = new MatchService(opts.db, opts);
  const accounts = new Accounts({
    db: opts.db,
    service,
    secret: opts.inviteSecret,
    now: opts.now,
    oauth: opts.oauth ? new OAuth({ now: opts.now, ...opts.oauth }) : undefined,
    reportWebhookUrl: opts.reportWebhookUrl,
    social: () => social,
  });
  const social = new Social({ db: opts.db, service, now: opts.now });
  // once at the start and every hour: data past the time the privacy policy gives it
  let retentionTimer: NodeJS.Timeout | undefined;
  const keep = () => accounts.retention().then(() => accounts.revokeAtApple()).catch((e) => report('sweep_failed', e));
  const shop = new Shop({ db: opts.db, service, appleRoot: opts.appleRoot, googleKey: opts.googleKey, paddle: opts.paddle });
  // shared by every process (a load balancer may send each attempt elsewhere)
  const sessionLimit = new SharedRateLimiter(opts.db, opts.inviteSecret, 'session', 10, 10 / 60); // per IP: 10 sessions, refills 10/min
  let board: { at: number; data: Awaited<ReturnType<MatchService['leaderboard']>> } | null = null;
  const nameLimit = new RateLimiter(30, 0.5); // per IP: "is this name free?"
  const cmdLimit = new RateLimiter(20, 10); // per player: burst 20, 10 commands/s
  const joinLimit = new SharedRateLimiter(opts.db, opts.inviteSecret, 'join', 8, 8 / 60); // per player: invite / watch code attempts
  const disconnects = new Set<Promise<void>>();
  const http = { requests: 0, errors: 0 };
  const started = Date.now();
  const sockets = new Map<string, Set<WebSocket>>();

  const clientIp = (req: IncomingMessage) =>
    (opts.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?';
  const cookieHeader = (token: string) =>
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 180}${opts.secureCookies ? '; Secure' : ''}`;
  const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${opts.secureCookies ? '; Secure' : ''}`;

  service.onPush((playerId, msg) => {
    const data = JSON.stringify(msg);
    // signed out everywhere / deleted / banned by the operator: the sockets hear why, then close
    const type = (msg as { type?: string }).type;
    for (const ws of sockets.get(playerId) ?? []) {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
      if (type === 'session_end') ws.close(4001, 'session_end');
      // the session goes on as another player (two accounts were joined): the device connects again and finds out
      else if (type === 'session_moved') ws.close(4002, 'session_moved');
      else if (type === 'banned') ws.close(4003, 'banned');
    }
  });

  /** The request comes from the native app (its origin is listed in appOrigins). */
  const fromApp = (req: IncomingMessage): boolean => !!req.headers.origin && !!opts.appOrigins?.includes(req.headers.origin);
  const bearer = (req: IncomingMessage): string | null => {
    const m = /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(String(req.headers.authorization ?? ''));
    return m ? m[1] : null;
  };
  const protocolToken = (req: IncomingMessage): string | null => {
    for (const p of String(req.headers['sec-websocket-protocol'] ?? '').split(',')) {
      const v = p.trim();
      if (v.startsWith(AUTH_PROTOCOL) && /^[A-Za-z0-9_-]{16,128}$/.test(v.slice(AUTH_PROTOCOL.length))) return v.slice(AUTH_PROTOCOL.length);
    }
    return null;
  };
  /** CORS for the app's origin (no credentials: the app sends a bearer token, not a cookie). */
  const corsHeaders = (req: IncomingMessage): Record<string, string> =>
    fromApp(req) ? { 'access-control-allow-origin': req.headers.origin!, vary: 'Origin' } : {};

  const sameOrigin = (req: IncomingMessage): boolean => {
    const origin = req.headers.origin;
    if (!origin) return false;
    if (opts.appOrigins?.includes(origin)) return true;
    if (opts.allowedOrigins?.length) return opts.allowedOrigins.includes(origin);
    try {
      return new URL(origin).host === req.headers.host;
    } catch {
      return false;
    }
  };

  async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://local');
    if (url.pathname === '/health') {
      try {
        await opts.db.query('SELECT 1');
        return json(res, 200, { ok: true, node: service.nodeId.slice(0, 8), nodes: await service.nodesAlive() });
      } catch {
        return json(res, 503, { ok: false });
      }
    }
    if (url.pathname === '/metrics') {
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') && !req.headers['x-forwarded-for'];
      const allowed = opts.metricsToken ? req.headers.authorization === `Bearer ${opts.metricsToken}` : loopback;
      if (!allowed) return json(res, 404, { error: 'not_found' });
      const c = await service.counts();
      const lines = [
        ['cc_up_seconds', 'gauge', 'Seconds since this process started', Math.round((Date.now() - started) / 1000)],
        ['cc_nodes_alive', 'gauge', 'Server processes alive (cluster)', await service.nodesAlive()],
        ['cc_matches_open', 'gauge', 'Open invite rooms (cluster)', c.open],
        ['cc_matches_pending', 'gauge', 'Matches waiting for ready (cluster)', c.pending],
        ['cc_matches_active', 'gauge', 'Matches being played (cluster)', c.active],
        ['cc_queue_players', 'gauge', 'Players in the ranked queue (cluster)', c.queued],
        ['cc_spectators', 'gauge', 'Spectators (cluster)', c.spectators],
        ['cc_players_online', 'gauge', 'Players connected (cluster)', c.online],
        ['cc_sockets', 'gauge', 'WebSockets on this process', [...sockets.values()].reduce((n, x) => n + x.size, 0)],
        ['cc_commands_total', 'counter', 'Commands handled by this process', service.stats.commands],
        ['cc_commands_rejected_total', 'counter', 'Commands refused (rule or access)', service.stats.rejected],
        ['cc_commands_failed_total', 'counter', 'Commands that failed (internal error)', service.stats.failed],
        ['cc_bus_pushes_total', 'counter', 'Pushes delivered here for another process', service.stats.pushedRemote],
        ['cc_lag_claims_capped_total', 'counter', 'Moves whose claimed network delay far exceeded the measured round trip', service.stats.lagClaimsCapped],
        ['cc_http_requests_total', 'counter', 'HTTP requests', http.requests],
        ['cc_http_errors_total', 'counter', 'HTTP 500 answers', http.errors],
        ['cc_errors_reported_total', 'counter', 'Errors reported', reportStats.reported],
        ['cc_errors_report_dropped_total', 'counter', 'Error reports dropped by the rate limit', reportStats.dropped],
      ] as const;
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4', 'cache-control': 'no-store' });
      return void res.end(lines.map(([n, t, h, v]) => `# HELP ${n} ${h}\n# TYPE ${n} ${t}\n${n} ${v}\n`).join(''));
    }
    if (url.pathname === '/api/session') {
      const app = fromApp(req);
      const cors = corsHeaders(req);
      if (req.method === 'OPTIONS') {
        if (!app) return json(res, 403, { error: 'bad_origin' });
        res.writeHead(204, {
          ...cors,
          'access-control-allow-methods': 'GET, POST',
          'access-control-allow-headers': 'content-type, authorization',
          'access-control-max-age': '600',
        });
        return void res.end();
      }
      const token = app ? bearer(req) : readCookie(req, COOKIE);
      if (req.method === 'GET') {
        const p = token ? await service.playerByToken(token) : null;
        if (p && (await service.isBanned(p.id))) return json(res, 403, { error: 'banned' }, cors);
        const resetAt = await accounts.resetAt();
        return p ? json(res, 200, { player: p, account: await accounts.account(p.id), resetAt }, cors) : json(res, 401, { error: 'no_session', resetAt }, cors);
      }
      if (req.method === 'POST') {
        // a cross-site page must not be able to mint or rename sessions
        if (req.headers.origin && !sameOrigin(req)) return json(res, 403, { error: 'bad_origin' });
        let body: Record<string, unknown>;
        try {
          body = (await readBody(req)) as Record<string, unknown>;
        } catch {
          return json(res, 400, { error: 'bad_body' }, cors);
        }
        const civ = cleanCiv(body?.civ);
        const avatar = cleanAvatar(body?.avatar, civ);
        const existing = token ? await service.playerByToken(token) : null;
        const name = await accounts.guestName(cleanName(body?.name), existing?.id ?? null);
        if (existing && (await service.isBanned(existing.id))) return json(res, 403, { error: 'banned' }, cors);
        if (existing) {
          const p = await service.updatePlayer(existing.id, name, civ, avatar, cleanTitle(body?.title));
          board = null; // a new name, civilization or avatar shows on the boards at once
          // the web cookie slides: a device used at least every half year stays signed in
          return json(res, 200, { player: p, account: await accounts.account(p.id), resetAt: await accounts.resetAt() }, app ? cors : { 'set-cookie': cookieHeader(token!) });
        }
        if (!(await sessionLimit.take(clientIp(req)))) return json(res, 429, { error: 'rate_limited' }, cors);
        const fresh = randomBytes(32).toString('base64url');
        const p = await service.createPlayer(fresh, name, civ, avatar);
        const title = cleanTitle(body?.title);
        if (title) await service.updatePlayer(p.id, name, civ, avatar, title);
        log('session_created');
        // the app keeps the token itself; the web page gets the HttpOnly cookie and never sees it
        const resetAt = await accounts.resetAt();
        if (app) return json(res, 200, { player: p, token: fresh, account: null, resetAt }, cors);
        return json(res, 200, { player: p, account: null, resetAt }, { 'set-cookie': cookieHeader(fresh) });
      }
      return json(res, 405, { error: 'method' }, cors);
    }
    if (url.pathname === '/api/leaderboard') {
      const cors = corsHeaders(req);
      if (req.method === 'OPTIONS') {
        if (!fromApp(req)) return json(res, 403, { error: 'bad_origin' });
        // the app sends its bearer token so the server can mark the player's own rows
        res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET', 'access-control-allow-headers': 'authorization', 'access-control-max-age': '600' });
        return void res.end();
      }
      if (req.method !== 'GET') return json(res, 405, { error: 'method' }, cors);
      // one query per few seconds however many menus are open
      const t = Date.now();
      if (!board || t - board.at > BOARD_TTL_MS) board = { at: t, data: await service.leaderboard() };
      // public fields only; the asking player's own rows (if any) are marked `you` so the menu can light them
      const token = fromApp(req) ? bearer(req) : readCookie(req, COOKIE);
      const me = token ? (await service.playerByToken(token))?.id : undefined;
      const pub = (rows: Leaderboard['ranked']) => rows.map((r) => ({ name: r.name, civ: r.civ, ...(r.avatar ? { avatar: r.avatar } : {}), score: r.score, ...(r.games != null ? { games: r.games } : {}), ...(me && r.id === me ? { you: true } : {}) }));
      // the asking player's own place on both boards (not cached: it is theirs alone)
      const standing = me ? await service.standing(me) : null;
      return json(res, 200, { ranked: pub(board.data.ranked), achievement: pub(board.data.achievement), fair: board.data.fair.map((r, i) => ({ ...pub([r])[0], score: Math.round(r.score * 100) / 100, votes: board!.data.fair[i].votes })), ...(standing ? { me: standing } : {}) }, { ...cors, 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/name') {
      // before a profile is made or renamed: is the name somebody's already? (a session is not needed, none is made)
      const app = fromApp(req);
      const cors = corsHeaders(req);
      if (req.method === 'OPTIONS') {
        if (!app) return json(res, 403, { error: 'bad_origin' });
        res.writeHead(204, { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '600' });
        return void res.end();
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method' }, cors);
      if (req.headers.origin && !app && !sameOrigin(req)) return json(res, 403, { error: 'bad_origin' }, cors);
      if (!nameLimit.take(clientIp(req))) return json(res, 429, { error: 'rate_limited' }, cors);
      const token = app ? bearer(req) : readCookie(req, COOKIE);
      const me = token ? await service.playerByToken(token) : null;
      try {
        const body = (await readBody(req)) as Record<string, unknown>;
        return json(res, 200, { free: await accounts.nameFree(body?.name, me?.id ?? null) }, cors);
      } catch {
        return json(res, 400, { error: 'bad_body' }, cors);
      }
    }
    if (url.pathname === '/api/progress') {
      const app = fromApp(req);
      const cors = corsHeaders(req);
      if (req.method === 'OPTIONS') {
        if (!app) return json(res, 403, { error: 'bad_origin' });
        res.writeHead(204, { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '600' });
        return void res.end();
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method' }, cors);
      if (req.headers.origin && !app && !sameOrigin(req)) return json(res, 403, { error: 'bad_origin' }, cors);
      // only an existing session reports its points: this never creates a player
      const token = app ? bearer(req) : readCookie(req, COOKIE);
      const p = token ? await service.playerByToken(token) : null;
      if (!p) return json(res, 401, { error: 'no_session' }, cors);
      let body: Record<string, unknown>;
      try {
        body = (await readBody(req)) as Record<string, unknown>;
      } catch {
        return json(res, 400, { error: 'bad_body' }, cors);
      }
      const pts = body?.achievementPoints;
      if (typeof pts !== 'number' || !Number.isInteger(pts) || pts < 0 || pts > MAX_ACH_POINTS) return json(res, 400, { error: 'bad_points' }, cors);
      // an app that does not know of the last reset still counts what was earned before it: an account's points come with its save
      const reset = await accounts.resetAt();
      if (reset === null || body.reset === reset) await service.setAchievementPoints(p.id, pts);
      board = null;
      return json(res, 200, { ok: true }, cors);
    }
    const cb = /^\/auth\/(google|apple)\/callback$/.exec(url.pathname);
    if (cb && isProvider(cb[1])) {
      // the provider's return, from the player's browser: Google with a GET query, Apple with a form POST
      let params: URLSearchParams = url.searchParams;
      if (req.method === 'POST') {
        try {
          params = new URLSearchParams(await readRaw(req, 16 * 1024));
        } catch {
          return callbackPage(res, null);
        }
      } else if (req.method !== 'GET') return json(res, 405, { error: 'method' });
      const outcome = await accounts.finishOAuth(cb[1], { state: params.get('state') ?? undefined, code: params.get('code') ?? undefined, error: params.get('error') ?? undefined });
      board = null;
      return callbackPage(res, outcome);
    }
    if (url.pathname === '/api/shop/web' && req.method === 'GET') return json(res, 200, shop.web(), { 'cache-control': 'no-store' });
    const notice = url.pathname.match(/^\/api\/shop\/(apple|paddle)\/notifications$/);
    if (notice) {
      // the store's servers: no session; the signature is what counts
      if (req.method !== 'POST') return json(res, 405, { error: 'method' });
      try {
        if (notice[1] === 'paddle') await shop.paddleNotification(await readRaw(req, 256 * 1024), req.headers['paddle-signature']);
        else await shop.appleNotification(((await readBody(req, 64 * 1024)) ?? {}) as Record<string, unknown>);
      } catch (err) {
        if (err instanceof AccountError || err instanceof SyntaxError || (err as Error).message === 'too_large') return json(res, 400, { error: 'bad_signature' });
        throw err;
      }
      return json(res, 200, { ok: true });
    }
    if (/^\/api\/(auth|account|matches|blocks|reports|shop|friends|ratings)(\/|$)/.test(url.pathname)) return accountRoute(req, res, url);
    if (opts.staticDir && (req.method === 'GET' || req.method === 'HEAD')) return serveStatic(opts.staticDir, url.pathname, req, res);
    json(res, 404, { error: 'not_found' });
  }

  /** Accounts, archive, blocks and reports: one session, the same CORS and origin rules for all. */
  async function accountRoute(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const app = fromApp(req);
    const cors = corsHeaders(req);
    if (req.method === 'OPTIONS') {
      if (!app) return json(res, 403, { error: 'bad_origin' });
      res.writeHead(204, { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'content-type, authorization', 'access-control-max-age': '600' });
      return void res.end();
    }
    const write = req.method !== 'GET';
    // the web page's cookie rides along on any request: a change must come from the page itself
    if (write && !app && !sameOrigin(req)) return json(res, 403, { error: 'bad_origin' }, cors);
    const token = app ? bearer(req) : readCookie(req, COOKIE);
    const me = token ? await service.playerByToken(token) : null;
    if (!me) return json(res, 401, { error: 'no_session' }, cors);
    let body: Record<string, unknown> = {};
    if (req.method === 'POST') {
      try {
        // a save, and a purchase with its certificate chain, are longer than the other calls
        const max = url.pathname === '/api/account/save' ? 512 * 1024 : url.pathname === '/api/shop/redeem' ? 32 * 1024 : 4096;
        body = ((await readBody(req, max)) ?? {}) as Record<string, unknown>;
        if (typeof body !== 'object' || Array.isArray(body)) throw new Error('shape');
      } catch {
        return json(res, 400, { error: 'bad_body' }, cors);
      }
    }
    const ip = clientIp(req);
    const route = `${req.method} ${url.pathname.replace(/\/[0-9a-f-]{36}$/, '/:id')}`;
    const idParam = url.pathname.split('/').pop() ?? '';
    // a banned player may still sign out, take their data, delete the account and use what they paid for; nothing else
    const stillAllowed = ['POST /api/auth/logout', 'GET /api/account/export', 'POST /api/account/delete', 'GET /api/shop', 'POST /api/shop/redeem', 'POST /api/shop/use'];
    if (!stillAllowed.includes(route) && (await service.isBanned(me.id))) return json(res, 403, { error: 'banned' }, cors);
    try {
      switch (route) {
        case 'GET /api/auth/providers':
          return json(res, 200, accounts.providers(), cors);
        case 'POST /api/auth/oauth/start':
          return json(res, 200, await accounts.startOAuth(me.id, ip, body), cors);
        case 'POST /api/auth/oauth/poll': {
          const r = await accounts.pollOAuth(me.id, body.id);
          if (r.status === 'pending') return json(res, 200, { result: 'pending' }, cors);
          if (r.status === 'error') return json(res, r.error === 'banned' ? 403 : 400, { error: r.error }, cors);
          board = null;
          // the identity has an account of its own: the player decides whether the two are joined (…/oauth/join)
          if (r.status === 'other') return json(res, 200, { result: 'other_account', other: r.other }, cors);
          if (r.link) return json(res, 200, { result: 'linked', account: await accounts.account(me.id) }, cors);
          if (r.player === me.id) return json(res, 200, { result: r.created ? 'account_created' : 'signed_in', account: await accounts.account(me.id) }, cors);
          if (await service.hasLiveMatch(me.id)) return json(res, 409, { error: 'finish_match_first' }, cors);
          // this device now plays as the account: a new session for it, the guest's goes
          const fresh = randomBytes(32).toString('base64url');
          await opts.db.query('INSERT INTO sessions (token_hash, player_id) VALUES ($1, $2)', [sha(fresh), r.player]);
          await opts.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token!)]);
          await shop.moveTo(me.id, r.player);
          await accounts.dropGuest(me.id);
          const player = await service.playerByToken(fresh);
          const out = { result: 'signed_in', player, account: await accounts.account(r.player) };
          if (app) return json(res, 200, { ...out, token: fresh }, cors);
          return json(res, 200, out, { 'set-cookie': cookieHeader(fresh) });
        }
        case 'POST /api/auth/oauth/join':
          await accounts.joinAccounts(me.id, body.id);
          board = null;
          return json(res, 200, { result: 'joined', account: await accounts.account(me.id) }, cors);
        case 'POST /api/account/delete':
          await accounts.deleteAccount(me.id);
          board = null;
          return json(res, 200, { result: 'deleted' }, app ? cors : { 'set-cookie': clearCookie() });
        case 'GET /api/account/save':
          return json(res, 200, await accounts.getSave(me.id), cors);
        case 'POST /api/account/save':
          return json(res, 200, await accounts.putSave(me.id, body), cors);
        case 'POST /api/account/name': {
          const name = await accounts.chooseName(me.id, body.name);
          board = null;
          return json(res, 200, { name, account: await accounts.account(me.id) }, cors);
        }
        case 'POST /api/auth/logout': {
          if (body.all === true) {
            await opts.db.query('DELETE FROM sessions WHERE player_id = $1', [me.id]);
            service.endSessions(me.id);
          } else await opts.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token!)]);
          log('signed_out', { code: body.all === true ? 'all' : 'one' });
          return json(res, 200, { ok: true }, app ? cors : { 'set-cookie': clearCookie() });
        }
        case 'GET /api/account/export':
          return json(res, 200, { ...(await accounts.exportData(me.id)), purchases: await shop.list(me.id), social: await social.exported(me.id) }, { ...cors, 'content-disposition': 'attachment; filename="chess-civilizations-data.json"' });
        case 'GET /api/matches': {
          const before = Number(url.searchParams.get('before')) || undefined;
          const limit = Number(url.searchParams.get('limit')) || 20;
          return json(res, 200, await accounts.archive(me.id, before, limit), cors);
        }
        case 'GET /api/matches/:id':
          return json(res, 200, await accounts.archived(me.id, idParam), cors);
        case 'GET /api/shop':
          return json(res, 200, await shop.state(me.id), cors);
        case 'POST /api/shop/redeem':
          return json(res, 200, await shop.redeem(me.id, body), cors);
        case 'POST /api/shop/use': {
          const r = await shop.use(me.id, body.civ);
          board = null;
          return json(res, 200, r, cors);
        }
        case 'GET /api/blocks':
          return json(res, 200, await accounts.blocks(me.id), cors);
        case 'POST /api/blocks':
          await accounts.block(me.id, body.playerId);
          return json(res, 200, { ok: true }, cors);
        case 'DELETE /api/blocks/:id':
          await accounts.unblock(me.id, idParam);
          return json(res, 200, { ok: true }, cors);
        case 'GET /api/friends':
          return json(res, 200, await social.list(me.id), cors);
        case 'POST /api/friends':
          // a friend code is guessed as slowly as an invite code
          if (body.code !== undefined && !(await joinLimit.take(me.id))) return json(res, 429, { error: 'rate_limited' }, cors);
          return json(res, 200, { result: await social.request(me.id, body) }, cors);
        case 'POST /api/friends/respond':
          await social.respond(me.id, body);
          return json(res, 200, { ok: true }, cors);
        case 'POST /api/friends/privacy':
          await social.setPrivacy(me.id, body);
          return json(res, 200, { ok: true }, cors);
        case 'DELETE /api/friends/:id':
          await social.remove(me.id, idParam);
          return json(res, 200, { ok: true }, cors);
        case 'POST /api/ratings':
          await social.rate(me.id, body);
          board = null;
          return json(res, 200, { ok: true }, cors);
        case 'POST /api/reports':
          await accounts.report(me.id, body);
          return json(res, 200, { ok: true }, cors);
        default:
          return json(res, 404, { error: 'not_found' }, cors);
      }
    } catch (err) {
      if (err instanceof AccountError) return json(res, err.status, { error: err.code, ...err.extra }, cors);
      throw err;
    }
  }

  /**
   * The built web client. Pictures may be kept for an hour (a screen must not wait for them again), everything has an
   * ETag, and a part of a file can be asked for: Safari plays a film only from a server that sends byte ranges.
   */
  async function serveStatic(root: string, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(path.normalize(root + path.sep))) return json(res, 403, { error: 'forbidden' });
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error('dir');
      const ext = path.extname(file);
      const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
      const headers: Record<string, string | number> = {
        'content-type': MIME[ext] ?? 'application/octet-stream',
        'cache-control': rel.startsWith('/assets/index-') ? 'public, max-age=31536000, immutable' : rel.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache',
        'x-content-type-options': 'nosniff',
        'accept-ranges': 'bytes',
        etag,
      };
      // a proxy that compresses turns the tag into a weak one (W/"…")
      if (req.headers['if-none-match']?.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
        res.writeHead(304, headers);
        return void res.end();
      }
      let [from, to, status] = [0, st.size - 1, 200];
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
      if (range && (range[1] || range[2]) && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
        from = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
        if (range[1] && range[2]) to = Math.min(to, Number(range[2]));
        if (from > to) {
          res.writeHead(416, { 'content-range': `bytes */${st.size}` });
          return void res.end();
        }
        status = 206;
        headers['content-range'] = `bytes ${from}-${to}/${st.size}`;
      }
      headers['content-length'] = to - from + 1;
      if (req.method === 'HEAD' || to < from) {
        res.writeHead(status, headers);
        return void res.end();
      }
      const fh = await open(file);
      res.writeHead(status, headers);
      const body = fh.createReadStream({ start: from, end: to });
      body.on('error', () => res.destroy());
      res.on('close', () => body.destroy());
      body.pipe(res);
    } catch {
      json(res, 404, { error: 'not_found' });
    }
  }

  const server = createServer((req, res) => {
    http.requests++;
    handleHttp(req, res).catch((err) => {
      http.errors++;
      report('http_failed', err);
      if (!res.headersSent) json(res, 500, { error: 'internal' });
      else res.end();
    });
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    // the app names cc.v1 (and its token); the server answers with cc.v1 only, never echoing the token
    handleProtocols: (protocols: Set<string>) => (protocols.has(PROTOCOL) ? PROTOCOL : false),
  });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://local');
    const reject = (code: number) => {
      socket.write(`HTTP/1.1 ${code} ${code === 401 ? 'Unauthorized' : 'Forbidden'}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (url.pathname !== '/ws') return reject(403);
    if (!sameOrigin(req)) return reject(403);
    const token = fromApp(req) ? protocolToken(req) : readCookie(req, COOKIE);
    if (!token) return reject(401);
    service
      .playerByToken(token)
      .then(async (player) => {
        if (!player) return reject(401);
        if (await service.isBanned(player.id)) return reject(403);
        wss.handleUpgrade(req, socket, head, (ws) => void onSocket(ws, player.id, { id: player.id, name: player.name, civ: player.civ }));
      })
      .catch(() => reject(403));
  });

  async function onSocket(ws: WebSocket, playerId: string, you: { id: string; name: string; civ: string }): Promise<void> {
    let set = sockets.get(playerId);
    if (!set) sockets.set(playerId, (set = new Set()));
    set.add(ws);
    // Round-trip time, measured with protocol pings that the browser (or .NET's ClientWebSocket) answers
    // by itself: page code cannot answer faster, so a modified client can at most make its line look slower.
    // Lag compensation is capped by it; the liveness check rides on the same pings.
    const rtt = new RttMeter();
    let lastPong = Date.now();
    ws.on('pong', (data) => {
      lastPong = Date.now();
      rtt.pong(data);
    });
    const sendPing = () => {
      if (ws.readyState === WebSocket.OPEN) ws.ping(rtt.ping());
    };
    sendPing();
    const ping = setInterval(() => {
      if (Date.now() - lastPong > LIVENESS_MS) return ws.terminate();
      sendPing();
    }, PING_MS);
    // queue messages until the welcome is out, so the order is always welcome → acks
    let ready = false;
    const pending: string[] = [];
    const onMessage = async (raw: string) => {
      const parsed = parseCommand(raw);
      if (!parsed.ok) return ws.send(JSON.stringify({ type: 'ack', requestId: parsed.requestId ?? null, ok: false, error: parsed.error }));
      const cmd = parsed.cmd;
      if (!cmdLimit.take(playerId) || ((cmd.type === 'room.join' || cmd.type === 'match.watch' || cmd.type === 'friend.invite') && !(await joinLimit.take(playerId))))
        return ws.send(JSON.stringify({ type: 'ack', requestId: cmd.requestId, ok: false, error: 'rate_limited' }));
      const ack = await service.handle(playerId, cmd, { rttMs: opts.fixedRttMs ?? rtt.estimate() });
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(ack));
    };
    ws.on('message', (data) => {
      const raw = String(data);
      if (!ready) pending.push(raw);
      else void onMessage(raw).catch(() => undefined);
    });
    ws.on('close', () => {
      clearInterval(ping);
      set!.delete(ws);
      if (!set!.size) sockets.delete(playerId);
      const d = service.disconnected(playerId).catch((e) => report('disconnect_failed', e));
      disconnects.add(d);
      void d.finally(() => disconnects.delete(d));
    });
    try {
      const welcome = await service.connected(playerId);
      ws.send(JSON.stringify({ type: 'welcome', you, serverNow: Date.now(), ...welcome }));
    } catch {
      ws.close(1011);
      return;
    }
    ready = true;
    for (const raw of pending.splice(0)) await onMessage(raw).catch(() => undefined);
  }

  return {
    server,
    service,
    accounts,
    async listen(port, host = '127.0.0.1') {
      await accounts.claimOldNames();
      await service.restore();
      void keep();
      retentionTimer = setInterval(() => void keep(), 3_600_000);
      retentionTimer.unref();
      await new Promise<void>((resolve) => server.listen(port, host, resolve));
      const addr = server.address();
      return typeof addr === 'object' && addr ? addr.port : port;
    },
    async close() {
      clearInterval(retentionTimer);
      // sockets first (their players are marked gone), then this process leaves the cluster
      for (const ws of wss.clients) ws.terminate();
      for (let i = 0; i < 50 && sockets.size; i++) await new Promise((r) => setTimeout(r, 20));
      await Promise.allSettled([...disconnects]);
      await service.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
    /** Test hook: the process dies without saying goodbye (rows stay until another process times it out). */
    async crash() {
      clearInterval(retentionTimer);
      service.crash();
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
