/**
 * Online play, end to end against a real server + PostgreSQL:
 * invite rooms, matchmaking, moves, clocks, idempotency, versions, access control,
 * draws, resignation, rematch, reconnect and server restart.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play, rid } from './helpers';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let app: App;
let base: string;
let clock: FakeClock;
const clients: Client[] = [];
const client = async (name: string, account = false) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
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
  ({ app, base } = await startApp(db, clock));
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

describe('invite flow', () => {
  it('counts both ready presses made on the same view (one player a step behind)', async () => {
    const a = await client('Alice');
    const b = await client('Bora');
    const created = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    const joined = await b.send({ type: 'room.join', code: created.match.inviteCode });
    const v = joined.match.version;
    // both press Ready on the same view: the second press arrives after the first changed the version
    const r1 = await a.send({ type: 'match.ready', matchId: joined.match.id, version: v });
    const r2 = await b.send({ type: 'match.ready', matchId: joined.match.id, version: v });
    expect(r1.ok && r2.ok).toBe(true);
    expect(r2.match.status).toBe('active');
  });

  it('creates a room, joins by code, starts when both are ready, and both sides see the same game', async () => {
    const a = await client('Alice');
    const b = await client('Bora');
    const created = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    expect(created.ok).toBe(true);
    expect(created.match.status).toBe('open');
    expect(created.match.inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    const joined = await b.send({ type: 'room.join', code: created.match.inviteCode.toLowerCase() });
    expect(joined.ok).toBe(true);
    expect(joined.match.status).toBe('pending');
    expect(joined.match.inviteCode).toBeUndefined(); // the code is never sent to the guest
    const id = joined.match.id;
    const pa = await a.state(id, (m) => m.status === 'pending');
    expect(pa.opponent.name).toBe('Bora');
    expect(pa.inviteCode).toBeUndefined(); // nor once the room is no longer open

    // one ready is not enough
    const r1 = await a.send({ type: 'match.ready', matchId: id, version: pa.version });
    expect(r1.match.status).toBe('pending');
    const r2 = await b.send({ type: 'match.ready', matchId: id, version: r1.match.version });
    expect(r2.match.status).toBe('active');
    expect(r2.match.you).toBe('b'); // creator asked for white
    const ma = await a.state(id, (m) => m.status === 'active');
    expect(ma.you).toBe('w');

    // only the side to move may move
    expect((await play(b, id, 'e7e5', ma.version)).error).toBe('not_your_turn');
    const first = await play(a, id, 'e2e4', ma.version);
    expect(first.ok).toBe(true);
    const seenByB = await b.state(id, (m) => m.version === first.match.version);
    expect(seenByB.fen).toBe(first.match.fen);
    expect(seenByB.turn).toBe('b');
  });

  it('plays a game to checkmate with identical state on both sides', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: start } = await startInviteMatch(a, b);
    const seq: [Client, string][] = [[a, 'f2f3'], [b, 'e7e5'], [a, 'g2g4'], [b, 'd8h4']];
    let v = start.version;
    for (const [c, uci] of seq) {
      clock.advance(2000);
      const r = await play(c, id, uci, v);
      expect(r.ok, r.error).toBe(true);
      v = r.match.version;
    }
    const fa = await a.state(id, (m) => m.status === 'finished');
    const fb = await b.state(id, (m) => m.status === 'finished');
    expect(fa.result).toBe('0-1');
    expect(fa.reason).toBe('checkmate');
    for (const k of ['fen', 'turn', 'result', 'reason', 'version'] as const) expect(fb[k]).toEqual(fa[k]);
    expect(fb.moves.map((m: any) => m.san)).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    expect(fb.clocks).toEqual(fa.clocks);
    // 5+3: white used 2s twice and got +3s twice
    expect(fa.clocks.w).toBe(300_000 - 4000 + 6000);
  });

  it('rejects a full room, an invalid code, an expired invite and a cancelled room with clear errors', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const created = await a.send({ type: 'room.create', tc: '10+0', color: 'random' });
    const code = created.match.inviteCode;
    expect((await b.send({ type: 'room.join', code })).ok).toBe(true);
    expect((await c.send({ type: 'room.join', code })).error).toBe('room_full');
    expect((await c.send({ type: 'room.join', code: 'ZZZZZZZZ' })).error).toBe('invite_invalid');
    expect((await c.send({ type: 'room.join', code: 'bad!' })).error).toBe('invalid_field');
    expect((await a.send({ type: 'room.join', code })).error).toBe('own_room');

    // the creator cancels: the guest is told, the link is dead
    const left = await a.send({ type: 'match.leave', matchId: created.match.id });
    expect(left.match.status).toBe('cancelled');
    const seen = await b.state(created.match.id, (m) => m.status === 'cancelled');
    expect(seen.reason).toBe('cancelled');
    expect((await c.send({ type: 'room.join', code })).error).toBe('room_cancelled');

    // expiry (30 min)
    const d = await client('D');
    const room2 = await c.send({ type: 'room.create', tc: '5+3', color: 'w' });
    clock.advance(31 * 60_000);
    expect((await d.send({ type: 'room.join', code: room2.match.inviteCode })).error).toBe('invite_expired');
    expect(await app.service.sweepInvites()).toBe(1);
    const swept = await c.state(room2.match.id, (m) => m.status === 'cancelled');
    expect(swept.reason).toBe('expired');
    expect((await d.send({ type: 'room.join', code: room2.match.inviteCode })).error).toBe('invite_expired');
  });

  it('lets exactly one of two simultaneous joiners in', async () => {
    const a = await client('A');
    const others = await Promise.all(['B', 'C', 'D', 'E'].map((n) => client(n)));
    const { match } = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    const acks = await Promise.all(others.map((o) => o.send({ type: 'room.join', code: match.inviteCode })));
    expect(acks.filter((x) => x.ok)).toHaveLength(1);
    expect(acks.filter((x) => !x.ok).every((x) => x.error === 'room_full')).toBe(true);
  });

  it('a guest who leaves before the start reopens the room for the same link', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const { match } = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    const j = await b.send({ type: 'room.join', code: match.inviteCode });
    await b.send({ type: 'match.leave', matchId: j.match.id });
    const reopened = await a.state(match.id, (m) => m.status === 'open');
    expect(reopened.opponent).toBeNull();
    expect((await c.send({ type: 'room.join', code: match.inviteCode })).ok).toBe(true);
  });
});

describe('commands: idempotency, versions, access', () => {
  it('a double-submitted move is applied once and returns the same result', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    const requestId = rid();
    const cmd = { type: 'match.move', requestId, matchId: id, version: m.version, from: 'e2', to: 'e4' };
    const [r1, r2] = await Promise.all([a.send(cmd), a.send(cmd)]);
    expect(r1.ok).toBe(true);
    expect(r2).toEqual(r1);
    const r3 = await a.send(cmd); // a late retry, too
    expect(r3).toEqual(r1);
    const acks = () => a.messages.filter((x) => x.type === 'ack' && x.requestId === requestId);
    for (let i = 0; i < 50 && acks().length < 3; i++) await new Promise((r) => setTimeout(r, 20));
    expect(acks()).toHaveLength(3);
    for (const x of acks()) expect(x).toEqual(r1);
    const synced = await a.send({ type: 'match.sync', matchId: id });
    expect(synced.match.moves).toHaveLength(1);
    expect(synced.match.version).toBe(m.version + 1);
  });

  it('a stale version is rejected and the current state is returned', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    await play(a, id, 'e2e4', m.version);
    const stale = await play(b, id, 'e7e5', m.version);
    expect(stale.ok).toBe(false);
    expect(stale.error).toBe('stale_version');
    expect(stale.match.version).toBe(m.version + 1);
    expect(stale.match.moves.map((x: any) => x.uci)).toEqual(['e2e4']);
    expect((await play(b, id, 'e7e5', stale.match.version)).ok).toBe(true);
  });

  it('only members can see or act on a match, and only on their own side', async () => {
    const a = await client('A');
    const b = await client('B');
    const x = await client('X');
    const { id, a: m } = await startInviteMatch(a, b);
    expect((await x.send({ type: 'match.sync', matchId: id })).error).toBe('not_a_member');
    const intruder = await play(x, id, 'e2e4', m.version);
    expect(intruder.error).toBe('not_a_member');
    expect(intruder.match).toBeUndefined(); // no state leaks to outsiders
    // black tries to move a white piece on white's turn
    expect((await play(b, id, 'e2e4', m.version)).error).toBe('not_your_turn');
    // white tries to move a black piece
    expect((await play(a, id, 'e7e5', m.version)).error).toBe('illegal_move');
    expect((await play(a, id, 'e2e5', m.version)).error).toBe('illegal_move');
  });

  it('refuses sockets without a session, from another origin, and malformed commands', async () => {
    const noCookie = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: base } });
    await expect(new Promise((_, rej) => noCookie.on('unexpected-response', (_q, r) => rej(r.statusCode)))).rejects.toBe(401);
    const a = await client('A');
    const evil = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: 'https://evil.example', cookie: a.cookie } });
    await expect(new Promise((_, rej) => evil.on('unexpected-response', (_q, r) => rej(r.statusCode)))).rejects.toBe(403);
    expect((await a.send({ type: 'room.create', tc: '5+3', color: 'w', extra: 1 })).error).toBe('unexpected_field');
    expect((await a.send({ type: 'room.create', tc: '7+7', color: 'w' })).error).toBe('invalid_field');
    expect((await a.send({ type: 'nope' })).error).toBe('unknown_type');
    const res = await fetch(`${base}/api/session`, { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' });
    expect(res.status).toBe(403);
  });

  it('rate-limits command floods', async () => {
    const a = await client('A');
    const acks = await Promise.all(Array.from({ length: 40 }, () => a.send({ type: 'session.sync' })));
    expect(acks.some((x) => x.error === 'rate_limited')).toBe(true);
    expect(acks.filter((x) => x.ok).length).toBeGreaterThanOrEqual(20);
  });
});

describe('clocks', () => {
  it('a move that arrives after the time limit loses on time; one just before it counts', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b, '3+2');
    clock.advance(179_999);
    const r = await play(a, id, 'e2e4', m.version);
    expect(r.ok).toBe(true);
    expect(r.match.clocks.w).toBe(1 + 2000);
    clock.advance(180_000);
    const late = await play(b, id, 'e7e5', r.match.version);
    expect(late.ok).toBe(false);
    expect(late.error).toBe('time_expired');
    expect(late.match.status).toBe('finished');
    expect(late.match.result).toBe('1-0');
    expect(late.match.reason).toBe('timeout');
    expect(late.match.moves).toHaveLength(1);
    const seen = await a.state(id, (x) => x.status === 'finished');
    expect(seen.clocks.b).toBe(0);
  });

  it('a flag against a side that cannot mate is a draw', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id } = await startInviteMatch(a, b, '3+2');
    // black is left with a bare king; white (to move) runs out of time
    await db.query(`UPDATE matches SET start_fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1' WHERE id = $1`, [id]);
    clock.advance(181_000);
    // white has a rook – black (bare king) cannot mate: draw
    expect(await app.service.flagCheck(id)).toBe(true);
    const fin = await a.state(id, (x) => x.status === 'finished');
    expect(fin.result).toBe('1/2-1/2');
    expect(fin.reason).toBe('timeout_insufficient');
  });
});

describe('fairness: lag compensation, dead positions, a vanished opponent', () => {
  it('gives back the network part of a move (at most 1 s per move), and only up to the per-game budget', async () => {
    await app.close();
    ({ app, base } = await startApp(db, clock, { lagBudgetMs: 1500 }));
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b, '5+3');
    clock.advance(5000);
    // the player thought 4.2 s; the other 0.8 s was the network
    const r1 = await a.send({ type: 'match.move', matchId: id, version: m.version, from: 'e2', to: 'e4', elapsedMs: 4200 });
    expect(r1.match.clocks.w).toBe(300_000 - 5000 + 800 + 3000);
    clock.advance(5000);
    // claims no thinking at all: capped at 1 s
    const r2 = await b.send({ type: 'match.move', matchId: id, version: r1.match.version, from: 'e7', to: 'e5', elapsedMs: 0 });
    expect(r2.match.clocks.b).toBe(300_000 - 5000 + 1000 + 3000);
    clock.advance(5000);
    // white has 0.7 s of its 1.5 s budget left
    const r3 = await a.send({ type: 'match.move', matchId: id, version: r2.match.version, from: 'g1', to: 'f3', elapsedMs: 0 });
    expect(r3.match.clocks.w).toBe(r1.match.clocks.w - 5000 + 700 + 3000);
    clock.advance(5000);
    // a client that sends no elapsed time gets nothing back; a slower client clock than the server's gives nothing either
    const r4 = await b.send({ type: 'match.move', matchId: id, version: r3.match.version, from: 'b8', to: 'c6' });
    expect(r4.match.clocks.b).toBe(r2.match.clocks.b - 5000 + 3000);
    clock.advance(5000);
    const r5 = await a.send({ type: 'match.move', matchId: id, version: r4.match.version, from: 'f1', to: 'c4', elapsedMs: 9000 });
    expect(r5.match.clocks.w).toBe(r3.match.clocks.w - 5000 + 3000);
  });

  it('gives back no more than the round trip the server measured, whatever the client claims', async () => {
    await app.close();
    ({ app, base } = await startApp(db, clock, { fixedRttMs: 50 }));
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b, '5+3');
    const before = app.service.stats.lagClaimsCapped;
    clock.advance(5000);
    // a fast line (50 ms) whose client says it thought for no time at all: 50 ms + 100 ms jitter, not 1 s
    const r1 = await a.send({ type: 'match.move', matchId: id, version: m.version, from: 'e2', to: 'e4', elapsedMs: 0 });
    expect(r1.match.clocks.w).toBe(300_000 - 5000 + 150 + 3000);
    expect(app.service.stats.lagClaimsCapped).toBe(before + 1);
    clock.advance(5000);
    // an honest claim within the round trip is given back in full and not counted
    const r2 = await b.send({ type: 'match.move', matchId: id, version: r1.match.version, from: 'e7', to: 'e5', elapsedMs: 4960 });
    expect(r2.match.clocks.b).toBe(300_000 - 5000 + 40 + 3000);
    expect(app.service.stats.lagClaimsCapped).toBe(before + 1);
  });

  it('measures the round trip on the socket itself (local line: almost nothing to give back)', async () => {
    await app.close();
    ({ app, base } = await startApp(db, clock, { fixedRttMs: undefined }));
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b, '5+3');
    clock.advance(5000);
    const r1 = await a.send({ type: 'match.move', matchId: id, version: m.version, from: 'e2', to: 'e4', elapsedMs: 0 });
    const back = r1.match.clocks.w - (300_000 - 5000 + 3000);
    expect(back).toBeGreaterThanOrEqual(100);
    expect(back).toBeLessThan(200);
  });

  it('a move that left in time is accepted though it arrives after the clock shows zero; the flag waits for it', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b, '3+2');
    clock.advance(180_500);
    expect(await app.service.flagCheck(id)).toBe(false); // within the grace
    const r = await a.send({ type: 'match.move', matchId: id, version: m.version, from: 'e2', to: 'e4', elapsedMs: 179_000 });
    expect(r.ok).toBe(true);
    expect(r.match.clocks.w).toBe(-500 + 1000 + 2000);
    clock.advance(180_500);
    expect(await app.service.flagCheck(id)).toBe(false);
    clock.advance(600);
    expect(await app.service.flagCheck(id)).toBe(true);
    const fin = await a.state(id, (x) => x.status === 'finished');
    expect(fin.result).toBe('1-0');
    expect(fin.reason).toBe('timeout');
  });

  it('a move that locks the pawns for good ends the game as a draw (dead position)', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    await db.query(`UPDATE matches SET start_fen = '8/8/1k6/p1p1p1p1/P1P1P3/6P1/3K4/8 w - - 0 1' WHERE id = $1`, [id]);
    const r = await play(a, id, 'g3g4', m.version);
    expect(r.ok).toBe(true);
    expect(r.match.status).toBe('finished');
    expect(r.match.result).toBe('1/2-1/2');
    expect(r.match.reason).toBe('dead_position');
  });

  it('when the opponent is gone for 45 s, the player still here can claim the win', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    const r = await play(a, id, 'e2e4', m.version);
    await b.close();
    const off = await a.waitFor((x) => x.type === 'presence' && x.online === false);
    expect(off.claimAt - off.serverNow).toBe(45_000);
    const early = await a.send({ type: 'match.claimAbandon', matchId: id, version: r.match.version, outcome: 'win' });
    expect(early.error).toBe('claim_too_early');
    expect(early.match.abandon.claimAt).toBe(off.claimAt);
    // the one who left cannot claim anything, and back online there is nothing to claim
    await b.connect();
    await a.waitFor((x) => x.type === 'presence' && x.online === true);
    clock.advance(60_000);
    const back = await a.send({ type: 'match.claimAbandon', matchId: id, version: r.match.version, outcome: 'win' });
    expect(back.error).toBe('opponent_online');
    expect(back.match.abandon).toBeUndefined();
    await b.close();
    await a.waitFor((x) => x.type === 'presence' && x.online === false && x.claimAt > off.claimAt);
    clock.advance(45_000);
    const won = await a.send({ type: 'match.claimAbandon', matchId: id, version: r.match.version, outcome: 'win' });
    expect(won.ok).toBe(true);
    expect(won.match.status).toBe('finished');
    expect(won.match.result).toBe('1-0');
    expect(won.match.reason).toBe('abandoned');
  });

  it('the player can take a draw instead; a side that cannot mate only gets a draw', async () => {
    const a = await client('A');
    const b = await client('B');
    const g1 = await startInviteMatch(a, b);
    await b.close();
    await a.waitFor((x) => x.type === 'presence' && x.online === false);
    clock.advance(45_000);
    const d = await a.send({ type: 'match.claimAbandon', matchId: g1.id, version: g1.a.version, outcome: 'draw' });
    expect(d.match.result).toBe('1/2-1/2');
    expect(d.match.reason).toBe('abandoned_draw');

    await b.connect();
    const c = await client('C');
    const g2 = await startInviteMatch(c, b);
    await db.query(`UPDATE matches SET start_fen = '4k3/8/8/8/8/8/8/R3K3 w - - 0 1' WHERE id = $1`, [g2.id]);
    await c.close();
    await b.waitFor((x) => x.type === 'presence' && x.online === false && x.matchId === g2.id);
    clock.advance(45_000);
    // black has a bare king: asking for the win gives a draw
    const w = await b.send({ type: 'match.claimAbandon', matchId: g2.id, version: g2.b.version, outcome: 'win' });
    expect(w.match.result).toBe('1/2-1/2');
    expect(w.match.reason).toBe('abandoned_draw');
  });
});

describe('promotion, draws, resignation, rematch', () => {
  it('requires a promotion piece and applies it', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    await db.query(`UPDATE matches SET start_fen = 'k7/4P3/8/8/8/8/8/4K3 w - - 0 1' WHERE id = $1`, [id]);
    expect((await play(a, id, 'e7e8', m.version)).error).toBe('promotion_required');
    expect((await play(a, id, 'e1e2q', m.version)).error).toBe('illegal_move');
    const ok = await play(a, id, 'e7e8n', m.version);
    expect(ok.ok).toBe(true);
    expect(ok.match.moves[0].san).toBe('e8=N');
  });

  it('draw offer → decline, offer → accept', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    const o1 = await a.send({ type: 'match.offerDraw', matchId: id, version: m.version });
    expect(o1.match.drawOffer).toBe('w');
    expect((await a.send({ type: 'match.acceptDraw', matchId: id, version: o1.match.version })).error).toBe('no_draw_offer');
    const seen = await b.state(id, (x) => x.drawOffer === 'w');
    const d = await b.send({ type: 'match.declineDraw', matchId: id, version: seen.version });
    expect(d.match.drawOffer).toBeNull();
    const o2 = await a.send({ type: 'match.offerDraw', matchId: id, version: d.match.version });
    const acc = await b.send({ type: 'match.acceptDraw', matchId: id, version: o2.match.version });
    expect(acc.match.result).toBe('1/2-1/2');
    expect(acc.match.reason).toBe('agreement');
  });

  it('a move clears a pending draw offer; threefold repetition can be claimed', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    let v = (await a.send({ type: 'match.offerDraw', matchId: id, version: m.version })).match.version;
    const cycle: [Client, string][] = [[a, 'g1f3'], [b, 'g8f6'], [a, 'f3g1'], [b, 'f6g8']];
    let last: any;
    for (let i = 0; i < 2; i++)
      for (const [c, uci] of cycle) {
        last = await play(c, id, uci, v);
        expect(last.ok, last.error).toBe(true);
        expect(last.match.drawOffer).toBeNull();
        v = last.match.version;
      }
    const wView = await a.state(id, (x) => x.version === v);
    expect(wView.claims).toContain('threefold_repetition');
    expect((await b.send({ type: 'match.claimDraw', matchId: id, version: v, claim: 'threefold_repetition' })).error).toBe('not_your_turn');
    const cl = await a.send({ type: 'match.claimDraw', matchId: id, version: v, claim: 'threefold_repetition' });
    expect(cl.match.reason).toBe('threefold_repetition');
  });

  it('resignation ends the game; a rematch starts when both confirm, colours swapped', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    const res = await b.send({ type: 'match.resign', matchId: id, version: m.version });
    expect(res.match.result).toBe('1-0');
    expect(res.match.reason).toBe('resignation');
    expect((await b.send({ type: 'match.resign', matchId: id, version: res.match.version })).error).toBe('not_active');
    const r1 = await a.send({ type: 'match.rematch', matchId: id });
    expect(r1.match.rematch).toEqual({ you: true, opponent: false });
    expect(r1.match.nextMatchId).toBeNull();
    const r2 = await b.send({ type: 'match.rematch', matchId: id });
    const next = r2.match.nextMatchId;
    expect(next).toBeTruthy();
    const nb = await b.state(next, (x) => x.status === 'active');
    const na = await a.state(next, (x) => x.status === 'active');
    expect(na.you).toBe('b');
    expect(nb.you).toBe('w');
    expect(nb.moves).toHaveLength(0);
  });
});

describe('matchmaking', () => {
  it('joins, shows waiting, cancels; two players with the same time control are paired', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const c = await client('C', true);
    expect((await a.send({ type: 'queue.join', tc: '5+3' })).queued).toBe('5+3');
    expect((await a.send({ type: 'queue.join', tc: '5+3' })).error).toBe('already_queued');
    expect((await a.send({ type: 'room.create', tc: '5+3', color: 'w' })).error).toBe('already_queued');
    expect((await a.send({ type: 'queue.leave' })).queued).toBeNull();
    expect((await a.send({ type: 'session.sync' })).queued).toBeNull();
    expect((await a.send({ type: 'queue.join', tc: '3+2' })).error).toBe('invalid_field'); // not a queue time control
    // ranked play needs an account: a guest is told so
    const guest = await client('Guest');
    expect((await guest.send({ type: 'queue.join', tc: '5+3' })).error).toBe('account_required');

    await a.send({ type: 'queue.join', tc: '10+0' });
    await c.send({ type: 'queue.join', tc: '5+3' }); // different time control: no pairing
    await b.send({ type: 'queue.join', tc: '10+0' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    const id = pa.match.id;
    expect(pa.match.status).toBe('pending');
    expect(pa.match.tc.id).toBe('10+0');
    const pb = await b.state(id);
    // both clients send ready automatically → the same match flow as invites
    await a.send({ type: 'match.ready', matchId: id, version: pb.version });
    const st = await b.send({ type: 'match.ready', matchId: id, version: pb.version + 1 });
    expect(st.match.status).toBe('active');
    expect(new Set([st.match.you, (await a.state(id, (x) => x.status === 'active')).you])).toEqual(new Set(['w', 'b']));
    expect((await c.send({ type: 'session.sync' })).queued).toBe('5+3');
    // no second queue / room while in a match
    expect((await a.send({ type: 'queue.join', tc: '5+3' })).error).toBe('already_in_match');
    expect((await b.send({ type: 'room.create', tc: '5+3', color: 'w' })).error).toBe('already_in_match');
  });

  it('when the opponent leaves before being ready, the other is told and can search again', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    await a.send({ type: 'queue.join', tc: '5+3' });
    await b.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    await b.send({ type: 'match.leave', matchId: pa.match.id });
    const gone = await a.state(pa.match.id, (x) => x.status === 'cancelled');
    expect(gone.reason).toBe('opponent_left');
    expect((await a.send({ type: 'queue.join', tc: '5+3' })).ok).toBe(true);
  });

  it('calls a paired match off when a side never gets ready', async () => {
    await app.close();
    ({ app, base } = await startApp(db, undefined, { readyTimeoutMs: 300 }));
    const a = await client('A', true);
    const b = await client('B', true);
    await a.send({ type: 'queue.join', tc: '5+3' });
    await b.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    await a.send({ type: 'match.ready', matchId: pa.match.id, version: pa.match.version });
    const gone = await a.state(pa.match.id, (x) => x.status === 'cancelled', 3000);
    expect(gone.reason).toBe('opponent_left');
  });
});

describe('ranked rating (MMR)', () => {
  /** Pairs two players in the ranked queue and starts the match; returns who is white. */
  async function rankedMatch(a: Client, b: Client, not?: string) {
    await a.send({ type: 'queue.join', tc: '5+3' });
    await b.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue' && x.match.status === 'pending' && x.match.id !== not);
    const id = pa.match.id;
    expect(pa.match.rated).toBe(true);
    await a.send({ type: 'match.ready', matchId: id, version: pa.match.version });
    const st = await b.send({ type: 'match.ready', matchId: id, version: pa.match.version + 1 });
    expect(st.match.status).toBe('active');
    const white = st.match.you === 'w' ? b : a;
    const black = white === a ? b : a;
    return { id, white, black, version: st.match.version };
  }

  it('new players start at 1000; a decisive ranked game moves both ratings once, in opposite directions', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    expect((await a.send({ type: 'session.sync' })).rating).toEqual({ mmr: 1000, peak: 1000, games: 0, wins: 0, losses: 0, draws: 0 });
    const { id, white, black, version } = await rankedMatch(a, b);
    let v = version;
    for (const [c, uci] of [[white, 'f2f3'], [black, 'e7e5'], [white, 'g2g4'], [black, 'd8h4']] as [Client, string][]) {
      const r = await play(c, id, uci, v);
      expect(r.ok, r.error).toBe(true);
      v = r.match.version;
    }
    const fw = await white.state(id, (m) => m.status === 'finished');
    const fb = await black.state(id, (m) => m.status === 'finished');
    expect(fb.result).toBe('0-1');
    // equal ratings, provisional K = 40: +20 / −20
    expect(fb.rating).toEqual({ w: { before: 1000, after: 980 }, b: { before: 1000, after: 1020 } });
    expect(fb.myRating).toEqual({ mmr: 1020, peak: 1020, games: 1, wins: 1, losses: 0, draws: 0 });
    expect(fw.myRating).toEqual({ mmr: 980, peak: 1000, games: 1, wins: 0, losses: 1, draws: 0 });
    // the same final state asked again (refresh / reconnect) changes nothing
    await white.send({ type: 'match.sync', matchId: id });
    expect((await black.send({ type: 'session.sync' })).rating).toEqual({ mmr: 1020, peak: 1020, games: 1, wins: 1, losses: 0, draws: 0 });
    const rows = await db.query('SELECT mmr, peak_mmr, rated_games FROM players ORDER BY mmr');
    expect(rows.rows).toEqual([{ mmr: 980, peak_mmr: 1000, rated_games: 1 }, { mmr: 1020, peak_mmr: 1020, rated_games: 1 }]);
  });

  it('a resignation is rated; a loss after a win keeps the peak', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    let m = await rankedMatch(a, b);
    let r = await play(m.white, m.id, 'e2e4', m.version);
    r = await play(m.black, m.id, 'e7e5', r.match.version);
    // white resigns → black +20
    await m.white.send({ type: 'match.resign', matchId: m.id, version: r.match.version });
    const loser = m.white;
    const winner = m.black;
    await winner.state(m.id, (x) => x.status === 'finished');
    expect((await winner.send({ type: 'session.sync' })).rating.mmr).toBe(1020);
    // second game: the former winner now loses (resigns after both moved)
    m = await rankedMatch(winner, loser, m.id);
    r = await play(m.white, m.id, 'd2d4', m.version);
    r = await play(m.black, m.id, 'd7d5', r.match.version);
    await winner.send({ type: 'match.resign', matchId: m.id, version: r.match.version });
    await winner.state(m.id, (x) => x.status === 'finished');
    const after = (await winner.send({ type: 'session.sync' })).rating;
    expect(after.mmr).toBeLessThan(1020);
    expect(after.peak).toBe(1020); // cosmetics follow the peak, so they stay open
    expect(after.games).toBe(2);
    // the record behind the ranked menu: one win, one loss (win rate counts draws too)
    expect([after.wins, after.losses, after.draws]).toEqual([1, 1, 0]);
  });

  it('a game resigned before both sides moved is aborted: no rating change', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const m = await rankedMatch(a, b);
    await m.black.send({ type: 'match.resign', matchId: m.id, version: m.version });
    const f = await m.white.state(m.id, (x) => x.status === 'finished');
    expect(f.rating).toEqual({ aborted: true });
    expect((await a.send({ type: 'session.sync' })).rating).toEqual({ mmr: 1000, peak: 1000, games: 0, wins: 0, losses: 0, draws: 0 });
  });

  it('friend (invite) games are not rated', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const { id, a: start } = await startInviteMatch(a, b);
    expect(start.rated).toBe(false);
    let v = start.version;
    for (const [c, uci] of [[a, 'f2f3'], [b, 'e7e5'], [a, 'g2g4'], [b, 'd8h4']] as [Client, string][]) v = (await play(c, id, uci, v)).match.version;
    const f = await a.state(id, (m) => m.status === 'finished');
    expect(f.rating).toBeNull();
    expect((await a.send({ type: 'session.sync' })).rating.games).toBe(0);
  });

  it('a ranked game lost on time is rated', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const m = await rankedMatch(a, b);
    let r = await play(m.white, m.id, 'e2e4', m.version);
    r = await play(m.black, m.id, 'e7e5', r.match.version);
    clock.advance(301_000 + 3000); // white's clock runs out
    const late = await play(m.white, m.id, 'g1f3', r.match.version);
    expect(late.error).toBe('time_expired');
    const f = await m.black.state(m.id, (x) => x.status === 'finished');
    expect(f.reason).toBe('timeout');
    expect(f.rating.b.after).toBe(1020);
  });
});

