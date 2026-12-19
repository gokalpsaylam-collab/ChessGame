/**
 * Accounts against a real server + PostgreSQL: sign-up with an e-mail address and a phone number and a
 * password, one account per address / number, sign-in on another device, the password rules and
 * limits, adding / changing addresses, signing out, deleting, the cloud save, the archive, data export,
 * blocking and reporting.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play, TEST_PASSWORD, TEST_DB } from './helpers';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { normalizeEmail, normalizePhone, maskPhone, maskEmail, parseIdentifier, hashPassword, verifyPassword } from '../../server/auth';
import { mergeCloudSaves, normalizeCloudSave } from '../../src/online/cloudSave';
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
let phoneSeq = 0;
/** A fresh mobile number for each sign-up that does not name one. */
const nextPhone = () => `0532 900 ${String(Math.floor(phoneSeq / 100) % 100).padStart(2, '0')} ${String(phoneSeq++ % 100).padStart(2, '0')}`;
const signup = (c: Client, email: string, password = TEST_PASSWORD, extra: Record<string, unknown> = {}) =>
  c.api('POST', '/api/auth/signup', { email, phone: nextPhone(), password, ...extra });
const login = (c: Client, id: string, password = TEST_PASSWORD) => c.api('POST', '/api/auth/login', { id, password });

/** A minimal cloud save (what the clients send). */
function save(over: { updatedAt?: number; username?: string; single?: number; awards?: { achievementId: string; tier: number; points: number; at: string }[]; counters?: Record<string, number>; solved?: Record<string, boolean>; processed?: string[] } = {}) {
  return {
    v: 1,
    updatedAt: over.updatedAt ?? 1000,
    profile: { username: over.username ?? 'Ali', civ: 'roman', avatar: 2, look: { board: 'classic', hall: 'classic', pieces: 'ivory-ebony' }, menuThemeId: 'endless-observatory', ranks: {}, onboarded: true, createdAt: '2026-01-01T00:00:00.000Z' },
    stats: { matches: 3, victories: 2, defeats: 1, draws: 0, checkmates: 1 },
    history: [{ at: '2026-01-02T10:00:00.000Z', mode: 'single', civ: 'roman', opponentCiv: 'turkish', color: 'w', outcome: 'victory', reason: 'checkmate', moves: 30, points: 12 }],
    progress: { points: { tutorial: 20, single: over.single ?? 50, vs: 0 }, awards: over.awards ?? [], counters: over.counters ?? {}, sets: {}, lessons: { castle: 1 }, processed: over.processed ?? ['r1'], unlocksSeen: [] },
    puzzles: { solved: over.solved ?? {} },
  };
}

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

/** Finishes a game between two connected players (white resigns after one move each). */
async function finishedGame(a: Client, b: Client) {
  const g = await startInviteMatch(a, b);
  let v = (await play(a, g.id, 'e2e4', g.a.version)).match.version;
  v = (await play(b, g.id, 'e7e5', v)).match.version;
  await a.send({ type: 'match.resign', matchId: g.id, version: v });
  await b.state(g.id, (m) => m.status === 'finished');
  return g;
}

describe('addresses and passwords', () => {
  it('normalises phone numbers and e-mail addresses, tells them apart, and masks them', () => {
    expect(normalizePhone('+90 532 123 45 67')).toEqual({ e164: '+905321234567', country: 'TR' });
    expect(normalizePhone('+1 (415) 555-2671')?.e164).toBe('+14155552671');
    expect(normalizePhone('0532 123 45 67')?.e164).toBe('+905321234567'); // read as Turkish without "+"
    expect(normalizePhone('(415) 555-2671', 'US')?.e164).toBe('+14155552671');
    expect(normalizePhone('+90 212 123 45 67')).toBeNull(); // a landline
    expect(normalizePhone('+90 532')).toBeNull();
    expect(normalizeEmail('  Ali.Veli@Example.COM ')).toBe('ali.veli@example.com');
    expect(normalizeEmail('a..b@example.com')).toBeNull();
    expect(parseIdentifier('Ali@Example.com')).toEqual({ kind: 'email', value: 'ali@example.com' });
    expect(parseIdentifier('0532 123 45 67')).toEqual({ kind: 'phone', value: '+905321234567' });
    expect(parseIdentifier('ali')).toBeNull();
    expect(maskPhone('+905321234567')).toBe('+90 ••• 45 67');
    expect(maskEmail('ali@example.com')).toBe('a•••@example.com');
  });

  it('keeps only a salted scrypt hash and checks it', async () => {
    const h = await hashPassword('şifre-1234');
    expect(h).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(h).not.toContain('şifre');
    expect(await hashPassword('şifre-1234')).not.toBe(h); // a new salt each time
    expect(await verifyPassword('şifre-1234', h)).toBe(true);
    expect(await verifyPassword('şifre-1235', h)).toBe(false);
    expect(await verifyPassword('şifre-1234', null)).toBe(false);
    expect(await verifyPassword(undefined, h)).toBe(false);
  });
});

