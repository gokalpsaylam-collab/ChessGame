/**
 * One account on every platform: the same address with Google and Apple, connecting the other one, joining two accounts,
 * telling the player's other devices about new progress, and the reset of every player.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { freshDb, startApp, Client, fakeCode, testIdentity, startInviteMatch, play, TEST_DB } from './helpers';
import { achievementPoints, normalizeCloudSave } from '../../src/online/cloudSave';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let app: App;
let base: string;
const clients: Client[] = [];
const client = async (name: string, account = false) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
};
const me = async (c: Client) => (await c.api('GET', '/api/session')).body;
const save = (username: string, single: number, over: Record<string, unknown> = {}) => ({
  v: 1,
  updatedAt: 1000,
  profile: { username, civ: 'roman', avatar: 2, look: {}, ranks: {}, onboarded: true, createdAt: new Date().toISOString(), ...(over.profile as object) },
  stats: { matches: single / 10, victories: 1, defeats: 0, draws: 0, checkmates: 0 },
  history: [],
  progress: { points: { tutorial: 0, single, vs: 0 }, awards: over.awards ?? [], counters: {}, sets: {}, lessons: {}, processed: [], unlocksSeen: [] },
  puzzles: { solved: over.solved ?? {} },
});
const award = (achievementId: string, points: number) => ({ achievementId, tier: 1, points, at: '2026-01-01' });

beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE purchases, match_commands, matches, players, rate_buckets, server_nodes, resets CASCADE');
  ({ app, base } = await startApp(db));
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

/** Starts connecting `provider` to the signed-in account, comes back from the provider with `id`, asks how it went. */
async function link(c: Client, provider: 'google' | 'apple', id: { sub: string; email?: string | null }) {
  const start = await c.api('POST', '/api/auth/oauth/start', { provider, client: 'web', link: true });
  if (start.status !== 200) return { ...start, id: '' };
  const q = new URL(start.body.url).searchParams;
  await c.callback(provider, new URLSearchParams({ state: q.get('state')!, code: fakeCode({ ...id, nonce: q.get('nonce')! }) }));
  return { ...(await c.api('POST', '/api/auth/oauth/poll', { id: start.body.id })), id: start.body.id as string };
}

/** A finished game: white (a) resigns after a move each. */
async function game(a: Client, b: Client) {
  const g = await startInviteMatch(a, b);
  let v = (await play(a, g.id, 'e2e4', g.a.version)).match.version;
  v = (await play(b, g.id, 'e7e5', v)).match.version;
  v = (await play(a, g.id, 'g1f3', v)).match.version;
  v = (await play(b, g.id, 'b8c6', v)).match.version;
  await a.send({ type: 'match.resign', matchId: g.id, version: v });
  await b.state(g.id, (m) => m.status === 'finished');
  return g.id;
}

describe('the same address with Google and Apple', () => {
  it('is one account: the phone with Apple finds the progress the web made with Google', async () => {
    const web = await client('Web');
    const { email } = await web.signUp();
    await web.api('POST', '/api/account/save', { save: save('Ada', 120) });
    const phone = await client('Phone');
    const r = await phone.oauth({ sub: 'apple-1', email }, 'apple');
    expect(r.body).toMatchObject({ result: 'signed_in', player: { id: web.welcome.you.id, name: 'Ada' } });
    expect(r.body.account.methods).toEqual([{ provider: 'google', email }, { provider: 'apple', email }]);
    expect((await phone.api('GET', '/api/account/save')).body.save.progress.points.single).toBe(120);
    // from now on Apple alone is enough, also when it no longer tells the address
    const tablet = await client('Tablet');
    expect((await tablet.oauth({ sub: 'apple-1', email: null }, 'apple')).body.player.id).toBe(web.welcome.you.id);
    expect((await db.query('SELECT count(*)::int AS n FROM players WHERE account_at IS NOT NULL')).rows[0].n).toBe(1);
  });

  it('also when both devices sign in at the same moment', async () => {
    const [a, b] = [await client('A'), await client('B')];
    const { email } = testIdentity();
    const r = await Promise.all([a.oauth({ sub: 'g', email }), b.oauth({ sub: 'a', email }, 'apple')]);
    expect(r.map((x) => x.body.result).sort()).toEqual(['account_created', 'signed_in']);
    expect((await me(a)).player.id).toBe((await me(b)).player.id);
  });

  it('a hidden or missing address joins nothing; a deleted account is not found again; a banned one stays closed', async () => {
    const a = await client('A', true);
    const b = await client('B');
    expect((await b.oauth({ sub: 'x', email: 'abc@privaterelay.appleid.com' }, 'apple')).body.result).toBe('account_created');
    const c = await client('C');
    expect((await c.oauth({ sub: 'y', email: null }, 'apple')).body.result).toBe('account_created');
    await db.query('UPDATE players SET banned_at = now() WHERE id = $1', [a.welcome.you.id]);
    const d = await client('D');
    expect(await d.oauth({ sub: 'z', email: a.identity!.email }, 'apple')).toMatchObject({ status: 403, body: { error: 'banned' } });
    await db.query('UPDATE players SET banned_at = NULL WHERE id = $1', [a.welcome.you.id]);
    expect((await a.api('POST', '/api/account/delete', {})).status).toBe(200);
    expect((await d.oauth({ sub: 'z', email: a.identity!.email }, 'apple')).body.result).toBe('account_created');
  });
});

