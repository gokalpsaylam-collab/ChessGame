/**
 * Appearance editor – pieces, board, hall and profile adornments with a live
 * preview built on the real renderers (MatchPreview / profileCard).
 *
 * Choices live in a draft until "Save changes"; "Cancel" returns to the last
 * saved state. Locked frames/titles can be *previewed* but never saved: while
 * a locked item is previewed, Save is disabled.
 */
import { civilizations } from '../civ/CivilizationManager';
import { t } from '../i18n/i18n';
import { profiles, normalize, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { BOARDS, BACKGROUNDS, FRAMES, TITLES, backgroundsFor, boardsFor, pieceSetsFor, findById } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { h, esc, btn, iconBtn, icon, identity } from './kit';
import { rankInsignia } from './ranks';
import { MatchPreview, profileCard } from './preview';

type Category = 'pieces' | 'board' | 'hall' | 'adornments';
const CATEGORIES: Category[] = ['pieces', 'board', 'hall', 'adornments'];
const FIELDS = ['pieceSetId', 'boardId', 'backgroundId', 'frameId', 'titleId'] as const;

export interface AppearanceDeps {
  exit(): void;
  confirm(message: string): Promise<boolean>;
  toast(message: string): void;
  store?: ProfileStore;
}

export class AppearanceEditor {
  private store: ProfileStore;
  private draft: Profile;
  private cat: Category = 'pieces';
  /** A locked frame/title being previewed (never saved). */
  private previewing: { kind: 'frame' | 'title'; id: string } | null = null;
  private el!: HTMLElement;
  private preview = new MatchPreview('lg');

  constructor(private deps: AppearanceDeps, initial: Category = 'pieces') {
    this.store = deps.store ?? profiles;
    this.draft = this.store.draft();
    this.cat = initial;
  }

  render(): HTMLElement {
    this.el = h('section', 'appearance');
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.paint();
    return this.el;
  }

  isDirty(): boolean {
    const saved = this.store.get();
    return FIELDS.some((k) => this.draft[k] !== saved[k]);
  }

  async requestClose(): Promise<void> {
    if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
    this.deps.exit();
  }

  private level(): number {
    return levelProgress(this.draft.xp).level;
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    this.el.innerHTML = `
      <header class="ap-head">
        ${iconBtn('back', t('common.back'), 'close')}
        <h2 class="sf-title">${esc(t('appearance.title'))}</h2>
        <span class="dirty-flag" data-role="dirty"></span>
      </header>
      <div class="ap-body">
        <nav class="ap-nav" role="tablist" aria-label="${esc(t('appearance.categories'))}">
          ${CATEGORIES.map((c) => `<button role="tab" class="ap-tab ${c === this.cat ? 'active' : ''}" aria-selected="${c === this.cat}" data-cat="${c}">${icon(({ pieces: 'pawn', board: 'history', hall: 'crown', adornments: 'shield' } as const)[c])}<span>${esc(t(`appearance.${c}`))}</span></button>`).join('')}
        </nav>
        <div class="ap-main" role="tabpanel">
          <div class="ap-stage ${this.cat === 'adornments' ? 'is-card' : ''}" data-role="stage"></div>
          <div class="ap-options" data-role="options"></div>
        </div>
      </div>
      <footer class="ap-actions">
        <span class="ap-status" role="status" data-role="status"></span>
        ${btn(t('profile.cancel'), { act: 'cancel', icon: 'close', variant: 'ghost' })}
        ${btn(t('appearance.save'), { act: 'save', icon: 'check', variant: 'primary', size: 'lg', attrs: 'data-role="save"' })}
      </footer>`;
    this.paintStage();
    this.paintOptions();
    this.paintState();
  }

  /** Draft with an optional locked preview applied (for display only). */
  private shown(): Profile {
    const p = { ...this.draft };
    if (this.previewing?.kind === 'frame') p.frameId = this.previewing.id;
    if (this.previewing?.kind === 'title') p.titleId = this.previewing.id;
    return p;
  }

  private paintStage(): void {
    const stage = this.el.querySelector<HTMLElement>('[data-role="stage"]')!;
    stage.classList.toggle('is-card', this.cat === 'adornments');
    if (this.cat === 'adornments') {
      const lock = this.previewing ? (this.previewing.kind === 'frame' ? findById(FRAMES, this.previewing.id) : findById(TITLES, this.previewing.id)) : null;
      stage.innerHTML = profileCard(this.shown(), { showRank: true, badge: lock ? t('appearance.previewing', { n: lock.unlockLevel }) : '' });
      return;
    }
    stage.replaceChildren(this.preview.el);
    this.preview.update({ white: this.draft.civ, black: this.draft.civ, boardId: this.draft.boardId, backgroundId: this.draft.backgroundId });
  }

  private paintOptions(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="options"]')!;
    box.innerHTML = { pieces: () => this.piecesHTML(), board: () => this.boardHTML(), hall: () => this.hallHTML(), adornments: () => this.adornHTML() }[this.cat]();
  }

  private paintState(): void {
    const dirty = this.isDirty();
    this.el.querySelector<HTMLElement>('[data-role="dirty"]')!.textContent = dirty ? t('profile.unsaved') : '';
    const save = this.el.querySelector<HTMLButtonElement>('[data-role="save"]')!;
    save.disabled = !dirty || !!this.previewing;
    const status = this.el.querySelector<HTMLElement>('[data-role="status"]')!;
    status.textContent = this.previewing ? t('appearance.lockedNoSave') : dirty ? '' : t('profile.nothingToSave');
  }

  /** "Only one option" sections are shown as a compact current-state line, not a catalog. */
  private single(label: string, name: string, note: string): string {
    return `<div class="ap-single"><span class="state-tag in-use">${icon('check')}${esc(t('appearance.inUse'))}</span><div><b>${esc(name)}</b><span class="muted">${esc(label)}</span></div><p class="muted">${esc(note)}</p></div>`;
  }

  private piecesHTML(): string {
    const sets = pieceSetsFor(this.draft.civ);
    const civ = t(civilizations.get(this.draft.civ).nameKey);
    if (sets.length <= 1) return this.single(t('appearance.piecesOf', { civ }), sets[0]?.name ?? '', t('appearance.piecesNote'));
    return this.cards(sets.map((s) => ({ id: s.id, name: s.name, attr: 'data-piece-set', selected: s.id === this.draft.pieceSetId, inUse: s.id === this.store.get().pieceSetId })));
  }

  private boardHTML(): string {
    const civ = t(civilizations.get(this.draft.civ).nameKey);
    const card = (b: (typeof BOARDS)[number]) => ({ id: b.id, name: b.name, desc: b.description, img: b.thumb, media: b.thumb ? undefined : '<span class="ap-thumb board-swatch" aria-hidden="true"></span>', attr: 'data-board', selected: b.id === this.draft.boardId, inUse: b.id === this.store.get().boardId });
    const own = boardsFor(this.draft.civ).filter((b) => b.civ);
    const shared = BOARDS.filter((b) => !b.civ);
    return `
      <h3 class="ap-sub">${esc(t('appearance.boardsOf', { civ }))}</h3>${this.cards(own.map(card), 'small square')}
      <h3 class="ap-sub">${esc(t('appearance.boardsShared'))}</h3>${this.cards(shared.map(card), 'small square')}
      <p class="muted ap-note">${esc(t('appearance.boardsNote'))}</p>`;
  }

  /** The civilization's own halls first, then the shared ones; other civilizations' halls are not offered. */
  private hallHTML(): string {
    const civ = t(civilizations.get(this.draft.civ).nameKey);
    const card = (b: (typeof BACKGROUNDS)[number]) => ({ id: b.id, name: b.name, desc: b.description, img: b.preview, attr: 'data-bg', selected: b.id === this.draft.backgroundId, inUse: b.id === this.store.get().backgroundId });
    const own = backgroundsFor(this.draft.civ).filter((b) => b.civ);
    const shared = BACKGROUNDS.filter((b) => !b.civ);
    return `
      <h3 class="ap-sub">${esc(t('appearance.hallsOf', { civ }))}</h3>${this.cards(own.map(card), 'wide')}
      <h3 class="ap-sub">${esc(t('appearance.hallsShared'))}</h3>${this.cards(shared.map(card), 'wide')}
      <p class="muted ap-note">${esc(t('appearance.hallsNote'))}</p>`;
  }

  private cards(items: { id: string; name: string; desc?: string; img?: string; media?: string; attr: string; selected: boolean; inUse: boolean; locked?: string; previewing?: boolean }[], kind = ''): string {
    return `<div class="ap-grid ${kind}" role="radiogroup">${items
      .map(
        (i) => `<button class="ap-card ${i.selected ? 'selected' : ''} ${i.locked ? 'locked' : ''} ${i.previewing ? 'previewing' : ''}" role="radio" aria-checked="${i.selected}" ${i.attr}="${i.id}">
          ${i.img ? `<span class="ap-thumb"><img src="${i.img}" alt=""></span>` : ''}${i.media ?? ''}
          <span class="ap-card-name">${esc(i.name)}</span>
          ${i.desc ? `<span class="ap-card-desc">${esc(i.desc)}</span>` : ''}
          <span class="ap-tags">
            ${i.inUse ? `<span class="state-tag in-use">${esc(t('appearance.inUse'))}</span>` : ''}
            ${i.previewing ? `<span class="state-tag preview">${icon('eye')}${esc(t('appearance.previewingShort'))}</span>` : ''}
            ${i.locked ? `<span class="state-tag locked">${icon('lock')}${esc(i.locked)}</span>` : ''}
          </span>
          <span class="choice-check" aria-hidden="true">${icon('check')}</span>
        </button>`,
      )
      .join('')}</div>`;
  }

  private adornHTML(): string {
    const lvl = this.level();
    const saved = this.store.get();
    const frameItem = (f: (typeof FRAMES)[number]) => ({
      id: f.id,
      name: f.name,
      media: `<span class="ap-media">${identity({ ...this.draft, frameId: f.id }, 'md')}</span>`,
      attr: 'data-frame',
      selected: !this.previewing && f.id === this.draft.frameId,
      inUse: f.id === saved.frameId,
      locked: f.unlockLevel > lvl ? t('profile.locked', { n: f.unlockLevel }) : undefined,
      previewing: this.previewing?.kind === 'frame' && this.previewing.id === f.id,
    });
    const titleItem = (ti: (typeof TITLES)[number]) => ({
      id: ti.id,
      name: ti.name,
      media: `<span class="ap-media">${rankInsignia(ti.id, 52)}</span>`,
      attr: 'data-title-pick',
      selected: !this.previewing && ti.id === this.draft.titleId,
      inUse: ti.id === saved.titleId,
      locked: ti.unlockLevel > lvl ? t('profile.locked', { n: ti.unlockLevel }) : undefined,
      previewing: this.previewing?.kind === 'title' && this.previewing.id === ti.id,
    });
    const openFrames = FRAMES.filter((f) => f.unlockLevel <= lvl).map(frameItem);
    const openTitles = TITLES.filter((ti) => ti.unlockLevel <= lvl).map(titleItem);
    const lockedFrames = FRAMES.filter((f) => f.unlockLevel > lvl).map(frameItem);
    const lockedTitles = TITLES.filter((ti) => ti.unlockLevel > lvl).map(titleItem);
    return `
      <h3 class="ap-sub">${esc(t('profile.frame'))}</h3>${this.cards(openFrames, 'small')}
      <h3 class="ap-sub">${esc(t('profile.title.label'))} <span class="muted">${esc(t('appearance.titleNote'))}</span></h3>${this.cards(openTitles, 'small')}
      ${lockedFrames.length + lockedTitles.length ? `<details class="ap-rewards" ${this.previewing ? 'open' : ''}>
        <summary>${icon('lock')}${esc(t('appearance.rewards', { n: lockedFrames.length + lockedTitles.length }))}</summary>
        <p class="muted">${esc(t('appearance.rewardsNote'))}</p>
        ${lockedFrames.length ? `<h3 class="ap-sub">${esc(t('profile.frame'))}</h3>${this.cards(lockedFrames, 'small')}` : ''}
        ${lockedTitles.length ? `<h3 class="ap-sub">${esc(t('profile.title.label'))}</h3>${this.cards(lockedTitles, 'small')}` : ''}
      </details>` : ''}`;
  }

  // ───────────────────────── behaviour ─────────────────────────

  private set(patch: Partial<Profile>): void {
    this.previewing = null;
    this.draft = normalize({ ...this.draft, ...patch });
    this.paintStage();
    this.paintOptions();
    this.paintState();
  }

  private pickAdornment(kind: 'frame' | 'title', id: string): void {
    const item = kind === 'frame' ? findById(FRAMES, id) : findById(TITLES, id);
    if (!item) return;
    if (item.unlockLevel > this.level()) {
      // locked: preview only
      this.previewing = this.previewing?.id === id ? null : { kind, id };
      this.paintStage();
      this.paintOptions();
      this.paintState();
      return;
    }
    this.set(kind === 'frame' ? { frameId: id } : { titleId: id });
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cat],[data-piece-set],[data-board],[data-bg],[data-frame],[data-title-pick],[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const ds = el.dataset;
    if (ds.cat) {
      this.cat = ds.cat as Category;
      this.previewing = null;
      this.el.querySelectorAll<HTMLElement>('.ap-tab').forEach((b) => {
        b.classList.toggle('active', b.dataset.cat === this.cat);
        b.setAttribute('aria-selected', String(b.dataset.cat === this.cat));
      });
      this.paintStage();
      this.paintOptions();
      this.paintState();
      return;
    }
    if (ds.pieceSet) return this.set({ pieceSetId: ds.pieceSet });
    if (ds.board) return this.set({ boardId: ds.board });
    if (ds.bg) return this.set({ backgroundId: ds.bg });
    if (ds.frame) return this.pickAdornment('frame', ds.frame);
    if (ds.titlePick) return this.pickAdornment('title', ds.titlePick);
    switch (ds.act) {
      case 'close':
        return this.requestClose();
      case 'cancel':
        this.draft = this.store.draft();
        this.previewing = null;
        return this.deps.exit();
      case 'save':
        if (!this.isDirty() || this.previewing) return;
        this.draft = this.store.save(this.draft);
        this.deps.toast(t('appearance.saved'));
        this.paintOptions();
        this.paintState();
        return;
    }
  }
}