describe('sign-up and sign-in', () => {
  it('signs a guest up with an e-mail address, a phone number and a password; the guest keeps its id and becomes the account', async () => {
    const a = await client('Alice');
    const before = a.welcome.you.id;
    const r = await signup(a, 'Alice@Example.com', TEST_PASSWORD, { phone: '0532 000 11 22' });
    expect(r.body).toMatchObject({ result: 'account_created', account: { email: 'a•••@example.com', phone: '+90 ••• 11 22' } });
    const s = await a.api('GET', '/api/session');
    expect(s.body.player.id).toBe(before);
    expect(s.body.account.email).toBe('a•••@example.com');
    const row = (await db.query('SELECT email, phone, password_hash FROM players WHERE id = $1', [before])).rows[0];
    expect(row).toMatchObject({ email: 'alice@example.com', phone: '+905320001122' });
    expect(row.password_hash).not.toContain(TEST_PASSWORD);
    expect((await signup(a, 'other@example.com')).body.error).toBe('already_signed_in');
  });

  it('needs both the e-mail address and the phone number; each is used once and may be changed later', async () => {
    const a = await client('A');
    const up = (c: Client, body: Record<string, unknown>) => c.api('POST', '/api/auth/signup', { password: TEST_PASSWORD, ...body });
    expect((await up(a, { phone: '0532 000 11 33' })).body.error).toBe('invalid_email');
    expect((await up(a, { email: 'a@example.com' })).body.error).toBe('invalid_phone');
    expect((await up(a, { email: 'a@example.com', phone: 'b@example.com' })).body.error).toBe('invalid_phone');
    expect((await up(a, { email: '0532 000 11 33', phone: '0532 000 11 33' })).body.error).toBe('invalid_email');
    expect((await up(a, { id: 'a@example.com' })).body.error).toBe('invalid_email');
    expect((await up(a, { email: 'a@example.com', phone: '0532 000 11 33' })).body.account).toMatchObject({ phone: '+90 ••• 11 33', email: 'a•••@example.com' });
    const add = (c: Client, kind: string, value: string, password = TEST_PASSWORD) => c.api('POST', '/api/account/contact', { kind, value, password });
    expect((await add(a, 'email', 'a2@example.com', 'wrong pass 1')).body.error).toBe('wrong_password');
    expect((await add(a, 'email', 'not-an-address')).body.error).toBe('invalid_email');
    // changing the address replaces it
    expect((await add(a, 'email', 'a2@example.com')).body.account.email).toBe('a•••@example.com');
    expect((await db.query('SELECT email FROM players WHERE id = $1', [a.welcome.you.id])).rows[0].email).toBe('a2@example.com');
    expect((await add(a, 'email', 'a2@example.com')).body.error).toBe('same_address');
    // a number or an address in use cannot open or join another account
    const b = await client('B');
    expect((await up(b, { email: 'b@example.com', phone: '+905320001133' })).body.error).toBe('phone_taken');
    expect((await up(b, { email: 'A2@example.com', phone: '0532 000 11 44' })).body.error).toBe('email_taken');
    await up(b, { email: 'b@example.com', phone: '0532 000 11 44' });
    expect((await add(b, 'email', 'a2@example.com')).body.error).toBe('email_taken');
    expect((await add(b, 'phone', '0532 000 11 33')).body.error).toBe('phone_taken');
    expect((await add(b, 'phone', 'b@example.com')).body.error).toBe('invalid_phone');
    // a guest has nothing to change
    const g = await client('G');
    expect((await add(g, 'email', 'g@example.com')).status).toBe(403);
  });

  it('refuses a weak password or a bad address; at most ten sign-ups an hour from one IP', async () => {
    const a = await client('A');
    expect((await signup(a, 'a@example.com', 'short')).body.error).toBe('weak_password');
    expect((await signup(a, 'a@example.com', '        ')).body.error).toBe('weak_password');
    expect((await signup(a, 'a@example.com', 'x'.repeat(129))).body.error).toBe('weak_password');
    expect((await signup(a, 'nobody')).body.error).toBe('invalid_email');
    await app.close();
    ({ app, base } = await startApp(db, clock, { signupsPerHour: 2 }));
    const res: number[] = [];
    for (let i = 0; i < 3; i++) res.push((await signup(await client(`S${i}`), `s${i}@example.com`)).status);
    expect(res).toEqual([200, 200, 429]);
  });

  it('signs in on another device with the address or the number; a wrong password and an unknown address get the same answer', async () => {
    const a = await client('Alice', true);
    const b = await client('Device2');
    const guest = b.welcome.you.id;
    expect((await login(b, a.addresses!.email, 'wrong password')).body.error).toBe('bad_credentials');
    expect((await login(b, 'nobody@example.com')).body.error).toBe('bad_credentials');
    expect((await login(b, 'garbage')).body.error).toBe('bad_credentials');
    const r = await login(b, a.addresses!.email.toUpperCase());
    expect(r.body).toMatchObject({ result: 'signed_in', player: { id: a.welcome.you.id } });
    expect(r.setCookie).toMatch(/^cc_session=/);
    // the device's guest (no games) is gone
    expect((await db.query('SELECT 1 FROM players WHERE id = $1', [guest])).rowCount).toBe(0);
    // by phone too, written locally
    const c = await client('Device3');
    const local = '0' + a.addresses!.phone.slice(3);
    expect((await login(c, local)).body.player.id).toBe(a.welcome.you.id);
    expect((await login(c, a.addresses!.email)).body.error).toBe('already_signed_in');
  });

  it('ten wrong passwords lock the address for a while (other addresses still work)', async () => {
    const a = await client('A', true);
    const x = await client('X');
    for (let i = 0; i < 10; i++) expect((await login(x, a.addresses!.email, `wrong pass ${i}`)).status).toBe(401);
    expect((await login(x, a.addresses!.email)).status).toBe(429);
    const b = await client('B', true);
    expect((await login(x, b.addresses!.email)).body.result).toBe('signed_in');
  });

  it('cannot sign in while playing as the guest', async () => {
    const a = await client('A', true);
    const b = await client('B');
    const c = await client('C');
    await startInviteMatch(b, c);
    expect((await login(b, a.addresses!.email)).body.error).toBe('finish_match_first');
  });

  it('the app gets its new token in the body (no cookie)', async () => {
    await app.close();
    const APP = 'capacitor://localhost';
    ({ app, base } = await startApp(db, clock, { appOrigins: [APP] }));
    const a = await client('Web', true);
    const s = (await (await fetch(`${base}/api/session`, { method: 'POST', headers: { origin: APP, 'content-type': 'application/json' }, body: '{"name":"Phone","civ":"roman"}' })).json()) as any;
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { origin: APP, 'content-type': 'application/json', authorization: `Bearer ${s.token}` },
      body: JSON.stringify({ id: a.addresses!.phone, password: TEST_PASSWORD }),
    });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    const body = (await res.json()) as any;
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect((await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${s.token}` } })).status).toBe(401);
    const me = (await (await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${body.token}` } })).json()) as any;
    expect(me.player.id).toBe(a.welcome.you.id);
  });

  it('rating and games stay with the account on every device', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    // a ranked game: the winner's MMR rises on the account
    await a.send({ type: 'queue.join', tc: '5+3' });
    await b.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    const id = pa.match.id;
    const pb = await b.state(id);
    await a.send({ type: 'match.ready', matchId: id, version: pb.version });
    const st = await b.send({ type: 'match.ready', matchId: id, version: pb.version + 1 });
    const white = st.match.you === 'w' ? b : a;
    const black = white === a ? b : a;
    // a game with moves (a game without any is cancelled, unrated); then white resigns
    let v = (await play(white, id, 'e2e4', st.match.version)).match.version;
    v = (await play(black, id, 'e7e5', v)).match.version;
    const loser = white;
    await loser.send({ type: 'match.resign', matchId: id, version: v });
    await a.state(id, (x) => x.status === 'finished');
    const winner = loser === a ? b : a;
    const mmr = (await db.query('SELECT mmr FROM players WHERE id = $1', [winner.welcome.you.id])).rows[0].mmr;
    expect(mmr).toBeGreaterThan(1000);
    const d = await client('NewDevice');
    await login(d, winner.addresses!.email);
    const s = await d.api('GET', '/api/session');
    expect(s.body.player.id).toBe(winner.welcome.you.id);
    expect((await d.api('GET', '/api/matches')).body.matches).toHaveLength(1);
  });
});

