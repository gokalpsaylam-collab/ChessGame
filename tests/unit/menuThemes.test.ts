import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { ProfileStore, defaultProfile, normalize } from '../../src/profile/ProfileStore';
import { CIV_THEMES, DEFAULT_THEME, MENU_THEMES, STARTER_THEMES, THEME_LEVEL_STEP, effectiveThemeId, findTheme, isThemeOpen, resolveThemeId, themeState } from '../../src/profile/menuThemes';
import { applyResult, emptyProgress, moveStats, pointsForLevel, type Progress, type ResultEvent } from '../../src/progress/progress';
import { isAnimatedBytes } from '../../src/ui/wallpaper';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

/** Progress with `total` game points, `civ` points per civilization. */
const prog = (total: number, civ: Record<string, number> = {}): Progress => ({ ...emptyProgress(), points: { tutorial: 0, single: total, vs: 0 }, civPoints: civ });
let n = 0;
const win = (civ?: string): ResultEvent => ({ kind: 'single', id: `w${++n}`, outcome: 'victory', color: 'w', reason: 'checkmate', difficulty: 'hard', stats: { ...moveStats([], 'w', true), playerMoves: 30 }, look: { board: null, hall: null, pieces: null }, ...(civ ? { civ } : {}) }) as ResultEvent;