describe('connecting the other sign-in', () => {
  it('adds it to the account; it then signs in to that account on another device', async () => {
    const a = await client('A');
    expect((await a.api('POST', '/api/auth/oauth/start', { provider: 'google', link: true })).body.error).toBe('account_required');
    await a.signUp();
    expect((await link(a, 'google', testIdentity())).body.error).toBe('already_linked');
    const apple = { sub: 'hidden', email: 'q1@privaterelay.appleid.com' };
    const r = await link(a, 'apple', apple);
    expect(r.body.result).toBe('linked');
    expect(r.body.account.methods.map((m: { provider: string }) => m.provider)).toEqual(['google', 'apple']);
    // deleting the guest's session is not part of it: the device stays signed in as before
    expect((await me(a)).player.id).toBe(a.welcome.you.id);
    const phone = await client('Phone');
    expect((await phone.oauth(apple, 'apple')).body.player.id).toBe(a.welcome.you.id);
    expect((await a.api('GET', '/api/account/export')).body.player.account.methods).toHaveLength(2);
  });

  it('an identity with an account of its own: asks first, then joins the two; nothing is lost', async () => {
    const web = await client('Web', true);
    const phone = await client('Phone');
    const apple = { sub: 'mine', email: 'm@privaterelay.appleid.com' };
    await phone.oauth(apple, 'apple');
    const [webId, phoneId] = [web.welcome.you.id, phone.welcome.you.id];
    const friend = await client('Friend', true);
    const other = await client('Other', true);
    await web.api('POST', '/api/account/save', { save: save('Ada', 50, { awards: [award('first-win', 10)], solved: { p1: true } }) });
    await phone.api('POST', '/api/account/save', { save: save('Phone', 200, { awards: [award('mates', 20)], solved: { p2: true }, profile: { civ: 'japanese' } }) });
    const [g1, g2, own] = [await game(web, friend), await game(phone, friend), await game(phone, web)];
    await db.query('UPDATE players SET mmr = 1100, peak_mmr = 1150, rated_games = 5 WHERE id = $1', [phoneId]);
    await db.query('UPDATE players SET mmr = 1050, peak_mmr = 1200, rated_games = 3 WHERE id = $1', [webId]);
    await db.query("INSERT INTO purchases (store, transaction_id, product, player_id, bought_at) VALUES ('apple', 't1', 'x', $1, now())", [phoneId]);
    // both know Friend; only the phone's account knows Other and blocked a third
    for (const c of [web, phone]) await c.api('POST', '/api/friends', { playerId: friend.welcome.you.id });
    await friend.api('POST', '/api/friends/respond', { playerId: phoneId, accept: true });
    await game(phone, other);
    await phone.api('POST', '/api/blocks', { playerId: other.welcome.you.id });
    await friend.api('POST', '/api/ratings', { matchId: g1, stars: 5 });
    await friend.api('POST', '/api/ratings', { matchId: g2, stars: 3 });
    await phone.api('POST', '/api/ratings', { matchId: g2, stars: 4 });
    await web.api('POST', '/api/ratings', { matchId: own, stars: 1 });

    const r = await link(web, 'apple', apple);
    expect(r.body).toEqual({ result: 'other_account', other: { name: 'Phone', civ: 'japanese', matches: 20, points: 220, mmr: 1100 } });
    // nothing happened yet, and the answer can be asked for again
    expect((await me(phone)).player.id).toBe(phoneId);
    expect((await web.api('POST', '/api/auth/oauth/poll', { id: r.id })).body.result).toBe('other_account');
    // somebody else cannot use the attempt
    expect((await friend.api('POST', '/api/auth/oauth/join', { id: r.id })).status).toBe(404);
    const moved = phone.waitFor((m) => m.type === 'session_moved');
    const joined = await web.api('POST', '/api/auth/oauth/join', { id: r.id });
    expect(joined.body).toMatchObject({ result: 'joined', account: { provider: 'google' } });
    expect(joined.body.account.methods).toHaveLength(2);
    expect((await web.api('POST', '/api/auth/oauth/join', { id: r.id })).status).toBe(404);

    // the phone goes on in the same account without signing in again
    await moved;
    expect((await me(phone)).player.id).toBe(webId);
    const s = (await phone.api('GET', '/api/account/save')).body.save;
    expect(s.profile).toMatchObject({ username: 'Ada', civ: 'roman' });
    expect(s.progress.points.single).toBe(200);
    expect(achievementPoints(normalizeCloudSave(s)!)).toBe(30);
    expect(s.puzzles.solved).toEqual({ p1: true, p2: true });
    const p = (await db.query('SELECT name, mmr, peak_mmr, rated_games, ach_points, fair_votes, fair_score FROM players WHERE id = $1', [webId])).rows[0];
    expect(p).toMatchObject({ name: 'Ada', mmr: 1100, peak_mmr: 1200, rated_games: 8, ach_points: 30, fair_votes: 1, fair_score: 4 });
    const games = (await web.api('GET', '/api/matches')).body.matches;
    expect(games.map((g: { id: string }) => g.id)).toEqual(expect.arrayContaining([g1, g2, own]));
    expect(games.find((g: { id: string }) => g.id === own).opponent).toMatchObject({ name: 'Deleted', deleted: true });
    expect((await web.api('GET', '/api/friends')).body.friends.map((f: { name: string }) => f.name)).toEqual(['Friend']);
    expect((await friend.api('GET', '/api/friends')).body.friends).toHaveLength(1);
    expect((await web.api('GET', '/api/blocks')).body.blocked.map((b: { name: string }) => b.name)).toEqual(['Other']);
    expect((await web.api('GET', '/api/shop')).body.credits).toBe(1);
    // the old row is gone for everyone
    expect((await db.query('SELECT 1 FROM players WHERE id = $1 AND deleted_at IS NULL', [phoneId])).rowCount).toBe(0);
    expect((await phone.oauth(apple, 'apple')).body.error).toBe('already_signed_in');
  });

  it('is asked about too when only the address belongs to another account', async () => {
    const a = await client('A');
    await a.oauth({ sub: 'hidden', email: 'h@privaterelay.appleid.com' }, 'apple');
    const b = await client('B');
    const { email } = testIdentity();
    await b.oauth({ sub: 'apple-b', email }, 'apple');
    const r = await link(a, 'google', { sub: 'google-b', email });
    expect(r.body.result).toBe('other_account');
    // not joined: Google leads where the address does
    const c = await client('C');
    expect((await c.oauth({ sub: 'google-b', email })).body.player.id).toBe(b.welcome.you.id);
  });

  it('does not join in the middle of a game, or with a banned account', async () => {
    const a = await client('A', true);
    const b = await client('B');
    const apple = { sub: 'b', email: null };
    await b.oauth(apple, 'apple');
    const x = await client('X');
    const g = await startInviteMatch(b, x);
    const r = await link(a, 'apple', apple);
    expect((await a.api('POST', '/api/auth/oauth/join', { id: r.id })).body.error).toBe('finish_match_first');
    await b.send({ type: 'match.resign', matchId: g.id, version: g.a.version });
    await x.state(g.id, (m) => m.status !== 'active');
    // the attempt is still there for a second try
    await db.query('UPDATE players SET banned_at = now() WHERE id = $1', [b.welcome.you.id]);
    expect((await a.api('POST', '/api/auth/oauth/join', { id: r.id })).status).toBe(403);
    await db.query('UPDATE players SET banned_at = NULL WHERE id = $1', [b.welcome.you.id]);
    expect((await a.api('POST', '/api/auth/oauth/join', { id: r.id })).body.result).toBe('joined');
  });
});

