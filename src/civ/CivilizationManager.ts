/**
 * Civilization Manager – purely visual data. A civilization never changes
 * chess rules; it only decides which portraits / palette are shown.
 */
import type { PieceType } from '../core/ChessEngine';

export type CivilizationId = 'turkish' | 'japanese' | 'egyptian' | 'roman';

export interface CivPalette {
  /** Main cultural colour. */
  primary: string;
  /** Secondary colour. */
  secondary: string;
  /** Accent / metal colour. */
  accent: string;
  /** Skin tone used by placeholder portraits. */
  skin: string;
}

export interface Civilization {
  id: CivilizationId;
  /** i18n key for the display name. */
  nameKey: string;
  palette: CivPalette;
  /** Piece whose portrait represents the civilization on selection cards. */
  emblemPiece: PieceType;
  /** Optional board theme id (future: civilization-specific boards). */
  boardTheme?: string;
}

export const PIECE_FILE_NAMES: Record<PieceType, string> = {
  k: 'king',
  q: 'queen',
  b: 'bishop',
  n: 'knight',
  r: 'rook',
  p: 'pawn',
};

const CIVILIZATIONS: Civilization[] = [
  {
    id: 'turkish',
    nameKey: 'civ.turkish',
    palette: { primary: '#b3202a', secondary: '#1f5f8b', accent: '#d4af37', skin: '#d9a77c' },
    emblemPiece: 'k',
  },
  {
    id: 'japanese',
    nameKey: 'civ.japanese',
    palette: { primary: '#1d1d1f', secondary: '#c0262d', accent: '#c9a45c', skin: '#e3b98f' },
    emblemPiece: 'k',
  },
  {
    id: 'egyptian',
    nameKey: 'civ.egyptian',
    palette: { primary: '#1f4fa0', secondary: '#2f8f83', accent: '#e0b23a', skin: '#b9814f' },
    emblemPiece: 'k',
  },
  {
    id: 'roman',
    nameKey: 'civ.roman',
    palette: { primary: '#7b1420', secondary: '#4a4a52', accent: '#cfa64a', skin: '#d6a07a' },
    emblemPiece: 'k',
  },
];

export class CivilizationManager {
  all(): readonly Civilization[] {
    return CIVILIZATIONS;
  }

  get(id: CivilizationId): Civilization {
    const civ = CIVILIZATIONS.find((c) => c.id === id);
    if (!civ) throw new Error(`Unknown civilization: ${id}`);
    return civ;
  }

  isValid(id: string): id is CivilizationId {
    return CIVILIZATIONS.some((c) => c.id === id);
  }
}

export const civilizations = new CivilizationManager();
