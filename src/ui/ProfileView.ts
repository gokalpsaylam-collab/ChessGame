/**
 * Player Profile – one framed window with two modes:
 *   PROFILE     name, title and frame, statistics, the army showcase and the match history
 *   APPEARANCE  civilization, avatar, board and hall, with a live preview of the hall and board
 * A left column always shows who the player is (banner, avatar, name, rank, civilization).
 *
 * Everything edits a draft: SAVE CHANGES commits it, CANCEL discards it (asking first
 * when something changed). A civilization's own boards and halls are only offered while
 * that civilization is chosen; switching civilization moves the avatar, board and hall
 * to the new civilization's when needed (and says so).
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { getLanguage, t } from '../i18n/i18n';
import { profiles, normalize, cleanUsername, winRate, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { rankInsignia } from './ranks';
import { TITLES, FRAMES, AVATARS, BACKGROUNDS, BOARDS, PIECE_SETS, findById, avatarsFor, backgroundsFor, boardsFor, backgroundForCiv, boardForCiv } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { h, esc, icon, hangingBanner, bannerImg, identity, civStyle } from './kit';
import { appBar, toggle, plate, footBar, sectionHead } from './window';
import { avatarForCiv } from './civPicker';
import { CivShowcase, type ShowcaseState } from './civShowcase';
import { MatchPreview } from './preview';

export type ProfileTab = 'profile' | 'appearance' | 'army';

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
  private mode: ProfileTab;
  private showcase: ShowcaseState = { color: 'w', role: 'k' };
  private el!: HTMLElement;
  private error = '';
  private preview = new MatchPreview('lg');
  /** The avatar picker under the portrait (opened by clicking the portrait or its edit button). */
  private avatarOpen = false;

  constructor(private deps: ProfileViewDeps, initial: ProfileTab = 'profile') {
    this.store = deps.store ?? profiles;
    this.draft = this.store.draft();
    this.mode = initial;
  }

  render(): HTMLElement {
    this.el = h('section', 'w-screen profile-screen');
    this.el.style.cssText = civStyle(this.draft.civ);
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('pointerdown', (e) => {
      if (this.avatarOpen && !(e.target as HTMLElement).closest('.pf-avatar')) this.closeAvatar();
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.avatarOpen) {
        e.stopPropagation();
        this.closeAvatar();
        this.el.querySelector<HTMLElement>('.pf-avatar-btn')?.focus();
      }
    });
    this.paint();
    return this.el;
  }

  isDirty(): boolean {
    const saved = this.store.get();
    const choices = (p: Readonly<Profile>) => JSON.stringify(Object.entries(p.ranks).map(([c, r]) => [c, r.titleId, r.frameId]));
    return EDITABLE.some((k) => (k === 'username' ? cleanUsername(this.draft.username) : this.draft[k]) !== saved[k]) || choices(this.draft) !== choices(saved);
  }

  /** Escape / main-menu link. */
  async requestClose(): Promise<void> {
    if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
    this.deps.exit();
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    this.el.innerHTML = `
      ${appBar(t('pw.kicker'), t('profile.title'))}
      <div class="w-window pf-window">
        <header class="w-head pf-head">
          <div class="pf-head-civ" data-role="head-civ"></div>
          ${toggle('mode', [{ value: 'profile', label: t('pw.profile') }, { value: 'appearance', label: t('pw.appearance') }, { value: 'army', label: t('pw.army') }], this.mode, t('profile.title'))}
        </header>
        <div class="pf-body">
          <aside class="pf-id" data-role="identity"></aside>
          <div class="pf-main" data-role="main" data-mode="${this.mode}"></div>
        </div>
        <div data-role="foot"></div>
      </div>
      <p class="w-tagline">${esc(t('pw.tagline'))}</p>`;
    this.paintHead();
    this.paintIdentity();
    this.paintMain();
    this.paintFoot();
  }

  /** Window head, left: the active civilization's banner, name and motto. */
  private paintHead(): void {
    const d = this.draft;
    const civ = civilizations.get(d.civ);
    const civIndex = civilizations.all().findIndex((c) => c.id === d.civ);
    this.el.querySelector<HTMLElement>('[data-role="head-civ"]')!.innerHTML = `
      <div class="pf-banner">${hangingBanner(d.civ, civIndex)}</div>
      <div class="pf-head-text">
        <span class="w-kicker">${esc(t('menu.activeCiv'))}</span>
        <h2 class="w-title">${esc(t(civ.nameKey))}</h2>
        <span class="pf-head-tag">${esc(t(`${civ.nameKey}.tag`))}</span>
      </div>`;
  }

  private paintIdentity(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="identity"]')!;
    const d = this.draft;
    const lp = levelProgress(d.xp);
    const title = findById(TITLES, d.titleId) ?? TITLES[0];
    const two = (n: number) => String(n).padStart(2, '0');
    box.innerHTML = `
      <div class="pf-avatar">
        <button class="pf-avatar-btn" data-act="edit-avatar" aria-expanded="${this.avatarOpen}" aria-label="${esc(t('pw.changeAvatar'))}" title="${esc(t('pw.changeAvatar'))}">${identity(d, 'xl')}</button>
        <button class="pf-edit pf-edit-avatar" data-act="edit-avatar" tabindex="-1" aria-hidden="true" title="${esc(t('pw.changeAvatar'))}">${icon('edit')}</button>
        ${this.avatarOpen ? this.avatarHTML() : ''}
      </div>
      <label class="pf-name-field"><span class="w-label">${esc(t('pw.player'))}</span>
        <span class="pf-name-row"><input id="profile-username" class="pf-name-input" type="text" maxlength="18" autocomplete="nickname" spellcheck="false" value="${esc(this.draft.username)}" aria-label="${esc(t('profile.username'))}" placeholder="${esc(t('profile.username'))}"><button type="button" class="pf-edit pf-edit-name" data-act="edit-name" aria-label="${esc(t('pw.editName'))}" title="${esc(t('pw.editName'))}">${icon('edit')}</button></span>
        <small>${esc(t('profile.usernameHint'))}</small></label>
      <div class="pf-rank">
        <div class="pf-rank-head">${rankInsignia(title.id, 46)}<div><span class="w-label">${esc(t('pw.currentRank'))}</span><b>${esc(title.name)}</b></div></div>
        <div class="pf-rank-level"><span><small>${esc(t('pw.level'))}</small><b>${two(lp.level)}</b></span><span class="pf-rank-xp"><b>${lp.into}</b> / ${lp.needed} XP</span></div>
        <div class="pf-xp" role="progressbar" aria-label="XP" aria-valuemin="0" aria-valuemax="${lp.needed}" aria-valuenow="${lp.into}"><i style="width:${(lp.ratio * 100).toFixed(1)}%"></i></div>
        <div class="pf-rank-foot"><span class="pf-next"><b>${lp.needed - lp.into}</b> ${esc(t('pw.toNextXp'))}</span><span>${esc(t('pw.level'))} ${two(lp.level + 1)}</span></div>
      </div>`;
  }

  private paintMain(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="main"]')!;
    box.dataset.mode = this.mode;
    if (this.mode === 'appearance') {
      box.innerHTML = this.appearanceHTML();
      box.querySelector('[data-role="preview-board"]')!.replaceChildren(this.preview.el);
      this.preview.update({ white: this.draft.civ, black: this.draft.civ, boardId: this.draft.boardId });
    } else if (this.mode === 'army') {
      const civ = civilizations.get(this.draft.civ);
      box.innerHTML = `${sectionHead(t(civ.nameKey), t('pw.army'), t(`${civ.nameKey}.tag`))}<div data-role="showcase"></div>`;
      const show = new CivShowcase(this.draft.civ, this.showcase, (st) => (this.showcase = st));
      box.querySelector('[data-role="showcase"]')!.replaceWith(show.el);
    } else {
      box.innerHTML = this.profileHTML();
    }
  }

  private paintFoot(): void {
    const dirty = this.isDirty();
    const [head, sub] = this.error
      ? [this.error, t('pw.fixName')]
      : dirty
        ? [t('profile.unsaved'), t('pw.unsavedNote')]
        : this.mode === 'appearance'
          ? [t('pw.upToDateAppearance'), t('pw.previewOnly')]
          : [t('pw.upToDateProfile'), t('pw.profileNote')];
    const status = `<b data-role="dirty" class="${this.error ? 'is-error' : dirty ? 'is-dirty' : ''}">${esc(head)}</b><span>${esc(sub)}</span>`;
    const actions = `
      ${this.mode === 'profile' ? `<button class="w-link-danger" data-act="reset" title="${esc(t('profile.resetHint'))}">${icon('restart')}<span>${esc(t('profile.reset'))}</span></button>` : ''}
      ${plate(t('profile.cancel'), { act: 'cancel' })}
      ${plate(t('pw.saveChanges'), { act: 'save', gold: true, icon: 'check', attrs: `data-role="save" ${dirty ? '' : 'disabled'}` })}`;
    this.el.querySelector<HTMLElement>('[data-role="foot"]')!.innerHTML = footBar(status, actions);
  }

  private refresh(): void {
    this.el.style.cssText = civStyle(this.draft.civ);
    this.paintHead();
    this.paintIdentity();
    this.paintMain();
    this.paintFoot();
  }

  private closeAvatar(): void {
    this.avatarOpen = false;
    this.paintIdentity();
  }

  // ───────────────────────── appearance ─────────────────────────

  private appearanceHTML(): string {
    const d = this.draft;
    const civ = civilizations.get(d.civ);
    const hall = findById(BACKGROUNDS, d.backgroundId) ?? BACKGROUNDS[0];
    const pieceSet = PIECE_SETS.find((s) => s.civ === d.civ);
    const hallUrl = new URL(hall.preview, document.baseURI).href;
    return `
      ${sectionHead(t('pw.studio'), t('pw.chooseLegacy'), t('pw.sameRules'))}
      <div class="w-well pf-civs" role="radiogroup" aria-label="${esc(t('setup.civTitle'))}">${civilizations
        .all()
        .map((c) => {
          const sel = c.id === d.civ;
          return `<button class="plate pf-civ ${sel ? 'gold' : ''}" role="radio" aria-checked="${sel}" data-civ-pick="${c.id}">
              ${bannerImg(c.id, 'pf-civ-flag')}
              <span class="pf-civ-text"><b>${esc(t(c.nameKey))}</b><small>${esc(t(`${c.nameKey}.tag`))}</small></span>
              <span class="pf-civ-mark" aria-hidden="true">${sel ? icon('check') : '◇'}</span>
            </button>`;
        })
        .join('')}</div>
      <div class="pf-studio">
        <section class="pf-pick pf-stage-col">
        <h4 class="pf-pick-title">${esc(t('pw.livePreview'))}</h4>
        <figure class="pf-stage" style="--hall:url('${hallUrl}')">
          <figcaption class="pf-stage-head"><b>${esc(hall.name)}</b></figcaption>
          <div class="pf-stage-board" data-role="preview-board"></div>
          <div class="pf-stage-foot"><span>${esc(pieceSet?.name ?? '')}</span><span>◇ ${esc(t(`${civ.nameKey}.tag`))}</span></div>
        </figure>
        </section>
        <div class="pf-pickers">
          ${this.boardsHTML()}
        </div>
        ${this.hallsHTML()}
      </div>`;
  }

  private avatarHTML(): string {
    const list = avatarsFor(this.draft.civ).filter((a) => assets.avatar(a.id));
    const emblem = assets.civImage(this.draft.civ, 'emblem');
    const two = (n: number) => String(n).padStart(2, '0');
    const opt = (id: string | null, img: string | null, name: string) => {
      const sel = this.draft.avatarId === id;
      return `<button class="pf-av ${sel ? 'selected' : ''}" role="radio" aria-checked="${sel}" data-avatar="${id ?? ''}" title="${esc(name)}" aria-label="${esc(name)}">
          ${img ? `<img src="${img}" alt="">` : ''}${sel ? `<span class="pf-av-check">${icon('check')}</span>` : ''}
        </button>`;
    };
    const index = list.findIndex((a) => a.id === this.draft.avatarId);
    return `<section class="pf-avpop" role="dialog" aria-label="${esc(t('pw.avatar'))}">
        <h4 class="pf-avpop-title">${esc(t('pw.avatar'))}<small>${index >= 0 ? two(index + 1) : '—'} — ${two(list.length)}</small></h4>
        <div class="pf-avs" role="radiogroup" aria-label="${esc(t('pw.avatar'))}">${list.map((a) => opt(a.id, assets.avatar(a.id), a.name)).join('')}${opt(null, emblem, t('setup.emblemAvatar'))}</div>
      </section>`;
  }

  private boardsHTML(): string {
    const all = boardsFor(this.draft.civ);
    const row = (b: (typeof BOARDS)[number]) => {
      const sel = b.id === this.draft.boardId;
      return `<button class="plate pf-board ${sel ? 'gold' : ''}" role="radio" aria-checked="${sel}" data-board="${b.id}" title="${esc(b.description)}">
          <span class="pf-swatch">${b.thumb ? `<img src="${b.thumb}" alt="">` : ''}</span><span>${esc(b.name)}</span>${sel ? icon('check') : ''}
        </button>`;
    };
    const own = all.filter((b) => b.civ);
    const shared = all.filter((b) => !b.civ);
    return `<section class="pf-pick">
        <h4 class="pf-pick-title">${esc(t('pw.board'))}</h4>
        <div class="w-well pf-boards" role="radiogroup" aria-label="${esc(t('pw.board'))}">${own.map(row).join('')}${shared.length ? `<span class="pf-group">${esc(t('pw.shared'))}</span>${shared.map(row).join('')}` : ''}</div>
      </section>`;
  }

  /** Halls under the preview: the civilization's own row, then the shared row. */
  private hallsHTML(): string {
    const all = backgroundsFor(this.draft.civ);
    const card = (b: (typeof BACKGROUNDS)[number]) => {
      const sel = b.id === this.draft.backgroundId;
      return `<button class="pf-hall ${sel ? 'selected' : ''}" role="radio" aria-checked="${sel}" data-bg="${b.id}" title="${esc(b.description)}">
          <img src="${b.preview}" alt="" loading="lazy"><span>${esc(b.name)}</span>${sel ? `<i class="pf-hall-check">${icon('check')}</i>` : ''}
        </button>`;
    };
    const row = (label: string, list: (typeof BACKGROUNDS)[number][], aria: string) =>
      list.length ? `<div class="pf-hall-row"><h4 class="pf-hall-label">${esc(label)}</h4><div class="pf-halls" role="radiogroup" aria-label="${esc(aria)}">${list.map(card).join('')}</div></div>` : '';
    const own = all.filter((b) => b.civ);
    const shared = all.filter((b) => !b.civ);
    return `<section class="pf-hall-rows" style="--hall-cols:${Math.max(own.length, shared.length, 1)}">
        ${row(t('pw.hall'), own, t('pw.hall'))}
        ${row(t('pw.shared'), shared, t('appearance.hallsShared'))}
      </section>`;
  }

  // ───────────────────────── profile ─────────────────────────

  private profileHTML(): string {
    const p = this.store.get();
    const s = p.stats;
    const lvl = levelProgress(this.draft.xp).level;
    const tiles: [string, string][] = [
      ['stats.matches', String(s.matches)],
      ['stats.victories', String(s.victories)],
      ['stats.defeats', String(s.defeats)],
      ['stats.draws', String(s.draws)],
      ['stats.winRate', `${winRate(s)}%`],
      ['stats.checkmates', String(s.checkmates)],
      ['stats.level', String(levelProgress(p.xp).level)],
      ['stats.xp', String(p.xp)],
    ];
    const option = (kind: 'title' | 'frame', item: { id: string; name: string; unlockLevel: number }, selected: boolean, art: string) => {
      const locked = item.unlockLevel > lvl;
      return `<button class="pf-opt pf-opt-${kind} ${selected ? 'selected' : ''} ${locked ? 'locked' : ''}" role="radio" aria-checked="${selected}" data-${kind}-pick="${item.id}" ${locked ? `disabled title="${esc(t('profile.locked', { n: item.unlockLevel }))}"` : ''}>
          <span class="pf-opt-art">${art}</span>
          <span class="pf-opt-name">${esc(item.name)}</span>
          <span class="pf-opt-state">${locked ? `${icon('lock')}<small>${esc(t('pw.lv', { n: item.unlockLevel }))}</small>` : selected ? icon('check') : ''}</span>
        </button>`;
    };
    return `
      ${sectionHead(t('pw.record'), t('pw.yourProfile'), t('pw.recordNote'))}
      <div class="pf-grid">
        <section class="pf-card">
          <span class="w-label">${esc(t('profile.frame'))}</span>
          <div class="pf-opts pf-frames" role="radiogroup" aria-label="${esc(t('profile.frame'))}">${FRAMES.map((f) => option('frame', f, f.id === this.draft.frameId, identity({ ...this.draft, frameId: f.id }, 'sm'))).join('')}</div>
        </section>
        <section class="pf-card">
          <span class="w-label">${esc(t('profile.title.label'))}</span>
          <div class="pf-opts pf-titles" role="radiogroup" aria-label="${esc(t('profile.title.label'))}">${TITLES.map((ti) => option('title', ti, ti.id === this.draft.titleId, rankInsignia(ti.id, 44))).join('')}</div>
        </section>
      </div>
      <div class="pf-stats">${tiles.map(([k, v]) => `<div class="w-well pf-stat" data-stat="${k}"><b>${esc(v)}</b><span>${esc(t(k))}</span></div>`).join('')}</div>
      <h4 class="pf-pick-title">${esc(t('stats.history'))}</h4>
      ${this.historyHTML(50)}`;
  }

  private historyHTML(limit: number): string {
    const rows = this.store.get().history.slice(0, limit);
    if (!rows.length)
      return `<div class="w-well pf-empty"><span>${icon('pawn')}</span><p>${esc(t('profile.noMatches'))}</p>${this.deps.play ? plate(t('profile.firstBattle'), { act: 'goto-setup', icon: 'swords', gold: true }) : ''}</div>`;
    const fmt = new Intl.DateTimeFormat(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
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
    this.refresh();
  }

  private onInput(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.id !== 'profile-username') return;
    this.draft.username = input.value;
    const name = this.el.querySelector('[data-role="name"]');
    if (name) name.textContent = cleanUsername(input.value) || '—';
    this.error = '';
    this.paintFoot();
  }

  private validUsername(): boolean {
    if (cleanUsername(this.draft.username).length >= 2) return true;
    this.error = t('profile.usernameError');
    if (this.mode !== 'profile') {
      this.mode = 'profile';
      this.paint();
    } else this.paintFoot();
    this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
    return false;
  }

  private pickCiv(civ: CivilizationId): void {
    if (civ === this.draft.civ) return;
    const civName = t(civilizations.get(civ).nameKey);
    const avatar = avatarForCiv(civ, this.draft.avatarId);
    const hall = backgroundForCiv(civ, this.draft.backgroundId);
    const board = boardForCiv(civ, this.draft.boardId);
    this.setDraft({ civ, avatarId: avatar.avatarId, backgroundId: hall.backgroundId, boardId: board.boardId });
    const msg = [
      avatar.changed ? t('setup.avatarSwitched', { avatar: findById(AVATARS, avatar.avatarId)?.name ?? t('setup.emblemAvatar'), civ: civName }) : '',
      hall.changed ? t('profile.hallSwitched', { hall: findById(BACKGROUNDS, hall.backgroundId)?.name ?? '', civ: civName }) : '',
      board.changed ? t('profile.boardSwitched', { board: findById(BOARDS, board.boardId)?.name ?? '' }) : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (msg) this.deps.toast(msg);
    this.el.querySelector<HTMLElement>(`[data-civ-pick="${civ}"]`)?.focus({ preventScroll: true });
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-mode],[data-civ-pick],[data-avatar],[data-board],[data-bg],[data-title-pick],[data-frame-pick],[data-act]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const ds = el.dataset;
    if (ds.mode) {
      if (ds.mode === this.mode) return;
      this.mode = ds.mode as ProfileTab;
      this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
        const on = b.dataset.mode === this.mode;
        b.classList.toggle('gold', on);
        b.setAttribute('aria-selected', String(on));
      });
      this.paintMain();
      this.paintFoot();
      return;
    }
    if (ds.civPick) return this.pickCiv(ds.civPick as CivilizationId);
    if (ds.avatar !== undefined) {
      this.avatarOpen = false;
      this.setDraft({ avatarId: ds.avatar || null });
      this.el.querySelector<HTMLElement>('.pf-avatar-btn')?.focus({ preventScroll: true });
      return;
    }
    if (ds.board) return this.setDraft({ boardId: ds.board });
    if (ds.bg) return this.setDraft({ backgroundId: ds.bg });
    if (ds.titlePick) return this.setDraft({ titleId: ds.titlePick });
    if (ds.framePick) return this.setDraft({ frameId: ds.framePick });

    switch (ds.act) {
      case 'edit-avatar':
        this.avatarOpen = !this.avatarOpen;
        this.paintIdentity();
        (this.el.querySelector<HTMLElement>('.pf-av.selected') ?? this.el.querySelector<HTMLElement>('.pf-av'))?.focus({ preventScroll: true });
        return;
      case 'edit-name': {
        const input = this.el.querySelector<HTMLInputElement>('#profile-username');
        input?.focus();
        input?.select();
        return;
      }
      case 'close':
      case 'cancel':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.draft = this.store.draft();
        this.deps.exit();
        return;
      case 'save':
        if (!this.isDirty() || !this.validUsername()) return;
        this.draft = this.store.save(this.draft);
        this.deps.toast(this.mode === 'appearance' ? t('appearance.saved') : t('profile.saved'));
        this.refresh();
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
    }
  }
}
