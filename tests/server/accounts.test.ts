/**
 * Accounts against a real server + PostgreSQL: Sign in with Google / Apple (a stand-in for the providers' token
 * endpoints), one account per identity, signing in on another device, signing out, deleting, the cloud save, the
 * archive, data export, blocking and reporting.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play, testIdentity, fakeCode, TEST_DB, TEST_OAUTH } from './helpers';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { decodeJwt, OAuth } from '../../server/oauth';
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

describe('sign in with Google / Apple', () => {
  it('lists the providers that are set up; none without settings', async () => {
    const g = await client('G');
    expect((await g.api('GET', '/api/auth/providers')).body).toEqual({ google: true, apple: true });
    await app.close();
    ({ app, base } = await startApp(db, clock, { oauth: undefined }));
    const h = await client('H');
    expect((await h.api('GET', '/api/auth/providers')).body).toEqual({ google: false, apple: false });
    expect((await h.api('POST', '/api/auth/oauth/start', { provider: 'google' })).body.error).toBe('provider_unavailable');
  });

  it('a new identity turns the guest into the account: same id, rating and games stay', async () => {
    const a = await client('Ada');
    const start = await a.api('POST', '/api/auth/oauth/start', { provider: 'google', client: 'web', lang: 'tr' });
    const url = new URL(start.body.url);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('redirect_uri')).toBe('https://chess.test/auth/google/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toBe('openid email');
    // before the provider answers the device keeps waiting
    expect((await a.api('POST', '/api/auth/oauth/poll', { id: start.body.id })).body).toEqual({ result: 'pending' });
    const id = testIdentity();
    const page = await a.callback('google', new URLSearchParams({ state: url.searchParams.get('state')!, code: fakeCode({ ...id, nonce: url.searchParams.get('nonce')! }) }));
    expect(page).toContain('Giriş yapıldı');
    expect(page).toContain('window.close()'); // a popup closes itself
    const done = await a.api('POST', '/api/auth/oauth/poll', { id: start.body.id });
    expect(done.body).toMatchObject({ result: 'account_created', account: { provider: 'google', email: id.email } });
    expect((await a.api('GET', '/api/session')).body.player.id).toBe(a.welcome.you.id);
    // read once
    expect((await a.api('POST', '/api/auth/oauth/poll', { id: start.body.id })).status).toBe(404);
    // the same state cannot be used again
    expect(await a.callback('google', new URLSearchParams({ state: url.searchParams.get('state')!, code: fakeCode({ ...id, nonce: url.searchParams.get('nonce')! }) }))).toContain('did not work');
    // a signed-in device has nothing to start
    expect((await a.api('POST', '/api/auth/oauth/start', { provider: 'apple' })).body.error).toBe('already_signed_in');
  });

  it('a known identity moves another device to its account (a new session, the guest goes)', async () => {
    const a = await client('A', true);
    const d = await client('Device');
    const guestId = d.welcome.you.id;
    const r = await d.oauth(a.identity!);
    expect(r.body).toMatchObject({ result: 'signed_in', player: { id: a.welcome.you.id }, account: { provider: 'google' } });
    expect((await d.api('GET', '/api/session')).body.player.id).toBe(a.welcome.you.id);
    expect((await db.query('SELECT 1 FROM players WHERE id = $1', [guestId])).rowCount).toBe(0);
    // the same person with Apple is a different identity: a separate account
    const e = await client('E');
    expect((await e.oauth({ sub: a.identity!.sub, email: null }, 'apple')).body.result).toBe('account_created');
  });

  it('Apple returns with a form POST; the app gets its way back and its new token in the body', async () => {
    await app.close();
    const APP = 'capacitor://localhost';
    ({ app, base } = await startApp(db, clock, { appOrigins: [APP] }));
    const owner = await client('Owner');
    const id = testIdentity();
    expect((await owner.oauth(id, 'apple')).body.result).toBe('account_created');
    const s = (await (await fetch(`${base}/api/session`, { method: 'POST', headers: { origin: APP, 'content-type': 'application/json' }, body: '{"name":"Phone","civ":"roman"}' })).json()) as any;
    const call = (path: string, body: unknown) =>
      fetch(`${base}${path}`, { method: 'POST', headers: { origin: APP, 'content-type': 'application/json', authorization: `Bearer ${s.token}` }, body: JSON.stringify(body) });
    const start = (await (await call('/api/auth/oauth/start', { provider: 'apple', client: 'app', lang: 'en' })).json()) as any;
    const url = new URL(start.url);
    expect(url.origin + url.pathname).toBe('https://appleid.apple.com/auth/authorize');
    expect(url.searchParams.get('response_mode')).toBe('form_post');
    const page = await owner.callback('apple', new URLSearchParams({ state: url.searchParams.get('state')!, code: fakeCode({ ...id, nonce: url.searchParams.get('nonce')! }) }));
    expect(page).toContain('chesscivilizations://signin');
    const res = await call('/api/auth/oauth/poll', { id: start.id });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    const body = (await res.json()) as any;
    expect(body.result).toBe('signed_in');
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect((await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${s.token}` } })).status).toBe(401);
    const me = (await (await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${body.token}` } })).json()) as any;
    expect(me.player.id).toBe(owner.welcome.you.id);
  });

  it('an app with a sheet of its own (iOS) is sent straight to its link, also after a cancel', async () => {
    const a = await client('A');
    const back = async (body: object, more: Record<string, string>) => {
      const start = await a.api('POST', '/api/auth/oauth/start', { provider: 'apple', lang: 'en', ...body });
      const q = new URL(start.body.url).searchParams;
      const code = fakeCode({ ...testIdentity(), nonce: q.get('nonce')! });
      const res = await fetch(`${base}/auth/apple/callback`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ state: q.get('state')!, ...(more.error ? more : { code }) }) });
      return { status: res.status, to: res.headers.get('location'), poll: await a.api('POST', '/api/auth/oauth/poll', { id: start.body.id }) };
    };
    const no = await back({ client: 'app', sheet: true }, { error: 'user_cancelled_authorize' });
    expect([no.status, no.to, no.poll.body.error]).toEqual([303, 'chesscivilizations://signin', 'cancelled']);
    // a web page has no such link
    expect((await back({ client: 'web', sheet: true }, { error: 'x' })).status).toBe(400);
    const yes = await back({ client: 'app', sheet: true }, {});
    expect([yes.status, yes.to, yes.poll.body.result]).toEqual([303, 'chesscivilizations://signin', 'account_created']);
  });

  it('a cancelled, refused, replayed, foreign or expired attempt signs nobody in', async () => {
    const a = await client('A');
    expect((await a.oauth(testIdentity(), 'google', { cancel: true })).body.error).toBe('cancelled');
    expect((await a.oauth(testIdentity(), 'google', { refuse: true })).body.error).toBe('provider_refused');
    // a nonce that is not this attempt's
    const start = await a.api('POST', '/api/auth/oauth/start', { provider: 'google' });
    const state = new URL(start.body.url).searchParams.get('state')!;
    await a.callback('google', new URLSearchParams({ state, code: fakeCode({ ...testIdentity(), nonce: 'someone-elses' }) }));
    expect((await a.api('POST', '/api/auth/oauth/poll', { id: start.body.id })).body.error).toBe('provider_refused');
    // an unknown state, or the wrong provider's callback
    expect(await a.callback('google', new URLSearchParams({ state: 'nope', code: 'x' }))).toContain('did not work');
    const s2 = await a.api('POST', '/api/auth/oauth/start', { provider: 'google' });
    const st2 = new URL(s2.body.url).searchParams;
    expect(await a.callback('apple', new URLSearchParams({ state: st2.get('state')!, code: fakeCode({ ...testIdentity(), nonce: st2.get('nonce')! }) }))).toContain('did not work');
    // another device cannot read this one's attempt
    const b = await client('B');
    expect((await b.api('POST', '/api/auth/oauth/poll', { id: s2.body.id })).status).toBe(404);
    // ten minutes later the attempt is gone
    clock.advance(11 * 60_000);
    expect((await a.api('POST', '/api/auth/oauth/poll', { id: s2.body.id })).body.error).toBe('expired');
    expect((await db.query('SELECT account_at FROM players WHERE id = $1', [a.welcome.you.id])).rows[0].account_at).toBeNull();
  });

  it('limits how often one IP starts; an unknown provider is refused', async () => {
    const a = await client('A');
    expect((await a.api('POST', '/api/auth/oauth/start', { provider: 'facebook' })).body.error).toBe('provider_unavailable');
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await a.api('POST', '/api/auth/oauth/start', { provider: 'google' })).status;
    expect(last).toBe(429);
  });

  it('cannot move to an account while playing as the guest', async () => {
    const a = await client('A', true);
    const b = await client('B');
    const c = await client('C');
    await startInviteMatch(b, c);
    expect((await b.oauth(a.identity!)).body.error).toBe('finish_match_first');
  });

  it('old e-mail/password accounts are guests now: their sign-in is gone, a provider turns them back into an account', async () => {
    const a = await client('Old');
    await db.query("UPDATE players SET email = 'old@example.com', password_hash = 'x', account_at = now() WHERE id = $1", [a.welcome.you.id]);
    await db.query("DELETE FROM schema_migrations WHERE name = '012_oauth.sql'");
    const { migrate } = await import('../../server/db');
    await migrate(db);
    expect((await a.api('GET', '/api/session')).body.account).toBeNull();
    expect((await a.api('POST', '/api/auth/login', { id: 'old@example.com', password: 'x' })).status).toBe(404);
    expect((await a.oauth(testIdentity())).body.result).toBe('account_created');
    expect((await a.api('GET', '/api/session')).body.player.id).toBe(a.welcome.you.id);
  });

  it('decodes an ID token payload', () => {
    const t = ['h', Buffer.from(JSON.stringify({ sub: '1', aud: 'x' })).toString('base64url'), 's'].join('.');
    expect(decodeJwt(t)).toEqual({ sub: '1', aud: 'x' });
    expect(() => decodeJwt('nope')).toThrow();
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
    let v = (await play(white, id, 'e2e4', st.match.version)).match.version;
    v = (await play(black, id, 'e7e5', v)).match.version;
    const loser = white;
    await loser.send({ type: 'match.resign', matchId: id, version: v });
    await a.state(id, (x) => x.status === 'finished');
    const winner = loser === a ? b : a;
    const mmr = (await db.query('SELECT mmr FROM players WHERE id = $1', [winner.welcome.you.id])).rows[0].mmr;
    expect(mmr).toBeGreaterThan(1000);
    const d = await client('NewDevice');
    await d.oauth(winner.identity!);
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
    // the new account's first save carries the guest's progress up
    const id = await g.signUp();
    expect((await g.api('GET', '/api/account/save')).body.save).toBeNull();
    expect((await g.api('POST', '/api/account/save', { save: save({ single: 40, awards: [{ achievementId: 'first-win', tier: 1, points: 15, at: '2026-01-01' }] }) })).status).toBe(200);
    expect((await g.api('GET', '/api/account/save')).body.save.progress.points.single).toBe(40);
    // the achievement board follows the save
    expect((await db.query('SELECT ach_points FROM players WHERE id = $1', [g.welcome.you.id])).rows[0].ach_points).toBe(15);
    // a later save from this device merges
    const put = await g.api('POST', '/api/account/save', { save: save({ updatedAt: 5000, single: 30, username: 'Renamed' }) });
    expect(put.body.save.progress.points.single).toBe(40);
    // the account's name stays, whatever a device sends
    expect(put.body.save.profile.username).toBe('Ali');
    expect(put.body.save.progress.awards).toHaveLength(1);
    // another device signs in and reads it
    const d = await client('Phone');
    await d.oauth(id);
    const got = await d.api('GET', '/api/account/save');
    expect(got.body.save.profile.username).toBe('Ali');
    expect(got.body.savedAt).toBeGreaterThan(0);
    // a profile reset replaces it
    const reset = await d.api('POST', '/api/account/save', { save: save({ updatedAt: 9000, single: 0 }), replace: true });
    expect(reset.body.save.progress.points.single).toBe(0);
    expect((await g.api('POST', '/api/account/save', { save: { v: 1, junk: true } })).body.save.progress.points.single).toBe(0);
    expect((await g.api('POST', '/api/account/save', { save: 'nope' })).body.error).toBe('bad_save');
  });
});

describe('the civilization of an account', () => {
  it('stays the one of its first save: in later saves, a reset and the session', async () => {
    const g = await client('Samurai', true);
    const withCiv = (civ: string, at: number) => { const s = save({ updatedAt: at }); return { ...s, profile: { ...s.profile, civ } }; };
    expect((await g.api('POST', '/api/account/save', { save: withCiv('japanese', 1000) })).body.save.profile.civ).toBe('japanese');
    expect((await g.api('POST', '/api/account/save', { save: withCiv('roman', 2000) })).body.save.profile.civ).toBe('japanese');
    expect((await g.api('POST', '/api/account/save', { save: withCiv('roman', 3000), replace: true })).body.save.profile.civ).toBe('japanese');
    expect((await g.api('POST', '/api/session', { name: 'Samurai', civ: 'roman', avatar: 'roman-2' })).body.player.civ).toBe('japanese');
    // a guest is free
    const free = await client('Guest1');
    expect((await free.api('POST', '/api/session', { name: 'Guest1', civ: 'roman' })).body.player.civ).toBe('roman');
  });
});

describe('signing out, deleting', () => {
  it('signs out this device, or every device (their sockets close)', async () => {
    const a = await client('A', true);
    const other = await client('Other');
    await other.oauth(a.identity!);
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

  it('deletes an account with its session; old games stay for the opponent as "Deleted"; the identity is free again', async () => {
    const a = await client('Silinecek', true);
    const b = await client('B', true);
    const g = await startInviteMatch(a, b);
    expect((await a.api('POST', '/api/account/delete', {})).body.error).toBe('finish_match_first');
    await a.send({ type: 'match.resign', matchId: g.id, version: g.a.version });
    await b.state(g.id, (m) => m.status === 'finished');
    await db.query('UPDATE players SET mmr = 1234, peak_mmr = 1300, rated_games = 7 WHERE id = $1', [a.welcome.you.id]);
    const res = await a.api('POST', '/api/account/delete', {});
    expect(res.body.result).toBe('deleted');
    expect(res.setCookie).toMatch(/Max-Age=0/);
    expect((await a.api('GET', '/api/session')).status).toBe(401);
    const row = (await db.query('SELECT name, avatar, cloud_save, deleted_at, mmr, peak_mmr, rated_games FROM players WHERE id = $1', [a.welcome.you.id])).rows[0];
    expect(row).toMatchObject({ name: 'Deleted', avatar: null, cloud_save: null, mmr: 1000, peak_mmr: 1000, rated_games: 0 });
    expect((await db.query('SELECT 1 FROM oauth_identities WHERE player_id = $1', [a.welcome.you.id])).rowCount).toBe(0);
    expect(row.deleted_at).not.toBeNull();
    expect((await b.api('GET', '/api/matches')).body.matches[0].opponent).toMatchObject({ name: 'Deleted', deleted: true });
    const c = await client('C');
    expect((await c.oauth(a.identity!)).body.result).toBe('account_created');
  });

  it('ends the permission at Apple with the account; when Apple does not answer it is tried again', async () => {
    await app.close();
    const ended: string[] = [];
    let down = true;
    const oauth = { ...TEST_OAUTH, revoke: async (t: string) => { if (down) throw new Error('unreachable'); ended.push(t); } };
    ({ app, base } = await startApp(db, clock, { oauth }));
    const a = await client('Elma');
    const id = testIdentity();
    expect((await a.oauth({ ...id, refresh: 'apple-token-1' }, 'apple')).body.result).toBe('account_created');
    // a later sign-in brings a newer token; it is never stored as it is
    const b = await client('Ikinci');
    expect((await b.oauth({ ...id, refresh: 'apple-token-2' }, 'apple')).body.result).toBe('signed_in');
    const kept = (await db.query('SELECT refresh_token FROM oauth_identities')).rows[0].refresh_token;
    expect(kept).toBeTruthy();
    expect(kept).not.toContain('apple-token');
    expect(JSON.stringify((await a.api('GET', '/api/account/export')).body)).not.toContain(kept);

    expect((await a.api('POST', '/api/account/delete', {})).body.result).toBe('deleted');
    await new Promise((r) => setTimeout(r, 100));
    expect((await db.query('SELECT 1 FROM oauth_identities')).rowCount).toBe(0);
    expect((await db.query('SELECT 1 FROM oauth_revocations')).rowCount).toBe(1);
    down = false;
    expect(await app.accounts.revokeAtApple()).toBe(1);
    expect(ended).toEqual(['apple-token-2']);
    expect((await db.query('SELECT 1 FROM oauth_revocations')).rowCount).toBe(0);
    // a Google account has nothing to end there
    const g = await client('G', true);
    expect((await g.api('POST', '/api/account/delete', {})).body.result).toBe('deleted');
    expect(await app.accounts.revokeAtApple()).toBe(0);
    // unknown to this server's secret, or 30 days old: gone without asking Apple
    await db.query("INSERT INTO oauth_revocations (token, created_at) VALUES ('damaged', now()), ('old', now() - interval '31 days')");
    expect(await app.accounts.revokeAtApple()).toBe(0);
    expect((await db.query('SELECT 1 FROM oauth_revocations')).rowCount).toBe(0);
    expect(ended).toHaveLength(1);
  });

  it('asks Apple as its documents say: the token at sign-in, its end at the deletion', async () => {
    const { exchange: _, ...real } = TEST_OAUTH;
    const oauth = new OAuth(real);
    const jwt = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.x`;
    const asked: { url: string; body: URLSearchParams }[] = [];
    let status = 200;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      asked.push({ url: String(url), body: init!.body as URLSearchParams });
      const id_token = jwt({ iss: 'https://appleid.apple.com', aud: 'test.apple', exp: Date.now() / 1000 + 60, sub: 's1', nonce: 'n1' });
      return String(url).endsWith('/token') ? Response.json({ id_token, refresh_token: 'r1' }) : new Response(null, { status });
    });
    try {
      expect(await oauth.exchange('apple', 'c1', 'v', 'n1')).toMatchObject({ sub: 's1', refreshToken: 'r1' });
      await oauth.revoke('r1');
      expect(asked[1].url).toBe('https://appleid.apple.com/auth/revoke');
      const { client_secret, ...rest } = Object.fromEntries(asked[1].body);
      expect(rest).toEqual({ client_id: 'test.apple', token: 'r1', token_type_hint: 'refresh_token' });
      expect(decodeJwt(client_secret)).toMatchObject({ iss: 'TEAM', sub: 'test.apple', aud: 'https://appleid.apple.com' });
      status = 400;
      await expect(oauth.revoke('r1')).rejects.toThrow('revoke_refused');
    } finally {
      spy.mockRestore();
    }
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
    expect(r.body.player).toMatchObject({ name: 'Veri', account: { provider: 'google', email: a.identity!.email } });
    expect(r.body.games[0].moves).toHaveLength(2);
    expect(r.body.devicesSignedIn).toBe(1);
    expect(r.body.progress).toBeNull();
    expect(r.body.purchases).toEqual([]);
    expect(r.body.social).toMatchObject({ onlineStatusHidden: false, busy: false, friends: [], starsGiven: [] });
  });
});

describe('what is not kept for good', () => {
  it('drops old command answers, long reviewed reports and guests who never came back; accounts stay', async () => {
    const a = await client('Hesap', true);
    const b = await client('Misafir');
    const c = await client('Taze');
    const g = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g.id, reason: 'name' });
    expect(await app.accounts.retention()).toEqual({ commands: 0, reports: 0, purchases: 0, guests: 0 });

    await db.query(`UPDATE match_commands SET created_at = now() - interval '3 days'`);
    await db.query(`UPDATE reports SET handled_at = now() - interval '181 days'`);
    await db.query(`UPDATE players SET last_seen_at = now() - interval '181 days' WHERE id = ANY($1::uuid[])`, [[a.welcome.you.id, b.welcome.you.id]]);
    const first = await app.accounts.retention();
    expect(first.commands).toBeGreaterThan(0);
    expect(first).toMatchObject({ reports: 1, guests: 0 }); // the guest's session is still there

    await db.query('DELETE FROM sessions WHERE player_id = ANY($1::uuid[])', [[a.welcome.you.id, b.welcome.you.id]]);
    expect(await app.accounts.retention()).toEqual({ commands: 0, reports: 0, purchases: 0, guests: 1 });
    // a purchase whose player is gone is kept for ten years, one that still has a player for as long as the player
    await db.query(`INSERT INTO purchases (store, transaction_id, product, player_id, bought_at) VALUES
      ('apple', 'r1', 'x', NULL, now() - interval '11 years'), ('apple', 'r2', 'x', NULL, now() - interval '9 years'), ('apple', 'r3', 'x', $1, now() - interval '11 years')`, [c.welcome.you.id]);
    expect((await app.accounts.retention()).purchases).toBe(1);
    expect((await db.query("SELECT transaction_id FROM purchases WHERE transaction_id LIKE 'r%' ORDER BY 1")).rows.map((x) => x.transaction_id)).toEqual(['r2', 'r3']);
    const names = await db.query('SELECT name FROM players WHERE id = ANY($1::uuid[]) ORDER BY name', [[a.welcome.you.id, b.welcome.you.id, c.welcome.you.id]]);
    expect(names.rows.map((x) => x.name)).toEqual(['Deleted', 'Hesap', 'Taze']);
    expect((await db.query('SELECT result FROM matches WHERE id = $1', [g.id])).rows[0].result).toBe('0-1');
  });

  it('reports about a player go with the player', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g.id, reason: 'name' });
    await b.api('POST', '/api/account/delete', {});
    expect((await db.query('SELECT 1 FROM reports')).rowCount).toBe(0);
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
    expect(list).not.toContain(b.identity!.email);
    expect(await admin('game', g.id)).toContain('1. e2e4 e7e5');

    const closed = new Promise<number>((r) => b.ws.once('close', (code) => r(code)));
    expect(await admin('ban', id)).toContain('banned');
    expect(await closed).toBe(4003);
    // the device cannot come back: the session answers banned, the socket is refused
    expect((await b.api('GET', '/api/session')).body).toEqual({ error: 'banned' });
    expect((await b.api('POST', '/api/session', { name: 'New', civ: 'roman' })).status).toBe(403);
    await expect(b.connect()).rejects.toThrow('HTTP 403');
    expect((await b.api('GET', '/api/matches')).body.error).toBe('banned');
    // signing in to it from another device: refused
    const other = await client('Other');
    expect((await other.oauth(b.identity!)).body.error).toBe('banned');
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
    // an account: the new name goes into its save, so its devices take it over; it cannot be chosen again
    const c = await client('Third', true);
    const third = save({ username: 'Third' });
    await c.api('POST', '/api/account/save', { save: third });
    expect(await admin('rename', c.welcome.you.id, 'Player Three')).toContain('is now "Player Three"');
    expect((await c.api('POST', '/api/account/save', { save: { ...(third as object), updatedAt: Date.now() } })).body.save.profile.username).toBe('Player Three');
    expect(await admin('unlock-name', c.welcome.you.id)).toContain('its name stays');
    // … and it is that account's alone; the old one is free
    expect(await admin('rename', a.welcome.you.id, 'player three').catch((e) => String(e.stdout ?? e))).toContain("another account's name");
    expect((await a.api('POST', '/api/name', { name: 'Third' })).body.free).toBe(true);
    expect((await c.api('POST', '/api/session', { name: 'Third', civ: 'roman' })).body.player.name).toBe('Player Three');
    const g2 = await finishedGame(a, b);
    await a.api('POST', '/api/reports', { playerId: b.welcome.you.id, matchId: g2.id, reason: 'abuse' });
    expect(await admin('dismiss', b.welcome.you.id)).toContain('1 report(s)');
    expect((await admin('reports')).trim()).toBe('no open reports');
  });
});

describe('privacy of accounts', () => {
  it('never logs an e-mail address, a code, a state or a token', async () => {
    const lines: string[] = [];
    const orig = console.log;
    const { setQuiet } = await import('../../server/log');
    setQuiet(false);
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    try {
      const a = await client('A', true);
      const b = await client('B');
      await b.oauth(a.identity!);
      await b.oauth(testIdentity(), 'apple', { refuse: true });
      const text = lines.join('\n');
      expect(lines.length).toBeGreaterThan(2);
      expect(text).not.toContain(a.identity!.email);
      expect(text).not.toContain(a.identity!.sub);
      expect(text).not.toContain('nonce');
      for (const l of lines) expect(Object.keys(JSON.parse(l)).every((k) => ['t', 'event', 'matchId', 'code', 'n'].includes(k))).toBe(true);
    } finally {
      console.log = orig;
      setQuiet(true);
    }
  });
});
