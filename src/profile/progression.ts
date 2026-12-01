/**
 * XP and levels – independent of any rating (ELO) system. XP is earned only
 * from completed matches.
 */
import type { Difficulty } from '../ai/AIController';

export type Outcome = 'victory' | 'defeat' | 'draw';

const BASE_XP: Record<Outcome, number> = { victory: 100, draw: 50, defeat: 25 };
const DIFFICULTY_MULT: Record<Difficulty, number> = { easy: 1, normal: 1.25, hard: 1.5 };
export const CHECKMATE_BONUS = 25;

/** XP awarded for one completed match. */
export function matchXp(outcome: Outcome, difficulty: Difficulty, byCheckmate: boolean): number {
  const base = BASE_XP[outcome] + (outcome === 'victory' && byCheckmate ? CHECKMATE_BONUS : 0);
  return Math.round(base * DIFFICULTY_MULT[difficulty]);
}

/** Total XP needed to *reach* `level` (level 1 = 0 XP). Each level costs 100 more than the last. */
export function xpForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return 50 * n * (n + 1); // 100, 300, 600, 1000, ...
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

/** Progress inside the current level, 0..1, plus the absolute numbers for display. */
export function levelProgress(xp: number): { level: number; into: number; needed: number; ratio: number } {
  const level = levelFromXp(xp);
  const start = xpForLevel(level);
  const end = xpForLevel(level + 1);
  const into = xp - start;
  const needed = end - start;
  return { level, into, needed, ratio: needed ? into / needed : 0 };
}
