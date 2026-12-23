import { describe, it, expect } from 'vitest';
import { ProfileStore, defaultProfile, normalize, winRate, cleanUsername, rankedSummary, withTitle } from '../../src/profile/ProfileStore';
import { aiAnswer } from '../../src/online/phrases';
import { stampBlock } from '../../src/profile/cloudProfile';
import { levelFromXp, levelProgress, xpForLevel } from '../../src/profile/progression';
import { avatarsFor, AVATARS, BACKGROUNDS, BOARDS, FRAMES, TITLES } from '../../src/profile/catalog';
import { visibleChoices, CLASSIC_LOOK } from '../../src/profile/looks';
import { STARTER_SETS } from '../../src/board/pieceArt';
import { RANK_TIERS, STARTER_SET_LEVELS, topTier } from '../../src/core/balance';
import { emptyProgress, moveStats, recordOf, type ResultEvent } from '../../src/progress/progress';
import { BOARD_ART } from '../../src/profile/boardArt';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

let n = 0;
const stats = (playerMoves = 30) => ({ ...moveStats([], 'w', false), playerMoves });
/** A Single (vs computer) result plus its history record. */
const match = (outcome: 'victory' | 'defeat' | 'draw', reason: any = 'checkmate', difficulty: any = 'normal'): [ResultEvent, any] => [
  { kind: 'single', id: `t${++n}`, outcome, color: 'w', reason, difficulty, stats: { ...stats(), mated: outcome === 'victory' && reason === 'checkmate' }, look: { board: null, hall: null, pieces: null } },
  { mode: 'single', civ: 'turkish', opponentCiv: 'roman', difficulty, color: 'w', outcome, reason, moves: 30 },
];

describe('levels (from game points, independent of MMR)', () => {
  it('levels follow an increasing game-point curve', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(50);
    expect(xpForLevel(3)).toBe(150);
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(49)).toBe(1);
    expect(levelFromXp(50)).toBe(2);
    expect(levelFromXp(149)).toBe(2);
    expect(levelFromXp(150)).toBe(3);
    expect(levelProgress(100)).toEqual({ level: 2, into: 50, needed: 100, ratio: 0.5 });
  });
});