describe('quick phrases', () => {
  it('passes a phrase id to the opponent only, refuses free text, outsiders and floods', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const { id } = await startInviteMatch(a, b);
    const ok = await a.send({ type: 'match.say', matchId: id, phrase: 'good_luck' });
    expect(ok.ok).toBe(true);
    const got = await b.waitFor((m) => m.type === 'phrase');
    expect(got).toMatchObject({ type: 'phrase', matchId: id, phrase: 'good_luck' });
    expect(Object.keys(got).sort()).toEqual(['matchId', 'phrase', 'type']);
    // never echoed back to the sender
    await expect(a.waitFor((m) => m.type === 'phrase', 300)).rejects.toBeTruthy();
    // free text, an unknown id, an extra field
    expect((await a.send({ type: 'match.say', matchId: id, phrase: 'you are bad' })).error).toBe('invalid_field');
    expect((await a.send({ type: 'match.say', matchId: id, phrase: 'thanks', text: 'hi' })).error).toBe('unexpected_field');
    // one phrase every three seconds per player
    expect((await a.send({ type: 'match.say', matchId: id, phrase: 'thanks' })).error).toBe('too_soon');
    clock.advance(3000);
    expect((await a.send({ type: 'match.say', matchId: id, phrase: 'thanks' })).ok).toBe(true);
    // the other side has its own allowance
    expect((await b.send({ type: 'match.say', matchId: id, phrase: 'thanks' })).ok).toBe(true);
    // not a member: refused, and nothing reaches the players
    expect((await c.send({ type: 'match.say', matchId: id, phrase: 'oops' })).error).toBe('not_a_member');
    // after the game: still allowed ("good game", "rematch")
    await a.send({ type: 'match.resign', matchId: id, version: (await a.send({ type: 'match.sync', matchId: id })).match.version });
    clock.advance(3000);
    expect((await b.send({ type: 'match.say', matchId: id, phrase: 'well_played' })).ok).toBe(true);
    await a.waitFor((m) => m.type === 'phrase' && m.phrase === 'well_played');
  });

  it('refuses a phrase in a room nobody else is in yet', async () => {
    const a = await client('A');
    const room = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    expect((await a.send({ type: 'match.say', matchId: room.match.id, phrase: 'hello' })).error).toBe('not_now');
  });
});

