/**
 * Cosmetic catalog – everything a profile can select. Pure data; adding an
 * entry here (plus its asset files) is all it takes to offer something new.
 * Nothing in this file affects chess rules.
 */
import type { CivilizationId } from '../civ/CivilizationManager';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/';

/* ── avatars: 3 per civilization, independent of the chess-piece portraits ── */
export interface AvatarDef {
  id: string;
  civ: CivilizationId;
  /** Display label. */
  name: string;
  /** Path without extension; .png / .webp are probed. */
  file: string;
}

const AVATAR_CIVS: CivilizationId[] = ['turkish', 'japanese', 'egyptian', 'roman'];
const ROMAN = ['I', 'II', 'III'];
const CIV_LABEL: Record<CivilizationId, string> = { turkish: 'Türks', japanese: 'Japan', egyptian: 'Egypt', roman: 'Rome' };

export const AVATARS: AvatarDef[] = AVATAR_CIVS.flatMap((civ) =>
  [1, 2, 3].map((n) => ({
    id: `${civ}-${n}`,
    civ,
    name: `${CIV_LABEL[civ]} ${ROMAN[n - 1]}`,
    file: `${BASE}avatars/${civ}/avatar-${n}`,
  })),
);

export function avatarsFor(civ: CivilizationId): AvatarDef[] {
  return AVATARS.filter((a) => a.civ === civ);
}

/* ── piece sets: per civilization (currently the original set of each) ── */
export interface PieceSetDef {
  id: string;
  civ: CivilizationId;
  name: string;
}
export const PIECE_SETS: PieceSetDef[] = AVATAR_CIVS.map((civ) => ({ id: `${civ}-classic`, civ, name: `${CIV_LABEL[civ]} Royal Court` }));
export const pieceSetsFor = (civ: CivilizationId) => PIECE_SETS.filter((p) => p.civ === civ);

/* ── boards: CSS material themes or image boards ── */
export interface BoardDef {
  id: string;
  name: string;
  description: string;
  /** CSS class applied to the board frame. */
  className: string;
}
export const BOARDS: BoardDef[] = [
  { id: 'marble-walnut', name: 'Marble & Walnut', description: 'Veined marble squares in a walnut frame.', className: 'board-marble-walnut' },
];

/* ── backgrounds for the throne hall ── */
export interface BackgroundDef {
  id: string;
  name: string;
  description: string;
  kind: 'painted' | 'illustrated';
  /** Preview image (painted backgrounds). */
  preview?: string;
}
export const BACKGROUNDS: BackgroundDef[] = [
  { id: 'celestial-hall', name: 'Celestial Throne Hall', description: 'Moonlit marble hall beneath the orbiting rings.', kind: 'painted', preview: `${BASE}backgrounds/throne-hall.webp` },
  { id: 'royal-hall', name: 'Royal Hall', description: 'Illustrated hall of stone, braziers and velvet.', kind: 'illustrated' },
];

/* ── profile frames & titles: unlocked by level ── */
export interface FrameDef {
  id: string;
  name: string;
  unlockLevel: number;
  className: string;
}
export const FRAMES: FrameDef[] = [
  { id: 'iron', name: 'Iron Ring', unlockLevel: 1, className: 'frame-iron' },
  { id: 'silver', name: 'Imperial Silver', unlockLevel: 3, className: 'frame-silver' },
  { id: 'titanium', name: 'Titanium Crest', unlockLevel: 6, className: 'frame-titanium' },
  { id: 'gold', name: 'Antique Gold', unlockLevel: 10, className: 'frame-gold' },
];

export interface TitleDef {
  id: string;
  name: string;
  unlockLevel: number;
}
export const TITLES: TitleDef[] = [
  { id: 'recruit', name: 'Recruit', unlockLevel: 1 },
  { id: 'squire', name: 'Squire', unlockLevel: 2 },
  { id: 'tactician', name: 'Tactician', unlockLevel: 4 },
  { id: 'commander', name: 'Commander', unlockLevel: 6 },
  { id: 'strategist', name: 'Grand Strategist', unlockLevel: 9 },
  { id: 'warlord', name: 'Warlord', unlockLevel: 12 },
  { id: 'sovereign', name: 'Sovereign', unlockLevel: 16 },
  { id: 'emperor', name: 'Emperor', unlockLevel: 20 },
];

export const findById = <T extends { id: string }>(list: T[], id: string | null | undefined): T | undefined => list.find((x) => x.id === id);
