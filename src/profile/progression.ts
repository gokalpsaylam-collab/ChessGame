/**
 * Levels – from total game points (see core/balance.ts and progress/progress.ts). Independent of
 * the rating (MMR). The names keep "xp" for the profile field that mirrors the game points.
 */
import { TITLES, type TitleDef } from './catalog';
import { levelFromPoints, pointsForLevel } from '../progress/progress';

export type Outcome = 'victory' | 'defeat' | 'draw';

/** Total game points needed to *reach* `level` (level 1 = 0). */
export const xpForLevel = pointsForLevel;
export const levelFromXp = levelFromPoints;

/** The highest rank open at a level. */
export const titleFor = (level: number): TitleDef => TITLES.filter((x) => x.unlockLevel <= level).pop() ?? TITLES[0];

/** Progress inside the current level, 0..1, plus the absolute numbers for display. */
export function levelProgress(xp: number): { level: number; into: number; needed: number; ratio: number } {
  const level = levelFromXp(xp);
  const start = xpForLevel(level);
  const end = xpForLevel(level + 1);
  const into = xp - start;
  const needed = end - start;
  return { level, into, needed, ratio: needed ? into / needed : 0 };
}
