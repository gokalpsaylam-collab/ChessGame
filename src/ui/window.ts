/**
 * Window kit – the framed "player space" look shared by every menu screen
 * (profile, appearance, settings, battle setup, first-time setup):
 *   app bar      brand · section · main-menu link
 *   window head  gold kicker, engraved title, optional segmented toggle
 *   plates       carved stone buttons (dark) and brushed-gold buttons (primary)
 *   foot bar     stone strip with a gold edge and a diamond, status + actions
 */
import { t } from '../i18n/i18n';
import { esc, icon, type IconName } from './kit';
import { toolIcon, type ToolIconName } from './icons';

const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/ui/menu/';

/** Held for the whole visit: after a match the browser had dropped the textures, and the menu's buttons appeared a moment late. */
const held: HTMLImageElement[] = [];

/** Texture URLs as CSS variables on <html> (absolute, so they resolve from any stylesheet). */
export function installUiArt(): void {
  const art = { '--ui-plate': 'plate-dark-ui', '--ui-plate-gold': 'plate-gold-ui', '--ui-stone': 'stone-tile', '--ui-panel': 'panel-tile' };
  for (const [name, file] of Object.entries(art)) {
    const src = new URL(`${BASE}${file}.webp`, document.baseURI).href;
    document.documentElement.style.setProperty(name, `url('${src}')`);
    held.push(Object.assign(new Image(), { src }));
  }
}

/** App bar: brand · section (or a kicker + title pair) · main-menu link. */
export function appBar(section: string, title = ''): string {
  const mid = title
    ? `<span class="w-section w-section-title"><small>${esc(section)}</small><b>${esc(title)}</b></span>`
    : `<span class="w-section">${esc(section)}</span>`;
  return `<header class="w-appbar">
      <button class="w-brand" data-act="close" aria-label="${esc(t('menu.title'))}">${icon('crown')}<span lang="en">Chess Civilizations</span></button>
      ${mid}
      <button class="w-home" data-act="close">${icon('back')}<span>${esc(t('menu.title'))}</span></button>
    </header>`;
}

export function windowHead(kicker: string, title: string, aside = ''): string {
  return `<header class="w-head">
      <div class="w-head-text"><span class="w-kicker">${esc(kicker)}</span><h2 class="w-title">${esc(title)}</h2></div>
      ${aside}
    </header>`;
}

/** Segmented stone toggle; the active option is a gold plate. */
export function toggle(name: string, options: { value: string; label: string }[], active: string, label = ''): string {
  return `<div class="w-toggle" role="tablist" ${label ? `aria-label="${esc(label)}"` : ''}>${options
    .map((o) => `<button role="tab" class="plate ${o.value === active ? 'gold' : ''}" data-${name}="${o.value}" aria-selected="${o.value === active}">${esc(o.label)}</button>`)
    .join('')}</div>`;
}

export function plate(label: string, opts: { act?: string; gold?: boolean; icon?: IconName; attrs?: string; cls?: string } = {}): string {
  return `<button class="plate ${opts.gold ? 'gold' : ''} ${opts.cls ?? ''}" ${opts.act ? `data-act="${opts.act}"` : ''} ${opts.attrs ?? ''}>${opts.icon ? icon(opts.icon) : ''}<span>${esc(label)}</span></button>`;
}

/** Dock tool: a hollow carved into the match dock – metal icon on the left, engraved serif label on the right.
 *  One component for every theme; the colours come from the host theme tokens (see `.tool-btn` in styles.css). */
export function toolButton(label: string, opts: { act: string; icon: ToolIconName; attrs?: string; full?: string }): string {
  // `full`: the whole name for the tooltip and screen readers when the visible label is a short form
  const named = opts.full && opts.full !== label ? ` aria-label="${esc(opts.full)}" title="${esc(opts.full)}"` : '';
  return `<button type="button" class="tool-btn" data-act="${opts.act}"${named} ${opts.attrs ?? ''}>${toolIcon(opts.icon)}<span class="tool-label">${esc(label)}</span></button>`;
}

export function footBar(status: string, actions: string): string {
  return `<footer class="w-foot"><i class="w-gem" aria-hidden="true"></i><div class="w-foot-status" role="status">${status}</div><div class="w-foot-actions">${actions}</div></footer>`;
}

export function sectionHead(kicker: string, title: string, note = ''): string {
  return `<div class="w-sec-head"><div><span class="w-kicker">${esc(kicker)}</span><h3 class="w-h">${esc(title)}</h3></div>${note ? `<p class="w-note">${esc(note)}</p>` : ''}</div>`;
}
