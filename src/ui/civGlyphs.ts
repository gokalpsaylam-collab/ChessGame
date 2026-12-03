/**
 * Line-art civilization glyphs for the main menu header (one stroke colour per civ),
 * matching the symbols on the civilization banners.
 */
import type { CivilizationId } from '../civ/CivilizationManager';

export const GLYPH_COLOR: Record<CivilizationId, string> = {
  egyptian: '#e0b04a',
  turkish: '#efe3cc',
  japanese: '#e2523f',
  roman: '#c9ccd2',
};

const PATHS: Record<CivilizationId, string> = {
  // Ankh: looped cross with a banded knot, as on the Egyptian banner
  egyptian: `
    <path d="M32 24c-7-4-10-9-10-13 0-5 4-8 10-8s10 3 10 8c0 4-3 9-10 13z"/>
    <path d="M12 25h40" stroke-width="5"/>
    <path d="M32 25v26" stroke-width="5"/>
    <path d="M26 53h12"/>
    <path d="M28.5 21.5h7"/>`,
  // Bozkurt: wolf head in profile, ears up, open muzzle
  turkish: `
    <path d="M12 52c0-10 1-18 4-24L14 6l11 11 6-10 4 13c7 1 15 5 23 10l-2 4-11 1 7 5c-6 3-12 4-18 3l-4 9"/>
    <path d="M38 25l5 1"/><path d="M20 32c4 4 6 9 5 15"/>`,
  // Rising sun over the great wave
  japanese: `
    <circle cx="32" cy="25" r="11" fill="currentColor" stroke="none"/>
    <path d="M32 6v4M18 11l3 3M46 11l-3 3M12 24h4M48 24h4"/>
    <path d="M5 47c6-7 13-8 18-3 4 4 9 5 14 1 5-5 12-6 17-1 2 2 4 3 6 2"/>
    <path d="M14 42c-2-4 1-7 4-6"/>`,
  // Aquila: eagle with raised wings
  roman: `
    <circle cx="32" cy="13" r="4"/><path d="M36 12l4 1.5-3.5 2"/>
    <path d="M32 18c-4 6-4 16 0 24 4-8 4-18 0-24z"/>
    <path d="M29 22C22 18 12 12 6 4c2 8 3 12 6 16l-4 2 6 3-4 3 8 2h10"/>
    <path d="M35 22c7-4 17-10 23-18-2 8-3 12-6 16l4 2-6 3 4 3-8 2H36"/>
    <path d="M29 42l3 10 3-10M29 40l-5 6M35 40l5 6"/>`,
};

export function civGlyph(civ: CivilizationId, cls = ''): string {
  return `<svg class="${cls}" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" style="color:${GLYPH_COLOR[civ]}" aria-hidden="true">${PATHS[civ]}</svg>`;
}
