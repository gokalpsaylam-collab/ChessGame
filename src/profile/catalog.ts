/**
 * Cosmetic catalog – everything a profile can select. Pure data; adding an
 * entry here (plus its asset files) is all it takes to offer something new.
 * Nothing in this file affects chess rules.
 */
import type { CivilizationId } from '../civ/CivilizationManager';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/';

/* ── avatars: per civilization, independent of the chess-piece portraits ── */
export interface AvatarDef {
  id: string;
  civ: CivilizationId;
  /** Display label. */
  name: string;
  /** Path without extension; .png / .webp are probed. */
  file: string;
}

const AVATAR_CIVS: CivilizationId[] = ['turkish', 'japanese', 'egyptian', 'roman'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const CIV_LABEL: Record<CivilizationId, string> = { turkish: 'Türks', japanese: 'Japan', egyptian: 'Egypt', roman: 'Rome' };

/**
 * Avatar names per civilization; the list length is the number of avatars.
 * Files: assets/avatars/<civ>/avatar-<n>.webp|png (n = position, 1-based).
 * Civilizations without named avatars yet get three numbered slots.
 */
const AVATAR_NAMES: Partial<Record<CivilizationId, string[]>> = {
  turkish: ['Master Bowyer', 'Rider of the Steppe', 'Keeper of the Yurt', 'Elder of the Clan'],
  japanese: ['The Elder Lord', 'Harbor Merchant', 'Master Calligrapher', 'Woodblock Printer'],
  egyptian: ['Temple Healer', 'Master Builder', 'Royal Scribe', 'Daughter of the Nile'],
  roman: ['Harbor Magistrate', 'Architect of the Forum', 'Mosaic Artisan', 'Aqueduct Engineer'],
};

export const AVATARS: AvatarDef[] = AVATAR_CIVS.flatMap((civ) => {
  const names = AVATAR_NAMES[civ] ?? [1, 2, 3].map((n) => `${CIV_LABEL[civ]} ${ROMAN[n - 1]}`);
  return names.map((name, i) => ({ id: `${civ}-${i + 1}`, civ, name, file: `${BASE}avatars/${civ}/avatar-${i + 1}` }));
});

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
  /** Civilization this board belongs to (only selectable while playing it). Shared when absent. */
  civ?: CivilizationId;
  /** Painted board: frame + squares (border-image), chooser thumbnail and the frame emblem. */
  image?: string;
  thumb?: string;
  emblem?: string;
}
const civBoard = (id: string, civ: CivilizationId, name: string, description: string): BoardDef => ({
  id,
  civ,
  name,
  description,
  className: 'board-art',
  image: `${BASE}boards/${id}.webp`,
  thumb: `${BASE}boards/${id}-thumb.webp`,
  emblem: `${BASE}boards/${id}-emblem.webp`,
});
/** The shared board first, then two boards per civilization (only for that civilization). */
export const BOARDS: BoardDef[] = [
  { id: 'marble-walnut', name: 'Stone & Walnut', description: 'Light stone and warm walnut squares in a walnut frame.', className: 'board-art', image: `${BASE}boards/marble-walnut.webp`, thumb: `${BASE}boards/marble-walnut-thumb.webp` },
  civBoard('turkish-walnut', 'turkish', 'Walnut & Crimson', 'Crimson and ivory squares in a dark walnut frame, the grey wolf below.'),
  civBoard('turkish-crimson', 'turkish', 'Crimson Felt', 'Deep red felt with gold lines and the wolf emblem.'),
  civBoard('japanese-washi', 'japanese', 'Washi & Indigo', 'Indigo-stained wood on washi paper, framed in red lacquer.'),
  civBoard('japanese-indigo', 'japanese', 'Indigo Sun', 'Navy squares under the rising sun over the waves.'),
  civBoard('roman-mosaic', 'roman', 'Forum Mosaic', 'Black and ivory tesserae set in travertine, with a laurel sprig.'),
  civBoard('roman-obsidian', 'roman', 'Obsidian & Marble', 'White marble and black stone beneath the silver eagle.'),
  civBoard('egyptian-malachite', 'egyptian', 'Malachite', 'Deep green and papyrus squares with the Eye of Horus in gold.'),
  civBoard('egyptian-sand', 'egyptian', 'Desert Sand', 'Teal faience on sandstone, the Eye of Horus below.'),
];

/** Boards a civilization may use: the shared one and its own. */
export function boardsFor(civ: CivilizationId): BoardDef[] {
  return BOARDS.filter((b) => !b.civ || b.civ === civ);
}

/** Board to use after a civilization change: keep a shared or matching board, else the new civilization's first. */
export function boardForCiv(civ: CivilizationId, current: string): { boardId: string; changed: boolean } {
  const b = findById(BOARDS, current);
  if (b && (!b.civ || b.civ === civ)) return { boardId: current, changed: false };
  return { boardId: (BOARDS.find((x) => x.civ === civ) ?? BOARDS[0]).id, changed: true };
}

