/**
 * Fallback only (used if a raster piece asset fails to load).
 * Classic chess-piece silhouettes drawn in SVG (original artwork, 100×100 box).
 *
 * White pieces are matte ivory with a dark outline, black pieces are graphite
 * with a light rim, so both read clearly on light and dark squares. Each
 * civilization adds a small ornament – a coloured collar band and a motif on
 * the plinth – without changing the recognisable silhouette.
 */
import type { Color, PieceType } from '../core/ChessEngine';
import type { CivilizationId } from '../civ/CivilizationManager';

interface Ornament {
  band: string;
  motif: (fill: string) => string;
}

/** Plinth motif centred at (50, 86). */
const ORNAMENTS: Record<CivilizationId, Ornament> = {
  // dark red band, small tamga-like fork
  turkish: { band: '#8e1b22', motif: (f) => `<path d="M46 83.5 l4 3.5 l4 -3.5 M50 87 v2.5" stroke="${f}" stroke-width="1.6" fill="none" stroke-linecap="round"/>` },
  // red band, rising-sun disc
  japanese: { band: '#b3202a', motif: (f) => `<circle cx="50" cy="86" r="2.6" fill="${f}"/>` },
  // petrol band, gold ankh-like loop
  egyptian: { band: '#0f5a6a', motif: (f) => `<circle cx="50" cy="84.4" r="1.7" fill="none" stroke="${f}" stroke-width="1.2"/><path d="M50 86 v3 M47.8 86.8 h4.4" stroke="${f}" stroke-width="1.2"/>` },
  // gunmetal band, laurel pair
  roman: { band: '#5d646d', motif: (f) => `<ellipse cx="47.6" cy="86" rx="1.3" ry="2.6" transform="rotate(-25 47.6 86)" fill="${f}"/><ellipse cx="52.4" cy="86" rx="1.3" ry="2.6" transform="rotate(25 52.4 86)" fill="${f}"/>` },
};

const BASE = 'M24 92 C24 88 27 86 31 85.5 H69 C73 86 76 88 76 92 Z';

/** Silhouette body (without plinth) and the y-position of the collar band. */
const SHAPES: Record<PieceType, { body: string; extra?: string; collar: [number, number, number] }> = {
  p: {
    body: '<circle cx="50" cy="32" r="11.5"/><path d="M41 47 C41 60 34 72 31 85.5 H69 C66 72 59 60 59 47 Z"/>',
    collar: [50, 46, 13],
  },
  r: {
    body: '<path d="M30 16 H38 V23 H45 V16 H55 V23 H62 V16 H70 V33 H30 Z"/><path d="M34 37 H66 L69 85.5 H31 Z"/>',
    collar: [50, 35, 19],
  },
  b: {
    body: '<circle cx="50" cy="12" r="3.6"/><path d="M50 16 C40 25 36 35 39 46 H61 C64 35 60 25 50 16 Z"/><path d="M41 52 C41 64 35 75 31 85.5 H69 C65 75 59 64 59 52 Z"/>',
    extra: '<path d="M54.5 24 L46.5 35.5" stroke-width="2.2" fill="none"/>',
    collar: [50, 49, 13],
  },
  n: {
    body: '<path d="M68 85.5 H31 C31 73 38 64 45 57 C40 57.5 33 58.5 28 54 C24.5 50.5 26 44 30.5 40 L38 33 C40 25 45 19.5 52 17.5 L54.5 10 L59.5 17.5 C70 23 74.5 38 73 57 C72.3 68 70 77 68 85.5 Z"/>',
    extra: '<circle cx="43.5" cy="32" r="2.1" stroke="none"/><path d="M60 22 C66 32 67 46 64 60" stroke-width="1.6" fill="none"/>',
    collar: [50, 0, 0],
  },
  q: {
    body: '<circle cx="26" cy="17" r="3.4"/><circle cx="38" cy="11.5" r="3.4"/><circle cx="50" cy="9" r="3.4"/><circle cx="62" cy="11.5" r="3.4"/><circle cx="74" cy="17" r="3.4"/><path d="M31 42 L26 20.5 L38.5 32 L38 15 L46 30 L50 12.5 L54 30 L62 15 L61.5 32 L74 20.5 L69 42 Z"/><path d="M35 47 C37 61 32 73 29 85.5 H71 C68 73 63 61 65 47 Z"/>',
    collar: [50, 44.5, 18],
  },
  k: {
    body: '<path d="M47 4 H53 V10 H59 V16 H53 V22 H47 V16 H41 V10 H47 Z"/><path d="M33 31 C33 22 67 22 67 31 L62.5 42 H37.5 Z"/><path d="M35 47 C37 61 32 73 29 85.5 H71 C68 73 63 61 65 47 Z"/>',
    collar: [50, 44.5, 17],
  },
};

const cache = new Map<string, string>();

/**
 * Starter piece sets: three classic 2D sets, free for everyone (raster assets cut from
 * art/starter-sets by scripts/build-starter-pieces.py, same layout as the civilization sets).
 * Listed by the player level that opens them (core/balance.ts STARTER_SET_LEVELS): Ivory & Ebony
 * from the start, Cut Stone at level 3, Palace Seal at level 5.
 */
