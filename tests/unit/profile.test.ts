import { describe, it, expect } from 'vitest';
import { ProfileStore, defaultProfile, normalize, winRate, cleanUsername } from '../../src/profile/ProfileStore';
import { levelFromXp, levelProgress, matchXp, xpForLevel } from '../../src/profile/progression';
import { avatarsFor, AVATARS, BACKGROUNDS, BOARDS, backgroundsFor, backgroundForCiv, boardsFor, boardForCiv } from '../../src/profile/catalog';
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

const match = (outcome: 'victory' | 'defeat' | 'draw', reason: any = 'checkmate', difficulty: any = 'normal') =>
  ({ civ: 'turkish', opponentCiv: 'roman', difficulty, color: 'w', outcome, reason, moves: 30 }) as const;

describe('progression (independent of ELO)', () => {
  it('levels follow an increasing XP curve', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(99)).toBe(1);
    expect(levelFromXp(100)).toBe(2);
    expect(levelFromXp(299)).toBe(2);
    expect(levelFromXp(300)).toBe(3);
    expect(levelProgress(200)).toEqual({ level: 2, into: 100, needed: 200, ratio: 0.5 });
  });

  it('awards XP by outcome, difficulty and checkmate', () => {
    expect(matchXp('victory', 'easy', false)).toBe(100);
    expect(matchXp('victory', 'easy', true)).toBe(125);
    expect(matchXp('victory', 'hard', true)).toBe(188);
    expect(matchXp('draw', 'normal', false)).toBe(63);
    expect(matchXp('defeat', 'easy', false)).toBe(25);
  });
});

describe('ProfileStore', () => {
  it('starts with an empty, not-onboarded default profile', () => {
    const s = new ProfileStore(new MemoryStorage());
    expect(s.isOnboarded()).toBe(false);
    expect(s.get().stats.matches).toBe(0);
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

  it('records real match results, XP and history; a draft cannot overwrite them', () => {
    const s = new ProfileStore(new MemoryStorage());
    const r1 = s.recordMatch(match('victory', 'checkmate', 'easy'));
    expect(r1).toEqual({ xp: 125, levelBefore: 1, levelAfter: 2 });
    s.recordMatch(match('defeat', 'checkmate'));
    s.recordMatch(match('draw', 'stalemate'));
    s.recordMatch(match('victory', 'threefold_repetition'));
    const st = s.get().stats;
    expect(st).toEqual({ matches: 4, victories: 2, defeats: 1, draws: 1, checkmates: 1 });
    expect(winRate(st)).toBe(50);
    expect(s.get().history).toHaveLength(4);
    expect(s.get().history[0].outcome).toBe('victory');
    const d = s.draft();
    d.xp = 999999;
    d.stats.victories = 500;
    s.save(d);
    expect(s.get().stats.victories).toBe(2);
    expect(s.get().xp).toBe(125 + 31 + 63 + 125);
  });

  it('locks frames and titles above the player level', () => {
    const p = { ...defaultProfile(), frameId: 'gold', titleId: 'sovereign', xp: 0 };
    expect(normalize(p).frameId).toBe('iron');
    expect(normalize(p).titleId).toBe('recruit');
  });

  it('maps titles from older saves onto the current ranks', () => {
    const old = (titleId: string) => {
      const { ranks: _r, ...rest } = { ...defaultProfile(), titleId, xp: 100000 };
      return normalize(rest as never);
    };
    expect(old('squire').titleId).toBe('novice');
    expect(old('emperor').titleId).toBe('sovereign');
  });

  it('older saves keep their XP on the civilization they were playing', () => {
    const { ranks: _r, ...rest } = { ...defaultProfile(), civ: 'roman' as const, xp: 1000 };
    const p = normalize(rest as never);
    expect(p.ranks.roman.xp).toBe(1000);
    expect(p.ranks.japanese.xp).toBe(0);
  });

  it('each civilization ranks up on its own', () => {
    const s = new ProfileStore(new MemoryStorage());
    const d0 = s.draft();
    d0.civ = 'roman';
    s.save(d0);
    for (let i = 0; i < 6; i++) s.recordMatch({ ...match('victory', 'checkmate', 'hard'), civ: 'roman' });
    expect(s.get().xp).toBeGreaterThan(1000);
    const d = s.draft();
    d.titleId = 'novice';
    s.save(d);
    expect(s.get().titleId).toBe('novice');
    // switching to Japan starts from zero, with Japan's own title and frame
    const j = s.draft();
    j.civ = 'japanese';
    s.save(j);
    expect(s.get().xp).toBe(0);
    expect(s.get().titleId).toBe('recruit');
    expect(s.get().ranks.roman.titleId).toBe('novice');
    // and back to Rome: its progress and choices are still there
    const r = s.draft();
    r.civ = 'roman';
    s.save(r);
    expect(s.get().titleId).toBe('novice');
    expect(s.get().xp).toBeGreaterThan(1000);
  });

  it('reset wipes everything', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    const d = s.draft();
    d.username = 'X';
    d.onboarded = true;
    s.save(d);
    s.recordMatch(match('victory'));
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
  it("normalize never keeps another civilization's hall", () => {
    const p = { ...defaultProfile(), civ: 'roman' as const, backgroundId: 'colosseum' };
    expect(normalize(p).backgroundId).toBe('colosseum');
    expect(normalize({ ...p, civ: 'egyptian' }).backgroundId).toBe('nile-moon');
    expect(normalize({ ...p, backgroundId: 'storm-of-kings', civ: 'japanese' }).backgroundId).toBe('storm-of-kings');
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
  it("normalize and civ changes never keep another civilization's board", () => {
    const p = { ...defaultProfile(), civ: 'roman' as const, boardId: 'roman-silver' };
    expect(normalize(p).boardId).toBe('roman-silver');
    expect(normalize({ ...p, civ: 'japanese' }).boardId).toBe('japanese-navy');
    // a board that no longer exists (the earlier civilization boards) moves to the civilization's own board
    expect(normalize({ ...p, boardId: 'roman-mosaic' }).boardId).toBe('roman-silver');
    expect(boardForCiv('egyptian', 'marble-walnut')).toEqual({ boardId: 'marble-walnut', changed: false });
    expect(boardForCiv('egyptian', 'turkish-velvet')).toEqual({ boardId: 'egyptian-teal', changed: true });
  });
});
