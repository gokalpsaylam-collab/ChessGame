import { describe, it, expect } from 'vitest';
import { ProfileStore, defaultProfile, normalize, winRate, cleanUsername, rankedSummary } from '../../src/profile/ProfileStore';
import { levelFromXp, levelProgress, xpForLevel } from '../../src/profile/progression';
import { avatarsFor, AVATARS, BACKGROUNDS, BOARDS, backgroundsFor, backgroundForCiv, boardsFor, boardForCiv } from '../../src/profile/catalog';
import { visibleChoices, CLASSIC_LOOK } from '../../src/profile/looks';
import { moveStats, recordOf, type ResultEvent } from '../../src/progress/progress';
import { civilizations } from '../../src/civ/CivilizationManager';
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

  it('starter piece sets: Ivory & Ebony by default, Cut Stone open, Palace Seal at level 5; kept across reloads; old or missing sets fall back', () => {
    const mem = new MemoryStorage();
    let s = new ProfileStore(mem);
    expect(s.get().look.pieces).toBe('ivory-ebony');
    for (const id of ['cut-stone', 'ivory-ebony']) {
      const d = s.draft();
      d.look = { ...d.look, pieces: id };
      s.save(d);
      expect(s.get().look.pieces).toBe(id); // no MMR or level needed
      expect(new ProfileStore(mem).get().look.pieces).toBe(id);
    }
    // Palace Seal: refused at level 1 and at level 4 (499 game points), open at level 5 (500)
    const withPoints = (n: number) => {
      const raw = JSON.parse(mem.getItem('chess-civilizations.profile.v1')!);
      raw.progress.points = { tutorial: 0, single: n, vs: 0 };
      raw.look.pieces = 'palace-seal';
      mem.setItem('chess-civilizations.profile.v1', JSON.stringify(raw));
      return new ProfileStore(mem);
    };
    const d0 = s.draft();
    d0.look = { ...d0.look, pieces: 'palace-seal' };
    s.save(d0);
    expect(s.get().look.pieces).toBe('ivory-ebony');
    expect(withPoints(xpForLevel(5) - 1).get().look.pieces).toBe('ivory-ebony');
    s = withPoints(xpForLevel(5));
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
    const s = new ProfileStore(new MemoryStorage());
    s.syncRating({ mmr: 1210, peak: 1210, games: 12 });
    // a Rome player sees the free items and Rome's only
    const ids = (cat: 'board' | 'hall' | 'pieces', civ: 'roman' | 'egyptian') => visibleChoices(cat, civ).map((c) => c.id);
    expect(ids('board', 'roman')).toEqual(['classic', 'marble-walnut', 'roman-silver']);
    expect(ids('hall', 'roman')).toEqual(['classic', 'forum-night', 'colosseum']);
    expect(ids('pieces', 'roman')).toEqual(['ivory-ebony', 'palace-seal', 'cut-stone', 'roman']);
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
    expect(p.backgroundId).toBe('celestial-hall'); // the menu hall is a shared painting
    expect(p.titleId).toBe('recruit'); // level 3 (350 pts) – tactician needs level 6
  });

  it('locks frames and titles above the player level', () => {
    const p = { ...defaultProfile(), frameId: 'gold', titleId: 'sovereign', xp: 0 };
    expect(normalize(p).frameId).toBe('iron');
    expect(normalize(p).titleId).toBe('recruit');
  });

  it('maps titles from older saves onto the current ranks', () => {
    const old = (titleId: string) => {
      const { ranks: _r, progress: _p, ...rest } = { ...defaultProfile(), titleId, xp: 100000 };
      return normalize(rest as never);
    };
    expect(old('squire').titleId).toBe('novice');
    expect(old('emperor').titleId).toBe('sovereign');
  });

  it('every civilization shares the same level (game points are per player, not per civilization)', () => {
    const s = new ProfileStore(new MemoryStorage());
    for (let i = 0; i < 6; i++) s.applyResult(...match('victory', 'checkmate', 'hard'));
    expect(s.get().xp).toBe(240);
    const d = s.draft();
    d.titleId = 'novice';
    s.save(d);
    expect(s.get().titleId).toBe('novice');
    const j = s.draft();
    j.civ = 'japanese';
    s.save(j);
    expect(s.get().xp).toBe(240);
    expect(s.get().ranks.turkish.titleId).toBe('novice');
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
  it('each civilization has two own halls; five halls are shared', () => {
    for (const c of civs) expect(BACKGROUNDS.filter((b) => b.civ === c)).toHaveLength(2);
    expect(BACKGROUNDS.filter((b) => !b.civ)).toHaveLength(5);
  });
  it("a civilization is offered only its own halls and the shared ones", () => {
    for (const c of civs) {
      const ids = backgroundsFor(c);
      expect(ids).toHaveLength(7);
      expect(ids.every((b) => !b.civ || b.civ === c)).toBe(true);
    }
  });
  it('the menu hall is always a shared painting (civilization halls are match halls in the collection)', () => {
    const p = { ...defaultProfile(), civ: 'roman' as const, backgroundId: 'colosseum' };
    expect(normalize(p).backgroundId).toBe('celestial-hall');
    expect(normalize({ ...p, backgroundId: 'storm-of-kings' }).backgroundId).toBe('storm-of-kings');
  });
  it('switching civilization keeps a shared hall and swaps an own hall', () => {
    expect(backgroundForCiv('turkish', 'celestial-hall')).toEqual({ backgroundId: 'celestial-hall', changed: false });
    expect(backgroundForCiv('japanese', 'steppe-dawn')).toEqual({ backgroundId: 'sakura-garden', changed: true });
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
  it('a civilization is offered only its own boards and the shared one', () => {
    for (const c of civs) expect(boardsFor(c).every((b) => !b.civ || b.civ === c)).toBe(true);
  });
  it('civ helpers still map boards per civilization', () => {
    expect(boardForCiv('egyptian', 'marble-walnut')).toEqual({ boardId: 'marble-walnut', changed: false });
    expect(boardForCiv('egyptian', 'turkish-velvet')).toEqual({ boardId: 'egyptian-teal', changed: true });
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

describe('main menu scene slots', () => {
  it('every civilization has a scene with a wall flag and a pennant slot inside the picture', () => {
    for (const c of civilizations.all()) {
      const m = c.menu;
      expect(m.width).toBeGreaterThan(m.height);
      for (const s of [m.flag, m.pennant]) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.x + s.w).toBeLessThanOrEqual(100.1);
      }
      // the wall flag is the big one, the pennant stands on the board below its own top
      expect(m.flag.w).toBeGreaterThan(m.pennant.w);
      expect(m.pennant.stand).toBeGreaterThan(m.pennant.y);
    }
  });
});