describe('ProfileStore', () => {
  it('starts with an empty, not-onboarded default profile on the classic look', () => {
    const s = new ProfileStore(new MemoryStorage());
    expect(s.isOnboarded()).toBe(false);
    expect(s.get().stats.matches).toBe(0);
    expect(s.get().look).toEqual(CLASSIC_LOOK);
    expect(s.get().progress.points).toEqual({ tutorial: 0, single: 0, vs: 0 });
    expect(s.get().progress.rating).toBeNull();
  });

  it('saves a draft and reloads it after a restart', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    const d = s.draft();
    d.username = '  Gokturk  Khan ';
    d.civ = 'japanese';
    d.avatarId = 'japanese-2';
    d.onboarded = true;
    s.save(d);
    const reloaded = new ProfileStore(storage);
    expect(reloaded.isOnboarded()).toBe(true);
    expect(reloaded.get().username).toBe('Gokturk Khan');
    expect(reloaded.get().civ).toBe('japanese');
    expect(reloaded.get().avatarId).toBe('japanese-2');
    expect(reloaded.get().pieceSetId).toBe('japanese-classic');
  });

  it('cancel = discarding the draft leaves the saved profile untouched', () => {
    const s = new ProfileStore(new MemoryStorage());
    const d = s.draft();
    d.username = 'Changed';
    expect(s.get().username).toBe('');
  });

  it('changing civilization resets an avatar of another civilization', () => {
    const p = { ...defaultProfile(), civ: 'egyptian' as const, avatarId: 'turkish-1' };
    expect(normalize(p).avatarId).toBeNull();
    expect(normalize({ ...p, avatarId: 'egyptian-3' }).avatarId).toBe('egyptian-3');
  });

  it('records real match results, game points and history; a draft cannot overwrite them', () => {
    const s = new ProfileStore(new MemoryStorage());
    const r1 = s.applyResult(...match('victory', 'checkmate', 'easy'));
    expect(r1.points).toEqual([{ mode: 'single', amount: 10, source: 'win' }, { mode: 'single', amount: 5, source: 'checkmate' }]);
    s.applyResult(...match('defeat', 'checkmate'));
    s.applyResult(...match('draw', 'stalemate'));
    s.applyResult(...match('victory', 'threefold_repetition'));
    const st = s.get().stats;
    expect(st).toEqual({ matches: 4, victories: 2, defeats: 1, draws: 1, checkmates: 1 });
    expect(winRate(st)).toBe(50);
    expect(s.get().history).toHaveLength(4);
    expect(s.get().history[0].outcome).toBe('victory');
    expect(s.get().history[0].points).toBe(20);
    const d = s.draft();
    d.xp = 999999;
    d.stats.victories = 500;
    d.progress.points.single = 99999;
    s.save(d);
    expect(s.get().stats.victories).toBe(2);
    expect(s.get().xp).toBe(15 + 2 + 8 + 20);
    expect(s.get().progress.points.single).toBe(45);
  });

  it('the same result applied twice (refresh, double click, repeated message) counts once', () => {
    const s = new ProfileStore(new MemoryStorage());
    const m = match('victory');
    s.applyResult(...m);
    const again = s.applyResult(...m);
    expect(again.duplicate).toBe(true);
    expect(s.get().stats.matches).toBe(1);
    expect(s.get().progress.points.single).toBe(25);
  });

  it('progress, looks and the rating survive a reload (re-login)', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    s.syncRating({ mmr: 1210, peak: 1210, games: 12 });
    const d = s.draft();
    d.civ = 'japanese';
    d.look = { board: 'japanese-navy', hall: 'sakura-garden', pieces: 'japanese' };
    s.save(d);
    s.applyResult(...match('victory'));
    const back = new ProfileStore(storage).get();
    expect(back.look).toEqual({ board: 'japanese-navy', hall: 'sakura-garden', pieces: 'japanese' });
    expect(back.progress.rating).toEqual({ mmr: 1210, peak: 1210, games: 12 });
    expect(back.progress.points.single).toBe(25);
  });

  it('a locked look cannot be saved; an MMR loss keeps what the peak opened', () => {
    const s = new ProfileStore(new MemoryStorage());
    const d = s.draft();
    d.civ = 'roman';
    d.look = { board: 'roman-silver', hall: 'colosseum', pieces: 'roman' };
    s.save(d);
    expect(s.get().look).toEqual(CLASSIC_LOOK);
    s.syncRating({ mmr: 1065, peak: 1065, games: 4 });
    const d2 = s.draft();
    d2.look = { board: 'roman-silver', hall: 'colosseum', pieces: 'roman' };
    s.save(d2);
    expect(s.get().look).toEqual({ board: 'roman-silver', hall: 'classic', pieces: 'ivory-ebony' });
    s.syncRating({ mmr: 990, peak: 1065, games: 6 });
    expect(s.get().look.board).toBe('roman-silver');
  });

  it('starter piece sets: Ivory & Ebony by default, Cut Stone at level 3, Palace Seal at level 5; kept across reloads; old or missing sets fall back', () => {
    const mem = new MemoryStorage();
    let s = new ProfileStore(mem);
    expect(s.get().look.pieces).toBe('ivory-ebony');
    // the sets are listed by the level that opens them
    expect([...STARTER_SETS]).toEqual(['ivory-ebony', 'cut-stone', 'palace-seal']);
    const levels = STARTER_SETS.map((id) => STARTER_SET_LEVELS[id] ?? 1);
    expect(levels).toEqual([1, 3, 5]);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    const withPoints = (set: string, n: number) => {
      const raw = JSON.parse(mem.getItem('chess-civilizations.profile.v1')!);
      raw.progress.points = { tutorial: 0, single: n, vs: 0 };
      raw.look.pieces = set;
      mem.setItem('chess-civilizations.profile.v1', JSON.stringify(raw));
      return new ProfileStore(mem);
    };
    // a new player can only take Ivory & Ebony
    for (const id of ['cut-stone', 'palace-seal']) {
      const d0 = s.draft();
      d0.look = { ...d0.look, pieces: id };
      s.save(d0);
      expect(s.get().look.pieces).toBe('ivory-ebony');
    }
    // Cut Stone: refused at level 2 (one point short of level 3), open at level 3
    expect(levelFromXp(xpForLevel(3))).toBe(3);
    expect(withPoints('cut-stone', xpForLevel(3) - 1).get().look.pieces).toBe('ivory-ebony');
    s = withPoints('cut-stone', xpForLevel(3));
    expect(s.get().look.pieces).toBe('cut-stone');
    expect(new ProfileStore(mem).get().look.pieces).toBe('cut-stone');
    // Palace Seal: refused at level 4 (499 game points), open at level 5 (500)
    expect(withPoints('palace-seal', xpForLevel(5) - 1).get().look.pieces).toBe('ivory-ebony');
    s = withPoints('palace-seal', xpForLevel(5));
    expect(levelFromXp(xpForLevel(5))).toBe(5);
    expect(s.get().look.pieces).toBe('palace-seal');
    expect(new ProfileStore(mem).get().look.pieces).toBe('palace-seal');
    // changing pieces leaves board and hall alone
    s.syncRating({ mmr: 1130, peak: 1130, games: 8 });
    const d = s.draft();
    d.civ = 'roman';
    d.look = { board: 'roman-silver', hall: 'colosseum', pieces: 'cut-stone' };
    s.save(d);
    const d2 = s.draft();
    d2.look = { ...d2.look, pieces: 'palace-seal' };
    s.save(d2);
    expect(s.get().look).toEqual({ board: 'roman-silver', hall: 'colosseum', pieces: 'palace-seal' });
    // civilization pieces stay locked below 1200
    const d3 = s.draft();
    d3.look = { ...d3.look, pieces: 'roman' };
    s.save(d3);
    expect(s.get().look.pieces).toBe('ivory-ebony');
    // a stored legacy 'classic' (or missing) set becomes Ivory & Ebony; a valid civ set is kept
    const legacy = { ...defaultProfile(), onboarded: true, username: 'Old', look: { board: 'classic', hall: 'classic', pieces: 'classic' } } as any;
    expect(normalize(legacy).look.pieces).toBe('ivory-ebony');
    delete legacy.look.pieces;
    expect(normalize(legacy).look.pieces).toBe('ivory-ebony');
    const civ = { ...defaultProfile(), civ: 'japanese', onboarded: true, username: 'Civ', look: { board: 'classic', hall: 'classic', pieces: 'japanese' } } as any;
    civ.progress = { ...civ.progress, rating: { mmr: 1210, peak: 1210, games: 12 } };
    expect(normalize(civ).look.pieces).toBe('japanese');
  });

  it("civilization items belong to their civilization: another civilization's board, hall and pieces are hidden and fall back", () => {
    // a level-3 player (Cut Stone open)
    const mem = new MemoryStorage();
    const s0 = new ProfileStore(mem);
    s0.save(s0.draft());
    const raw = JSON.parse(mem.getItem('chess-civilizations.profile.v1')!);
    raw.progress.points = { tutorial: 0, single: xpForLevel(3), vs: 0 };
    mem.setItem('chess-civilizations.profile.v1', JSON.stringify(raw));
    const s = new ProfileStore(mem);
    s.syncRating({ mmr: 1210, peak: 1210, games: 12 });
    // a Rome player sees the free items and Rome's only
    const ids = (cat: 'board' | 'hall' | 'pieces', civ: 'roman' | 'egyptian') => visibleChoices(cat, civ).map((c) => c.id);
    expect(ids('board', 'roman')).toEqual(['classic', 'marble-walnut', 'roman-silver']);
    expect(ids('hall', 'roman')).toEqual(['classic', 'forum-night', 'colosseum']);
    expect(ids('pieces', 'roman')).toEqual(['ivory-ebony', 'cut-stone', 'palace-seal', 'roman']);
    expect(ids('hall', 'egyptian')).not.toContain('colosseum');
    // Egypt's items cannot be saved by a Rome player
    const d = s.draft();
    d.civ = 'roman';
    d.look = { board: 'egyptian-teal', hall: 'nile-moon', pieces: 'egyptian' };
    s.save(d);
    expect(s.get().look).toEqual(CLASSIC_LOOK);
    // switching civilization drops the old one's items, keeps the free ones
    const d2 = s.draft();
    d2.look = { board: 'roman-silver', hall: 'colosseum', pieces: 'cut-stone' };
    s.save(d2);
    const d3 = s.draft();
    d3.civ = 'egyptian';
    s.save(d3);
    expect(s.get().look).toEqual({ board: 'classic', hall: 'classic', pieces: 'cut-stone' });
  });

  it('older saves: XP becomes Single game points at half (same level), looks start classic', () => {
    const old = { ...defaultProfile(), civ: 'roman' as const, boardId: 'roman-silver', backgroundId: 'colosseum', onboarded: true, username: 'Old' } as any;
    delete old.progress;
    delete old.look;
    old.ranks = { roman: { xp: 600, titleId: 'tactician', frameId: 'silver' }, turkish: { xp: 100, titleId: 'recruit', frameId: 'iron' } };
    const p = normalize(old);
    expect(p.progress.points.single).toBe(350);
    expect(levelFromXp(p.xp)).toBe(levelFromXp(350));
    expect(p.look).toEqual(CLASSIC_LOOK);
    expect(p.menuThemeId).toBe('endless-observatory'); // the old menu hall moves to the first starter theme
    expect(p.titleId).toBe('recruit'); // level 4 (350 pts): Novice needs level 10, Tactician 1200 MMR
  });

  it('the road of ranks: level 10 opens the second step, the highest MMR the later ones', () => {
    expect([1, 9, 10, 99].map((l) => topTier(l, 0))).toEqual([0, 0, 1, 1]);
    expect([1199, 1200, 1400, 1600, 1800, 2400].map((m) => topTier(1, m))).toEqual([0, 2, 3, 4, 5, 5]);
    expect(FRAMES).toHaveLength(RANK_TIERS.length);
    expect(TITLES).toHaveLength(RANK_TIERS.length);
    const rated = (peak: number, mmr = peak) => ({ ...emptyProgress(), rating: { mmr, peak, games: 30 } });
    const at = (frameId: string, peak: number, mmr?: number) => normalize({ ...defaultProfile(), frameId, progress: rated(peak, mmr) });
    expect(at('crown', 1799).frameId).toBe('iron');
    expect(at('crown', 1810, 1300).frameId).toBe('crown'); // a later loss never closes it
    expect(at('silver', 1810).frameId).toBe('iron'); // silver asks for level 10, not for MMR
    expect(at('iron', 1650).titleId).toBe('regent');
  });

  it('a save opened on a new device keeps its frame and title until the rating is known', () => {
    const { ranks: _r, ...rest } = { ...defaultProfile(), frameId: 'laurel', titleId: 'regent', ratingPending: true as const };
    const p = normalize({ ...rest, ranks: { turkish: { xp: 0, titleId: 'regent', frameId: 'laurel' } } } as never);
    expect([p.frameId, p.titleId]).toEqual(['laurel', 'regent']);
    const known = normalize({ ...p, progress: { ...p.progress, rating: { mmr: 1100, peak: 1250, games: 9 } } });
    expect([known.frameId, known.titleId, known.ratingPending]).toEqual(['iron', 'tactician', undefined]);
  });

  it('locks frames and titles above the player level', () => {
    const p = { ...defaultProfile(), frameId: 'gold', titleId: 'sovereign', xp: 0 };
    expect(normalize(p).frameId).toBe('iron');
    expect(normalize(p).titleId).toBe('recruit');
  });

  it('an older save shows the highest rank its level opens, whatever title it held', () => {
    const { ranks: _r, progress: _p, ...rest } = { ...defaultProfile(), titleId: 'squire', xp: 100000 };
    expect(normalize(rest as never).titleId).toBe('novice'); // the later ones ask for MMR
  });

  it('every civilization shares the same level (game points are per player, not per civilization)', () => {
    const s = new ProfileStore(new MemoryStorage());
    for (let i = 0; i < 6; i++) s.applyResult(...match('victory', 'checkmate', 'hard'));
    expect(s.get().xp).toBe(240);
    for (let i = 0; i < 60; i++) s.applyResult(...match('victory', 'checkmate', 'hard'));
    const xp = s.get().xp;
    expect(levelFromXp(xp)).toBeGreaterThanOrEqual(10);
    // level 10: the rank has risen to the highest open one, for every civilization
    expect(s.get().titleId).toBe('novice');
    const j = s.draft();
    j.civ = 'japanese';
    s.save(j);
    expect(s.get().xp).toBe(xp);
    expect(s.get().ranks.turkish.titleId).toBe('novice');
    expect(s.get().titleId).toBe('novice');
  });

  it('a rank rises with the level unless a lower one was chosen', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    for (let i = 0; i < 66; i++) s.applyResult(...match('victory', 'checkmate', 'hard'));
    expect(s.get().titleId).toBe('novice');
    s.save(withTitle(s.draft(), 'recruit'));
    expect(s.get().titleId).toBe('recruit');
    for (let i = 0; i < 20; i++) s.applyResult(...match('victory', 'checkmate', 'hard'));
    expect(levelFromXp(s.get().xp)).toBeGreaterThanOrEqual(10);
    expect(s.get().titleId).toBe('recruit');
    expect(new ProfileStore(storage).get().titleId).toBe('recruit'); // also after a restart
    expect(s.get().ranks.roman.titleId).toBe('novice');
    // the highest one again: it goes on rising
    s.save(withTitle(s.draft(), 'novice'));
    expect(s.get().ranks.turkish.chosen).toBeUndefined();
  });

  it('a rank that rose by itself is no change of the profile to sync; a chosen one is', () => {
    const p = normalize({ ...defaultProfile(), civ: 'turkish' });
    const risen = { ...p, ranks: { ...p.ranks, turkish: { ...p.ranks.turkish, titleId: 'novice' } } };
    expect(stampBlock(risen)).toBe(stampBlock(p));
    expect(stampBlock({ ...p, ranks: { ...p.ranks, turkish: { ...p.ranks.turkish, chosen: true } } })).not.toBe(stampBlock(p));
  });

  it('reset wipes everything', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    const d = s.draft();
    d.username = 'X';
    d.onboarded = true;
    s.save(d);
    s.applyResult(...match('victory'));
    s.reset();
    expect(new ProfileStore(storage).isOnboarded()).toBe(false);
    expect(new ProfileStore(storage).get().stats.matches).toBe(0);
  });

  it('survives corrupted storage', () => {
    const storage = new MemoryStorage();
    storage.setItem('chess-civilizations.profile.v1', '{not json');
    expect(new ProfileStore(storage).get().username).toBe('');
  });

  it('sanitises usernames', () => {
    expect(cleanUsername('<b>Ada</b>  Lovelace')).toBe('bAda/b Lovelace');
    expect(cleanUsername('x'.repeat(40))).toHaveLength(18);
  });

  it('catalog: every civilization has its 4 named avatars', () => {
    expect(avatarsFor('japanese').map((a) => a.name)).toEqual(['The Elder Lord', 'Harbor Merchant', 'Master Calligrapher', 'Woodblock Printer']);
    expect(avatarsFor('egyptian').map((a) => a.name)).toEqual(['Temple Healer', 'Master Builder', 'Royal Scribe', 'Daughter of the Nile']);
    expect(avatarsFor('roman').map((a) => a.name)).toEqual(['Harbor Magistrate', 'Architect of the Forum', 'Mosaic Artisan', 'Aqueduct Engineer']);
    expect(avatarsFor('turkish').map((a) => a.name)).toEqual(['Master Bowyer', 'Rider of the Steppe', 'Keeper of the Yurt', 'Elder of the Clan']);
    expect(AVATARS).toHaveLength(16);
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(16);
  });

  it('a Japanese avatar is kept for Japan and reset when switching civilization', () => {
    const p = { ...defaultProfile(), civ: 'japanese' as const, avatarId: 'japanese-4' };
    expect(normalize(p).avatarId).toBe('japanese-4');
    expect(normalize({ ...p, civ: 'roman' }).avatarId).toBeNull();
  });
});