describe('cloud save', () => {
  it('merges two devices\' progress: counts take the larger, awards and puzzles join, the newer profile wins', () => {
    const a = normalizeCloudSave(save({ updatedAt: 1, username: 'Old', single: 80, awards: [{ achievementId: 'first-win', tier: 1, points: 10, at: '2026-01-01' }], counters: { 'single.wins': 4, 'puzzles.dailyLast': 100, 'puzzles.dailyStreak': 9 }, solved: { p1: false }, processed: ['r1', 'r2'] }))!;
    const b = normalizeCloudSave(save({ updatedAt: 2, username: 'New', single: 50, awards: [{ achievementId: 'first-win', tier: 1, points: 10, at: '2026-01-03' }, { achievementId: 'mates', tier: 1, points: 20, at: '2026-01-04' }], counters: { 'single.wins': 6, 'puzzles.dailyLast': 90, 'puzzles.dailyStreak': 12 }, solved: { p1: true, p2: false }, processed: ['r3'] }))!;
    const m = mergeCloudSaves(a, b);
    expect(m.profile.username).toBe('New');
    expect(m.progress.points.single).toBe(80);
    expect(m.progress.awards.map((x) => `${x.achievementId}@${x.at}`)).toEqual(['first-win@2026-01-01', 'mates@2026-01-04']);
    expect(m.progress.counters['single.wins']).toBe(6);
    // the streak of the later day, not the larger number
    expect(m.progress.counters['puzzles.dailyLast']).toBe(100);
    expect(m.progress.counters['puzzles.dailyStreak']).toBe(9);
    expect(m.puzzles.solved).toEqual({ p1: true, p2: false });
    expect(m.progress.processed).toEqual(['r1', 'r2', 'r3']);
    expect(mergeCloudSaves(m, b)).toEqual(m); // merging again changes nothing
    expect(normalizeCloudSave({ v: 2 })).toBeNull();
    expect(normalizeCloudSave('x')).toBeNull();
    const junk = normalizeCloudSave({ v: 1, profile: { username: '<b>x</b>'.repeat(9), civ: 'mars', avatar: 99 }, history: [{ at: 'never' }], progress: { counters: { 'bad key!': 5, ok: -3 } } })!;
    expect(junk.profile).toMatchObject({ civ: 'turkish', avatar: 4 });
    expect(junk.profile.username).not.toContain('<');
    expect(junk.history).toEqual([]);
    expect(junk.progress.counters).toEqual({ ok: 0 });
  });

  it('is stored with the account, merged on every save, read on another device; guests have none', async () => {
    const g = await client('Guest');
    expect((await g.api('GET', '/api/account/save')).status).toBe(403);
    expect((await g.api('POST', '/api/account/save', { save: save() })).status).toBe(403);
    // sign-up carries the guest's progress up
    const r = await signup(g, 'g@example.com', TEST_PASSWORD, { save: save({ single: 40, awards: [{ achievementId: 'first-win', tier: 1, points: 15, at: '2026-01-01' }] }) });
    expect(r.status).toBe(200);
    expect((await g.api('GET', '/api/account/save')).body.save.progress.points.single).toBe(40);
    // the achievement board follows the save
    expect((await db.query('SELECT ach_points FROM players WHERE id = $1', [g.welcome.you.id])).rows[0].ach_points).toBe(15);
    // a later save from this device merges
    const put = await g.api('POST', '/api/account/save', { save: save({ updatedAt: 5000, single: 30, username: 'Renamed' }) });
    expect(put.body.save.progress.points.single).toBe(40);
    expect(put.body.save.profile.username).toBe('Renamed');
    expect(put.body.save.progress.awards).toHaveLength(1);
    // another device signs in and reads it
    const d = await client('Phone');
    await login(d, 'g@example.com');
    const got = await d.api('GET', '/api/account/save');
    expect(got.body.save.profile.username).toBe('Renamed');
    expect(got.body.savedAt).toBeGreaterThan(0);
    // a profile reset replaces it
    const reset = await d.api('POST', '/api/account/save', { save: save({ updatedAt: 9000, single: 0 }), replace: true });
    expect(reset.body.save.progress.points.single).toBe(0);
    expect((await g.api('POST', '/api/account/save', { save: { v: 1, junk: true } })).body.save.progress.points.single).toBe(0);
    expect((await g.api('POST', '/api/account/save', { save: 'nope' })).body.error).toBe('bad_save');
  });
});

