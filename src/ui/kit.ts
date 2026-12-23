/**
 * UI component kit – shared markup builders (buttons, headings, banners,
 * identity avatars) so every screen uses the same parts.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { icon, type IconName } from './icons';
import { AVATARS, FRAMES, findById } from '../profile/catalog';
import { t } from '../i18n/i18n';

export const isDesktopShell = () => /Electron/i.test(navigator.userAgent) || 'electronAPI' in window;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  return el;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// ───────────────────────── component kit ─────────────────────────

type BtnVariant = 'primary' | 'secondary' | 'ghost';

export function btn(label: string, opts: { act?: string; icon?: IconName; variant?: BtnVariant; size?: 'lg' | 'md' | 'sm'; attrs?: string } = {}): string {
  const { act, variant = 'secondary', size = 'md', attrs = '' } = opts;
  return `<button class="btn btn-${variant} btn-${size}" ${act ? `data-act="${act}"` : ''} ${attrs}>
    <span class="btn-face">${opts.icon ? icon(opts.icon) : ''}<span class="btn-label">${esc(label)}</span></span>
  </button>`;
}

export function iconBtn(name: IconName, label: string, act: string): string {
  return `<button class="icon-btn" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}"><span class="btn-face">${icon(name)}</span></button>`;
}

/** Civilization art: scene backdrop as a CSS variable, banner as an <img>. */
export function sceneVar(civ: CivilizationId): string {
  const url = assets.civImage(civ, 'scene');
  // Absolute URL: a relative url() inside a custom property would resolve against the stylesheet.
  return url ? `--scene:url('${new URL(url, document.baseURI).href}')` : '';
}

/** A banner (its own rod included in the artwork) with a soft cast shadow, gentle sway and moving fold shading. */
export function hangingBanner(civ: CivilizationId, i: number): string {
  const url = assets.civImage(civ, 'cloth') ?? assets.civImage(civ, 'banner');
  if (!url) return `<div class="banner-hang"><span class="crest-banner banner-fallback"></span></div>`;
  const abs = new URL(url, document.baseURI).href;
  return `<div class="banner-hang" style="--cloth:url('${abs}')">
      <img class="banner-shadow" src="${url}" alt="" draggable="false">
      <img class="crest-banner" src="${url}" alt="" draggable="false" style="--i:${i}">
      <span class="banner-folds"></span>
    </div>`;
}

export function bannerImg(civ: CivilizationId, cls: string): string {
  const url = assets.civImage(civ, 'banner');
  return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : `<span class="${cls} banner-fallback"></span>`;
}

export function heading(text: string, tag: 'h2' | 'h3' = 'h3'): string {
  return `<${tag} class="ornate-heading"><span>${esc(text)}</span></${tag}>`;
}


/**
 * The player's identity picture inside a profile frame: the chosen avatar, or –
 * while no avatar is chosen/installed – the civilization's own emblem.
 */
export function identity(p: { civ: CivilizationId; avatarId: string | null; frameId: string }, size: 'sm' | 'md' | 'lg' | 'xl' = 'md'): string {
  const frame = findById(FRAMES, p.frameId) ?? FRAMES[0];
  const avatar = findById(AVATARS, p.avatarId);
  const avatarUrl = avatar && avatar.civ === p.civ ? assets.avatar(avatar.id) : null;
  const url = avatarUrl ?? assets.civImage(p.civ, 'emblem') ?? '';
  const kind = avatarUrl ? 'is-avatar' : 'is-emblem';
  return `<span class="pframe pframe-${size} ${frame.className} ${kind}" data-civ="${p.civ}"><img src="${url}" alt="" draggable="false"></span>`;
}

/**
 * A round picture in an engraved metal ring with a band in the civilization's colour (frames.css). `src` is the picture,
 * `metal` a profile frame's class (gold when left out), `cls` how the picture sits in the ring.
 */
export function ringPortrait(src: string, civ: CivilizationId, opts: { metal?: string; cls?: string; alt?: string } = {}): string {
  return `<span class="mring ${opts.metal ?? 'frame-gold'} ${opts.cls ?? ''}" data-civ="${civ}"><span class="mring-pic"><img src="${src}" alt="${esc(opts.alt ?? '')}" draggable="false"></span></span>`;
}

/** The two finest frames are worn wherever the player is seen; every other portrait keeps the common gold ring. */
export const wornFrame = (frameId?: string): string | undefined => (frameId === 'laurel' || frameId === 'crown' ? `frame-${frameId}` : undefined);

export function civStyle(civ: CivilizationId): string {
  const c = civilizations.get(civ);
  return `--civ-primary:${c.palette.primary};--civ-secondary:${c.palette.secondary};--civ-accent:${c.palette.accent}`;
}

export type { IconName };
export { icon };

/**
 * A civilization's name and flag from the game's own catalog: the name as the active language writes it,
 * the flag as the civilization's own square cloth (assets/civilizations/<civ>/emblem), never cropped.
 * The menu's civilization selector and both leaderboards read it from here, so one civilization always looks
 * the same in each. An id the catalog does not know gives null: the field stays empty, nothing is guessed.
 */
export function civFlag(id: string): { id: CivilizationId; name: string; flag: string | null } | null {
  if (!civilizations.isValid(id)) return null;
  return { id, name: t(civilizations.get(id).nameKey), flag: assets.civImage(id, 'emblem') };
}

/** The flag and name side by side (empty for an unknown civilization). */
export function civFlagHtml(id: string, cls = 'civ-flag'): string {
  const c = civFlag(id);
  if (!c) return `<span class="${cls} is-empty"></span>`;
  return `<span class="${cls}" data-civ="${c.id}">${c.flag ? `<img class="civ-flag-img" src="${c.flag}" alt="" draggable="false">` : ''}<span class="civ-flag-name">${esc(c.name)}</span></span>`;
}
