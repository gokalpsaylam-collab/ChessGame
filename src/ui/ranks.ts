/**
 * Rank insignia – one gold badge per title (public/assets/ranks/<id>.webp).
 */
import { TITLES, findById, type TitleDef } from '../profile/catalog';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/ranks/';

export function rankArt(titleId: string): string {
  const t: TitleDef = findById(TITLES, titleId) ?? TITLES[0];
  return BASE + t.id + '.webp';
}

/** Insignia image for a title id (falls back to the first rank). */
export function rankInsignia(titleId: string, size = 40, extraClass = ''): string {
  const t: TitleDef = findById(TITLES, titleId) ?? TITLES[0];
  return `<img class="rank-insignia rank-${t.id} ${extraClass}" src="${rankArt(t.id)}" width="${size}" height="${size}" alt="${t.name}" draggable="false">`;
}