describe('civilization halls', () => {
  const civs = ['turkish', 'japanese', 'roman', 'egyptian'] as const;
  it('each civilization has two own halls (the shared paintings are menu themes now)', () => {
    for (const c of civs) expect(BACKGROUNDS.filter((b) => b.civ === c)).toHaveLength(2);
    expect(BACKGROUNDS.filter((b) => !b.civ)).toHaveLength(0);
  });
});

describe('civilization boards', () => {
  const civs = ['turkish', 'japanese', 'roman', 'egyptian'] as const;
  it('each civilization has one painted board (cut from its match art) with slice data; one board is shared', () => {
    for (const c of civs) {
      const own = BOARDS.filter((b) => b.civ === c);
      expect(own).toHaveLength(1);
      for (const b of own) expect(BOARD_ART[b.id]?.slice).toHaveLength(4);
    }
    expect(BOARDS.filter((b) => !b.civ).map((b) => b.id)).toEqual(['marble-walnut']);
  });
  it('a saved board of the old catalog falls back to the shared one', () => {
    expect(normalize({ ...defaultProfile(), boardId: 'roman-mosaic' }).boardId).toBe('marble-walnut');
  });
});

describe('ranked menu summary', () => {
  it('no rating yet → null (the menu shows "loading" or "offline", never zeros)', () => {
    expect(rankedSummary(defaultProfile().progress)).toBeNull();
  });

  it('uses the server record; the win rate counts draws as games (same rule as the profile)', () => {
    const s = new ProfileStore(new MemoryStorage());
    s.syncRating({ mmr: 1042, peak: 1050, games: 7, record: { wins: 4, losses: 2, draws: 1 } });
    expect(rankedSummary(s.get().progress)).toEqual({ rating: 1042, games: 7, wins: 4, losses: 2, draws: 1, winRate: 57.1 });
    expect(winRate({ ...defaultProfile().stats, matches: 7, victories: 4 })).toBe(57.1);
  });

  it('a later rating without a record keeps the last record; the record survives a reload', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    s.syncRating({ mmr: 1020, peak: 1020, games: 1, record: { wins: 1, losses: 0, draws: 0 } });
    s.syncRating({ mmr: 1020, peak: 1020, games: 1 });
    expect(new ProfileStore(storage).get().progress.rating?.record).toEqual({ wins: 1, losses: 0, draws: 0 });
  });

  it('an older server without a record: wins / draws from the local ranked counters', () => {
    const p = defaultProfile().progress;
    p.rating = { mmr: 990, peak: 1010, games: 3 };
    p.counters['ranked.wins'] = 1;
    p.counters['ranked.draws'] = 1;
    expect(rankedSummary(p)).toMatchObject({ wins: 1, draws: 1, losses: 1, winRate: 33.3 });
  });

  it('reads the record from a server rating message only when it is complete', () => {
    expect(recordOf({ wins: 2, losses: 1, draws: 0 })).toEqual({ wins: 2, losses: 1, draws: 0 });
    expect(recordOf({ wins: 2 })).toBeUndefined();
    expect(recordOf(undefined)).toBeUndefined();
  });
});


describe('the civilization is chosen once', () => {
  it('stays with the profile after it was made; a reset lets the player choose again', () => {
    const store = new ProfileStore(new MemoryStorage());
    store.save({ ...store.draft(), username: 'Atlas', civ: 'japanese', onboarded: true });
    expect(store.save({ ...store.draft(), username: 'Nova', civ: 'roman' })).toMatchObject({ username: 'Nova', civ: 'japanese' });
    store.reset();
    expect(store.save({ ...store.draft(), username: 'Atlas', civ: 'roman', onboarded: true }).civ).toBe('roman');
  });
});

describe('the computer answers quick phrases', () => {
  it('answers fit the phrase and how the game stands', () => {
    expect(aiAnswer('hello', false, false)).toBe('hello');
    expect(aiAnswer('thanks', false, false)).toBe('ai_welcome');
    expect(aiAnswer('rematch', false, false)).toBe('ai_finish_first');
    expect(aiAnswer('rematch', true, false)).toBe('ai_gladly');
    expect([aiAnswer('well_played', false, false), aiAnswer('well_played', true, true), aiAnswer('well_played', true, false)]).toEqual(['thanks', 'well_played', 'ai_learned']);
  });
});