describe('disconnects and restarts', () => {
  it('a reconnecting player gets the same colour, position, history and a clock that kept running', async () => {
    const a = await client('A');
    const b = await client('B');
    const { id, a: m } = await startInviteMatch(a, b);
    const r = await play(a, id, 'e2e4', m.version);
    await b.close();
    const off = await a.waitFor((x) => x.type === 'presence' && x.online === false);
    expect(off.matchId).toBe(id);
    clock.advance(7000);
    const w = await b.connect();
    expect(w.match.id).toBe(id);
    expect(w.match.you).toBe('b');
    expect(w.match.moves.map((x: any) => x.uci)).toEqual(['e2e4']);
    expect(w.match.version).toBe(r.match.version);
    expect(w.match.clocks.b).toBe(300_000 - 7000);
    expect(w.match.clocks.running).toBe('b');
    await a.waitFor((x) => x.type === 'presence' && x.online === true);
  });

  it('restores active matches after a server restart (repetition history included) with the clocks paused while it was down', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const d = await client('D');
    const g1 = await startInviteMatch(a, b);
    const g2 = await startInviteMatch(c, d, '3+2');
    let v = g1.a.version;
    for (const [cl, uci] of [[a, 'g1f3'], [b, 'g8f6'], [a, 'f3g1'], [b, 'f6g8'], [a, 'g1f3'], [b, 'g8f6'], [a, 'f3g1']] as [Client, string][]) {
      const res = await play(cl, g1.id, uci, v);
      v = res.match.version;
    }
    clock.advance(10_000); // game 2: white thinks for 10 s before the server stops
    await Promise.all(clients.map((x) => x.close()));
    await app.close();

    clock.advance(200_000); // longer than game 2's whole clock: nobody could play meanwhile, so it does not count
    ({ app, base } = await startApp(db, clock));
    await b.connect(base);
    expect(b.welcome.match.id).toBe(g1.id);
    expect(b.welcome.match.status).toBe('active');
    expect(b.welcome.match.moves).toHaveLength(7);
    // f6g8 now reaches the start position for the third time → black may claim
    const r = await play(b, g1.id, 'f6g8', v);
    expect(r.ok, r.error).toBe(true);
    await a.connect(base);
    expect(a.welcome.match.claims).toContain('threefold_repetition');

    await c.connect(base);
    expect(c.welcome.match.id).toBe(g2.id);
    expect(c.welcome.match.status).toBe('active');
    expect(c.welcome.match.clocks.w).toBe(180_000 - 10_000);
    // the abandon wait starts at the restart, not when the server stopped
    expect(c.welcome.match.abandon.claimAt).toBe(clock.t + 45_000);
  });

  it('finishes a game whose clock ran out while another process kept the cluster up', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await startInviteMatch(a, b, '3+2');
    // a second process is alive the whole time: no outage, the clock runs on
    const other = await startApp(db, clock, { heartbeatMs: 100 });
    await Promise.all(clients.map((x) => x.close()));
    await app.close();
    clock.advance(200_000);
    ({ app, base } = await startApp(db, clock));
    await other.app.close();
    await a.connect(base);
    expect(a.welcome.match).toBeNull();
    const fin = await a.send({ type: 'match.sync', matchId: g.id });
    expect(fin.match.status).toBe('finished');
    expect(fin.match.reason).toBe('timeout');
    expect(fin.match.result).toBe('0-1');
  });
});

