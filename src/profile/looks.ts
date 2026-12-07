/**
 * Looks – the three independent cosmetic selections used in a match: the board, the hall (the
 * environment around the board) and the piece set. Board and hall have a classic choice that is always
 * open; the piece set has three free starter sets (Ivory & Ebony is the default);
 * the civilization choices open by MMR tier (on the highest MMR ever reached, see core/balance.ts).
 * Nothing here affects chess rules.
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { STARTER_SET_LEVELS, tierFor, type CosmeticCategory } from '../core/balance';
import { isCategoryUnlocked, levelFromPoints, totalPoints, type Progress } from '../progress/progress';
import { BACKGROUNDS, BOARDS, findById } from './catalog';
import { DEFAULT_PIECE_SET, isCivSet, STARTER_SETS, type PieceStyle } from '../board/pieceArt';
import { civilizations } from '../civ/CivilizationManager';
import { t } from '../i18n/i18n';

export interface Look {
  board: string;
  hall: string;
  /** A starter set id (see STARTER_SETS) or a civilization id (that civilization's character set). */
  pieces: string;
}

export const CLASSIC = 'classic';
/** The first look: classic board and hall, the default starter piece set. */
export const CLASSIC_LOOK: Look = { board: CLASSIC, hall: CLASSIC, pieces: DEFAULT_PIECE_SET };
export const CIVS: CivilizationId[] = ['turkish', 'japanese', 'egyptian', 'roman'];

export interface LookChoice {
  id: string;
  category: CosmeticCategory;
  /** Civilization the choice belongs to (null = classic / shared). */
  civ: CivilizationId | null;
  /** Free choices need no MMR; the others open with their category's MMR tier. */
  free: boolean;
  /** Player level a choice needs (from total game points), if any. */
  level?: number;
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

/** Piece sets: the three free starter sets and each civilization's characters. */
export const PIECE_CHOICES: LookChoice[] = [
  ...STARTER_SETS.map((id) => ({ id, category: 'pieces' as const, civ: null, free: true, level: STARTER_SET_LEVELS[id] })),
  ...CIVS.map((civ) => ({ id: civ, category: 'pieces' as const, civ, free: false })),
];

export const CHOICES: Record<CosmeticCategory, LookChoice[]> = { board: BOARD_CHOICES, hall: HALL_CHOICES, pieces: PIECE_CHOICES };
const KEY: Record<CosmeticCategory, keyof Look> = { board: 'board', hall: 'hall', pieces: 'pieces' };

export function choiceOf(category: CosmeticCategory, id: string): LookChoice | undefined {
  return CHOICES[category].find((c) => c.id === id);
}

/** The player's level (from total game points). */
export const playerLevel = (p: Pick<Progress, 'points'>): number => levelFromPoints(totalPoints(p));

/** Open: the player's level reaches the choice's level (if any), and it is free or its MMR tier is open. */
export function isChoiceOpen(choice: LookChoice, p: Pick<Progress, 'rating' | 'points'>): boolean {
  if (choice.level && playerLevel(p) < choice.level) return false;
  return choice.free || isCategoryUnlocked(p, choice.category);
}

/** The MMR a choice needs (0 for free ones). */
export function choiceMmr(choice: LookChoice): number {
  return choice.free ? 0 : tierFor(choice.category);
}

/**
 * Civilization items belong to their civilization: a player sees (and can use) only the free
 * choices and those of the civilization they play. Another civilization's board, hall or piece set
 * appears once the player picks that civilization.
 */
export function isChoiceVisible(choice: LookChoice, civ: CivilizationId): boolean {
  return !choice.civ || choice.civ === civ;
}

/** The choices of a category a player of `civ` sees: free ones first, then that civilization's. */
export function visibleChoices(category: CosmeticCategory, civ: CivilizationId): LookChoice[] {
  return CHOICES[category].filter((c) => isChoiceVisible(c, civ));
}

/**
 * A stored look made valid: unknown or locked choices, and (when `civ` is given) another
 * civilization's items, fall back to classic (pieces: the default starter set).
 */
export function validLook(raw: Partial<Look> | undefined, p: Pick<Progress, 'rating' | 'points'>, civ?: CivilizationId): Look {
  const out = { ...CLASSIC_LOOK };
  for (const cat of Object.keys(CHOICES) as CosmeticCategory[]) {
    const id = raw?.[KEY[cat]];
    const c = typeof id === 'string' ? choiceOf(cat, id) : undefined;
    if (c && isChoiceOpen(c, p) && (!civ || isChoiceVisible(c, civ))) out[KEY[cat]] = c.id;
  }
  return out;
}

/** Civilizations of a look (for the achievements that count matches played in civilization cosmetics). */
export function lookCivs(look: Look): { board: CivilizationId | null; hall: CivilizationId | null; pieces: CivilizationId | null } {
  return { board: choiceOf('board', look.board)?.civ ?? null, hall: choiceOf('hall', look.hall)?.civ ?? null, pieces: choiceOf('pieces', look.pieces)?.civ ?? null };
}

/** The piece style a look draws: a starter set or a civilization's characters. */
export function pieceStyle(look: Look): PieceStyle {
  const c = choiceOf('pieces', look.pieces);
  return (c?.civ ?? (c ? c.id : DEFAULT_PIECE_SET)) as PieceStyle;
}

export type { PieceStyle };

/** Display name of a piece style ("Ivory & Ebony", "Turkish Pieces"). */
export function pieceSetName(style: PieceStyle): string {
  if (style === 'classic') return t('look.classic.pieces');
  if (isCivSet(style)) return t('look.civPieces', { civ: t(civilizations.get(style).nameKey) });
  return t(`pieceSet.${style}`);
}

/** The hall's soft painting behind the match (undefined for the classic hall). */
export function hallBackdrop(hallId: string): { civ: CivilizationId; soft: string } | undefined {
  const b = findById(BACKGROUNDS, hallId);
  return b?.civ ? { civ: b.civ, soft: b.soft } : undefined;
}
