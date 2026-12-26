/**
 * Running the server: a backup restored into an empty database carries a live game on,
 * error reports leave the process without personal data, and /health and /metrics answer.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play, TEST_DB } from './helpers';
import type { Db } from '../../server/db';
import { configureReporter, buildReport, parseSentryDsn } from '../../server/report';

let db: Db;
let clock: FakeClock;
const ROOT = path.resolve(__dirname, '../..');
const hasPgTools = (() => {
  try {
    execFileSync('pg_dump', ['--version']);
    return true;
  } catch {
    return false;
  }
})();

beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  configureReporter({});
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE match_commands, matches, players, rate_buckets, server_nodes CASCADE');
  clock = new FakeClock();
});

describe.skipIf(!hasPgTools)('backup and restore', () => {
  it('restores a dump into an empty database and the live game goes on from there', async () => {
    let { app, base } = await startApp(db, clock);
    const a = await Client.create(base, 'Alice');
    const b = await Client.create(base, 'Bora');
    const { id, a: ma } = await startInviteMatch(a, b);
    let m = (await play(a, id, 'e2e4', ma.version)).match;
    m = (await play(b, id, 'e7e5', m.version)).match;
    clock.advance(4_000); // white has thought 4 s when the backup is taken
    const dir = mkdtempSync(path.join(tmpdir(), 'cc-backup-'));
    const file = path.join(dir, 'chess.dump');
    try {
      const env = { ...process.env, DATABASE_URL: TEST_DB };
      execFileSync('bash', [path.join(ROOT, 'scripts/db-backup.sh'), file], { env, stdio: 'pipe' });
      expect(existsSync(file)).toBe(true);
      // a restore refuses a database that still has the game in it
      expect(() => execFileSync('bash', [path.join(ROOT, 'scripts/db-restore.sh'), file], { env, stdio: 'pipe' })).toThrow();

      // the disaster: every process stops and the database is lost
      await Promise.all([a.close(), b.close()]);
      await app.crash();
      await db.query('DROP SCHEMA public CASCADE');
      await db.query('CREATE SCHEMA public');
      expect((await db.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'")).rowCount).toBe(0);
      clock.advance(600_000); // ten minutes until the database is back: the clocks do not run meanwhile

      const out = execFileSync('bash', [path.join(ROOT, 'scripts/db-restore.sh'), file], { env, stdio: 'pipe' }).toString();
      expect(out).toContain('restored');
      ({ app, base } = await startApp(db, clock));
      // the same sessions (cookies) still work, the game is there with both moves
      await a.connect(base);
      expect(a.welcome.match.id).toBe(id);
      expect(a.welcome.match.status).toBe('active');
      expect(a.welcome.match.moves.map((x: any) => x.uci)).toEqual(['e2e4', 'e7e5']);
      // white's clock as at the backup: the outage is not charged (the last heartbeat before the backup
      // may be a few seconds older than the backup itself; that time goes to the player)
      expect(a.welcome.match.clocks.w).toBeGreaterThanOrEqual(300_000 + 3_000 - 4_000);
      expect(a.welcome.match.clocks.w).toBeLessThanOrEqual(300_000 + 3_000);
      await b.connect(base);
      const next = await play(a, id, 'g1f3', a.welcome.match.version);
      expect(next.ok, next.error).toBe(true);
      await b.state(id, (x) => x.moves.length === 3);
      // what only lives while processes run did not come back
      expect((await db.query('SELECT 1 FROM rate_buckets')).rowCount).toBe(0);
      expect((await db.query('SELECT count(*)::int AS n FROM server_nodes')).rows[0].n).toBe(1);
      await Promise.all([a.close(), b.close()]);
      await app.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('error reports, health and metrics', () => {
  it('reports an internal error to a webhook and to Sentry without personal data', async () => {
    const got: { url: string; auth: string; body: any }[] = [];
    const sink = createServer((req: IncomingMessage, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        got.push({ url: req.url ?? '', auth: String(req.headers['x-sentry-auth'] ?? ''), body: JSON.parse(raw) });
        res.end('{}');
      });
    });
    await new Promise<void>((r) => sink.listen(0, '127.0.0.1', r));
    const port = (sink.address() as { port: number }).port;
    configureReporter({ webhookUrl: `http://127.0.0.1:${port}/hook`, sentryDsn: `http://publickey@127.0.0.1:${port}/42`, release: 'v-test', node: 'abcdef0123456789' });

    const { app, base } = await startApp(db, clock);
    const a = await Client.create(base, 'Alice Secretname');
    const b = await Client.create(base, 'Bora');
    const { id, code: invite, a: ma } = await startInviteMatch(a, b);
    const watch = ma.watch.code as string;
    // a broken record: replaying it throws inside the server
    await db.query("UPDATE matches SET moves = ARRAY['e2e4','e2e4'] WHERE id = $1", [id]);
    const r = await play(a, id, 'd2d4', ma.version);
    expect(r.error).toBe('internal');
    const end = Date.now() + 3000;
    while (got.length < 2 && Date.now() < end) await new Promise((x) => setTimeout(x, 50));
    expect(got).toHaveLength(2);
    const hook = got.find((g) => g.url === '/hook')!.body;
    expect(hook).toMatchObject({ event: 'command_failed', code: 'match_move', matchId: id, errorType: 'Error', node: 'abcdef01', release: 'v-test' });
    expect(hook.frames.some((f: string) => /matchService\.ts:\d+$/.test(f))).toBe(true);
    const sentry = got.find((g) => g.url === '/api/42/store/')!;
    expect(sentry.auth).toContain('sentry_key=publickey');
    expect(sentry.body.tags).toMatchObject({ event: 'command_failed', code: 'match_move', match_id: id });
    // nothing personal or secret: no name, no cookie or token, no invite or watch code, no error message
    const all = JSON.stringify(got);
    for (const secret of ['Secretname', 'Alice', 'Bora', a.cookie.split('=')[1], invite, watch, 'corrupt move list', '127.0.0.1']) expect(all).not.toContain(secret);
    await Promise.all([a.close(), b.close()]);
    await app.close();
    await new Promise<void>((r) => sink.close(() => r()));
    configureReporter({});
  });

  it('keeps database error messages out (they can quote stored values) and parses DSNs', () => {
    const err = Object.assign(new Error('duplicate key value violates unique constraint: Key (name)=(Alice)'), { code: '23505' });
    const r = buildReport('command_failed', err, 'not-a-uuid', 'Bad Code!');
    expect(JSON.stringify(r)).not.toContain('Alice');
    expect(r).toMatchObject({ event: 'command_failed', code: 'internal', pgCode: '23505', errorType: 'Error' });
    expect(r.matchId).toBeUndefined();
    expect(parseSentryDsn('https://k3y@o1.ingest.sentry.io/123')).toEqual({ url: 'https://o1.ingest.sentry.io/api/123/store/', key: 'k3y' });
    expect(parseSentryDsn('https://o1.ingest.sentry.io/123')).toBeNull();
  });

  it('answers /health and /metrics (loopback, or with the metrics token)', async () => {
    let { app, base } = await startApp(db, clock);
    const a = await Client.create(base, 'Alice');
    const b = await Client.create(base, 'Bora');
    await startInviteMatch(a, b);
    const h = (await (await fetch(`${base}/health`)).json()) as { ok: boolean; nodes: number; node: string };
    expect(h).toMatchObject({ ok: true, nodes: 1 });
    expect(h.node).toMatch(/^[0-9a-f]{8}$/);
    const text = await (await fetch(`${base}/metrics`)).text();
    expect(text).toContain('cc_matches_active 1');
    expect(text).toContain('cc_players_online 2');
    expect(text).toContain('cc_nodes_alive 1');
    expect(text).toMatch(/cc_commands_total \d+/);
    // forwarded through a proxy: not loopback any more
    expect((await fetch(`${base}/metrics`, { headers: { 'x-forwarded-for': '203.0.113.9' } })).status).toBe(404);
    await Promise.all([a.close(), b.close()]);
    await app.close();
    ({ app, base } = await startApp(db, clock, { metricsToken: 'metrics-token-0123456789' }));
    expect((await fetch(`${base}/metrics`)).status).toBe(404);
    expect((await fetch(`${base}/metrics`, { headers: { authorization: 'Bearer metrics-token-0123456789' } })).status).toBe(200);
    await app.close();
  });
});

describe('the built web client', () => {
  it('lets browsers keep pictures, answers a known file with 304 and sends byte ranges for the film', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cc-static-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<h1>page</h1>');
    writeFileSync(path.join(dir, 'assets/film.mp4'), '0123456789');
    writeFileSync(path.join(dir, 'assets/empty.webp'), '');
    const { app, base } = await startApp(db, clock, { staticDir: dir });
    try {
      const get = (file: string, headers: Record<string, string> = {}, method = 'GET') => fetch(base + file, { headers, method });
      const page = await get('/');
      expect([page.status, page.headers.get('cache-control'), await page.text()]).toEqual([200, 'no-cache', '<h1>page</h1>']);
      const film = await get('/assets/film.mp4');
      const etag = film.headers.get('etag')!;
      expect([film.status, film.headers.get('cache-control'), film.headers.get('content-length'), await film.text()]).toEqual([200, 'public, max-age=3600', '10', '0123456789']);
      for (const tag of [etag, `W/${etag}`]) expect((await get('/assets/film.mp4', { 'if-none-match': tag })).status).toBe(304);
      expect((await get('/assets/film.mp4', { 'if-none-match': '"old"' })).status).toBe(200);
      for (const [range, part, where] of [['bytes=0-1', '01', '0-1/10'], ['bytes=7-', '789', '7-9/10'], ['bytes=-2', '89', '8-9/10'], ['bytes=5-99', '56789', '5-9/10']]) {
        const r = await get('/assets/film.mp4', { range });
        expect([r.status, r.headers.get('content-range'), await r.text()]).toEqual([206, `bytes ${where}`, part]);
      }
      expect((await get('/assets/film.mp4', { range: 'bytes=10-' })).status).toBe(416);
      expect(await (await get('/assets/film.mp4', { range: 'bytes=0-1', 'if-range': '"old"' })).text()).toBe('0123456789');
      const head = await get('/assets/film.mp4', {}, 'HEAD');
      expect([head.status, head.headers.get('content-length')]).toEqual([200, '10']);
      expect((await get('/assets/empty.webp')).status).toBe(200);
      expect((await get('/assets/none.webp')).status).toBe(404);
      expect((await get('/..%2f..%2fetc%2fpasswd')).status).toBe(403);
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
