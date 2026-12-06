/**
 * Looks – the three independent cosmetic selections used in a match: the board, the hall (the
 * environment around the board) and the piece set. Each has a classic choice that is always open;
 * the civilization choices open by MMR tier (on the highest MMR ever reached, see core/balance.ts).
 * Nothing here affects chess rules.
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { tierFor, type CosmeticCategory } from '../core/balance';
import { isCategoryUnlocked, type Progress } from '../progress/progress';
import { BACKGROUNDS, BOARDS, findById } from './catalog';

export interface Look {
  board: string;
  hall: string;
  /** 'classic' or a civilization id (that civilization's character set). */
  pieces: string;
}

export const CLASSIC = 'classic';
export const CLASSIC_LOOK: Look = { board: CLASSIC, hall: CLASSIC, pieces: CLASSIC };
export const CIVS: CivilizationId[] = ['turkish', 'japanese', 'egyptian', 'roman'];

export interface LookChoice {
  id: string;
  category: CosmeticCategory;
  /** Civilization the choice belongs to (null = classic / shared). */
  civ: CivilizationId | null;
  /** Free choices are always open; the others open with their category's MMR tier. */
  free: boolean;
  /** Preview image (thumbnail), if any. */
  thumb?: string;
}

/** Boards: classic (CSS), the shared painted board, and one per civilization. */
export const BOARD_CHOICES: LookChoice[] = [
  { id: CLASSIC, category: 'board', civ: null, free: true },
  ...BOARDS.map((b) => ({ id: b.id, category: 'board' as const, civ: b.civ ?? null, free: !b.civ, thumb: b.thumb })),
];

/** Halls: the classic hall and the eight civilization halls (two per civilization). */
export const HALL_CHOICES: LookChoice[] = [
  { id: CLASSIC, category: 'hall', civ: null, free: true },
  ...BACKGROUNDS.filter((b) => b.civ).map((b) => ({ id: b.id, category: 'hall' as const, civ: b.civ!, free: false, thumb: b.preview })),
];

/** Piece sets: the classic Staunton-style silhouettes and each civilization's characters. */
export const PIECE_CHOICES: LookChoice[] = [
  { id: CLASSIC, category: 'pieces', civ: null, free: true },
  ...CIVS.map((civ) => ({ id: civ, category: 'pieces' as const, civ, free: false })),
];

export const CHOICES: Record<CosmeticCategory, LookChoice[]> = { board: BOARD_CHOICES, hall: HALL_CHOICES, pieces: PIECE_CHOICES };
const KEY: Record<CosmeticCategory, keyof Look> = { board: 'board', hall: 'hall', pieces: 'pieces' };

export function choiceOf(category: CosmeticCategory, id: string): LookChoice | undefined {
  return CHOICES[category].find((c) => c.id === id);
}

export function isChoiceOpen(choice: LookChoice, p: Pick<Progress, 'rating'>): boolean {
  return choice.free || isCategoryUnlocked(p, choice.category);
}

/** The MMR a choice needs (0 for free ones). */
export function choiceMmr(choice: LookChoice): number {
  return choice.free ? 0 : tierFor(choice.category);
}

/** A stored look made valid: unknown or locked choices fall back to classic. */
export function validLook(raw: Partial<Look> | undefined, p: Pick<Progress, 'rating'>): Look {
  const out = { ...CLASSIC_LOOK };
  for (const cat of Object.keys(CHOICES) as CosmeticCategory[]) {
    const id = raw?.[KEY[cat]];
    const c = typeof id === 'string' ? choiceOf(cat, id) : undefined;
    if (c && isChoiceOpen(c, p)) out[KEY[cat]] = c.id;
  }
  return out;
}

/** Civilizations of a look (for the achievements that count matches played in civilization cosmetics). */
export function lookCivs(look: Look): { board: CivilizationId | null; hall: CivilizationId | null; pieces: CivilizationId | null } {
  return { board: choiceOf('board', look.board)?.civ ?? null, hall: choiceOf('hall', look.hall)?.civ ?? null, pieces: choiceOf('pieces', look.pieces)?.civ ?? null };
}

/** The piece style a look draws: 'classic' or a civilization. */
export function pieceStyle(look: Look): PieceStyle {
  return (choiceOf('pieces', look.pieces)?.civ ?? CLASSIC) as PieceStyle;
}

export type PieceStyle = CivilizationId | 'classic';

/** The hall's soft painting behind the match (undefined for the classic hall). */
export function hallBackdrop(hallId: string): { civ: CivilizationId; soft: string } | undefined {
  const b = findById(BACKGROUNDS, hallId);
  return b?.civ ? { civ: b.civ, soft: b.soft } : undefined;
}
