/**
 * Profile View – the full-screen player profile (tabs) and the first-time
 * profile creation flow (steps). Both edit a *draft*; SAVE commits it,
 * CANCEL discards it, RESET wipes the profile. Purely cosmetic choices –
 * nothing here touches chess rules.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import type { PieceType } from '../core/ChessEngine';
import { assets } from '../assets/AssetManager';
import { t } from '../i18n/i18n';
import { profiles, normalize, cleanUsername, winRate, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { avatarsFor, pieceSetsFor, BOARDS, BACKGROUNDS, FRAMES, TITLES, findById } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { h, esc, btn, iconBtn, heading, identity, civStyle, icon, hangingBanner } from './kit';
import { rankInsignia } from './ranks';

export type ProfileTab = 'overview' | 'civilizations' | 'avatars' | 'customization' | 'statistics';
const TABS: ProfileTab[] = ['overview', 'civilizations', 'avatars', 'customization', 'statistics'];
const STEPS = ['profile', 'civ', 'avatar', 'custom'] as const;
const PIECES: PieceType[] = ['k', 'q', 'b', 'n', 'r', 'p'];

export interface ProfileViewDeps {
  confirm(message: string): Promise<boolean>;
  /** Leave the view (to the main menu). */
  exit(): void;
  /** Profile was wiped – restart the first-time flow. */
  afterReset(): void;
  toast(message: string): void;
  /** Go to the battle setup (from the empty match history). */
  play?(): void;
  store?: ProfileStore;
}

/** Fields a draft edits (stats/xp/history are owned by the store). */
const EDITABLE: (keyof Profile)[] = ['username', 'civ', 'avatarId', 'pieceSetId', 'boardId', 'backgroundId', 'frameId', 'titleId'];

export class ProfileView {
  private store: ProfileStore;
  private draft: Profile;
  private tab: ProfileTab;
  private step = 0;
  private el!: HTMLElement;
  private error = '';

  constructor(private deps: ProfileViewDeps, private mode: 'profile' | 'onboarding', initialTab: ProfileTab = 'overview') {
    this.store = deps.store ?? profiles;
    this.draft = this.store.draft();
    this.tab = initialTab;
  }

  render(): HTMLElement {
    this.el = h('section', `profile-screen ${this.mode === 'onboarding' ? 'is-onboarding' : ''}`);
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.paint();
    return this.el;
  }

  /** True if the draft differs from the saved profile. */
  isDirty(): boolean {
    const saved = this.store.get();
    return EDITABLE.some((k) => (k === 'username' ? cleanUsername(this.draft.username) : this.draft[k]) !== saved[k]);
  }

  /** Called on Escape / back navigation. */
  async requestClose(): Promise<void> {
    if (this.mode === 'onboarding') return;
    if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
    this.deps.exit();
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    const onboarding = this.mode === 'onboarding';
    this.el.innerHTML = `
      <header class="profile-head">
        ${onboarding ? '' : iconBtn('back', t('common.back'), 'close')}
        <h2 class="ornate-heading"><span>${esc(t(onboarding ? 'onboard.title' : 'profile.title'))}</span></h2>
        ${onboarding ? this.stepperHTML() : `<span class="dirty-flag" data-role="dirty"></span>`}
      </header>
      <div class="profile-body">
        <aside class="panel profile-identity" data-role="identity"></aside>
        <div class="profile-main">
          ${onboarding ? '' : `<nav class="profile-tabs" role="tablist">${TABS.map((tb) => `<button role="tab" class="ptab ${tb === this.tab ? 'active' : ''}" data-tab="${tb}" aria-selected="${tb === this.tab}">${esc(t(`profile.tab.${tb}`))}</button>`).join('')}</nav>`}
          <div class="panel profile-content" role="tabpanel" data-role="content"></div>
        </div>
      </div>
      <footer class="profile-actions" data-role="actions"></footer>`;
    this.paintIdentity();
    this.paintContent();
    this.paintActions();
  }

  private stepperHTML(): string {
    return `<ol class="stepper">${STEPS.map((s, i) => `<li class="${i === this.step ? 'current' : i < this.step ? 'done' : ''}"><span class="step-no">${i < this.step ? icon('check') : i + 1}</span><span>${esc(t(`onboard.step.${s}`))}</span></li>`).join('')}</ol>`;
  }

