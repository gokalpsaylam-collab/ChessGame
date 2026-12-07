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

/** A picture slot on the menu scene, in % of the scene picture (top-left corner and width; height follows the art). */
export interface MenuSlot {
  x: number;
  y: number;
  w: number;
}

/**
 * The civilization's main-menu scene: a clean scene layer (`menu-scene` – no flags or UI baked in)
 * plus where the official art goes on it. The wall flag shows the civ's `banner-cloth`, the small
 * pennant beside the board its `banner`; the selector icon is the civ `emblem`. A missing file
 * simply leaves its slot empty.
 */
export interface CivMenuScene {
  /** Size of the scene picture in px (its aspect ratio keeps the slots on the painted wall/table). */
  width: number;
  height: number;
  flag: MenuSlot;
  /** The small pennant; `stand` = where its pole meets the board (% of the scene height). */
  pennant: MenuSlot & { stand: number };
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
  /** Main-menu scene and its flag / pennant slots. */
  menu: CivMenuScene;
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
    menu: { width: 1161, height: 865, flag: { x: 80.6, y: 0.9, w: 19.4 }, pennant: { x: 60.7, y: 23.1, w: 8.2, stand: 52 } },
  },
  {
    id: 'japanese',
    nameKey: 'civ.japanese',
    // Ivory, red & navy.
    palette: { primary: '#efe6d2', secondary: '#b3202a', accent: '#24366e', skin: '#e3b98f' },
    emblemPiece: 'k',
    // Lantern-lit courtyard, lacquered pieces.
    menu: { width: 1163, height: 865, flag: { x: 77.2, y: 1.0, w: 22.4 }, pennant: { x: 57.4, y: 23.1, w: 11.3, stand: 51 } },
  },
  {
    id: 'egyptian',
    nameKey: 'civ.egyptian',
    // Petrol blue & gold.
    palette: { primary: '#0f4f5e', secondary: '#c9a24a', accent: '#d9b65e', skin: '#b9814f' },
    emblemPiece: 'k',
    // Temple hall of lotus and papyrus columns.
    menu: { width: 1166, height: 865, flag: { x: 79.3, y: 1.0, w: 20.6 }, pennant: { x: 60.0, y: 24.9, w: 8.6, stand: 52 } },
  },
  {
    id: 'roman',
    nameKey: 'civ.roman',
    // Matte black, metallic grey & silver (no red, burgundy or gold).
    palette: { primary: '#1a1b1e', secondary: '#6e737b', accent: '#c3c8cf', skin: '#d6a07a' },
    emblemPiece: 'k',
    // Columned marble hall, marble board.
    menu: { width: 1261, height: 865, flag: { x: 82.5, y: 0.5, w: 17.4 }, pennant: { x: 62.6, y: 23.7, w: 9.1, stand: 53 } },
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
