/**
 * Several server processes on one PostgreSQL database: players on different processes play one
 * game, watch it, get paired, share rate limits, and a crashed process's games go on through
 * the other one (presence, the abandon claim and the flag).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play } from './helpers';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let clock: FakeClock;
let n1: { app: App; base: string };
let n2: { app: App; base: string };
const clients: Client[] = [];
const client = async (base: string, name: string, account = false) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
};
// fast heartbeats so a crash is noticed in about a second (real time, not the game clock)
const fast = { heartbeatMs: 100, nodeTimeoutMs: 700 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (pred: () => Promise<boolean> | boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return;
    await sleep(50);
  }
  throw new Error('condition not met in time');
};

beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE match_commands, matches, players, rate_buckets, server_nodes CASCADE');
  clock = new FakeClock();
  n1 = await startApp(db, clock, fast);
  n2 = await startApp(db, clock, fast);
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await n1.app.close();
  await n2.app.close();
});

describe('cluster: two processes, one database', () => {
  it('plays one game with each player on another process (moves, presence, phrases, draw offer)', async () => {
    const a = await client(n1.base, 'Alice');
    const b = await client(n2.base, 'Bora');
    const { id, a: ma } = await startInviteMatch(a, b);
    expect(ma.opponent.online).toBe(true); // Bora is connected through the other process
    let m = (await play(a, id, 'e2e4', ma.version)).match;
    m = await b.state(id, (x) => x.moves.length === 1);
    m = (await play(b, id, 'e7e5', m.version)).match;
    await a.state(id, (x) => x.moves.length === 2 && x.turn === 'w');
    // a phrase crosses over too
    expect((await b.send({ type: 'match.say', matchId: id, phrase: 'good_luck' })).ok).toBe(true);
    expect(await a.waitFor((x) => x.type === 'phrase')).toMatchObject({ phrase: 'good_luck', matchId: id });
    // the phrase gap is shared: a second socket of Bora's on the other process waits as well
    const b2 = new Client(n1.base, 'Bora');
    b2.cookie = b.cookie;
    await b2.connect();
    clients.push(b2);
    expect((await b2.send({ type: 'match.say', matchId: id, phrase: 'thanks' })).error).toBe('too_soon');
    // Bora leaves through n2 but is still connected through n1: Alice sees no "offline"
    await b.close();
    await sleep(200);
    const s = await a.send({ type: 'match.sync', matchId: id });
    expect(s.match.opponent.online).toBe(true);
    expect(s.match.abandon).toBeUndefined();
    await b2.close();
    const p = await a.waitFor((x) => x.type === 'presence' && x.online === false);
    expect(p.claimAt).toBeGreaterThan(0);
  });

  it('serializes the same command arriving at both processes (one move wins)', async () => {
    const a = await client(n1.base, 'Alice');
    const b = await client(n2.base, 'Bora');
    const { id, a: ma } = await startInviteMatch(a, b);
    const a2 = new Client(n2.base, 'Alice');
    a2.cookie = a.cookie;
    await a2.connect();
    clients.push(a2);
    const [r1, r2] = await Promise.all([play(a, id, 'e2e4', ma.version), play(a2, id, 'd2d4', ma.version)]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect([r1.error, r2.error]).toContain('stale_version');
    const rows = await db.query<{ moves: string[] }>('SELECT moves FROM matches WHERE id = $1', [id]);
    expect(rows.rows[0].moves).toHaveLength(1);
  });

  it('lets a spectator on one process watch a game on the other, with one shared limit', async () => {
    await n1.app.close();
    await n2.app.close();
    n1 = await startApp(db, clock, { ...fast, maxSpectators: 1 });
    n2 = await startApp(db, clock, { ...fast, maxSpectators: 1 });
    const a = await client(n1.base, 'Alice');
    const b = await client(n1.base, 'Bora');
    const { id, a: ma } = await startInviteMatch(a, b);
    const code = ma.watch.code as string;
    const s = await client(n2.base, 'Selin');
    const w = await s.send({ type: 'match.watch', code });
    expect(w.ok).toBe(true);
    expect((await a.waitFor((x) => x.type === 'spectators' && x.count === 1)).count).toBe(1);
    await play(a, id, 'e2e4', ma.version);
    const seen = await s.state(id, (x) => x.moves.length === 1, 3000);
    expect(seen.role).toBe('spectator');
    // the limit counts both processes' spectators
    const t = await client(n1.base, 'Tarık');
    expect((await t.send({ type: 'match.watch', code })).error).toBe('watch_full');
    // closing the match sends the spectator on the other process away
    expect((await a.send({ type: 'match.spectators', matchId: id, allow: false })).ok).toBe(true);
    expect(await s.waitFor((x) => x.type === 'watch_end')).toMatchObject({ matchId: id, reason: 'closed' });
  });

  it('pairs players queued through different processes', async () => {
    const a = await client(n1.base, 'Alice', true);
    const b = await client(n2.base, 'Bora', true);
    const qa = await a.send({ type: 'queue.join', tc: '5+3' });
    expect(qa.error ?? 'ok').toBe('ok');
    expect((await b.send({ type: 'queue.join', tc: '5+3' })).ok).toBe(true);
    const ma = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    const mb = await b.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    expect(ma.match.id).toBe(mb.match.id);
    expect(ma.match.rated).toBe(true);
    // both left the shared queue when they were paired
    expect((await a.send({ type: 'session.sync' })).queued).toBe(null);
  });

  it('shares the invite-code attempt limit between processes', async () => {
    const a = await client(n1.base, 'Alice');
    const a2 = new Client(n2.base, 'Alice');
    a2.cookie = a.cookie;
    await a2.connect();
    clients.push(a2);
    const tries: string[] = [];
    for (let i = 0; i < 5; i++) tries.push((await a.send({ type: 'room.join', code: 'ZZZZZZZZ' })).error!);
    for (let i = 0; i < 5; i++) tries.push((await a2.send({ type: 'room.join', code: 'ZZZZZZZZ' })).error!);
    expect(tries.filter((e) => e === 'invite_invalid')).toHaveLength(8);
    expect(tries.slice(8)).toEqual(['rate_limited', 'rate_limited']);
    // nothing in the table reveals the player: keys are HMACs
    const keys = await db.query<{ key: Buffer }>('SELECT key FROM rate_buckets');
    expect(keys.rows.every((r) => r.key.length === 32)).toBe(true);
  });

  it('carries on when a process crashes: presence, the abandon claim and the flag', async () => {
    await n2.app.close();
    n2 = await startApp(db, clock, { ...fast, sweepMs: 100, abandonMs: 10_000 });
    const a = await client(n1.base, 'Alice');
    const b = await client(n2.base, 'Bora');
    const { id, a: ma } = await startInviteMatch(a, b, '3+2');
    await play(a, id, 'e2e4', ma.version);
    await b.state(id, (x) => x.moves.length === 1);
    // n1 dies with Alice on it (no goodbye: its rows stay until n2 times it out)
    await n1.app.crash();
    const p = await b.waitFor((x) => x.type === 'presence' && x.online === false, 5000);
    expect(p.matchId).toBe(id);
    expect(p.claimAt).toBe(clock.t + 10_000);
    const view = await b.send({ type: 'match.sync', matchId: id });
    expect(view.match.creator.online).toBe(false); // Alice made the room
    expect(view.match.abandon.claimAt).toBe(clock.t + 10_000);
    expect(await n2.app.service.nodesAlive()).toBe(1);
    // Alice comes back through the surviving process: online again, the claim goes away
    await a.connect(n2.base);
    const back = await b.waitFor((x) => x.type === 'presence' && x.online === true);
    expect(back.matchId).toBe(id);
    expect(a.welcome.match.id).toBe(id);
    // nobody's timer for this game is running now (n1 scheduled it); n2's sweep ends it when black's time is up
    clock.advance(180_000 + 2_000 + 1_100);
    const over = await b.state(id, (x) => x.status === 'finished', 5000);
    expect(over.reason).toBe('timeout');
    expect(over.result).toBe('1-0');
    await until(async () => (await db.query('SELECT 1 FROM server_nodes')).rowCount === 1);
  });
});