describe('devices signed in at the same time', () => {
  it('hear of new progress at once; sending what is known already tells nobody', async () => {
    const web = await client('Web', true);
    const phone = await client('Phone');
    await phone.oauth(web.identity!);
    await phone.close();
    await phone.connect();
    const news = () => phone.messages.filter((m) => m.type === 'save').length;
    const heard = phone.waitFor((m) => m.type === 'save');
    await web.api('POST', '/api/account/save', { save: save('Ada', 40), device: 'web-device-1' });
    expect(await heard).toEqual({ type: 'save', by: 'web-device-1' });
    await web.api('POST', '/api/account/save', { save: save('Ada', 40, { solved: {} }) });
    await web.api('POST', '/api/account/save', { save: { ...save('Ada', 30), profile: (await web.api('GET', '/api/account/save')).body.save.profile } });
    await phone.send({ type: 'session.sync' });
    expect(news()).toBeLessThanOrEqual(2); // createdAt may differ by a millisecond in the second save
    const before = news();
    await web.api('POST', '/api/account/save', { save: (await web.api('GET', '/api/account/save')).body.save });
    await phone.send({ type: 'session.sync' });
    expect(news()).toBe(before);
  });

  it('a profile reset on one device is not undone by another that still has the old progress', async () => {
    const web = await client('Web', true);
    const at = (iso: string, single: number) => save('Ada', single, { profile: { createdAt: iso } });
    await web.api('POST', '/api/account/save', { save: at('2026-01-01T00:00:00.000Z', 500) });
    await web.api('POST', '/api/account/save', { save: at('2026-06-01T00:00:00.000Z', 0), replace: true });
    const old = await web.api('POST', '/api/account/save', { save: { ...at('2026-01-01T00:00:00.000Z', 510), updatedAt: 9000 } });
    expect(old.body.save.progress.points.single).toBe(0);
    expect(old.body.save.profile.createdAt).toBe('2026-06-01T00:00:00.000Z');
    expect((await web.api('POST', '/api/account/save', { save: at('2026-06-01T00:00:00.000Z', 20) })).body.save.progress.points.single).toBe(20);
  });

  it('a device with an older name does not leave it on the player', async () => {
    const web = await client('Web', true);
    const s = save('NewName', 10);
    await web.api('POST', '/api/account/save', { save: { ...s, updatedAt: 9000 } });
    await web.api('POST', '/api/session', { name: 'OldName', civ: 'roman' });
    await web.api('POST', '/api/account/save', { save: { ...save('OldName', 10), updatedAt: 5000 } });
    expect((await me(web)).player.name).toBe('NewName');
  });
});

