/**
 * Civilization set showcase (profile → Civilizations): the six pieces of the chosen
 * civilization presented as a collector's set rather than on a board.
 *
 *   ┌ featured piece ┐ ┌ set name · ivory / obsidian toggle      ┐
 *   │  large, lit,    │ │ shelf: the six pieces on a display shelf │
 *   │  role · name    │ │ (click / arrow keys feature one)         │
 *   └ short story ────┘ └ about the civilization (collapsible)    ┘
 *
 * The images are the exact game assets (pieceAsset), so what is shown here is what
 * stands on the board. The civilization's emblem is a faint watermark behind the
 * set and its own colour lights the stage.
 */
import type { Color, PieceType } from '../core/ChessEngine';
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { pieceAsset, ROLE } from '../board/pieceArt';
import { t } from '../i18n/i18n';
import { esc, icon } from './kit';
import { civFactsHTML } from './civPicker';

/** Display order on the shelf: back rank from the centre out, pawn at the end. */
const SHELF: PieceType[] = ['k', 'q', 'b', 'n', 'r', 'p'];

/** Stage light per civilization (kept apart from the UI's gold, which marks actions). */
const LIGHT: Record<CivilizationId, string> = {
  turkish: '#a3262e',
  japanese: '#c23a3a',
  egyptian: '#1f8a96',
  roman: '#9aa6b3',
};

export interface ShowcaseState {
  color: Color;
  role: PieceType;
}

export class CivShowcase {
  readonly el: HTMLElement;

  constructor(
    private civ: CivilizationId,
    private state: ShowcaseState,
    private onState: (s: ShowcaseState) => void = () => {},
  ) {
    this.el = document.createElement('section');
    this.el.className = 'set-showcase';
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    this.paint();
  }

  private paint(): void {
    const c = civilizations.get(this.civ);
    const emblem = assets.civImage(this.civ, 'emblem');
    const civName = t(c.nameKey);
    this.el.style.setProperty('--stage-light', LIGHT[this.civ]);
    this.el.style.setProperty('--stage-emblem', emblem ? `url("${new URL(emblem, document.baseURI).href}")` : 'none');
    this.el.dataset.color = this.state.color;
    this.el.setAttribute('aria-label', t('showcase.label', { civ: civName }));
    this.el.innerHTML = `
      <div class="ss-stage" data-role="stage" aria-live="polite">${this.featureHTML()}</div>
      <div class="ss-side">
        <header class="ss-head">
          <div>
            <p class="ss-eyebrow">${esc(t('showcase.eyebrow'))}</p>
            <h3 class="ss-title">${esc(t('showcase.title', { civ: civName }))}</h3>
            <p class="ss-tag">${esc(t(`${c.nameKey}.tag`))}</p>
          </div>
          <div class="ss-sets" role="radiogroup" aria-label="${esc(t('showcase.setLabel'))}">
            ${(['w', 'b'] as Color[])
              .map(
                (col) => `<button class="ss-set ${col === this.state.color ? 'on' : ''}" role="radio" aria-checked="${col === this.state.color}" data-show-color="${col}">
                  <span class="ss-swatch ${col === 'w' ? 'ivory' : 'obsidian'}" aria-hidden="true"></span>${esc(t(col === 'w' ? 'showcase.ivory' : 'showcase.obsidian'))}</button>`,
              )
              .join('')}
          </div>
        </header>
        <div class="ss-shelf" role="radiogroup" aria-label="${esc(t('showcase.shelfLabel', { civ: civName }))}">${this.shelfHTML()}</div>
        <p class="ss-hint">${icon('sparkle')}<span>${esc(t('showcase.hint'))}</span></p>
        ${civFactsHTML(this.civ)}
      </div>`;
  }

  private featureHTML(): string {
    const { color, role } = this.state;
    const r = ROLE[role];
    return `
      <div class="ss-light" aria-hidden="true"></div>
      <figure class="ss-figure" data-role-shown="${r}">
        <img class="ss-piece" src="${pieceAsset(this.civ, role, color)}" alt="${esc(this.altText(role, color))}" draggable="false">
        <figcaption class="ss-caption">
          <span class="ss-role">${esc(t(`piece.${role}`))}</span>
          <span class="ss-name">${esc(t(`char.${this.civ}.${r}`))}</span>
          <span class="ss-story">${esc(t(`charstory.${this.civ}.${r}`))}</span>
        </figcaption>
      </figure>`;
  }

  private shelfHTML(): string {
    const { color, role } = this.state;
    return SHELF.map((p) => {
      const on = p === role;
      return `<button class="ss-slot ${on ? 'on' : ''}" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-show-role="${p}" title="${esc(`${t(`piece.${p}`)} · ${t(`char.${this.civ}.${ROLE[p]}`)}`)}">
          <img src="${pieceAsset(this.civ, p, color)}" alt="" draggable="false">
          <span class="ss-slot-name">${esc(t(`piece.${p}`))}</span>
        </button>`;
    }).join('');
  }

  private altText(role: PieceType, color: Color): string {
    return `${t(color === 'w' ? 'setup.white' : 'setup.black')} ${t(`piece.${role}`)} · ${t(`char.${this.civ}.${ROLE[role]}`)}`;
  }

  private set(patch: Partial<ShowcaseState>, focus?: string): void {
    const colorChanged = patch.color && patch.color !== this.state.color;
    this.state = { ...this.state, ...patch };
    this.onState(this.state);
    this.el.dataset.color = this.state.color;
    // swap only the parts that change, so the stage animates instead of flashing
    const stage = this.el.querySelector<HTMLElement>('[data-role="stage"]')!;
    stage.innerHTML = this.featureHTML();
    stage.classList.remove('swap');
    void stage.offsetWidth;
    stage.classList.add('swap');
    this.el.querySelector('.ss-shelf')!.innerHTML = this.shelfHTML();
    if (colorChanged) {
      this.el.querySelectorAll<HTMLElement>('.ss-set').forEach((b) => {
        const on = b.dataset.showColor === this.state.color;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
    }
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private onClick(e: Event): void {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-show-role],[data-show-color]');
    if (!b) return;
    if (b.dataset.showRole) this.set({ role: b.dataset.showRole as PieceType }, `[data-show-role="${b.dataset.showRole}"]`);
    else if (b.dataset.showColor) this.set({ color: b.dataset.showColor as Color }, `[data-show-color="${b.dataset.showColor}"]`);
  }

  private onKey(e: KeyboardEvent): void {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-show-role],[data-show-color]');
    if (!b || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    if (b.dataset.showRole) {
      const i = (SHELF.indexOf(b.dataset.showRole as PieceType) + step + SHELF.length) % SHELF.length;
      this.set({ role: SHELF[i] }, `[data-show-role="${SHELF[i]}"]`);
    } else {
      const col: Color = this.state.color === 'w' ? 'b' : 'w';
      this.set({ color: col }, `[data-show-color="${col}"]`);
    }
  }
}