describe('the iOS app (bearer token instead of the cookie)', () => {
  const APP = 'capacitor://localhost';
  let appApp: App;
  let appBase: string;
  beforeEach(async () => {
    ({ app: appApp, base: appBase } = await startApp(db, clock, { appOrigins: [APP] }));
  });
  afterEach(async () => {
    await appApp.close();
  });

  const session = (token?: string) =>
    fetch(`${appBase}/api/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: APP, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ name: 'Appy', civ: 'egyptian' }),
    });
  const socket = (protocols: string[], origin = APP) =>
    new Promise<{ ws: WebSocket; welcome: any }>((resolve, reject) => {
      const ws = new WebSocket(appBase.replace('http', 'ws') + '/ws', protocols, { headers: { origin } });
      ws.on('message', (d) => {
        const m = JSON.parse(String(d));
        if (m.type === 'welcome') resolve({ ws, welcome: m });
      });
      ws.on('unexpected-response', (_q, r) => reject(r.statusCode));
      ws.on('error', reject);
    });

  it('answers the CORS preflight for the app only', async () => {
    const pre = await fetch(`${appBase}/api/session`, { method: 'OPTIONS', headers: { origin: APP } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(APP);
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
    expect((await fetch(`${appBase}/api/session`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('lets the app send its token to every endpoint it calls (browsers check the preflight)', async () => {
    for (const path of ['/api/session', '/api/leaderboard', '/api/progress', '/api/account']) {
      const pre = await fetch(`${appBase}${path}`, { method: 'OPTIONS', headers: { origin: APP, 'access-control-request-headers': 'authorization' } });
      expect(pre.status, path).toBe(204);
      expect(pre.headers.get('access-control-allow-origin'), path).toBe(APP);
      expect(pre.headers.get('access-control-allow-headers') ?? '', path).toContain('authorization');
    }
  });

  it('gives the app a token (no cookie), keeps the player on that token, and opens the socket with it', async () => {
    const first = await session();
    expect(first.headers.get('set-cookie')).toBeNull();
    expect(first.headers.get('access-control-allow-origin')).toBe(APP);
    const { player, token }: any = await first.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const again: any = await (await session(token)).json();
    expect(again.player.id).toBe(player.id);
    expect(again.token).toBeUndefined();

    const { ws, welcome } = await socket(['cc.v1', `cc.auth.${token}`]);
    expect(ws.protocol).toBe('cc.v1');
    expect(welcome.you.id).toBe(player.id);
    ws.close();
  });

  it('refuses an app socket without a valid token, and a token from another origin', async () => {
    await expect(socket(['cc.v1'])).rejects.toBe(401);
    await expect(socket(['cc.v1', 'cc.auth.not-a-real-token-0000000000'])).rejects.toBe(401);
    const { token }: any = await (await session()).json();
    await expect(socket(['cc.v1', `cc.auth.${token}`], 'https://evil.example')).rejects.toBe(403);
    // the web page's own origin still needs its cookie: a token in the subprotocol is not accepted there
    await expect(socket(['cc.v1', `cc.auth.${token}`], appBase)).rejects.toBe(401);
  });
});

describe('spectators', () => {
  it('a watch code opens a read-only view that runs behind the game; players see how many watch', async () => {
    const a = await client('Alice');
    const b = await client('Bora');
    const s = await client('Sena');
    const { id, a: ma } = await startInviteMatch(a, b);
    expect(ma.watch).toMatchObject({ open: true, youAllow: true, count: 0 });
    const code = ma.watch.code as string;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    // the same code for both players, and not the invite code
    expect((await b.state(id)).watch.code).toBe(code);
    const w = await s.send({ type: 'match.watch', code: `${code.slice(0, 5)}-${code.slice(5).toLowerCase()}` });
    expect(w).toMatchObject({ ok: true, watching: id, delayMs: 150 });
    expect(w.match).toBeFalsy(); // the first picture comes after the delay, like every later one
    const count = await a.waitFor((m) => m.type === 'spectators' && m.count === 1);
    expect(count).toMatchObject({ matchId: id, count: 1 });
    await b.waitFor((m) => m.type === 'spectators' && m.count === 1);
    const first = await s.state(id);
    expect(first.role).toBe('spectator');
    expect(first.you).toBeNull();
    expect(first.creator.id).toBe('creator');
    expect(first.opponent.id).toBe('opponent');
    expect(first.white).toBe('creator');
    expect(first.watch).toBeUndefined();
    expect(first.inviteCode).toBeUndefined();
    expect(first.myRating).toBeUndefined();
    expect(JSON.stringify(first)).not.toContain(a.welcome.you.id);
    expect(JSON.stringify(first)).not.toContain(b.welcome.you.id);
    // a move reaches the spectator only after the delay
    const t0 = Date.now();
    await play(a, id, 'e2e4', ma.version);
    const after = await s.state(id, (m) => m.moves.length === 1);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(140);
    expect(after.moves[0].san).toBe('e4');
    // read only: no seat, no commands
    expect((await s.send({ type: 'match.move', matchId: id, version: after.version, from: 'e7', to: 'e5' })).error).toBe('not_a_member');
    expect((await s.send({ type: 'match.resign', matchId: id, version: after.version })).error).toBe('not_a_member');
    expect((await s.send({ type: 'match.say', matchId: id, phrase: 'hello' })).error).toBe('not_a_member');
    expect((await s.send({ type: 'match.sync', matchId: id })).error).toBe('not_a_member');
    // leaving lowers the count
    expect((await s.send({ type: 'match.unwatch', matchId: id })).ok).toBe(true);
    await a.waitFor((m) => m.type === 'spectators' && m.count === 0);
  });

  it('refuses wrong codes, the players themselves, finished games, and too many spectators', async () => {
    const a = await client('A');
    const b = await client('B');
    const s = await client('S');
    const { id, code: invite, a: ma } = await startInviteMatch(a, b);
    const code = ma.watch.code as string;
    expect((await s.send({ type: 'match.watch', code: 'ZZZZZZZZZZ' })).error).toBe('watch_invalid');
    expect((await s.send({ type: 'match.watch', code: invite })).error).toBe('watch_invalid');
    expect((await s.send({ type: 'match.watch', code: 'bad code!' })).error).toBe('invalid_field');
    expect((await a.send({ type: 'match.watch', code })).error).toBe('watch_own_match');
    // a player in a game of their own cannot watch another
    const c = await client('C');
    const d = await client('D');
    await startInviteMatch(c, d);
    expect((await c.send({ type: 'match.watch', code })).error).toBe('already_in_match');
    // the cap (lowered for the test)
    await app.close();
    ({ app, base } = await startApp(db, clock, { maxSpectators: 1 }));
    for (const x of [a, b, s, c]) await x.connect(base);
    expect((await s.send({ type: 'match.watch', code })).ok).toBe(true);
    const e = await client('E');
    expect((await e.send({ type: 'match.watch', code })).error).toBe('watch_full');
    // over: nothing to watch any more
    const v = (await a.send({ type: 'match.sync', matchId: id })).match;
    await a.send({ type: 'match.resign', matchId: id, version: v.version });
    expect((await e.send({ type: 'match.watch', code })).error).toBe('watch_invalid');
    expect((await a.send({ type: 'match.sync', matchId: id })).match.watch).toBeUndefined();
  });

  it('either player can close the match to spectators: those watching are sent away, new ones refused', async () => {
    const a = await client('A');
    const b = await client('B');
    const s = await client('S');
    const { id, a: ma } = await startInviteMatch(a, b);
    const code = ma.watch.code as string;
    await s.send({ type: 'match.watch', code });
    await s.state(id);
    const closed = await b.send({ type: 'match.spectators', matchId: id, allow: false });
    expect(closed.ok).toBe(true);
    expect(closed.match.watch).toMatchObject({ open: false, youAllow: false });
    expect(await s.waitFor((m) => m.type === 'watch_end')).toMatchObject({ matchId: id, reason: 'closed' });
    const seenByA = await a.state(id, (m) => m.watch?.open === false);
    expect(seenByA.watch.youAllow).toBe(true);
    await a.waitFor((m) => m.type === 'spectators' && m.count === 0);
    expect((await s.send({ type: 'match.watch', code })).error).toBe('watch_closed');
    // the other player cannot open it again: it opens when the one who closed it allows it
    await a.send({ type: 'match.spectators', matchId: id, allow: true });
    expect((await s.send({ type: 'match.watch', code })).error).toBe('watch_closed');
    await b.send({ type: 'match.spectators', matchId: id, allow: true });
    expect((await s.send({ type: 'match.watch', code })).ok).toBe(true);
    // outsiders cannot change it
    expect((await s.send({ type: 'match.spectators', matchId: id, allow: false })).error).toBe('not_a_member');
  });

  it('a spectator who disconnects stops counting; spectators follow the players into the rematch', async () => {
    const a = await client('A');
    const b = await client('B');
    const s = await client('S');
    const t = await client('T');
    const { id, a: ma } = await startInviteMatch(a, b);
    const code = ma.watch.code as string;
    await s.send({ type: 'match.watch', code });
    await t.send({ type: 'match.watch', code });
    await a.waitFor((m) => m.type === 'spectators' && m.count === 2);
    await t.close();
    await a.waitFor((m) => m.type === 'spectators' && m.count === 1);
    await a.send({ type: 'match.resign', matchId: id, version: ma.version });
    await s.state(id, (m) => m.status === 'finished');
    await a.send({ type: 'match.rematch', matchId: id });
    const r = await b.send({ type: 'match.rematch', matchId: id });
    const next = (await b.state(id, (m) => !!m.nextMatchId)).nextMatchId ?? r.match.nextMatchId;
    const seen = await s.state(next, (m) => m.status === 'active');
    expect(seen.role).toBe('spectator');
    const na = await a.state(next);
    expect(na.watch.count).toBe(1);
    expect(na.watch.code).not.toBe(code);
  });
});

describe('privacy', () => {
  it('never logs session tokens, cookies, invite or watch codes', async () => {
    const lines: string[] = [];
    const orig = console.log;
    const { setQuiet } = await import('../../server/log');
    setQuiet(false);
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    try {
      const a = await client('Secretname');
      const b = await client('B');
      const { id, code, a: m } = await startInviteMatch(a, b);
      await b.send({ type: 'room.join', code: 'ZZZZZZZZ' });
      await play(a, id, 'e2e4', m.version);
      await b.send({ type: 'match.say', matchId: id, phrase: 'nice_move' });
      await b.send({ type: 'match.say', matchId: id, phrase: 'oops' }); // too soon: rejected, and logged without the phrase
      const watcher = await client('W');
      await watcher.send({ type: 'match.watch', code: m.watch.code });
      await watcher.send({ type: 'match.watch', code: 'QQQQQQQQQQ' });
      await a.send({ type: 'match.resign', matchId: id, version: m.version + 1 });
      const text = lines.join('\n');
      expect(text).not.toContain(m.watch.code);
      expect(text).not.toContain('QQQQQQQQQQ');
      expect(lines.length).toBeGreaterThan(3);
      expect(text).not.toContain(code);
      expect(text).not.toContain(a.cookie.split('=')[1]);
      expect(text).not.toContain('Secretname');
      expect(text).not.toContain('ZZZZZZZZ');
      expect(text).not.toContain('nice_move');
      expect(text).not.toContain('oops');
      for (const l of lines) expect(Object.keys(JSON.parse(l)).every((k) => ['t', 'event', 'matchId', 'code', 'n'].includes(k))).toBe(true);
    } finally {
      console.log = orig;
      setQuiet(true);
    }
  });
});