  private paintIdentity(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="identity"]')!;
    const d = this.draft;
    const civ = civilizations.get(d.civ);
    const lp = levelProgress(d.xp);
    const title = findById(TITLES, d.titleId) ?? TITLES[0];
    const civIndex = civilizations.all().findIndex((c) => c.id === d.civ);
    box.setAttribute('style', civStyle(d.civ));
    box.innerHTML = `
      <div class="identity-banner">${hangingBanner(d.civ, civIndex)}</div>
      <div class="identity-main">
        ${identity(d, 'xl')}
        <div class="identity-name uname" data-role="name">${esc(cleanUsername(d.username) || '—')}</div>
        <div class="identity-title">${rankInsignia(title.id, 34)}<span>${esc(title.name)}</span></div>
        <div class="identity-level"><span>${esc(t('menu.level', { n: lp.level }))}</span><span class="muted">${esc(t('menu.xp', { a: lp.into, b: lp.needed }))}</span></div>
        <div class="xpbar"><i style="width:${(lp.ratio * 100).toFixed(1)}%"></i></div>
        <div class="identity-civ"><span class="civ-dot"></span>${esc(t(civ.nameKey))}</div>
      </div>`;
  }

  private paintActions(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="actions"]')!;
    if (this.mode === 'onboarding') {
      const last = this.step === STEPS.length - 1;
      box.innerHTML = `
        ${this.step > 0 ? btn(t('onboard.back'), { act: 'step-back', icon: 'back', variant: 'ghost' }) : '<span></span>'}
        <span class="form-error" role="alert">${esc(this.error)}</span>
        ${btn(t(last ? 'onboard.finish' : 'onboard.next'), { act: last ? 'finish' : 'step-next', icon: last ? 'crown' : 'next', variant: 'primary', size: 'lg' })}`;
      return;
    }
    box.innerHTML = `
      <button class="link-danger" data-act="reset" title="${esc(t('profile.resetHint'))}">${icon('restart')}<span>${esc(t('profile.reset'))}</span></button>
      <span class="form-error" role="alert">${esc(this.error)}</span>
      ${btn(t('profile.cancel'), { act: 'cancel', icon: 'close', variant: 'ghost' })}
      ${btn(t('profile.save'), { act: 'save', icon: 'check', variant: 'primary', size: 'lg', attrs: 'data-role="save"' })}`;
    this.updateDirty();
  }

  private updateDirty(): void {
    const flag = this.el.querySelector<HTMLElement>('[data-role="dirty"]');
    const dirty = this.isDirty();
    if (flag) flag.textContent = dirty ? t('profile.unsaved') : '';
    const save = this.el.querySelector<HTMLButtonElement>('[data-role="save"]');
    if (save) {
      save.disabled = !dirty;
      save.title = dirty ? '' : t('profile.nothingToSave');
    }
  }

  private paintContent(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="content"]')!;
    const key = this.mode === 'onboarding' ? STEPS[this.step] : this.tab;
    box.dataset.view = key;
    box.innerHTML =
      {
        overview: () => this.overviewHTML(),
        civilizations: () => this.civsHTML(),
        avatars: () => this.avatarsHTML(),
        customization: () => this.customHTML(),
        statistics: () => this.statsHTML(),
        profile: () => `<p class="lede">${esc(t('onboard.welcome'))}</p>${this.usernameHTML(true)}`,
        civ: () => `<p class="lede">${esc(t('onboard.chooseCiv'))}</p>${this.civsHTML()}`,
        avatar: () => `<p class="lede">${esc(t('onboard.chooseAvatar'))}</p>${this.avatarsHTML()}`,
        custom: () => `<p class="lede">${esc(t('onboard.customize'))}</p>${this.customHTML()}`,
      }[key]?.() ?? '';
    box.classList.remove('swap');
    void box.offsetWidth; // restart the content transition
    box.classList.add('swap');
  }

  // ───────────────────────── tab contents ─────────────────────────

  private usernameHTML(autofocus = false): string {
    return `<label class="field">
        <span class="field-label">${esc(t('profile.username'))}</span>
        <input id="profile-username" class="text-input" type="text" maxlength="18" autocomplete="nickname" spellcheck="false" value="${esc(this.draft.username)}" ${autofocus ? 'autofocus' : ''}>
        <span class="field-hint">${esc(t('profile.usernameHint'))}</span>
      </label>`;
  }

  /** XP bar with explicit filled/empty parts and numbers (not colour alone). */
  private xpBar(xp: number, size: '' | 'lg' = ''): string {
    const lp = levelProgress(xp);
    const pct = (lp.ratio * 100).toFixed(1);
    return `<div class="xp ${size}">
        <div class="xpbar ${size}" role="progressbar" aria-label="${esc(t('stats.xp'))}" aria-valuemin="0" aria-valuemax="${lp.needed}" aria-valuenow="${lp.into}">
          <i style="width:${pct}%"></i>
        </div>
        <div class="xp-legend"><span><b>${lp.into}</b> / ${lp.needed} XP</span><span>${esc(t('profile.toNext', { n: lp.needed - lp.into, l: lp.level + 1 }))}</span></div>
      </div>`;
  }

  private overviewHTML(): string {
    const p = this.store.get();
    const s = p.stats;
    const lp = levelProgress(p.xp);
    const civ = civilizations.get(this.draft.civ);
    const tiles: [string, string][] = [
      ['stats.matches', String(s.matches)],
      ['stats.winRate', `${winRate(s)}%`],
      ['stats.victories', String(s.victories)],
      ['stats.checkmates', String(s.checkmates)],
    ];
    return `
      <div class="ov-grid">
        <section class="card ov-name">${this.usernameHTML()}</section>
        <section class="card ov-progress">
          <div class="card-title">${esc(t('profile.progress'))}</div>
          <div class="progress-head">${rankInsignia(this.draft.titleId, 56)}<div><div class="big-level">${esc(t('menu.level', { n: lp.level }))}</div><div class="rank-name">${esc((findById(TITLES, this.draft.titleId) ?? TITLES[0]).name)} · ${p.xp} XP</div></div></div>
          ${this.xpBar(p.xp, 'lg')}
        </section>
        <section class="ov-stats">${tiles.map(([k, v]) => `<div class="stat-tile"><b>${esc(v)}</b><span>${esc(t(k))}</span></div>`).join('')}</section>
        <section class="card active-civ" style="${civStyle(civ.id)}">
          <div class="card-title">${esc(t('menu.activeCiv'))}</div>
          <div class="active-civ-row">
            <img class="emblem" src="${assets.civImage(civ.id, 'emblem') ?? ''}" alt="">
            <div class="active-civ-text"><div class="civ-title">${esc(t(civ.nameKey))}</div><div class="muted">${esc(t(`${civ.nameKey}.symbol`))}</div></div>
          </div>
          ${btn(t('menu.change'), { act: 'goto-civs', size: 'sm' })}
        </section>
        <section class="card ov-recent">
          <div class="card-title">${esc(t('profile.recent'))}</div>
          ${this.recentHTML(5)}
        </section>
      </div>`;
  }

  /** Compact recent-match list (fits half a column; no horizontal scrolling). */
  private recentHTML(limit: number): string {
    const rows = this.store.get().history.slice(0, limit);
    if (!rows.length) return this.emptyHistoryHTML();
    const fmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' });
    return `<ol class="recent-list">${rows
      .map(
        (r) => `<li class="res-${r.outcome}">
          <span class="res-badge">${esc(t(`result.${r.outcome}`))}</span>
          <span class="recent-main"><b>vs ${esc(t(civilizations.get(r.opponentCiv).nameKey))}</b><small>${esc(t(`difficulty.${r.difficulty}`))} · ${r.moves} ${esc(t('stats.moves').toLowerCase())} · ${esc(fmt.format(new Date(r.at)))}</small></span>
          <span class="recent-xp">+${r.xp} XP</span>
        </li>`,
      )
      .join('')}</ol>`;
  }

  private emptyHistoryHTML(): string {
    return `<div class="empty-state">
        <span class="empty-icon">${icon('pawn')}</span>
        <p>${esc(t('profile.noMatches'))}</p>
        ${this.deps.play ? btn(t('profile.firstBattle'), { act: 'goto-setup', icon: 'swords', size: 'sm' }) : ''}
      </div>`;
  }

  private civOpen: CivilizationId | null = null;

  /**
   * Compact civilization picker: emblems in a column on the left; clicking one
   * opens its army table to the right (banner on a plain field, facts, the six
   * soldiers) with a single "Select" action.
   */
  private civsHTML(): string {
    const open = this.civOpen ?? this.draft.civ;
    const list = civilizations
      .all()
      .map((c) => {
        const chosen = c.id === this.draft.civ;
        return `<button class="civ-tab ${c.id === open ? 'open' : ''} ${chosen ? 'chosen' : ''}" data-civ-open="${c.id}" aria-expanded="${c.id === open}" style="${civStyle(c.id)}">
          <img class="civ-tab-emblem" src="${assets.civImage(c.id, 'emblem') ?? ''}" alt="">
          <span class="civ-tab-name">${esc(t(c.nameKey))}</span>
          ${chosen ? `<span class="civ-tab-check" title="${esc(t('profile.selected'))}">${icon('check')}</span>` : ''}
        </button>`;
      })
      .join('');
    const c = civilizations.get(open);
    const chosen = open === this.draft.civ;
    const cloth = assets.civImage(c.id, 'cloth') ?? assets.civImage(c.id, 'banner');
    const army = PIECES.map(
      (p) => `<figure class="soldier"><span class="soldier-img"><img src="${assets.portrait(c.id, p)}" alt=""></span><figcaption>${esc(t(`piece.${p}`))}</figcaption></figure>`,
    ).join('');
    return `
      <p class="note">${icon('shield')}<span>${esc(t('profile.cosmeticNote'))}</span></p>
      <div class="civ-picker">
        <div class="civ-tabs" role="tablist" aria-orientation="vertical">${list}</div>
        <div class="civ-detail" style="${civStyle(c.id)}" data-civ="${c.id}">
          ${cloth ? `<img class="civ-detail-banner" src="${cloth}" alt="" draggable="false">` : ''}
          <div class="civ-detail-body">
            <h3 class="civ-detail-name">${esc(t(c.nameKey))}</h3>
            <p class="civ-detail-tag">${esc(t(`${c.nameKey}.tag`))}</p>
            <dl class="civ-facts">
              <div><dt>${esc(t('profile.symbol'))}</dt><dd>${esc(t(`${c.nameKey}.symbol`))}</dd></div>
              <div><dt>${esc(t('profile.architecture'))}</dt><dd>${esc(t(`${c.nameKey}.arch`))}</dd></div>
              <div><dt>${esc(t('profile.colors'))}</dt><dd>${esc(t(`${c.nameKey}.colors`))}</dd></div>
            </dl>
            <div class="field-label">${esc(t('profile.characters'))}</div>
            <div class="army-roster">${army}</div>
            ${chosen ? `<span class="civ-chosen">${icon('check')}${esc(t('profile.selected'))}</span>` : btn(t('profile.select'), { icon: 'check', variant: 'primary', attrs: `data-civ-pick="${c.id}"` })}
          </div>
        </div>
      </div>`;
  }

  private avatarsHTML(): string {
    const civ = civilizations.get(this.draft.civ);
    const list = avatarsFor(this.draft.civ);
    const installed = list.filter((a) => assets.avatar(a.id));
    const emblem = assets.civImage(this.draft.civ, 'emblem');
    const option = (id: string | null, img: string | null, name: string, desc = '') => {
      const sel = this.draft.avatarId === id;
      return `<button class="avatar-opt ${sel ? 'selected' : ''} ${id ? '' : 'is-emblem'}" data-avatar="${id ?? ''}" aria-pressed="${sel}">
          <span class="pframe pframe-lg ${(findById(FRAMES, this.draft.frameId) ?? FRAMES[0]).className}">${img ? `<img src="${img}" alt="">` : ''}</span>
          <span class="avatar-name">${esc(name)}</span>${desc ? `<span class="muted">${esc(desc)}</span>` : ''}
        </button>`;
    };
    return `
      ${heading(t('profile.avatarsFor', { civ: t(civ.nameKey) }))}
      <div class="avatar-grid" style="${civStyle(civ.id)}">
        ${option(null, emblem, t('profile.noAvatar'), t('profile.noAvatarDesc'))}
        ${installed.map((a) => option(a.id, assets.avatar(a.id), a.name)).join('')}
      </div>
      ${installed.length < list.length ? `<p class="note">${icon('sparkle')}<span>${esc(t('profile.avatarsMissing', { civ: t(civ.nameKey), n: list.length, path: `public/assets/avatars/${civ.id}/` }))}</span></p>` : ''}`;
  }

  private customHTML(): string {
    const d = this.draft;
    const level = levelProgress(d.xp).level;
    const sets = pieceSetsFor(d.civ)
      .map(
        (ps) => `<button class="opt-card ${ps.id === d.pieceSetId ? 'selected' : ''}" data-piece-set="${ps.id}" aria-pressed="${ps.id === d.pieceSetId}">
          <span class="piece-preview">${PIECES.map((p) => `<span class="pp side-white"><img src="${assets.portrait(d.civ, p)}" alt=""><i>${p.toUpperCase()}</i></span>`).join('')}</span>
          <span class="opt-name">${esc(ps.name)}</span>
        </button>`,
      )
      .join('');
    const boards = BOARDS.map(
      (b) => `<button class="opt-card ${b.id === d.boardId ? 'selected' : ''}" data-board="${b.id}" aria-pressed="${b.id === d.boardId}">
          <span class="board-preview ${b.className}">${Array.from({ length: 16 }, (_, i) => `<i class="${(Math.floor(i / 4) + i) % 2 ? 'dk' : 'lt'}"></i>`).join('')}</span>
          <span class="opt-name">${esc(b.name)}</span><span class="muted">${esc(b.description)}</span>
        </button>`,
    ).join('');
    const bgs = BACKGROUNDS.map(
      (b) => `<button class="opt-card ${b.id === d.backgroundId ? 'selected' : ''}" data-bg="${b.id}" aria-pressed="${b.id === d.backgroundId}">
          <span class="bg-preview"><img src="${b.preview}" alt=""></span>
          <span class="opt-name">${esc(b.name)}</span><span class="muted">${esc(b.description)}</span>
        </button>`,
    ).join('');
    const frames = FRAMES.map((f) => {
      const locked = f.unlockLevel > level;
      return `<button class="opt-card frame-opt ${f.id === d.frameId ? 'selected' : ''} ${locked ? 'locked' : ''}" data-frame="${f.id}" ${locked ? 'disabled' : ''} aria-pressed="${f.id === d.frameId}">
          ${identity({ ...d, frameId: f.id }, 'md')}
          <span class="opt-name">${esc(f.name)}</span>
          ${locked ? `<span class="muted">${esc(t('profile.locked', { n: f.unlockLevel }))}</span>` : ''}
        </button>`;
    }).join('');
    const titles = TITLES.map((ti) => {
      const locked = ti.unlockLevel > level;
      return `<button class="opt-card rank-opt ${ti.id === d.titleId ? 'selected' : ''} ${locked ? 'locked' : ''}" data-title-pick="${ti.id}" ${locked ? 'disabled' : ''} aria-pressed="${ti.id === d.titleId}">
          ${rankInsignia(ti.id, 64)}
          <span class="opt-name">${esc(ti.name)}</span>
          <span class="muted">${esc(locked ? t('profile.locked', { n: ti.unlockLevel }) : t('menu.level', { n: ti.unlockLevel }) + '+')}</span>
        </button>`;
    }).join('');
    return `
      <section class="cz">${heading(t('profile.pieces'))}<div class="opt-grid">${sets}</div></section>
      <section class="cz">${heading(t('profile.board'))}<div class="opt-grid">${boards}</div></section>
      <section class="cz">${heading(t('profile.background'))}<div class="opt-grid">${bgs}</div></section>
      <section class="cz">${heading(t('profile.frame'))}<div class="opt-grid frames">${frames}</div></section>
      <section class="cz">${heading(t('profile.title.label'))}<div class="opt-grid ranks">${titles}</div></section>`;
  }

  private statsHTML(): string {
    const p = this.store.get();
    const s = p.stats;
    const lp = levelProgress(p.xp);
    const tiles: [string, string][] = [
      ['stats.matches', String(s.matches)],
      ['stats.victories', String(s.victories)],
      ['stats.defeats', String(s.defeats)],
      ['stats.draws', String(s.draws)],
      ['stats.winRate', `${winRate(s)}%`],
      ['stats.checkmates', String(s.checkmates)],
      ['stats.level', String(lp.level)],
      ['stats.xp', String(p.xp)],
    ];
    return `
      <div class="stat-grid">${tiles.map(([k, v]) => `<div class="stat-tile" data-stat="${k}"><b>${esc(v)}</b><span>${esc(t(k))}</span></div>`).join('')}</div>
      ${this.xpBar(p.xp, 'lg')}
      ${heading(t('stats.history'))}
      ${this.historyHTML(50)}`;
  }

  private historyHTML(limit: number): string {
    const rows = this.store.get().history.slice(0, limit);
    if (!rows.length) return this.emptyHistoryHTML();
    const fmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    const L = (k: string) => `data-l="${esc(t(k))}"`;
    return `<div class="table-wrap"><table class="history-table">
      <thead><tr><th class="c-date">${esc(t('stats.date'))}</th><th>${esc(t('stats.result'))}</th><th>${esc(t('stats.opponent'))}</th><th>${esc(t('stats.difficulty'))}</th><th class="c-side">${esc(t('stats.side'))}</th><th>${esc(t('stats.moves'))}</th><th class="c-reason">${esc(t('stats.reason'))}</th><th>${esc(t('stats.xpEarned'))}</th></tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr class="res-${r.outcome}">
            <td ${L('stats.date')} class="c-date">${esc(fmt.format(new Date(r.at)))}</td>
            <td ${L('stats.result')}><b>${esc(t(`result.${r.outcome}`))}</b></td>
            <td ${L('stats.opponent')}>${esc(t(civilizations.get(r.opponentCiv).nameKey))}</td>
            <td ${L('stats.difficulty')}>${esc(t(`difficulty.${r.difficulty}`))}</td>
            <td ${L('stats.side')} class="c-side">${esc(t(r.color === 'w' ? 'setup.white' : 'setup.black'))}</td>
            <td ${L('stats.moves')}>${r.moves}</td>
            <td ${L('stats.reason')} class="c-reason">${esc(t(`reason.${r.reason}`, { who: '' }).replace(/\s*\([^)]*\)\s*$/, ''))}</td>
            <td ${L('stats.xpEarned')}>+${r.xp}</td>
          </tr>`,
        )
        .join('')}</tbody></table></div>`;
  }

  // ───────────────────────── interaction ─────────────────────────

  private setDraft(patch: Partial<Profile>): void {
    this.draft = normalize({ ...this.draft, ...patch });
    this.error = '';
    this.paintIdentity();
    this.paintContent();
    this.paintActions();
  }

  private onInput(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.id !== 'profile-username') return;
    this.draft.username = input.value;
    const name = this.el.querySelector('[data-role="name"]');
    if (name) name.textContent = cleanUsername(input.value) || '—';
    this.updateDirty();
  }

  private validUsername(): boolean {
    const ok = cleanUsername(this.draft.username).length >= 2;
    if (!ok) {
      this.error = t('profile.usernameError');
      if (this.mode === 'profile') this.tab = 'overview';
      else this.step = 0;
      this.paint();
      this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
    }
    return ok;
  }

  private async onClick(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>('[data-tab],[data-civ-open],[data-civ-pick],[data-avatar],[data-piece-set],[data-board],[data-bg],[data-frame],[data-title-pick],[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const ds = el.dataset;
    if (ds.tab) {
      this.tab = ds.tab as ProfileTab;
      this.el.querySelectorAll<HTMLElement>('.ptab').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === this.tab);
        b.setAttribute('aria-selected', String(b.dataset.tab === this.tab));
      });
      this.paintContent();
      return;
    }
    if (ds.civOpen) {
      this.civOpen = ds.civOpen as CivilizationId;
      this.paintContent();
      return;
    }
    if (ds.civPick) {
      this.civOpen = ds.civPick as CivilizationId;
      return this.setDraft({ civ: ds.civPick as CivilizationId });
    }
    if (ds.avatar !== undefined) return this.setDraft({ avatarId: ds.avatar || null });
    if (ds.pieceSet) return this.setDraft({ pieceSetId: ds.pieceSet });
    if (ds.board) return this.setDraft({ boardId: ds.board });
    if (ds.bg) return this.setDraft({ backgroundId: ds.bg });
    if (ds.frame) return this.setDraft({ frameId: ds.frame });
    if (ds.titlePick) return this.setDraft({ titleId: ds.titlePick });

    switch (ds.act) {
      case 'close':
      case 'cancel':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.draft = this.store.draft();
        this.deps.exit();
        return;
      case 'save':
        if (!this.validUsername()) return;
        this.draft = this.store.save(this.draft);
        this.deps.toast(t('profile.saved'));
        this.paint();
        return;
      case 'reset':
        if (!(await this.deps.confirm(t('profile.confirmReset')))) return;
        this.store.reset();
        this.deps.afterReset();
        return;
      case 'goto-setup':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.deps.play?.();
        return;
      case 'goto-civs':
        this.tab = 'civilizations';
        this.paint();
        return;
      case 'step-next':
        if (this.step === 0 && !this.validUsername()) return;
        this.step = Math.min(STEPS.length - 1, this.step + 1);
        this.error = '';
        this.paint();
        return;
      case 'step-back':
        this.step = Math.max(0, this.step - 1);
        this.error = '';
        this.paint();
        return;
      case 'finish':
        if (!this.validUsername()) return;
        this.store.save({ ...this.draft, onboarded: true });
        this.deps.exit();
        return;
    }
  }
}