describe('the name of an account', () => {
  it('a guest may change it; from the first save of the account on it stays, on every device and through a profile reset', async () => {
    const g = await client('First');
    expect((await g.api('POST', '/api/session', { name: 'Second', civ: 'roman' })).body.player.name).toBe('Second');
    await g.oauth(testIdentity());
    const put = async (name: string, over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) =>
      (await g.api('POST', '/api/account/save', { save: { ...save(name, 10), ...over }, ...more })).body.save.profile.username;
    expect(await put('Second')).toBe('Second');
    expect((await g.api('POST', '/api/session', { name: 'Third', civ: 'roman' })).body.player.name).toBe('Second');
    expect(await put('Third', { updatedAt: Date.now() + 1000 })).toBe('Second');
    expect(await put('', { updatedAt: Date.now() + 2000 }, { replace: true })).toBe('Second');
    expect(await put('Third', { updatedAt: Date.now() + 3000 }, { replace: true })).toBe('Second');
    expect((await me(g)).player.name).toBe('Second');
  });
});

describe('a name belongs to one account', () => {
  const put = async (c: Client, name: string, more: Record<string, unknown> = {}) => (await c.api('POST', '/api/account/save', { save: save(name, 10), ...more })).body;
  const free = async (c: Client, name: string) => (await c.api('POST', '/api/name', { name })).body.free;
  const account = async (name: string, identity = testIdentity()) => {
    const c = await client(name);
    await c.oauth(identity);
    return c;
  };

  it('is taken with the first save, whatever its case, spaces and accents, and free again when the account goes', async () => {
    const a = await account('Işık Er');
    const guest = await client('Guesty');
    expect(await free(guest, 'Işık Er')).toBe(true); // nothing saved yet
    expect(await put(a, 'Işık Er')).toMatchObject({ save: { profile: { username: 'Işık Er' } }, nameOpen: false });
    for (const same of ['Işık Er', 'ISIK ER', 'ışıker', 'isik-er']) expect(await free(guest, same)).toBe(false);
    expect(await free(guest, 'Işık Er2')).toBe(true);
    expect(await free(guest, 'Misafir')).toBe(false);
    expect(await free(a, 'Işık Er')).toBe(true); // its own
    // without a session too, and none is made
    const before = (await db.query('SELECT count(*)::int AS n FROM players')).rows[0].n;
    const r = await fetch(`${base}/api/name`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'isik er' }) });
    expect(await r.json()).toEqual({ free: false });
    expect((await db.query('SELECT count(*)::int AS n FROM players')).rows[0].n).toBe(before);
    expect((await a.api('POST', '/api/account/delete')).status).toBe(200);
    expect(await free(guest, 'Işık Er')).toBe(true);
  });

  it('a guest cannot play under it, also one who had it first', async () => {
    const guest = await client('Ada');
    const a = await account('Someone');
    await put(a, 'Ada');
    expect((await me(guest)).player.name).toBe('Guest');
    expect((await guest.api('POST', '/api/session', { name: 'ADA', civ: 'roman' })).body.player.name).toBe('Guest');
    expect((await guest.api('POST', '/api/session', { name: 'Ada Two', civ: 'roman' })).body.player.name).toBe('Ada Two');
    expect((await me(a)).player.name).toBe('Ada');
  });

  it('a new account whose name is taken gets a free one, and chooses its own once', async () => {
    const a = await account('A');
    await put(a, 'Bozkurt');
    const b = await account('B');
    expect(await put(b, 'BOZKURT')).toMatchObject({ save: { profile: { username: 'BOZKURT2' } }, nameOpen: true });
    expect(await me(b)).toMatchObject({ player: { name: 'BOZKURT2' }, account: { nameOpen: true } });
    // a save (an older app, another device) does not use the choice up
    expect(await put(b, 'Whatever')).toMatchObject({ save: { profile: { username: 'BOZKURT2' } }, nameOpen: true });
    const choose = (name: string) => b.api('POST', '/api/account/name', { name });
    expect(await choose('bozkurt')).toMatchObject({ status: 409, body: { error: 'name_taken' } });
    expect(await choose('x')).toMatchObject({ status: 400, body: { error: 'bad_name' } });
    expect(await choose('orospu')).toMatchObject({ status: 400, body: { error: 'bad_name' } });
    const done = await choose('Asena');
    expect(done.body).toMatchObject({ name: 'Asena' });
    expect(done.body.account.nameOpen).toBeUndefined();
    expect(await put(b, 'Whatever')).toMatchObject({ save: { profile: { username: 'Asena' } }, nameOpen: false });
    expect(await choose('Another')).toMatchObject({ status: 409, body: { error: 'name_fixed' } });
    expect(await free(a, 'Bozkurt2')).toBe(true); // let go
    // the first account cannot choose at all, a guest neither
    expect((await a.api('POST', '/api/account/name', { name: 'New' })).body.error).toBe('name_fixed');
    expect((await (await client('G')).api('POST', '/api/account/name', { name: 'New' })).status).toBe(403);
  });

  it('two who save the same name at the same moment: one gets it', async () => {
    const all = await Promise.all(['A', 'B', 'C', 'D'].map((n) => account(n)));
    const names = (await Promise.all(all.map((c) => put(c, 'Kaan')))).map((r) => r.save.profile.username).sort();
    expect(names).toEqual(['Kaan', 'Kaan2', 'Kaan3', 'Kaan4']);
  });

  it('accounts from before: the oldest keeps the name at the start of the server', async () => {
    const [a, b] = [await account('A'), await account('B')];
    await put(a, 'Older');
    await put(b, 'Newer');
    await db.query("UPDATE players SET name_key = NULL, name = 'Older', cloud_save = jsonb_set(cloud_save, '{profile,username}', '\"Older\"') WHERE account_at IS NOT NULL");
    await app.close();
    ({ app, base } = await startApp(db));
    const rows = (await db.query("SELECT name, cloud_save->'profile'->>'username' AS saved, name_open FROM players WHERE account_at IS NOT NULL ORDER BY account_at")).rows;
    expect(rows).toEqual([{ name: 'Older', saved: 'Older', name_open: false }, { name: 'Older2', saved: 'Older2', name_open: true }]);
  });
});

