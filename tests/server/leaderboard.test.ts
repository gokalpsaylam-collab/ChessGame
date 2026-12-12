/**
 * Main-menu leaderboards against a real server + PostgreSQL: the ten best ratings and the ten highest
 * achievement totals, public fields only; points come only from an existing session and within the catalog.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, startApp, Client } from './helpers';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let app: App;
let base: string;
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE match_commands, matches, players, rate_buckets, server_nodes CASCADE');
  ({ app, base } = await startApp(db));
});
afterEach(async () => {
  await app.close();
});

const guest = async (name: string) => {
  const c = new Client(base, name);
  await c.session();
  return c;
};
const report = (c: Client | null, achievementPoints: unknown, origin = base) =>
  fetch(`${base}/api/progress`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...(c?.cookie ? { cookie: c.cookie } : {}) }, body: JSON.stringify({ achievementPoints }) });
const board = async (): Promise<any> => (await fetch(`${base}/api/leaderboard`)).json();

describe('leaderboards', () => {
  it('ranks rated players by rating and reporting players by achievement points, ten each, public fields only', async () => {
    // ten guests report through their sessions (the per-address session limit); two more are already stored
    for (let i = 0; i < 10; i++) expect((await report(await guest(`Player ${i + 1}`), 100 + i * 10)).status).toBe(200);
    await db.query(`INSERT INTO players (token_hash, name, civ, ach_points) VALUES (decode('aa', 'hex'), 'Player 11', 'roman', 200), (decode('bb', 'hex'), 'Player 12', 'roman', 210)`);
    // ratings: only players with rated games are listed
    await db.query(`UPDATE players SET mmr = 1000 + (substring(name from 8))::int * 7, rated_games = 3 WHERE name <> 'Player 12'`);
    await db.query(`UPDATE players SET mmr = 3000, rated_games = 0 WHERE name = 'Player 12'`);
    const b = await board();
    expect(b.ranked).toHaveLength(10);
    expect(b.ranked[0]).toEqual({ name: 'Player 11', civ: 'roman', score: 1077, games: 3 });
    expect(b.ranked.map((r: any) => r.score)).toEqual([...b.ranked.map((r: any) => r.score)].sort((x: number, y: number) => y - x));
    expect(b.ranked.some((r: any) => r.name === 'Player 12')).toBe(false);
    expect(b.achievement).toHaveLength(10);
    expect(b.achievement[0]).toEqual({ name: 'Player 12', civ: 'roman', score: 210 });
    expect(Object.keys(b.achievement[0]).sort()).toEqual(['civ', 'name', 'score']);
  });

  it('accepts points only from an existing session, as a whole number within the catalog', async () => {
    expect((await report(null, 50)).status).toBe(401);
    const c = await guest('Ada');
    expect((await report(c, -1)).status).toBe(400);
    expect((await report(c, 1.5)).status).toBe(400);
    expect((await report(c, 10_000_000)).status).toBe(400);
    expect((await report(c, '40')).status).toBe(400);
    expect((await report(c, 40, 'https://evil.example')).status).toBe(403);
    expect((await report(c, 40)).status).toBe(200);
    expect((await board()).achievement).toEqual([{ name: 'Ada', civ: 'roman', score: 40 }]);
    // with its session the board marks the player's own row – only that one, and only for that player
    const other = await guest('Bo');
    expect((await report(other, 30)).status).toBe(200);
    const mine: any = await (await fetch(`${base}/api/leaderboard`, { headers: { cookie: c.cookie! } })).json();
    expect(mine.achievement).toEqual([{ name: 'Ada', civ: 'roman', score: 40, you: true }, { name: 'Bo', civ: 'roman', score: 30 }]);
    expect((await board()).achievement.some((r: any) => 'you' in r)).toBe(false);
    // a later total replaces the earlier one, and the board shows it at once
    expect((await report(c, 65)).status).toBe(200);
    expect((await board()).achievement[0].score).toBe(65);
    const count = await db.query('SELECT count(*)::int AS n FROM players');
    expect(count.rows[0].n).toBe(2);
  });

  it('shows the avatar the session sent, only one of the civilization\'s own', async () => {
    const send = (c: Client, body: object) =>
      fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie: c.cookie }, body: JSON.stringify({ name: c.name, ...body }) });
    const c = await guest('Ada');
    expect((await report(c, 40)).status).toBe(200);
    expect((await send(c, { civ: 'japanese', avatar: 'japanese-3' })).status).toBe(200);
    expect((await board()).achievement).toEqual([{ name: 'Ada', civ: 'japanese', avatar: 'japanese-3', score: 40 }]);
    // another civilization's avatar, a made-up id or none: the board shows the emblem (no avatar field)
    for (const avatar of ['roman-2', 'japanese-10', '../x', 7, undefined]) {
      expect((await send(c, { civ: 'japanese', avatar })).status).toBe(200);
      expect((await board()).achievement[0]).toEqual({ name: 'Ada', civ: 'japanese', score: 40 });
    }
  });

  it("gives the asking player their own place on both boards, also below the top ten", async () => {
    const cs: Client[] = [];
    for (let i = 0; i < 10; i++) cs.push(await guest(`Player ${i + 1}`));
    for (let i = 0; i < 10; i++) expect((await report(cs[i], 500 - i * 10)).status).toBe(200);
    await db.query(`INSERT INTO players (token_hash, name, civ, ach_points, mmr, rated_games) SELECT decode(md5(g::text), 'hex'), 'Old ' || g, 'roman', 1000 + g, 1500 + g, 4 FROM generate_series(1, 30) g`);
    await db.query(`UPDATE players SET mmr = 1100 - (substring(name from 8))::int, rated_games = 2 WHERE name LIKE 'Player %'`);
    const mine = async (c: Client) => ((await (await fetch(`${base}/api/leaderboard`, { headers: { cookie: c.cookie } })).json()) as any).me;
    // Player 3: the 3rd best rating among the guests, behind the 30 stored players → 33rd of 40
    expect(await mine(cs[2])).toEqual({ ranked: { rank: 33, of: 40, score: 1097, games: 2 }, achievement: { rank: 33, of: 40, score: 480 } });
    // a player not on a board yet gets null there; without a session there is no `me`
    await db.query(`UPDATE players SET rated_games = 0 WHERE name = 'Player 1'`);
    expect((await mine(cs[0])).ranked).toBeNull();
    expect('me' in (await board())).toBe(false);
  });

  it('never stores an offensive or staff name, and shows a stored one as Guest', async () => {
    const res: any = await (await fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ name: 'F.u.c.k you', civ: 'roman' }) })).json();
    expect(res.player.name).toBe('Guest');
    const res2: any = await (await fetch(`${base}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ name: 'Admin', civ: 'roman' }) })).json();
    expect(res2.player.name).toBe('Guest');
    // a name stored before the filter knew it
    await db.query(`INSERT INTO players (token_hash, name, civ, ach_points) VALUES (decode('cc', 'hex'), 'orospu', 'roman', 90)`);
    const ada = await guest('Işık');
    expect((await report(ada, 50)).status).toBe(200);
    expect((await board()).achievement).toEqual([{ name: 'Guest', civ: 'roman', score: 90 }, { name: 'Işık', civ: 'roman', score: 50 }]);
  });
});
