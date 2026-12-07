/**
 * Civilization Manager – purely visual data. A civilization never changes
 * chess rules; it only decides which palette, banners and piece set are shown.
 */

export type CivilizationId = 'turkish' | 'japanese' | 'egyptian' | 'roman';

export interface CivPalette {
  /** Main cultural colour. */
  primary: string;
  /** Secondary colour. */
  secondary: string;
  /** Accent / metal colour. */
  accent: string;
}

export interface Civilization {
  id: CivilizationId;
  /** i18n key for the display name. */
  nameKey: string;
  palette: CivPalette;
}

const CIVILIZATIONS: Civilization[] = [
  {
    id: 'turkish',
    nameKey: 'civ.turkish',
    // Dark red & white – the Bozkurt banner.
    palette: { primary: '#7a161c', secondary: '#e9e4da', accent: '#f1ece2' },
  },
  {
    id: 'japanese',
    nameKey: 'civ.japanese',
    // Ivory, red & navy.
    palette: { primary: '#efe6d2', secondary: '#b3202a', accent: '#24366e' },
  },
  {
    id: 'egyptian',
    nameKey: 'civ.egyptian',
    // Petrol blue & gold.
    palette: { primary: '#0f4f5e', secondary: '#c9a24a', accent: '#d9b65e' },
  },
  {
    id: 'roman',
    nameKey: 'civ.roman',
    // Matte black, metallic grey & silver (no red, burgundy or gold).
    palette: { primary: '#1a1b1e', secondary: '#6e737b', accent: '#c3c8cf' },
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