describe('password, signing out, deleting', () => {
  it('changes the password with the old one; other devices are signed out', async () => {
    const a = await client('A', true);
    const other = await client('Other');
    await login(other, a.addresses!.email);
    expect((await a.api('POST', '/api/account/password', { password: 'wrong pass 1', newPassword: 'new password 1' })).body.error).toBe('wrong_password');
    expect((await a.api('POST', '/api/account/password', { password: TEST_PASSWORD, newPassword: 'short' })).body.error).toBe('weak_password');
    expect((await a.api('POST', '/api/account/password', { password: TEST_PASSWORD, newPassword: 'new password 1' })).body.result).toBe('changed');
    expect((await a.api('GET', '/api/session')).status).toBe(200);
    expect((await other.api('GET', '/api/session')).status).toBe(401);
    const d = await client('D');
    expect((await login(d, a.addresses!.email)).status).toBe(401);
    expect((await login(d, a.addresses!.email, 'new password 1')).body.result).toBe('signed_in');
  });

  it('signs out this device, or every device (their sockets close)', async () => {
    const a = await client('A', true);
    const other = await client('Other');
    await login(other, a.addresses!.email);
    await other.close();
    await other.connect();
    const cookieA = a.cookie;
    const out = await a.api('POST', '/api/auth/logout', {});
    expect(out.setCookie).toMatch(/^cc_session=; .*Max-Age=0/);
    expect((await fetch(`${base}/api/session`, { headers: { cookie: cookieA } })).status).toBe(401);
    expect((await other.api('GET', '/api/session')).status).toBe(200);
    const closed = new Promise<number>((r) => other.ws.once('close', (c) => r(c)));
    const cookieOther = other.cookie;
    await other.api('POST', '/api/auth/logout', { all: true });
    expect(await other.waitFor((m) => m.type === 'session_end')).toBeTruthy();
    expect(await closed).toBe(4001);
    expect((await fetch(`${base}/api/session`, { headers: { cookie: cookieOther } })).status).toBe(401);
  });

  it('deletes an account with its password; old games stay for the opponent as "Deleted"; the address is free again', async () => {
    const a = await client('Silinecek', true);
    const b = await client('B', true);
    const g = await startInviteMatch(a, b);
    expect((await a.api('POST', '/api/account/delete', { password: 'wrong pass 1' })).body.error).toBe('wrong_password');
    expect((await a.api('POST', '/api/account/delete', { password: TEST_PASSWORD })).body.error).toBe('finish_match_first');
    await a.send({ type: 'match.resign', matchId: g.id, version: g.a.version });
    await b.state(g.id, (m) => m.status === 'finished');
    const res = await a.api('POST', '/api/account/delete', { password: TEST_PASSWORD });
    expect(res.body.result).toBe('deleted');
    expect(res.setCookie).toMatch(/Max-Age=0/);
    expect((await a.api('GET', '/api/session')).status).toBe(401);
    const row = (await db.query('SELECT name, phone, email, avatar, password_hash, cloud_save, deleted_at FROM players WHERE id = $1', [a.welcome.you.id])).rows[0];
    expect(row).toMatchObject({ name: 'Deleted', phone: null, email: null, avatar: null, password_hash: null, cloud_save: null });
    expect(row.deleted_at).not.toBeNull();
    expect((await b.api('GET', '/api/matches')).body.matches[0].opponent).toMatchObject({ name: 'Deleted', deleted: true });
    const c = await client('C');
    expect((await signup(c, a.addresses!.email)).body.result).toBe('account_created');
  });

  it('a guest deletes itself with its session alone', async () => {
    const g = await client('Guesty');
    expect((await g.api('POST', '/api/account/delete', {})).body.result).toBe('deleted');
    expect((await db.query('SELECT name FROM players WHERE id = $1', [g.welcome.you.id])).rows[0].name).toBe('Deleted');
  });
});

