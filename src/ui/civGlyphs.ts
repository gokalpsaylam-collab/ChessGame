/**
 * Line-art civilization glyphs for the main menu header (one stroke colour per civ),
 * drawn in the same hand as the Egyptian Eye of Horus from the menu design.
 */
import type { CivilizationId } from '../civ/CivilizationManager';

export const GLYPH_COLOR: Record<CivilizationId, string> = {
  egyptian: '#2fb4c7',
  turkish: '#d8574a',
  japanese: '#e2523f',
  roman: '#d6ad55',
};

const PATHS: Record<CivilizationId, string> = {
  // Eye of Horus: brow, almond eye with pupil, spiral, tear line with spur
  egyptian: `
    <path d="M7 10c14-4 32-5 50-1" stroke-width="4.2"/>
    <path d="M5 24c8-1 12-9 26-9 11 0 19 5 26 9"/>
    <path d="M57 24c-9 3-17 6-26 6-7 0-13-2-18-5"/>
    <circle cx="31" cy="21.5" r="5.4" fill="currentColor" stroke="none"/>
    <path d="M24 29c-3 7-9 12-14 11-4-1-5-6-2-8 3-2 6 0 5 3"/>
    <path d="M40 29l4 23"/><path d="M43 44l7-5"/>`,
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
