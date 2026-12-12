/** Test harness: a real server on a random port, a real PostgreSQL database, real WebSocket clients. */
import WebSocket from 'ws';
import { createPool, migrate, type Db } from '../../server/db';
import { createApp, type App } from '../../server/app';
import { setQuiet } from '../../server/log';
import { Outbox } from '../../server/auth';

/** Every test app sends its sign-in codes here. */
export const outbox = new Outbox();
let accountSeq = 0;
/** A fresh valid Turkish mobile number and e-mail address for a test account. */
export function testAddresses(): { phone: string; email: string } {
  const n = accountSeq++ + Math.floor(Math.random() * 1000) * 1000;
  return { phone: `+90532${String(1_000_000 + (n % 8_999_999)).padStart(7, '0')}`, email: `player${n}.${Date.now().toString(36)}@example.com` };
}

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://chess:chess-dev@localhost:5432/chess_test';

export async function freshDb(): Promise<Db> {
  const db = createPool(TEST_DB);
  await db.query('DROP TABLE IF EXISTS match_commands, matches, players, schema_migrations, server_nodes, player_sockets, player_away, match_queue, spectators, rate_buckets, sessions, auth_codes, blocks, reports CASCADE');
  await migrate(db);
  return db;
}

export class FakeClock {
  t = Date.UTC(2026, 0, 1, 12);
  now = () => this.t;
  advance(ms: number): void {
    this.t += ms;
  }
}

export async function startApp(db: Db, clock?: FakeClock, extra: Record<string, unknown> = {}): Promise<{ app: App; base: string; port: number }> {
  setQuiet(true);
  const app = createApp({ db, inviteSecret: 'test-secret-0123456789', now: clock?.now, readyTimeoutMs: 60_000, spectateDelayMs: 150, sweepMs: 0, delivery: outbox, ipCodesPerHour: 10_000, ...extra });
  const port = await app.listen(0);
  return { app, base: `http://127.0.0.1:${port}`, port };
}

export interface Msg {
  type: string;
  requestId?: string;
  ok?: boolean;
  error?: string;
  match?: any;
  [k: string]: any;
}

let seq = 0;
export const rid = () => `req_${Date.now().toString(36)}_${(seq++).toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export class Client {
  ws!: WebSocket;
  cookie = '';
  messages: Msg[] = [];
  welcome!: Msg;
  private waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];

  constructor(
    private base: string,
    readonly name: string,
  ) {}

  static async create(base: string, name: string, opts: { account?: boolean } = {}): Promise<Client> {
    const c = new Client(base, name);
    await c.session();
    if (opts.account) await c.signUp();
    await c.connect();
    return c;
  }

  /** A JSON call with this client's cookie (and the page's origin). */
  async api(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<{ status: number; body: any; setCookie: string | null }> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...extraHeaders },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0].endsWith('=') ? '' : setCookie.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie };
  }

  addresses: { phone: string; email: string } | null = null;

  /** Signs this guest up: phone code, then e-mail code (codes read from the test outbox). */
  async signUp(addr = testAddresses()): Promise<{ phone: string; email: string }> {
    const ask = async (channel: string, to: string, purpose: string) => {
      const r = await this.api('POST', '/api/auth/code', { channel, to, purpose, lang: 'en' });
      if (r.status !== 200) throw new Error(`code ${channel}: ${r.body?.error}`);
      const v = await this.api('POST', '/api/auth/verify', { channel, to, purpose, code: outbox.codeFor(to) });
      if (v.status !== 200) throw new Error(`verify ${channel}: ${v.body?.error}`);
      return v.body;
    };
    const first = await ask('sms', addr.phone, 'login');
    if (first.result !== 'next') throw new Error(`expected the e-mail step, got ${first.result}`);
    const done = await ask('email', addr.email, 'signup');
    if (done.result !== 'account_created') throw new Error(done.result);
    this.addresses = addr;
    return addr;
  }
  async session(): Promise<any> {
    const res = await fetch(`${this.base}/api/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: this.base, ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: JSON.stringify({ name: this.name, civ: 'roman' }),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return res.json();
  }

  connect(base = this.base): Promise<Msg> {
    this.base = base;
    this.messages = [];
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { cookie: this.cookie, origin: base } });
      this.ws.on('message', (d) => {
        const m = JSON.parse(String(d)) as Msg;
        this.messages.push(m);
        if (m.type === 'welcome') {
          this.welcome = m;
          resolve(m);
        }
        for (const w of [...this.waiters]) if (w.pred(m)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          w.resolve(m);
        }
      });
      this.ws.on('error', reject);
      this.ws.on('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    });
  }

  send(cmd: Record<string, unknown>): Promise<Msg> {
    const requestId = (cmd.requestId as string) ?? rid();
    const p = this.waitFor((m) => m.type === 'ack' && m.requestId === requestId, 5000, false);
    this.ws.send(JSON.stringify({ ...cmd, requestId }));
    return p;
  }

  sendRaw(raw: string): void {
    this.ws.send(raw);
  }

  /** Resolves with the first message (already received or future) matching the predicate. */
  waitFor(pred: (m: Msg) => boolean, timeoutMs = 5000, backlog = true): Promise<Msg> {
    const had = backlog ? this.messages.find(pred) : undefined;
    if (had) return Promise.resolve(had);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: timed out waiting`)), timeoutMs);
      this.waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  }

  /** Next pushed state of a match matching the predicate (or the latest one already received). */
  state(matchId: string, pred: (m: any) => boolean = () => true, timeoutMs = 5000): Promise<any> {
    const seen = [...this.messages].reverse().find((m) => m.type === 'state' && m.match.id === matchId);
    if (seen && pred(seen.match)) return Promise.resolve(seen.match);
    return this.waitFor((m) => m.type === 'state' && m.match.id === matchId && pred(m.match), timeoutMs).then((m) => m.match);
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) return resolve();
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

/** Creates an invite room, joins it with `b`, readies both; returns the active match seen by each. */
export async function startInviteMatch(a: Client, b: Client, tc = '5+3', color: 'w' | 'b' | 'random' = 'w') {
  const created = await a.send({ type: 'room.create', tc, color });
  if (!created.ok) throw new Error(created.error);
  const code = created.match.inviteCode as string;
  const joined = await b.send({ type: 'room.join', code });
  if (!joined.ok) throw new Error(joined.error);
  const id = joined.match.id as string;
  await a.state(id, (m) => m.status === 'pending');
  const r1 = await a.send({ type: 'match.ready', matchId: id, version: joined.match.version });
  const r2 = await b.send({ type: 'match.ready', matchId: id, version: r1.match.version });
  if (!r2.ok) throw new Error(r2.error);
  const ma = await a.state(id, (m) => m.status === 'active');
  const mb = await b.state(id, (m) => m.status === 'active');
  return { id, code, a: ma, b: mb };
}

/** Plays a UCI move for the client, using its latest known version. */
export async function play(c: Client, matchId: string, uci: string, version: number): Promise<Msg> {
  return c.send({ type: 'match.move', matchId, version, from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
}