/* ── backgrounds for the throne hall ── */
export interface BackgroundDef {
  id: string;
  name: string;
  description: string;
  /** The painted image (also used as preview). */
  preview: string;
  /** Pre-blurred, darkened copy shown behind gameplay screens. */
  soft: string;
  /** Animated details registered to this specific painting (only the celestial hall has them). */
  fx?: 'celestial';
  /** Civilization this hall belongs to; it can only be chosen while playing that civilization. Shared when absent. */
  civ?: CivilizationId;
}
const bg = (id: string, civ: CivilizationId, name: string, description: string): BackgroundDef => ({
  id,
  civ,
  name,
  description,
  preview: `${BASE}backgrounds/${id}.webp`,
  soft: `${BASE}backgrounds/${id}-soft.webp`,
});
/** Shared halls first (any civilization), then two halls per civilization. */
export const BACKGROUNDS: BackgroundDef[] = [
  { id: 'celestial-hall', name: 'Celestial Throne Hall', description: 'Moonlit marble hall beneath the orbiting rings.', preview: `${BASE}backgrounds/throne-hall.webp`, soft: `${BASE}backgrounds/throne-hall-soft.webp`, fx: 'celestial' },
  { id: 'knights-gambit', name: "Knight's Gambit", description: 'An ivory knight charges through golden dust.', preview: `${BASE}backgrounds/knights-gambit.webp`, soft: `${BASE}backgrounds/knights-gambit-soft.webp` },
  { id: 'window-of-dawn', name: 'Window of Dawn', description: 'First light falls across an ancient stone board.', preview: `${BASE}backgrounds/window-of-dawn.webp`, soft: `${BASE}backgrounds/window-of-dawn-soft.webp` },
  { id: 'clockwork-board', name: 'Clockwork Board', description: 'Brass gears turn beneath a marble battlefield.', preview: `${BASE}backgrounds/clockwork-board.webp`, soft: `${BASE}backgrounds/clockwork-board-soft.webp` },
  { id: 'storm-of-kings', name: 'Storm of Kings', description: 'Two armies face off under lightning and rain.', preview: `${BASE}backgrounds/storm-of-kings.webp`, soft: `${BASE}backgrounds/storm-of-kings-soft.webp` },
  bg('steppe-dawn', 'turkish', 'Dawn over the Steppe', 'Sunrise over the yurts, balbal stones and snow-capped peaks.'),
  bg('khagan-court', 'turkish', 'Rose Terrace of the Khagan', 'Carved arches, red silk and roses above the mountain valley.'),
  bg('sakura-garden', 'japanese', 'Sakura Garden', 'Cherry blossoms and a red bridge beneath Mount Fuji.'),
  bg('castle-rain', 'japanese', 'Castle in the Rain', 'Lanterns glow on wet stone below the mountain castle.'),
  bg('forum-night', 'roman', 'Forum by Moonlight', 'Temples and torchlit marble on a rain-wet night.'),
  bg('colosseum', 'roman', 'The Colosseum', 'Light breaks through the clouds over the marble arena.'),
  bg('nile-moon', 'egyptian', 'Moonlit Nile Terrace', 'Lotus columns and torches above the night river.'),
  bg('giza-dusk', 'egyptian', 'Sands of Giza', 'The pyramids at sunset across the dunes.'),
];

/** Halls a civilization may use: the shared ones and its own. */
export function backgroundsFor(civ: CivilizationId): BackgroundDef[] {
  return BACKGROUNDS.filter((b) => !b.civ || b.civ === civ);
}

/**
 * Hall to use after a civilization change: keep it when it is shared or belongs to the
 * new civilization, otherwise switch to the new civilization's first own hall.
 */
export function backgroundForCiv(civ: CivilizationId, current: string): { backgroundId: string; changed: boolean } {
  const b = findById(BACKGROUNDS, current);
  if (b && (!b.civ || b.civ === civ)) return { backgroundId: current, changed: false };
  return { backgroundId: (BACKGROUNDS.find((x) => x.civ === civ) ?? BACKGROUNDS[0]).id, changed: true };
}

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

/** Ranks (titles): each has its own insignia – shape, metal, chess emblem, pips and laurel. */
export type RankMetal = 'iron' | 'bronze' | 'silver' | 'titanium' | 'gold';
export type RankShape = 'round' | 'shield' | 'hex' | 'star';
export type RankEmblem = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen' | 'king' | 'crown';
export interface TitleDef {
  id: string;
  name: string;
  unlockLevel: number;
  metal: RankMetal;
  shape: RankShape;
  emblem: RankEmblem;
  /** Number of rank pips under the emblem. */
  pips: number;
  laurel: boolean;
}
export const TITLES: TitleDef[] = [
  { id: 'recruit', name: 'Recruit', unlockLevel: 1, metal: 'iron', shape: 'round', emblem: 'pawn', pips: 0, laurel: false },
  { id: 'squire', name: 'Squire', unlockLevel: 2, metal: 'bronze', shape: 'round', emblem: 'pawn', pips: 1, laurel: false },
  { id: 'tactician', name: 'Tactician', unlockLevel: 4, metal: 'bronze', shape: 'shield', emblem: 'knight', pips: 1, laurel: false },
  { id: 'commander', name: 'Commander', unlockLevel: 6, metal: 'silver', shape: 'shield', emblem: 'bishop', pips: 2, laurel: false },
  { id: 'strategist', name: 'Grand Strategist', unlockLevel: 9, metal: 'silver', shape: 'hex', emblem: 'rook', pips: 3, laurel: false },
  { id: 'warlord', name: 'Warlord', unlockLevel: 12, metal: 'titanium', shape: 'hex', emblem: 'queen', pips: 2, laurel: true },
  { id: 'sovereign', name: 'Sovereign', unlockLevel: 16, metal: 'gold', shape: 'star', emblem: 'king', pips: 2, laurel: true },
  { id: 'emperor', name: 'Emperor', unlockLevel: 20, metal: 'gold', shape: 'star', emblem: 'crown', pips: 3, laurel: true },
];

export const findById = <T extends { id: string }>(list: T[], id: string | null | undefined): T | undefined => list.find((x) => x.id === id);
