/**
 * Placeholder portraits. Used only while the real character images
 * (assets/civilizations/<civ>/<piece>.png|webp) are missing. They are
 * deliberately simple: a profile bust in the civilization palette, with a
 * headgear silhouette that differs per piece and a small cultural motif.
 */
import type { PieceType } from '../core/ChessEngine';
import type { Civilization } from '../civ/CivilizationManager';

const HEADGEAR: Record<PieceType, (accent: string, primary: string, secondary: string) => string> = {
  // Crown
  k: (a, p) =>
    `<path d="M33 31 L35 15 L42 24 L49 11 L56 24 L63 15 L65 31 Z" fill="${a}" stroke="#00000055" stroke-width="1"/>
     <rect x="33" y="29" width="32" height="5" rx="1.5" fill="${a}"/>
     <circle cx="49" cy="20" r="2.4" fill="${p}"/>`,
  // Tiara + veil
  q: (a, p, s) =>
    `<path d="M29 36 C29 20 46 14 58 22 L46 30 C40 44 41 60 46 72 L33 72 C30 60 29 48 29 36 Z" fill="${s}"/>
     <path d="M36 27 Q49 12 62 27 L60 30 Q49 20 38 30 Z" fill="${a}"/>
     <circle cx="49" cy="19" r="2.6" fill="${p}" stroke="${a}" stroke-width="1"/>`,
  // Tall ceremonial hat
  b: (a, p) =>
    `<path d="M36 32 L41 6 Q49 2 57 6 L62 32 Z" fill="${p}" stroke="#00000044" stroke-width="1"/>
     <rect x="35" y="28" width="28" height="6" rx="2" fill="${a}"/>
     <path d="M49 8 L49 28" stroke="${a}" stroke-width="2"/>`,
  // Crested helmet
  n: (a, p, s) =>
    `<path d="M32 36 C31 18 66 14 66 34 L66 40 L58 40 L58 34 L34 40 Z" fill="${s}" stroke="#00000055" stroke-width="1"/>
     <path d="M34 24 C38 6 62 2 70 14 C62 12 50 12 40 24 Z" fill="${p}"/>
     <path d="M36 34 L66 34" stroke="${a}" stroke-width="2.5"/>`,
  // Tower-like flat helm
  r: (a, p, s) =>
    `<path d="M33 34 L33 16 L38 16 L38 12 L44 12 L44 16 L54 16 L54 12 L60 12 L60 16 L65 16 L65 34 Z" fill="${s}" stroke="#00000055" stroke-width="1"/>
     <rect x="33" y="28" width="32" height="6" fill="${a}"/>
     <rect x="47" y="19" width="4" height="7" fill="${p}"/>`,
  // Simple cap
  p: (a, p) =>
    `<path d="M35 32 C35 18 63 16 64 32 Z" fill="${p}" stroke="#00000044" stroke-width="1"/>
     <rect x="34" y="29" width="31" height="4" rx="2" fill="${a}"/>`,
};

const MOTIF: Record<string, (a: string) => string> = {
  turkish: (a) => `<path d="M14 14 a7 7 0 1 0 6 10 a5.5 5.5 0 1 1 -6 -10 Z" fill="${a}" opacity="0.55"/>`,
  japanese: (a) => `<circle cx="16" cy="16" r="6" fill="${a}" opacity="0.55"/>`,
  egyptian: (a) =>
    `<g opacity="0.55" fill="none" stroke="${a}" stroke-width="2"><circle cx="16" cy="11" r="3.5"/><path d="M16 14.5 V24 M11 17 H21"/></g>`,
  roman: (a) =>
    `<g opacity="0.55" fill="${a}"><ellipse cx="12" cy="18" rx="2" ry="4" transform="rotate(-30 12 18)"/><ellipse cx="17" cy="13" rx="2" ry="4" transform="rotate(10 17 13)"/><ellipse cx="22" cy="18" rx="2" ry="4" transform="rotate(50 22 18)"/></g>`,
};

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(((n >> 16) & 255) * (1 + amount));
  const g = clamp(((n >> 8) & 255) * (1 + amount));
  const b = clamp((n & 255) * (1 + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

export function placeholderPortraitSvg(civ: Civilization, piece: PieceType): string {
  const { primary, secondary, accent, skin } = civ.palette;
  const id = `${civ.id}-${piece}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <radialGradient id="bg-${id}" cx="50%" cy="38%" r="70%">
      <stop offset="0" stop-color="${shade(secondary, 0.35)}"/>
      <stop offset="1" stop-color="${shade(primary, -0.45)}"/>
    </radialGradient>
  </defs>
  <rect width="100" height="100" fill="url(#bg-${id})"/>
  ${MOTIF[civ.id]?.(accent) ?? ''}
  <path d="M14 100 C16 80 30 72 49 72 C68 72 84 80 86 100 Z" fill="${primary}"/>
  <path d="M30 79 C40 74 58 74 68 79" stroke="${accent}" stroke-width="3" fill="none"/>
  <path d="M42 62 L42 75 L56 75 L56 60 Z" fill="${shade(skin, -0.12)}"/>
  <path d="M35 40 C35 26 46 22 54 24 C62 26 65 33 65 39 L70 47 L65 49 L66 54 L63 56 L64 60 C60 64 54 64 50 62 L46 66 C40 64 35 56 35 40 Z" fill="${skin}"/>
  <circle cx="58" cy="40" r="1.6" fill="#1b1b1b"/>
  ${HEADGEAR[piece](accent, primary, secondary)}
</svg>`;
}

export function placeholderPortraitUrl(civ: Civilization, piece: PieceType): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(placeholderPortraitSvg(civ, piece))}`;
}
