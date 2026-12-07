/**
 * Asset Manager – resolves image / sound URLs.
 *
 * Real files are looked up by convention:
 *   assets/civilizations/<civ>/<piece>.png  (or .webp)
 *   assets/civilizations/<civ>/banner.png|webp  (civilization flag / logo)
 *   assets/civilizations/<civ>/scene.png|webp   (architecture backdrop)
 *   assets/civilizations/<civ>/banner-cloth.png|webp (banner cut out, transparent)
 *   assets/civilizations/<civ>/emblem.png|webp  (the banner's symbol)
 *   assets/avatars/<civ>/avatar-1..3.png|webp   (profile avatars)
 *   assets/boards/<theme>_board.png
 *   assets/sounds/<name>.mp3 | .ogg | .wav
 * Whatever is missing falls back to a generated placeholder (images) or a
 * synthesized effect (sounds), so dropping real files in needs no code change.
 */
import type { PieceType } from '../core/ChessEngine';
import { civilizations, PIECE_FILE_NAMES, type CivilizationId } from '../civ/CivilizationManager';
import { placeholderPortraitUrl } from './placeholderPortrait';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/';
const IMAGE_EXTS = ['png', 'webp'];
const SOUND_EXTS = ['mp3', 'ogg', 'wav'];

function probeImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

async function probeFile(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
    const type = res.headers.get('content-type') ?? '';
    // Dev servers answer unknown paths with index.html – treat that as missing.
    return res.ok && !type.includes('text/html');
  } catch {
    return false;
  }
}

async function firstExisting(base: string, exts: string[], probe: (u: string) => Promise<boolean>) {
  for (const ext of exts) {
    const url = `${base}.${ext}`;
    if (await probe(url)) return url;
  }
  return null;
}

export class AssetManager {
  private portraits = new Map<string, string>();
  private realPortraits = new Set<string>();
  private boards = new Map<string, string | null>();
  private sounds = new Map<string, string | null>();
  private civArt = new Map<string, string | null>();

  /** Resolves every civilization's banner and scene image (null when absent). */
  async preloadCivArt(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const civ of civilizations.all()) {
      for (const kind of ['banner', 'scene', 'cloth', 'emblem', 'menu', 'symbol'] as const) {
        const file = kind === 'cloth' ? 'banner-cloth' : kind === 'menu' ? 'menu-scene' : kind;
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
  civImage(civId: CivilizationId, kind: 'banner' | 'scene' | 'cloth' | 'emblem' | 'menu' | 'symbol'): string | null {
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

  /** Resolves all 24 portraits up-front (in parallel). */
  async preloadPortraits(): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const civ of civilizations.all()) {
      for (const piece of Object.keys(PIECE_FILE_NAMES) as PieceType[]) {
        jobs.push(this.resolvePortrait(civ.id, piece).then(() => undefined));
      }
    }
    await Promise.all(jobs);
  }

  async resolvePortrait(civId: CivilizationId, piece: PieceType): Promise<string> {
    const key = `${civId}/${piece}`;
    const cached = this.portraits.get(key);
    if (cached) return cached;
    const real = await firstExisting(`${BASE}civilizations/${civId}/${PIECE_FILE_NAMES[piece]}`, IMAGE_EXTS, probeImage);
    const url = real ?? placeholderPortraitUrl(civilizations.get(civId), piece);
    if (real) this.realPortraits.add(key);
    this.portraits.set(key, url);
    return url;
  }

  /** Synchronous lookup – always returns something (placeholder if not preloaded). */
  portrait(civId: CivilizationId, piece: PieceType): string {
    return this.portraits.get(`${civId}/${piece}`) ?? placeholderPortraitUrl(civilizations.get(civId), piece);
  }

  hasRealPortrait(civId: CivilizationId, piece: PieceType): boolean {
    return this.realPortraits.has(`${civId}/${piece}`);
  }

  /** Board image for a theme, or null to use the CSS-drawn board. */
  async boardImage(theme: string): Promise<string | null> {
    if (!this.boards.has(theme)) {
      this.boards.set(theme, await firstExisting(`${BASE}boards/${theme}_board`, IMAGE_EXTS, probeImage));
    }
    return this.boards.get(theme) ?? null;
  }

  /** Sound file URL, or null to use the synthesized fallback. */
  async sound(name: string): Promise<string | null> {
    if (!this.sounds.has(name)) {
      this.sounds.set(name, await firstExisting(`${BASE}sounds/${name}`, SOUND_EXTS, probeFile));
    }
    return this.sounds.get(name) ?? null;
  }
}

export const assets = new AssetManager();