describe('archive and data export', () => {
  it('lists the player\'s finished games newest first, pages, opens one with its moves, and hides others\' games', async () => {
    const a = await client('Arşiv');
    const b = await client('Rakip');
    const c = await client('Başka');
    const g1 = await finishedGame(a, b);
    clock.advance(1000);
    await b.send({ type: 'match.rematch', matchId: g1.id });
    await a.send({ type: 'match.rematch', matchId: g1.id });
    const next = (await a.state(g1.id, (m) => !!m.nextMatchId)).nextMatchId;
    const n = await a.state(next, (m) => m.status === 'active');
    await a.send({ type: 'match.resign', matchId: next, version: n.version });
    await b.state(next, (m) => m.status === 'finished');
    const list = await a.api('GET', '/api/matches?limit=1');
    expect(list.body.more).toBe(true);
    expect(list.body.matches).toHaveLength(1);
    expect(list.body.matches[0]).toMatchObject({ id: next, kind: 'invite', rated: false, tc: '5+3', opponent: { id: b.welcome.you.id, name: 'Rakip', civ: 'roman' } });
    const page2 = await a.api('GET', `/api/matches?limit=1&before=${list.body.matches[0].endedAt}`);
    expect(page2.body.matches[0]).toMatchObject({ id: g1.id, plies: 2, result: '0-1', reason: 'resignation', you: 'w' });
    const one = await a.api('GET', `/api/matches/${g1.id}`);
    expect(one.body.match.moves).toEqual([{ uci: 'e2e4', san: 'e4' }, { uci: 'e7e5', san: 'e5' }]);
    expect(one.body.match.startFen).toMatch(/^rnbqkbnr\//);
    expect((await c.api('GET', `/api/matches/${g1.id}`)).status).toBe(404);
    expect((await c.api('GET', '/api/matches')).body.matches).toEqual([]);
    expect((await c.api('GET', '/api/matches/not-a-uuid')).status).toBe(404);
  });

  it('after the retention period a game\'s moves go; its result stays for the record', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await finishedGame(a, b);
    clock.advance(366 * 86_400_000);
    expect(await app.service.purgeArchive()).toBe(1);
    expect((await a.api('GET', '/api/matches')).body.matches).toEqual([]);
    expect((await db.query('SELECT result, moves FROM matches WHERE id = $1', [g.id])).rows[0]).toEqual({ result: '0-1', moves: [] });
  });

  it('exports everything kept about the player as one file', async () => {
    const a = await client('Veri', true);
    const b = await client('B');
    await finishedGame(a, b);
    const r = await a.api('GET', '/api/account/export');
    expect(r.status).toBe(200);
    expect(r.body.player).toMatchObject({ name: 'Veri', account: { phone: a.addresses!.phone, email: a.addresses!.email } });
    expect(r.body.games[0].moves).toHaveLength(2);
    expect(r.body.devicesSignedIn).toBe(1);
    expect(r.body.progress).toBeNull();
  });
});

