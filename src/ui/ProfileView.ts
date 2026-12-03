/**
 * Profile View – the full-screen player profile (Overview, Civilizations,
 * Avatars, Statistics). Edits a *draft*; SAVE commits it, CANCEL discards it,
 * RESET wipes the profile. Appearance (pieces, board, hall, adornments) lives
 * in the separate AppearanceEditor. First-time setup lives in SetupView.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { t } from '../i18n/i18n';
import { profiles, normalize, cleanUsername, winRate, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { TITLES, findById, AVATARS, BACKGROUNDS, BOARDS, backgroundForCiv, boardForCiv } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { h, esc, btn, iconBtn, heading, identity, civStyle, icon, hangingBanner } from './kit';
import { rankInsignia } from './ranks';
import { civCardsHTML, avatarGridHTML, avatarForCiv } from './civPicker';
import { CivShowcase, type ShowcaseState } from './civShowcase';

export type ProfileTab = 'overview' | 'civilizations' | 'avatars' | 'statistics';
const TABS: ProfileTab[] = ['overview', 'civilizations', 'avatars', 'statistics'];

export interface ProfileViewDeps {
  confirm(message: string): Promise<boolean>;
  /** Leave the view (to the main menu). */
  exit(): void;
  /** Profile was wiped – restart the first-time flow. */
  afterReset(): void;
  toast(message: string): void;
  /** Go to the battle setup (from the empty match history). */
  play?(): void;
  /** Open the appearance editor. */
  customize?(): void;
  store?: ProfileStore;
}

/** Fields a draft edits (stats/xp/history are owned by the store). */
const EDITABLE: (keyof Profile)[] = ['username', 'civ', 'avatarId', 'pieceSetId', 'boardId', 'backgroundId', 'frameId', 'titleId'];

export class ProfileView {
  private store: ProfileStore;
  private draft: Profile;
  private tab: ProfileTab;
  /** Which set (ivory / obsidian) and piece the showcase features; kept while switching civilizations. */
  private showcase: ShowcaseState = { color: 'w', role: 'k' };
  private notice = '';
  private el!: HTMLElement;
  private error = '';

  constructor(private deps: ProfileViewDeps, initialTab: ProfileTab = 'overview') {
    this.store = deps.store ?? profiles;
    this.draft = this.store.draft();
    this.tab = (TABS as string[]).includes(initialTab) ? initialTab : 'overview';
  }

  render(): HTMLElement {
    this.el = h('section', 'profile-screen');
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
    if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
    this.deps.exit();
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    this.el.innerHTML = `
      <header class="profile-head">
        ${iconBtn('back', t('common.back'), 'close')}
        <h2 class="ornate-heading"><span>${esc(t('profile.title'))}</span></h2>
        <span class="profile-head-end"><span class="dirty-flag" data-role="dirty"></span>${btn(t('setup.customize'), { act: 'appearance', icon: 'sparkle', size: 'sm' })}</span>
      </header>
      <div class="profile-body">
        <aside class="panel profile-identity" data-role="identity"></aside>
        <div class="profile-main">
          ${`<nav class="profile-tabs" role="tablist">${TABS.map((tb) => `<button role="tab" class="ptab ${tb === this.tab ? 'active' : ''}" data-tab="${tb}" aria-selected="${tb === this.tab}">${esc(t(`profile.tab.${tb}`))}</button>`).join('')}</nav>`}
          <div class="panel profile-content" role="tabpanel" data-role="content"></div>
        </div>
      </div>
      <footer class="profile-actions" data-role="actions"></footer>`;
    this.paintIdentity();
    this.paintContent();
    this.paintActions();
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
    const key = this.tab;
    box.dataset.view = key;
    box.innerHTML =
      {
        overview: () => this.overviewHTML(),
        civilizations: () => this.civsHTML(),
        avatars: () => this.avatarsHTML(),
        statistics: () => this.statsHTML(),
      }[key]?.() ?? '';
    if (key === 'civilizations') {
      const show = new CivShowcase(this.draft.civ, this.showcase, (st) => (this.showcase = st));
      box.querySelector('[data-role="showcase"]')!.replaceWith(show.el);
    }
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

  /** Civilization cards, then the chosen civilization's pieces shown as a collector's set. */
  private civsHTML(): string {
    return `
      <p class="note">${icon('shield')}<span>${esc(t('setup.civHelp'))}</span></p>
      ${civCardsHTML(this.draft.civ)}
      <div data-role="showcase"></div>`;
  }

  private avatarsHTML(): string {
    const civ = civilizations.get(this.draft.civ);
    return `
      ${heading(t('profile.avatarsFor', { civ: t(civ.nameKey) }))}
      ${this.notice ? `<p class="sf-notice" role="status">${icon('sparkle')}<span>${esc(this.notice)}</span></p>` : ''}
      ${avatarGridHTML(civ.id, this.draft.avatarId)}`;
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
      this.tab = 'overview';
      this.paint();
      this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
    }
    return ok;
  }

  private async onClick(e: Event): Promise<void> {
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>('[data-tab],[data-civ-pick],[data-avatar],[data-act]');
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
    if (ds.civPick) {
      const civ = ds.civPick as CivilizationId;
      if (civ === this.draft.civ) return;
      const civName = t(civilizations.get(civ).nameKey);
      const { avatarId, changed } = avatarForCiv(civ, this.draft.avatarId);
      const hall = backgroundForCiv(civ, this.draft.backgroundId);
      const board = boardForCiv(civ, this.draft.boardId);
      this.notice = changed ? t('setup.avatarSwitched', { avatar: findById(AVATARS, avatarId)?.name ?? t('setup.emblemAvatar'), civ: civName }) : '';
      this.setDraft({ civ, avatarId, backgroundId: hall.backgroundId, boardId: board.boardId });
      const hallMsg = hall.changed ? t('profile.hallSwitched', { hall: findById(BACKGROUNDS, hall.backgroundId)?.name ?? '', civ: civName }) : '';
      const boardMsg = board.changed ? t('profile.boardSwitched', { board: findById(BOARDS, board.boardId)?.name ?? '' }) : '';
      const msg = [this.notice, hallMsg, boardMsg].filter(Boolean).join(' ');
      if (msg) this.deps.toast(msg);
      this.el.querySelector<HTMLElement>(`[data-civ-pick="${civ}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (ds.avatar !== undefined) {
      this.notice = '';
      return this.setDraft({ avatarId: ds.avatar || null });
    }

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
      case 'appearance':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.deps.customize?.();
        return;
      case 'goto-civs':
        this.tab = 'civilizations';
        this.paint();
        return;
    }
  }
}
