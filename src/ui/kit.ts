/**
 * UI component kit – shared markup builders (buttons, headings, banners,
 * identity avatars) so every screen uses the same parts.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { icon, type IconName } from './icons';
import { AVATARS, FRAMES, findById } from '../profile/catalog';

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

/** A banner physically hung in the hall: wall shadow, rippling cloth and moving fold shading. */
export function hangingBanner(civ: CivilizationId, i: number): string {
  const url = assets.civImage(civ, 'cloth') ?? assets.civImage(civ, 'banner');
  if (!url) return `<div class="banner-hang"><span class="crest-banner banner-fallback"></span></div>`;
  const abs = new URL(url, document.baseURI).href;
  return `<div class="banner-hang" style="--cloth:url('${abs}')">
      <img class="banner-shadow" src="${url}" alt="" draggable="false">
      <img class="crest-banner" src="${url}" alt="" draggable="false" style="filter:url(#cloth-wave-${i})">
      <span class="banner-folds"></span>
    </div>`;
}

export function bannerImg(civ: CivilizationId, cls: string): string {
  const url = assets.civImage(civ, 'banner');
  return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : `<span class="${cls} banner-fallback"></span>`;
}

/** One animated displacement filter per banner so each cloth ripples on its own. */
export function clothFilters(): string {
  return `<svg class="svg-defs" width="0" height="0" aria-hidden="true">${civilizations
    .all()
    .map(
      (_, i) => `<filter id="cloth-wave-${i}" x="-8%" y="-4%" width="116%" height="108%" color-interpolation-filters="sRGB">
        <feTurbulence type="turbulence" baseFrequency="0.011 0.005" numOctaves="2" seed="${i * 7 + 3}" result="t">
          <animate attributeName="baseFrequency" dur="${7 + i * 1.3}s" values="0.011 0.005;0.015 0.007;0.011 0.005" repeatCount="indefinite"/>
        </feTurbulence>
        <feDisplacementMap in="SourceGraphic" in2="t" scale="6" xChannelSelector="R" yChannelSelector="G"/>
      </filter>`,
    )
    .join('')}</svg>`;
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
  const url = avatarUrl ?? assets.civImage(p.civ, 'emblem') ?? assets.portrait(p.civ, 'k');
  const kind = avatarUrl ? 'is-avatar' : 'is-emblem';
  return `<span class="pframe pframe-${size} ${frame.className} ${kind}" data-civ="${p.civ}"><img src="${url}" alt="" draggable="false"></span>`;
}

export function civStyle(civ: CivilizationId): string {
  const c = civilizations.get(civ);
  return `--civ-primary:${c.palette.primary};--civ-secondary:${c.palette.secondary};--civ-accent:${c.palette.accent}`;
}

export type { IconName };
export { icon };