describe('blocking and reporting', () => {
  it('blocked players do not meet: invite codes and watch codes stop working, the queue pairs around them, phrases stop', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const g = await finishedGame(a, b);
    // block someone never met: refused
    const stranger = await client('S');
    expect((await a.api('POST', '/api/blocks', { playerId: stranger.welcome.you.id })).status).toBe(404);
    expect((await a.api('POST', '/api/blocks', { playerId: b.welcome.you.id })).body).toEqual({ ok: true });
    expect((await a.api('GET', '/api/blocks')).body.blocked).toEqual([{ id: b.welcome.you.id, name: 'B', civ: 'roman' }]);
    // B cannot join A's room (the code just does not work), nor A B's
    const room = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    expect((await b.send({ type: 'room.join', code: room.match.inviteCode })).error).toBe('invite_invalid');
    await a.send({ type: 'match.leave', matchId: room.match.id });
    // a rematch of their old game is off
    expect((await b.send({ type: 'match.rematch', matchId: g.id })).error).toBe('opponent_unavailable');
    // the queue: A and B wait; C comes and is paired with A (the oldest), B keeps waiting
    await a.send({ type: 'queue.join', tc: '5+3' });
    clock.advance(1000);
    await b.send({ type: 'queue.join', tc: '5+3' });
    clock.advance(1000);
    await new Promise((r) => setTimeout(r, 150));
    expect((await a.send({ type: 'session.sync' })).queued).toBe('5+3');
    const c = await client('C', true);
    await c.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    expect(pa.match.opponent.id === c.welcome.you.id || pa.match.creator.id === c.welcome.you.id).toBe(true);
    expect((await b.send({ type: 'session.sync' })).queued).toBe('5+3');
    // B watching A's game: as a wrong code
    expect((await b.send({ type: 'queue.leave' })).ok).toBe(true);
    expect((await b.send({ type: 'match.watch', code: pa.match.watch.code })).error).toBe('watch_invalid');
    // unblocked: B may watch
    expect((await a.api('DELETE', `/api/blocks/${b.welcome.you.id}`)).body).toEqual({ ok: true });
    expect((await b.send({ type: 'match.watch', code: pa.match.watch.code })).ok).toBe(true);
  });

  it('phrases from a blocked player are not delivered', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await startInviteMatch(a, b);
    await a.api('POST', '/api/blocks', { playerId: b.welcome.you.id });
    expect((await b.send({ type: 'match.say', matchId: g.id, phrase: 'good_luck' })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 150));
    expect(a.messages.some((m) => m.type === 'phrase')).toBe(false);
  });

  it('reports a player from a shared game (once), optionally blocking them too', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const g = await finishedGame(a, b);
    const rep = (body: Record<string, unknown>) => a.api('POST', '/api/reports', body);
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'spam' })).body.error).toBe('bad_reason');
    expect((await rep({ playerId: c.welcome.you.id, matchId: g.id, reason: 'abuse' })).status).toBe(404);
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'cheating', block: true })).body).toEqual({ ok: true });
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'cheating' })).body).toEqual({ ok: true });
    expect((await db.query('SELECT reason FROM reports')).rows).toEqual([{ reason: 'cheating' }]);
    expect((await a.api('GET', '/api/blocks')).body.blocked).toHaveLength(1);
  });
});

/** Runs `npm run admin -- …` (scripts/admin.ts) against the test database. */
function admin(...args: string[]): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile('npx', ['tsx', 'scripts/admin.ts', ...args], { env: { ...process.env, DATABASE_URL: TEST_DB } }, (err, out, errOut) =>
      err && err.code !== 1 ? reject(new Error(errOut || String(err))) : resolve(String(out)),
    ),
  );
}

