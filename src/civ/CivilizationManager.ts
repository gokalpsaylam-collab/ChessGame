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
    // Dark red & white – the Bozkurt banner.
    palette: { primary: '#7a161c', secondary: '#e9e4da', accent: '#f1ece2', skin: '#d9a77c' },
    emblemPiece: 'k',
    // Arcaded Ottoman courtyard with tile work.
  },
  {
    id: 'japanese',
    nameKey: 'civ.japanese',
    // Ivory, red & navy.
    palette: { primary: '#efe6d2', secondary: '#b3202a', accent: '#24366e', skin: '#e3b98f' },
    emblemPiece: 'k',
    // Lantern-lit courtyard, lacquered pieces.
  },
  {
    id: 'egyptian',
    nameKey: 'civ.egyptian',
    // Petrol blue & gold.
    palette: { primary: '#0f4f5e', secondary: '#c9a24a', accent: '#d9b65e', skin: '#b9814f' },
    emblemPiece: 'k',
    // Temple hall of lotus and papyrus columns.
  },
  {
    id: 'roman',
    nameKey: 'civ.roman',
    // Matte black, metallic grey & silver (no red, burgundy or gold).
    palette: { primary: '#1a1b1e', secondary: '#6e737b', accent: '#c3c8cf', skin: '#d6a07a' },
    emblemPiece: 'k',
    // Columned marble hall, marble board.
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