describe('reset of every player', () => {
  const run = (...args: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) =>
      execFile('node', ['node_modules/tsx/dist/cli.mjs', 'scripts/reset-players.ts', ...args], { env: { ...process.env, DATABASE_URL: TEST_DB } }, (e, so, se) => resolve({ code: e ? Number(e.code) : 0, out: so + se })),
    );

  it('shows, refuses while the server runs, then removes everybody but the stores\' records', async () => {
    const a = await client('A', true);
    const b = await client('B');
    await game(a, b);
    await a.api('POST', '/api/account/save', { save: save('Ada', 40) });
    await db.query("INSERT INTO purchases (store, transaction_id, product, player_id, bought_at) VALUES ('apple', 't9', 'x', $1, now())", [a.welcome.you.id]);
    const show = await run();
    expect(show).toMatchObject({ code: 0 });
    expect(show.out).toContain('players: 2 (signed in with Google or Apple: 1), games: 1');
    expect((await run('--erase-all')).out).toContain('the game server is running');
    expect((await run('--yes')).code).toBe(2);
    expect((await db.query('SELECT 1 FROM players')).rowCount).toBe(2);

    const identity = a.identity!;
    await Promise.all(clients.splice(0).map((c) => c.close()));
    await app.close();
    await db.query("UPDATE server_nodes SET heartbeat_at = now() - interval '1 minute'");
    expect(await run('--erase-all')).toMatchObject({ code: 0 });
    for (const t of ['players', 'matches', 'sessions', 'oauth_identities', 'friendships', 'match_commands']) expect((await db.query(`SELECT 1 FROM ${t}`)).rowCount).toBe(0);
    expect((await db.query('SELECT store, player_id FROM purchases')).rows).toEqual([{ store: 'apple', player_id: null }]);

    // the device's old session is unknown; it learns when everything started anew
    ({ app, base } = await startApp(db));
    const back = new Client(base, 'Ada');
    back.cookie = a.cookie;
    const gone = await back.api('GET', '/api/session');
    expect(gone.status).toBe(401);
    expect(Math.abs(gone.body.resetAt - Date.now())).toBeLessThan(60_000);
    const resetAt = gone.body.resetAt;
    const fresh = await back.api('POST', '/api/session', { name: 'Ada', civ: 'roman' });
    expect(fresh.body).toMatchObject({ account: null, resetAt });
    clients.push(back);
    await back.connect();
    // the same Google account is a new player
    expect((await back.oauth(identity)).body.result).toBe('account_created');
    // an app from before the reset sends what it kept: the name stays, the progress starts over
    const old = save('Ada', 900, { awards: [award('mates', 20)], profile: { createdAt: '2026-01-01T00:00:00.000Z', civ: 'japanese' } });
    await back.api('POST', '/api/progress', { achievementPoints: 20 });
    const put = (await back.api('POST', '/api/account/save', { save: old })).body.save;
    expect(put.profile).toMatchObject({ username: 'Ada', civ: 'japanese', avatar: 2, onboarded: true });
    expect(Date.parse(put.profile.createdAt)).toBeGreaterThan(resetAt);
    expect([put.progress.points.single, put.progress.awards, put.stats.matches]).toEqual([0, [], 0]);
    expect((await db.query('SELECT ach_points FROM players WHERE id = $1', [fresh.body.player.id])).rows[0].ach_points).toBe(0);
    // what it earns afterwards counts, and so does everything of an app that knows of the reset (whatever its clock says)
    const later = await back.api('POST', '/api/account/save', { save: { ...put, updatedAt: 2000, progress: { ...put.progress, points: { ...put.progress.points, single: 30 } } } });
    expect(later.body.save.progress.points.single).toBe(30);
    const knows = await back.api('POST', '/api/account/save', { save: save('Ada', 70, { profile: { createdAt: '2020-01-01T00:00:00.000Z' } }), reset: resetAt });
    expect(knows.body.save.progress.points.single).toBe(70);
    await back.api('POST', '/api/progress', { achievementPoints: 20, reset: resetAt });
    expect((await db.query('SELECT ach_points FROM players WHERE id = $1', [fresh.body.player.id])).rows[0].ach_points).toBe(20);
  }, 30_000);
});