export const STARTER_SETS = ['ivory-ebony', 'cut-stone', 'palace-seal'] as const;
export type StarterSetId = (typeof STARTER_SETS)[number];
/** The set a new profile (or one without a valid set) uses. */
export const DEFAULT_PIECE_SET: StarterSetId = 'ivory-ebony';
export const isStarterSet = (id: string): id is StarterSetId => (STARTER_SETS as readonly string[]).includes(id);

/** A piece style: a starter set, a civilization's characters, or 'classic' (the built-in SVG silhouettes, fallback only). */
export type PieceStyle = CivilizationId | StarterSetId | 'classic';
/** True for the civilization character sets (they have character names per role). */
export const isCivSet = (s: PieceStyle): s is CivilizationId => s !== 'classic' && !isStarterSet(s);

export function pieceSvg(civ: PieceStyle, type: PieceType, color: Color): string {
  const classic = civ === 'classic';
  const o = isCivSet(civ) ? ORNAMENTS[civ] : { band: 'none', motif: () => '' };
  const s = SHAPES[type];
  const white = color === 'w';
  const id = `pg-${civ}-${type}-${color}`;
  const fill = `url(#${id})`;
  const stroke = white ? '#3b3327' : '#c3c9d0';
  const grad = white
    ? '<stop offset="0" stop-color="#fbf5e8"/><stop offset=".55" stop-color="#e8dcc2"/><stop offset="1" stop-color="#c9b994"/>'
    : '<stop offset="0" stop-color="#555b63"/><stop offset=".5" stop-color="#2f3339"/><stop offset="1" stop-color="#17191c"/>';
  const [cx, cy, rx] = s.collar;
  const collar = classic
    ? ''
    : rx
    ? `<rect x="${cx - rx}" y="${cy - 2.6}" width="${rx * 2}" height="5.2" rx="2.6" fill="${o.band}" stroke="${stroke}" stroke-width="1.4"/>`
    : // knight: a bridle band across the neck
      `<path d="M47 56 L62 40" stroke="${o.band}" stroke-width="4.2" stroke-linecap="round"/>`;
  const motifFill = white ? o.band : '#d9dee4';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">${grad}</linearGradient></defs>
  <ellipse cx="50" cy="93" rx="27" ry="3.2" fill="#000" opacity=".28"/>
  <g fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linejoin="round">${s.body}<path d="${BASE}"/></g>
  ${s.extra ? `<g stroke="${stroke}" fill="${stroke}">${s.extra}</g>` : ''}
  ${collar}
  ${o.motif(motifFill)}
</svg>`;
}

/** Data URL for an <img>; cached per civilization/type/colour. */
export function pieceUrl(civ: PieceStyle, type: PieceType, color: Color): string {
  const key = `${civ}/${type}/${color}`;
  let url = cache.get(key);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pieceSvg(civ, type, color))}`;
    cache.set(key, url);
  }
  return url;
}

/* ───────── civilization character pieces (raster assets) ───────── */
const ASSET_BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/pieces/';
/** Engine piece letter → role name used in file names and i18n keys. */
export const ROLE: Record<PieceType, string> = { k: 'king', q: 'queen', b: 'bishop', n: 'knight', r: 'rook', p: 'pawn' };

/**
 * Board piece image: the character cut from the civilization's reference sheet
 * (assets/pieces/<civ>/<white|black>/<role>.webp, made by scripts/piece-cutout).
 * Chosen by civilization + colour + role only. `mini` = 96 px variant for small UI.
 */
export function pieceAsset(civ: PieceStyle, type: PieceType, color: Color, mini = false): string {
  if (civ === 'classic') return pieceUrl(civ, type, color);
  return `${ASSET_BASE}${civ}/${color === 'w' ? 'white' : 'black'}/${mini ? 'mini/' : ''}${ROLE[type]}.webp`;
}

/** Head-and-shoulders crop of a piece (round medallions: setup list, player strips). */
export function pieceBust(civ: PieceStyle, type: PieceType, color: Color): string {
  if (civ === 'classic') return pieceUrl(civ, type, color);
  return `${ASSET_BASE}${civ}/${color === 'w' ? 'white' : 'black'}/bust/${ROLE[type]}.webp`;
}

const preloaded = new Map<string, HTMLImageElement>();
const missing = new Set<string>();

/** Starts loading all twelve pieces of each civilization once (kept alive, so the browser reuses them). */
export function preloadPieceSets(civs: PieceStyle[]): void {
  for (const civ of new Set(civs)) {
    if (civ === 'classic') continue;
    for (const color of ['w', 'b'] as Color[]) {
      for (const type of Object.keys(ROLE) as PieceType[]) {
        const url = pieceAsset(civ, type, color);
        if (preloaded.has(url)) continue;
        const img = new Image();
        img.decoding = 'async';
        img.addEventListener('error', () => reportMissing(url), { once: true });
        img.src = url;
        preloaded.set(url, img);
      }
    }
  }
}

/** A missing piece file is reported once; the board shows the fallback silhouette instead. */
export function reportMissing(url: string): void {
  if (missing.has(url)) return;
  missing.add(url);
  console.warn(`[pieces] missing piece image, using fallback: ${url}`);
}

export function missingPieceImages(): string[] {
  return [...missing];
}