describe('main-menu themes', () => {
  it('five starter themes in order, each with its wallpaper file; the first is the default', () => {
    expect(STARTER_THEMES.map((t) => t.id)).toEqual(['endless-observatory', 'heart-of-the-board', 'before-the-storm', 'echo-of-the-move', 'last-stand']);
    STARTER_THEMES.forEach((t, i) => {
      expect(t.file).toMatch(new RegExp(`wallpapers/main-menu-background-${i + 1}\\.png$`));
      expect(existsSync(`public/assets/wallpapers/main-menu-background-${i + 1}.png`)).toBe(true);
      expect(existsSync(`public/assets/wallpapers/main-menu-background-${i + 1}-soft.webp`)).toBe(true);
    });
    expect(DEFAULT_THEME).toBe('endless-observatory');
    expect(new Set(MENU_THEMES.map((t) => t.id)).size).toBe(MENU_THEMES.length);
  });

  it('a new player has only Endless Observatory; the others open at levels 5, 10, 15 and 20', () => {
    const fresh = emptyProgress();
    expect(STARTER_THEMES.filter((t) => isThemeOpen(t, fresh)).map((t) => t.id)).toEqual(['endless-observatory']);
    expect(STARTER_THEMES.slice(1).map((t) => (t.unlock.kind === 'level' ? t.unlock.level : 0))).toEqual([5, 10, 15, 20]);
    for (const t of MENU_THEMES) if (t.unlock.kind !== 'free') expect(t.unlock.level % THEME_LEVEL_STEP).toBe(0);
    const heart = findTheme('heart-of-the-board')!;
    expect(isThemeOpen(heart, prog(pointsForLevel(5) - 1))).toBe(false);
    expect(isThemeOpen(heart, prog(pointsForLevel(5)))).toBe(true);
    expect(isThemeOpen(findTheme('before-the-storm')!, prog(pointsForLevel(5)))).toBe(false);
    expect(STARTER_THEMES.every((t) => isThemeOpen(t, prog(pointsForLevel(20))))).toBe(true);
  });

  it('a civilization theme opens at level 5 with that civilization only', () => {
    const jp = findTheme('civ-japanese')!;
    const need = pointsForLevel(5);
    // plenty of points, all with other civilizations: still locked
    expect(isThemeOpen(jp, prog(need * 10, { turkish: need * 5, roman: need * 5 }))).toBe(false);
    expect(themeState(jp, prog(need, { japanese: need - 1 }))).toMatchObject({ open: false, level: 4, target: 5, points: need - 1, pointsNeeded: need });
    expect(isThemeOpen(jp, prog(need, { japanese: need }))).toBe(true);
    expect(CIV_THEMES.map((t) => t.civ)).toEqual(['turkish', 'japanese', 'egyptian', 'roman']);
  });

  it('game points count only towards the civilization that was played', () => {
    let p = emptyProgress();
    p = applyResult(p, win('japanese')).progress;
    p = applyResult(p, win('japanese')).progress;
    const earned = p.points.single;
    expect(earned).toBeGreaterThan(0);
    expect(p.civPoints).toEqual({ japanese: earned });
    const romanWin = win('roman');
    p = applyResult(p, romanWin).progress;
    expect(p.civPoints.japanese).toBe(earned);
    expect(p.civPoints.roman).toBe(p.points.single - earned);
    // a repeated result changes nothing
    const again = applyResult(p, romanWin);
    expect(again.report.duplicate).toBe(true);
    expect(again.progress.civPoints).toEqual(p.civPoints);
  });

  it('the store credits the active civilization', () => {
    const s = new ProfileStore(new MemoryStorage());
    const d = s.draft();
    d.civ = 'egyptian';
    s.save(d);
    s.applyResult(win());
    expect(Object.keys(s.get().progress.civPoints)).toEqual(['egyptian']);
  });

  it('saved preferences: an old menu background moves to the same scene; removed or not met falls back', () => {
    expect(resolveThemeId('celestial-hall')).toBe('endless-observatory');
    expect(resolveThemeId('clockwork-board')).toBe('heart-of-the-board');
    expect(resolveThemeId('storm-of-kings')).toBe('before-the-storm');
    expect(resolveThemeId('knights-gambit')).toBe('echo-of-the-move');
    expect(resolveThemeId('window-of-dawn')).toBe('last-stand');
    const high = prog(pointsForLevel(20));
    expect(effectiveThemeId('storm-of-kings', high)).toBe('before-the-storm');
    expect(effectiveThemeId('storm-of-kings', emptyProgress())).toBe(DEFAULT_THEME); // condition not met
    expect(effectiveThemeId('gone-theme', high)).toBe(DEFAULT_THEME); // removed
    const legacy = { ...defaultProfile(), progress: high, backgroundId: 'knights-gambit' } as any;
    delete legacy.menuThemeId;
    expect(normalize(legacy).menuThemeId).toBe('echo-of-the-move');
    expect('backgroundId' in normalize(legacy)).toBe(false);
  });

  it('the chosen theme survives a restart, and an unlock does not change it', () => {
    const storage = new MemoryStorage();
    const s = new ProfileStore(storage);
    expect(s.get().menuThemeId).toBe(DEFAULT_THEME);
    // reach level 5 through results: the theme opens but the active one stays
    while (!isThemeOpen(findTheme('heart-of-the-board')!, s.get().progress)) s.applyResult(win());
    expect(s.get().menuThemeId).toBe(DEFAULT_THEME);
    const d = s.draft();
    d.menuThemeId = 'heart-of-the-board';
    s.save(d);
    expect(new ProfileStore(storage).get().menuThemeId).toBe('heart-of-the-board');
    // a locked theme cannot be saved
    const d2 = s.draft();
    d2.menuThemeId = 'last-stand';
    expect(s.save(d2).menuThemeId).toBe(DEFAULT_THEME);
  });

  it('detects animated WebP and APNG headers', () => {
    const webp = (flags: number) => new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8X'].map((c) => c.charCodeAt(0)), [10, 0, 0, 0, flags, 0, 0, 0]));
    expect(isAnimatedBytes(webp(0x02))).toBe(true);
    expect(isAnimatedBytes(webp(0x10))).toBe(false);
    const chunk = (type: string, len = 0) => [0, 0, 0, len, ...[...type].map((c) => c.charCodeAt(0)), ...new Array(len + 4).fill(0)];
    const png = (types: string[]) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...types.flatMap((t) => chunk(t, t === 'IHDR' ? 13 : 0))]);
    expect(isAnimatedBytes(png(['IHDR', 'acTL', 'IDAT']))).toBe(true);
    expect(isAnimatedBytes(png(['IHDR', 'IDAT']))).toBe(false);
  });
});
