/**
 * Asset Manager – resolves image URLs.
 *
 * Real files are looked up by convention:
 *   assets/civilizations/<civ>/banner.png|webp  (civilization flag / logo)
 *   assets/civilizations/<civ>/scene.png|webp   (architecture backdrop)
 *   assets/civilizations/<civ>/banner-cloth.png|webp (banner cut out, transparent)
 *   assets/civilizations/<civ>/emblem.png|webp  (the banner's symbol)
 *   assets/civilizations/<civ>/symbol.png|webp  (the symbol on the match banner)
 *   assets/avatars/<civ>/avatar-1..3.png|webp   (profile avatars)
 *   assets/boards/<theme>_board.png
 * Whatever is missing resolves to null (the UI draws a plain fallback), so dropping real files in
 * needs no code change. The pieces on the board
 * come from board/pieceArt.ts (assets/pieces/).
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/';
const IMAGE_EXTS = ['png', 'webp'];

function probeImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

async function firstExisting(base: string, exts: string[], probe: (u: string) => Promise<boolean>) {
  for (const ext of exts) {
    const url = `${base}.${ext}`;
    if (await probe(url)) return url;
  }
  return null;
}

export class AssetManager {
  private boards = new Map<string, string | null>();
  private civArt = new Map<string, string | null>();

  /** Resolves every civilization's banner and scene image (null when absent). */
  async preloadCivArt(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const civ of civilizations.all()) {
      for (const kind of ['banner', 'scene', 'cloth', 'emblem', 'symbol'] as const) {
        const file = kind === 'cloth' ? 'banner-cloth' : kind;
        jobs.push(
          firstExisting(`${BASE}civilizations/${civ.id}/${file}`, IMAGE_EXTS, probeImage).then((url) => {
            this.civArt.set(`${civ.id}/${kind}`, url);
          }),
        );
      }
    }
    await Promise.all(jobs);
  }

  /** Banner (flag) or scene image URL for a civilization, or null. */
  civImage(civId: CivilizationId, kind: 'banner' | 'scene' | 'cloth' | 'emblem' | 'symbol'): string | null {
    return this.civArt.get(`${civId}/${kind}`) ?? null;
  }

  private avatars = new Map<string, string | null>();

  /** Resolves which profile avatars are installed (missing ones are simply not offered). */
  async preloadAvatars(list: { id: string; file: string }[]): Promise<void> {
    await Promise.all(list.map(async (a) => this.avatars.set(a.id, await firstExisting(a.file, IMAGE_EXTS, probeImage))));
  }

  avatar(id: string): string | null {
    return this.avatars.get(id) ?? null;
  }

  /** Board image for a theme, or null to use the CSS-drawn board. */
  async boardImage(theme: string): Promise<string | null> {
    if (!this.boards.has(theme)) {
      this.boards.set(theme, await firstExisting(`${BASE}boards/${theme}_board`, IMAGE_EXTS, probeImage));
    }
    return this.boards.get(theme) ?? null;
  }
}

export const assets = new AssetManager();