describe('moderation (operator tools)', () => {
  it('a new report is announced on the report webhook without names or ids', async () => {
    const got: any[] = [];
    const hook = createServer((req, res) => {
      let b = '';
      req.on('data', (d) => (b += d));
      req.on('end', () => {
        got.push(JSON.parse(b));
        res.end('ok');
      });
    });
    await new Promise<void>((r) => hook.listen(0, '127.0.0.1', r));
    const port = (hook.address() as { port: number }).port;
    await app.close();
    ({ app, base } = await startApp(db, clock, { reportWebhookUrl: `http://127.0.0.1:${port}/hook` }));
    const a = await client('A');
    const b = await client('Bad Name');
    const g = await finishedGame(a, b);
    expect((await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g.id, reason: 'name' })).body).toEqual({ ok: true });
    for (let i = 0; i < 50 && !got.length; i++) await new Promise((r) => setTimeout(r, 20));
    hook.close();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ event: 'player_report', reason: 'name', open: 1 });
    const text = JSON.stringify(got[0]);
    expect(text).not.toContain('Bad Name');
    expect(text).not.toContain(b.welcome.you.id);
    expect(text).not.toContain(g.id);
  });

  it('reports list, ban (sockets close, no new sessions, sign-in refused, off the boards), unban', async () => {
    const a = await client('A', true);
    const b = await client('Cheater', true);
    const g = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g.id, reason: 'cheating' });
    const id = b.welcome.you.id;
    const list = await admin('reports');
    expect(list).toContain(id);
    expect(list).toContain('"Cheater"');
    expect(list).toContain('cheating');
    expect(list).toContain(g.id);
    expect(list).not.toContain(b.addresses!.email);
    expect(await admin('game', g.id)).toContain('1. e2e4 e7e5');

    const closed = new Promise<number>((r) => b.ws.once('close', (code) => r(code)));
    expect(await admin('ban', id)).toContain('banned');
    expect(await closed).toBe(4003);
    // the device cannot come back: the session answers banned, the socket is refused
    expect((await b.api('GET', '/api/session')).body).toEqual({ error: 'banned' });
    expect((await b.api('POST', '/api/session', { name: 'New', civ: 'roman' })).status).toBe(403);
    await expect(b.connect()).rejects.toThrow('HTTP 403');
    expect((await b.api('GET', '/api/matches')).body.error).toBe('banned');
    // signing in to it from another device: refused after the right password only
    const other = await client('Other');
    expect((await login(other, b.addresses!.email, 'wrong password 1')).body.error).toBe('bad_credentials');
    expect((await login(other, b.addresses!.email)).body.error).toBe('banned');
    // not on the leaderboards; the report is handled
    expect((await admin('reports')).trim()).toBe('no open reports');
    // the export and deleting the account still work
    expect((await b.api('GET', '/api/account/export')).status).toBe(200);
    expect(await admin('unban', id)).toContain('may play online again');
    expect((await b.api('GET', '/api/session')).status).toBe(200);
    await b.connect();
    expect(b.welcome.you.id).toBe(id);
  });

  it('a banned player is left off the leaderboards', async () => {
    const a = await client('A');
    await a.api('POST', '/api/progress', { achievementPoints: 40 });
    expect((await a.api('GET', '/api/leaderboard')).body.achievement.map((r: any) => r.name)).toEqual(['A']);
    await admin('ban', a.welcome.you.id);
    // the board is cached for 10 s per process: a fresh process stands for that wait
    await app.close();
    ({ app, base } = await startApp(db, clock));
    const board = (await fetch(`${base}/api/leaderboard`).then((r) => r.json())) as { achievement: unknown[] };
    expect(board.achievement).toEqual([]);
  });

  it('rename replaces an offensive name and keeps it; dismiss closes reports without acting', async () => {
    const a = await client('A');
    const b = await client('Rude');
    const g = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g.id, reason: 'name' });
    expect(await admin('rename', b.welcome.you.id)).toContain('is now "Guest"');
    // the player's own rename is ignored now
    expect((await b.api('POST', '/api/session', { name: 'Rude Again', civ: 'roman' })).body.player.name).toBe('Guest');
    expect(await admin('unlock-name', b.welcome.you.id)).toContain('may choose a name again');
    expect((await b.api('POST', '/api/session', { name: 'Kind', civ: 'roman' })).body.player.name).toBe('Kind');
    const g2 = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g2.id, reason: 'abuse' });
    expect(await admin('dismiss', b.welcome.you.id)).toContain('1 report(s)');
    expect((await admin('reports')).trim()).toBe('no open reports');
  });
});

describe('privacy of accounts', () => {
  it('never logs a phone number, an e-mail address or a password', async () => {
    const lines: string[] = [];
    const orig = console.log;
    const { setQuiet } = await import('../../server/log');
    setQuiet(false);
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    try {
      const a = await client('A', true);
      const b = await client('B');
      await login(b, a.addresses!.email, 'a wrong password');
      await login(b, a.addresses!.phone);
      const text = lines.join('\n');
      expect(lines.length).toBeGreaterThan(2);
      expect(text).not.toContain(a.addresses!.phone.slice(3));
      expect(text).not.toContain(a.addresses!.email);
      expect(text).not.toContain(TEST_PASSWORD);
      expect(text).not.toContain('a wrong password');
      for (const l of lines) expect(Object.keys(JSON.parse(l)).every((k) => ['t', 'event', 'matchId', 'code', 'n'].includes(k))).toBe(true);
    } finally {
      console.log = orig;
      setQuiet(true);
    }
  });
});

