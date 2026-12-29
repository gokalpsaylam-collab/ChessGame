/** Friends, sportsmanship stars and what opponents see of each other (server/social.ts), against a real server. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play } from './helpers';
import { earnedFrame, earnedTitle } from '../../server/matchService';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let app: App;
let base: string;
let clock: FakeClock;
const clients: Client[] = [];
const client = async (name: string, account = true) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
};
const idOf = (c: Client) => c.welcome.you.id as string;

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

async function game(a: Client, b: Client, moves = true) {
  const g = await startInviteMatch(a, b);
  let v = g.a.version;
  if (moves) {
    v = (await play(a, g.id, 'e2e4', v)).match.version;
    v = (await play(b, g.id, 'e7e5', v)).match.version;
  }
  await a.send({ type: 'match.resign', matchId: g.id, version: v });
  await b.state(g.id, (m) => m.status === 'finished');
  return g.id;
}
const rate = (c: Client, matchId: string, stars: unknown) => c.api('POST', '/api/ratings', { matchId, stars });
async function befriend(a: Client, b: Client) {
  const code = (await b.api('GET', '/api/friends')).body.code;
  expect((await a.api('POST', '/api/friends', { code })).body).toEqual({ result: 'sent' });
  expect((await b.api('POST', '/api/friends/respond', { playerId: idOf(a), accept: true })).status).toBe(200);
}
const friendsOf = async (c: Client) => (await c.api('GET', '/api/friends')).body;

describe('sportsmanship stars', () => {
  it('one vote per game, changeable; only players of a real, finished game with an account', async () => {
    const a = await client('A');
    const b = await client('B');
    const guest = await client('G', false);
    const live = await startInviteMatch(a, b);
    expect((await rate(a, live.id, 5)).status).toBe(404); // not over
    await a.send({ type: 'match.resign', matchId: live.id, version: live.a.version });
    await b.state(live.id, (m) => m.status === 'finished');
    expect((await rate(a, live.id, 5)).body.error).toBe('too_short');
    const id = await game(a, b);
    for (const bad of [0, 6, 2.5, '5', null]) expect((await rate(a, id, bad)).body.error).toBe('bad_stars');
    expect((await rate(guest, id, 5)).body.error).toBe('account_required');
    expect((await rate(await client('C'), id, 1)).status).toBe(404);
    expect((await rate(a, id, 5)).status).toBe(200);
    expect((await rate(a, id, 3)).status).toBe(200);
    expect((await db.query('SELECT stars FROM opponent_ratings')).rows).toEqual([{ stars: 3 }]);
    clock.advance(8 * 86_400_000);
    expect((await rate(b, id, 5)).body.error).toBe('too_late');
  });

  it('three games a week with the same player, and one voice each in the mean', async () => {
    const a = await client('A');
    const b = await client('B');
    for (let i = 0; i < 3; i++) expect((await rate(a, await game(a, b), 5)).status).toBe(200);
    expect((await rate(a, await game(a, b), 5)).body.error).toBe('rated_enough');
    expect((await db.query('SELECT fair_votes, fair_score, fair_weight FROM players WHERE id = $1', [idOf(b)])).rows[0]).toEqual({ fair_votes: 1, fair_score: 5, fair_weight: null });
  });

  it('shown from five givers on: in the match, on the board with its place, and gone with the account', async () => {
    const star = await client('Star');
    const givers: Client[] = [];
    for (let i = 0; i < 5; i++) {
      const g = await client(`G${i}`);
      const id = await game(g, star);
      expect((await rate(g, id, i ? 5 : 3)).status).toBe(200);
      givers.push(g);
      const board = (await g.api('GET', '/api/leaderboard')).body;
      expect(board.fair).toHaveLength(i < 4 ? 0 : 1);
    }
    const mine = (await star.api('GET', '/api/leaderboard')).body;
    expect(mine.fair[0]).toEqual({ name: 'Star', civ: 'roman', score: 4.6, votes: 5, you: true });
    expect(mine.me.fair).toEqual({ rank: 1, of: 1, score: 4.6, votes: 5 });
    const g = await startInviteMatch(givers[0], star);
    expect(g.a.opponent.fair).toEqual({ score: 4.6, votes: 5, place: 1 });
    expect(g.a.creator.fair).toBeUndefined();
    await givers[0].send({ type: 'match.resign', matchId: g.id, version: g.a.version });
    // a giver's account goes: so does the vote
    expect((await givers[1].api('POST', '/api/account/delete', {})).status).toBe(200);
    expect((await star.api('GET', '/api/leaderboard')).body.fair).toHaveLength(0);
    const out = (await star.api('GET', '/api/account/export')).body.social;
    expect(out.starsReceived).toEqual({ average: 4.5, players: 4 });
  });
});

describe('what the opponent sees', () => {
  it("the player's portrait and rank travel with the match; no MMR before a rated game", async () => {
    const a = await client('A', false);
    const b = await client('B', false);
    await b.api('POST', '/api/session', { name: 'B', civ: 'roman', avatar: 'roman-3', title: 'novice' });
    const g = await startInviteMatch(a, b);
    expect(g.a.opponent).toMatchObject({ name: 'B', avatar: 'roman-3', title: 'novice' });
    expect(g.a.opponent.mmr).toBeUndefined();
    await b.api('POST', '/api/session', { name: 'B', civ: 'roman', title: '<b>king</b>' });
    expect((await db.query("SELECT title FROM players WHERE name = 'B'")).rows[0].title).toBe('novice');
    // a rank its rating has not earned is not shown to anyone
    const c = await client('C', false);
    await c.api('POST', '/api/session', { name: 'C', civ: 'roman', title: 'sovereign' });
    expect((await startInviteMatch(await client('D', false), c)).a.opponent.title).toBe('recruit');
  });

  it('a rated game shows the new MMR on both sides as soon as it ends', async () => {
    const a = await client('A');
    const b = await client('B');
    await a.send({ type: 'queue.join', tc: '5+3' });
    await b.send({ type: 'queue.join', tc: '5+3' });
    const m = (await a.waitFor((x) => x.type === 'state' && x.match.status === 'pending')).match;
    await a.send({ type: 'match.ready', matchId: m.id, version: m.version });
    await b.send({ type: 'match.ready', matchId: m.id, version: m.version });
    const s = await a.state(m.id, (x) => x.status === 'active');
    const [w, k] = s.you === 'w' ? [a, b] : [b, a];
    let v = (await play(w, m.id, 'e2e4', s.version)).match.version;
    v = (await play(k, m.id, 'e7e5', v)).match.version;
    const ack = await k.send({ type: 'match.resign', matchId: m.id, version: v });
    const seen = [ack.match.creator.mmr, ack.match.opponent.mmr].sort((x, y) => x - y);
    expect(seen).toEqual([ack.match.rating.w.after, ack.match.rating.b.after].sort((x, y) => x - y));
    expect(seen[0]).toBeLessThan(seen[1]);
    expect((await w.send({ type: 'session.sync' })).me.mmr).toBe(ack.match.rating.w.after);
  });

  it('a rank the points do not reach is shown as the one they do', () => {
    expect(earnedTitle('sovereign', { single: 0 }, 1000)).toBe('recruit');
    expect(earnedTitle('sovereign', { single: 2000, vs: 249 }, 1199)).toBe('recruit');
    expect(earnedTitle('sovereign', { single: 2000, vs: 250 }, 1199)).toBe('novice'); // level 10 = 2250 points
    expect(earnedTitle('sovereign', { single: 0 }, 1200)).toBe('tactician');
    expect(earnedTitle('sovereign', undefined, 1450)).toBe('sentinel');
    expect(earnedTitle('sovereign', { single: 0 }, 1800)).toBe('sovereign');
    expect(earnedTitle('recruit', { single: 5000 }, 1900)).toBe('recruit');
  });

  it('only the two finest frames are told to others, and only when the rating has earned them', () => {
    expect(['iron', 'gold', 'laurel', 'crown', null].map((f) => earnedFrame(f, 2000))).toEqual([null, null, 'laurel', 'crown', null]);
    expect([earnedFrame('laurel', 1599), earnedFrame('laurel', 1600), earnedFrame('crown', 1799)]).toEqual([null, 'laurel', null]);
  });
});

describe('friends', () => {
  it('by code: request, acceptance, presence, removal', async () => {
    const a = await client('A');
    const b = await client('B');
    const guest = await client('G', false);
    expect(await friendsOf(guest)).toEqual({ code: null, hidden: false, busy: false, friends: [], requests: [], sent: [] });
    const code = (await friendsOf(b)).code;
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await friendsOf(b)).code).toBe(code);
    expect((await guest.api('POST', '/api/friends', { code })).body.error).toBe('account_required');
    expect((await b.api('POST', '/api/friends', { code })).body.error).toBe('friend_code_own');
    expect((await a.api('POST', '/api/friends', { code: 'ZZZZ-ZZZZ' })).body.error).toBe('friend_code_invalid');
    expect((await a.api('POST', '/api/friends', { code: code.toLowerCase() })).body.result).toBe('sent');
    await b.waitFor((m) => m.type === 'friends');
    expect((await friendsOf(b)).requests).toMatchObject([{ id: idOf(a), name: 'A' }]);
    expect((await friendsOf(a)).friends).toEqual([]);
    expect((await friendsOf(a)).sent).toMatchObject([{ id: idOf(b), name: 'B' }]);
    // the sender cannot accept for the other
    expect((await a.api('POST', '/api/friends/respond', { playerId: idOf(b), accept: true })).status).toBe(404);
    expect((await b.api('POST', '/api/friends/respond', { playerId: idOf(a), accept: true })).status).toBe(200);
    expect((await friendsOf(a)).friends).toMatchObject([{ id: idOf(b), name: 'B', state: 'online' }]);
    expect((await a.api('POST', '/api/friends', { code })).body.result).toBe('already');
    // hidden: offline, and nothing about when
    await b.api('POST', '/api/friends/privacy', { hidden: true });
    const f = (await friendsOf(a)).friends[0];
    expect(f.state).toBe('offline');
    expect(f.lastSeen).toBeUndefined();
    await a.api('DELETE', `/api/friends/${idOf(b)}`);
    expect((await friendsOf(b)).friends).toEqual([]);
  });

  it('after a game by id; strangers and guests cannot be asked; two requests make a friendship', async () => {
    const a = await client('A');
    const b = await client('B');
    const guest = await client('G', false);
    expect((await a.api('POST', '/api/friends', { playerId: idOf(b) })).status).toBe(404);
    await game(a, b);
    await game(a, guest);
    expect((await a.api('POST', '/api/friends', { playerId: idOf(guest) })).body.error).toBe('friend_guest');
    expect((await a.api('POST', '/api/friends', { playerId: idOf(b) })).body.result).toBe('sent');
    expect((await b.api('POST', '/api/friends', { playerId: idOf(a) })).body.result).toBe('accepted');
  });

  it('a declined or blocked sender is only told "sent"; a block ends the friendship', async () => {
    const a = await client('A');
    const b = await client('B');
    await game(a, b);
    const ask = () => a.api('POST', '/api/friends', { playerId: idOf(b) });
    await ask();
    await b.api('POST', '/api/friends/respond', { playerId: idOf(a), accept: false });
    expect((await ask()).body.result).toBe('sent');
    expect((await friendsOf(b)).requests).toEqual([]);
    clock.advance(31 * 86_400_000);
    await ask();
    expect((await friendsOf(b)).requests).toHaveLength(1);
    await b.api('POST', '/api/friends/respond', { playerId: idOf(a), accept: true });
    await b.api('POST', '/api/blocks', { playerId: idOf(a) });
    expect((await friendsOf(a)).friends).toEqual([]);
    expect((await ask()).body.result).toBe('sent');
    expect((await friendsOf(b)).requests).toEqual([]);
  });

  it('a request by code can be answered by id and blocked without having met; a sent one is taken back', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const code = (await friendsOf(b)).code;
    for (const p of [a, c]) await p.api('POST', '/api/friends', { code });
    // what the card of an installed app sends for "accept"
    expect((await b.api('POST', '/api/friends', { playerId: idOf(a) })).body.result).toBe('accepted');
    expect((await b.api('POST', '/api/blocks', { playerId: idOf(c) })).status).toBe(200);
    expect((await friendsOf(b)).requests).toEqual([]);
    // the blocked sender sees no difference
    expect((await friendsOf(c)).sent).toMatchObject([{ id: idOf(b) }]);
    await c.api('DELETE', `/api/friends/${idOf(b)}`);
    expect((await friendsOf(c)).sent).toEqual([]);
    const d = await client('D');
    await d.api('POST', '/api/friends', { code });
    await d.api('DELETE', `/api/friends/${idOf(b)}`);
    expect((await friendsOf(b)).requests).toEqual([]);
    // a stranger still cannot be blocked or asked by id
    expect((await d.api('POST', '/api/friends', { playerId: idOf(c) })).status).toBe(404);
  });

  it("a friend's game: shown as playing, watched without a code, not when closed or hidden", async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    await befriend(c, a);
    expect((await c.send({ type: 'friend.watch', playerId: idOf(a) })).error).toBe('friend_not_playing');
    const g = await startInviteMatch(a, b);
    expect((await friendsOf(c)).friends[0]).toMatchObject({ state: 'playing', game: { kind: 'friend', tc: '5+3', canWatch: true } });
    expect((await c.send({ type: 'friend.watch', playerId: idOf(b) })).error).toBe('friend_not_playing'); // not a friend
    const w = await c.send({ type: 'friend.watch', playerId: idOf(a) });
    expect(w).toMatchObject({ ok: true, watching: g.id });
    const seen = await c.state(g.id);
    expect(seen.role).toBe('spectator');
    expect(seen.creator.id).toBe('creator');
    await b.send({ type: 'match.spectators', matchId: g.id, allow: false });
    await c.waitFor((m) => m.type === 'watch_end');
    expect((await friendsOf(c)).friends[0].game.canWatch).toBe(false);
    expect((await c.send({ type: 'friend.watch', playerId: idOf(a) })).error).toBe('watch_closed');
    await a.api('POST', '/api/friends/privacy', { hidden: true });
    expect((await c.send({ type: 'friend.watch', playerId: idOf(a) })).error).toBe('friend_not_playing');
  });

  it('an invitation to a room reaches the friend, who joins it without the code', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    await befriend(a, b);
    const room = (await a.send({ type: 'room.create', tc: '10+0', color: 'random' })).match;
    expect((await a.send({ type: 'friend.invite', matchId: room.id, playerId: idOf(c) })).error).toBe('friend_offline');
    expect((await b.send({ type: 'friend.invite', matchId: room.id, playerId: idOf(a) })).error).toBe('not_a_member');
    expect((await a.send({ type: 'friend.invite', matchId: room.id, playerId: idOf(b) })).ok).toBe(true);
    const inv = await b.waitFor((m) => m.type === 'friend_invite');
    expect(inv).toMatchObject({ matchId: room.id, tc: '10+0', from: { name: 'A' } });
    expect(JSON.stringify(inv)).not.toContain(room.inviteCode);
    expect((await c.send({ type: 'friend.join', matchId: room.id })).error).toBe('invite_invalid');
    const j = await b.send({ type: 'friend.join', matchId: room.id });
    expect(j.match).toMatchObject({ id: room.id, status: 'pending' });
  });

  it('busy: friends see the player online, but cannot invite them; hidden wins over busy', async () => {
    const a = await client('A');
    const b = await client('B');
    await befriend(a, b);
    const status = (body: object) => b.api('POST', '/api/friends/privacy', body);
    const seen = async () => (await friendsOf(a)).friends[0];
    const room = (await a.send({ type: 'room.create', tc: '10+0', color: 'random' })).match;
    const invite = async () => a.send({ type: 'friend.invite', matchId: room.id, playerId: idOf(b) });
    expect((await seen()).busy).toBeUndefined();
    expect((await status({ hidden: false, busy: true })).status).toBe(200);
    expect(await friendsOf(b)).toMatchObject({ hidden: false, busy: true });
    expect(await seen()).toMatchObject({ state: 'online', busy: true });
    expect((await invite()).error).toBe('friend_dnd');
    // an older client sends only "hidden": busy stays, and is not told while the player is hidden
    await status({ hidden: true });
    expect((await seen()).state).toBe('offline');
    expect((await seen()).busy).toBeUndefined();
    expect((await invite()).error).toBe('friend_offline');
    await status({ hidden: false });
    expect((await seen()).busy).toBe(true);
    await status({ busy: false });
    expect((await invite()).ok).toBe(true);
    for (const bad of [{}, { busy: 'yes' }, { hidden: 1, busy: true }]) expect((await status(bad)).body.error).toBe('bad_body');
  });
});