describe('forgotten password (e-mail code)', () => {
  const sent: { to: string; subject: string; text: string }[] = [];
  const codeOf = (i = sent.length - 1) => /(\d{6})/.exec(sent[i].subject)![1];
  beforeEach(async () => {
    sent.length = 0;
    await app.close();
    ({ app, base } = await startApp(db, clock, { mailer: async (m: { to: string; subject: string; text: string }) => void sent.push(m) }));
  });

  it('mails a code to the account, sets the new password with it and signs every device out', async () => {
    const a = await client('Ada');
    expect((await signup(a, 'ada@example.com')).status).toBe(200);
    const other = await client('Phone');
    expect((await login(other, 'ada@example.com')).status).toBe(200);

    const guest = await client('Guest');
    expect((await guest.api('GET', '/api/auth/reset')).body).toEqual({ available: true });
    const asked = await guest.api('POST', '/api/auth/reset', { email: ' Ada@Example.com ', lang: 'tr' });
    expect(asked.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('ada@example.com');
    expect(sent[0].text).toContain('15 dakika');
    const code = codeOf();

    // a wrong code counts; a weak password is refused before the code is looked at
    expect((await guest.api('POST', '/api/auth/reset/confirm', { email: 'ada@example.com', code: code === '000000' ? '111111' : '000000', password: 'yeni-sifre-123' })).body.error).toBe('bad_code');
    expect((await guest.api('POST', '/api/auth/reset/confirm', { email: 'ada@example.com', code, password: 'short' })).status).toBe(400);
    const ok = await guest.api('POST', '/api/auth/reset/confirm', { email: 'ada@example.com', code: code.slice(0, 3) + ' ' + code.slice(3), password: 'yeni-sifre-123' });
    expect(ok.body).toEqual({ result: 'password_reset' });

    // the old password no longer works, the new one does; the code is used up; the old sessions are gone
    expect((await login(guest, 'ada@example.com')).body.error).toBe('bad_credentials');
    expect((await guest.api('POST', '/api/auth/reset/confirm', { email: 'ada@example.com', code, password: 'baska-sifre-123' })).body.error).toBe('bad_code');
    expect((await a.api('GET', '/api/session')).status).toBe(401);
    expect((await other.api('GET', '/api/session')).status).toBe(401);
    expect((await login(guest, 'ada@example.com', 'yeni-sifre-123')).status).toBe(200);
    const rows = await db.query('SELECT count(*)::int AS n FROM password_resets');
    expect(rows.rows[0].n).toBe(0);
  });

  it('answers the same for an unknown address, sends nothing, and stops a code after 5 wrong tries', async () => {
    const a = await client('Bea');
    await signup(a, 'bea@example.com');
    const g = await client('Guest');
    expect((await g.api('POST', '/api/auth/reset', { email: 'nobody@example.com' })).body).toEqual({ result: 'code_sent' });
    expect(sent).toHaveLength(0);
    expect((await g.api('POST', '/api/auth/reset', { email: 'not-an-address' })).body.error).toBe('invalid_email');

    await g.api('POST', '/api/auth/reset', { email: 'bea@example.com' });
    expect(sent[0].subject).toContain('password reset code');
    const code = codeOf();
    const wrong = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) expect((await g.api('POST', '/api/auth/reset/confirm', { email: 'bea@example.com', code: wrong, password: 'yeni-sifre-123' })).body.error).toBe('bad_code');
    // the right code no longer helps: ask for a new one
    expect((await g.api('POST', '/api/auth/reset/confirm', { email: 'bea@example.com', code, password: 'yeni-sifre-123' })).body.error).toBe('bad_code');
    await g.api('POST', '/api/auth/reset', { email: 'bea@example.com' });
    expect((await g.api('POST', '/api/auth/reset/confirm', { email: 'bea@example.com', code: codeOf(), password: 'yeni-sifre-123' })).status).toBe(200);
    // three codes an hour per address
    expect((await g.api('POST', '/api/auth/reset', { email: 'bea@example.com' })).status).toBe(200);
    expect((await g.api('POST', '/api/auth/reset', { email: 'bea@example.com' })).body.error).toBe('rate_limited');
  });

  it('a code expires after 15 minutes', async () => {
    const a = await client('Cem');
    await signup(a, 'cem@example.com');
    const g = await client('Guest');
    await g.api('POST', '/api/auth/reset', { email: 'cem@example.com' });
    await db.query("UPDATE password_resets SET expires_at = now() - interval '1 second'");
    expect((await g.api('POST', '/api/auth/reset/confirm', { email: 'cem@example.com', code: codeOf(), password: 'yeni-sifre-123' })).body.error).toBe('bad_code');
  });

  it('without a mailer the reset is unavailable (players write to support)', async () => {
    await app.close();
    ({ app, base } = await startApp(db, clock));
    const g = await client('Guest');
    expect((await g.api('GET', '/api/auth/reset')).body).toEqual({ available: false });
    expect((await g.api('POST', '/api/auth/reset', { email: 'a@example.com' })).status).toBe(503);
  });
});
