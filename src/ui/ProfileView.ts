/**
 * Player Profile – one framed window with four modes:
 *   PROFILE       name, title and frame, points (game points per mode, achievement points, MMR),
 *                 the next cosmetic unlock, statistics and the match history
 *   COLLECTION    civilization (identity: banner, avatar, battle cry) and the three independent
 *                 match looks – board, hall, piece set – each locked/open by MMR, with a preview
 *   ACHIEVEMENTS  every achievement with its progress, target, points and completion
 *   ARMY          the civilization's characters (opened from the collection)
 * A left column always shows who the player is (banner, avatar, name, rank, civilization).
 *
 * Everything edits a draft: SAVE CHANGES commits it, CANCEL discards it (asking first when
 * something changed). Previewing a look never changes the draft: only SELECT does, and only
 * for an open choice.
 */
import { cloud } from '../online/cloudSync';
import { civilizations } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { getLanguage, t } from '../i18n/i18n';
import { profiles, normalize, withTitle, cleanUsername, usernameError, winRate, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { rankInsignia } from './ranks';
import { AVATARS, TITLES, FRAMES, BACKGROUNDS, BOARDS, findById, tierOf, avatarsFor } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { CHOICES, CLASSIC, isChoiceOpen, pieceSetName, pieceStyle, visibleChoices, type Look } from '../profile/looks';
import { ACHIEVEMENTS, FAMILY_ORDER, type Family } from '../progress/achievements';
import { achievementState, nextUnlock } from '../progress/progress';
import { RANK_TIERS, RATING, tierFor, tierOpen, topTier, type CosmeticCategory } from '../core/balance';
import type { CivilizationId } from '../civ/CivilizationManager';
import { h, esc, icon, type IconName, hangingBanner, bannerImg, civStyle, ringPortrait } from './kit';
import { appBar, toggle, plate, footBar } from './window';
import { fairText, rosette, stars } from './social';
import { online } from '../online/OnlineClient';
import { pieceAsset, type PieceStyle } from '../board/pieceArt';
import { MatchPreview } from './preview';
import { STARTER_THEMES, findTheme, themeImage, themeState, type MenuTheme } from '../profile/menuThemes';
import { keepScroll, selectorOf } from './keepScroll';

export type ProfileTab = 'profile' | 'stats' | 'appearance' | 'achievements';

export interface ProfileViewDeps {
  confirm(message: string): Promise<boolean>;
  /** Leave the view (to the main menu). */
  exit(): void;
  /** Profile was wiped – restart the first-time flow. */
  afterReset(): void;
  toast(message: string): void;
  /** Go to the battle setup (from the empty match history). */
  play?(): void;
  /** The account window (sign-in, the online game archive, blocked players). */
  account?(): void;
  /** The shop (civilization change); absent where there is no game server. */
  shop?(): void;
  store?: ProfileStore;
}

/** Fields a draft edits (stats/xp/history are owned by the store). */
const EDITABLE: (keyof Profile)[] = ['username', 'civ', 'avatarId', 'pieceSetId', 'boardId', 'menuThemeId', 'frameId', 'titleId'];
const CATEGORIES: CosmeticCategory[] = ['board', 'hall', 'pieces'];
/** The lines of the collection: the three match looks, then the main-menu theme. */
type ColTab = CosmeticCategory | 'theme';
const FAMILY_ICON: Record<Family, IconName> = { tutorial: 'book', single: 'cpu', vs: 'swords', skill: 'star', points: 'rank', collection: 'shield' };
/** The white king of a piece set, as its swatch. */
const pieceAssetFor = (id: string) => pieceAsset(id as PieceStyle, 'k', 'w', true);

export class ProfileView {
  private store: ProfileStore;
  private draft: Profile;
  private mode: ProfileTab;
  private el!: HTMLElement;
  private error = '';
  /** The server is being asked for the name. */
  private saving = false;
  private preview = new MatchPreview('lg');
  /** The avatar picker under the portrait (opened by clicking the portrait or its edit button). */
  private avatarOpen = false;
  /** The look on the preview stage (the draft's, or one being previewed – never saved by itself). */
  private previewLook: Look | null = null;
  /** The collection line used last: the stage shows the match for the looks and the main menu for the theme. */
  private colCat: ColTab = 'board';
  /** The collection line whose choices are open; the others show only their name and what is chosen. */
  private openRow: ColTab | null = null;
  /** The part of the road of ranks whose cards are open. */
  private openRoad: 'frame' | 'title' | null = null;
  /** A frame not won yet, tried on the player's own picture (it changes nothing). */
  private tryFrame: string | null = null;
  /** The achievement family on show. */
  private achFamily: Family = FAMILY_ORDER[0];
  /** A locked menu theme shown on the stage (never saved by itself). */
  private previewTheme: string | null = null;

  constructor(private deps: ProfileViewDeps, initial: ProfileTab = 'profile', colCat?: ColTab) {
    this.store = deps.store ?? profiles;
    if (colCat) this.colCat = this.openRow = colCat;
    this.draft = this.store.draft();
    this.mode = initial;
  }

  render(): HTMLElement {
    this.el = h('section', 'w-screen profile-screen');
    this.el.dataset.view = this.mode;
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
    void this.checkOwnName();
    return this.el;
  }

  isDirty(): boolean {
    const saved = this.store.get();
    const choices = (p: Readonly<Profile>) => JSON.stringify(Object.entries(p.ranks).map(([c, r]) => [c, r.titleId, r.frameId, !!r.chosen]));
    return (
      EDITABLE.some((k) => (k === 'username' ? cleanUsername(this.draft.username) : this.draft[k]) !== saved[k]) ||
      choices(this.draft) !== choices(saved) ||
      JSON.stringify(this.draft.look) !== JSON.stringify(saved.look)
    );
  }

  /** Escape / main-menu link. */
  async requestClose(): Promise<void> {
    if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
    this.deps.exit();
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    keepScroll(this.el, () => {
      this.el.innerHTML = `
        ${appBar(t('pw.kicker'), t('profile.title'))}
        <div class="w-window pf-window">
          <header class="w-head pf-head">
            <div class="pf-head-civ" data-role="head-civ"></div>
            ${toggle('mode', [{ value: 'profile', label: t('pw.profile') }, { value: 'stats', label: t('pw.stats') }, { value: 'appearance', label: t('pw.appearance') }, { value: 'achievements', label: t('ach.tab') }], this.mode, t('profile.title'))}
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
    });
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

  /** The profile picture in the ring of its frame's metal. */
  private ringed(p: { civ: CivilizationId; avatarId: string | null; frameId: string }): string {
    const avatar = findById(AVATARS, p.avatarId);
    const own = avatar && avatar.civ === p.civ ? assets.avatar(avatar.id) : null;
    return ringPortrait(own ?? assets.civImage(p.civ, 'emblem') ?? '', p.civ, { metal: (findById(FRAMES, p.frameId) ?? FRAMES[0]).className, cls: own ? 'is-avatar' : 'is-emblem' });
  }

  /** What a step of the road of ranks asks for. */
  private needOf(tier: number): string {
    const { mmr, level } = RANK_TIERS[tier];
    return mmr ? t('road.mmr', { n: mmr }) : t('road.level', { n: level! });
  }

  private paintIdentity(): void {
    keepScroll(this.el, () => {
      const box = this.el.querySelector<HTMLElement>('[data-role="identity"]')!;
      const d = this.draft;
      const lp = levelProgress(d.xp);
      const title = findById(TITLES, d.titleId) ?? TITLES[0];
      const tried = this.mode === 'profile' ? findById(FRAMES, this.tryFrame) : null;
      const two = (n: number) => String(n).padStart(2, '0');
      const mark = rosette(online.card?.fair);
      const fixed = cloud.nameFixed;
      box.innerHTML = `
        <div class="pf-idcard" data-civ="${d.civ}">
        <div class="pf-avatar">
          <button class="pf-avatar-btn" data-act="edit-avatar" aria-expanded="${this.avatarOpen}" aria-label="${esc(t('pw.changeAvatar'))}" title="${esc(t('pw.changeAvatar'))}">${this.ringed(tried ? { ...d, frameId: tried.id } : d)}</button>
          <button class="pf-edit pf-edit-avatar" data-act="edit-avatar" tabindex="-1" aria-hidden="true" title="${esc(t('pw.changeAvatar'))}">${icon('edit')}</button>
          ${this.avatarOpen ? this.avatarHTML() : ''}
        </div>
        ${tried ? `<p class="pf-try" role="status"><b>${esc(tried.name)}</b><span>${icon('lock')}${esc(this.needOf(tierOf(FRAMES, tried.id)))}</span></p>` : ''}
        <label class="pf-name-field"><span class="w-label">${esc(t('pw.player'))}</span>
          <span class="pf-name-row">${mark ? `<span class="pf-name-mark" aria-hidden="true">${mark}<span>${esc(d.username)}</span></span>` : ''}<input id="profile-username" class="pf-name-input" type="text" ${fixed ? 'readonly' : ''} maxlength="18" autocomplete="nickname" spellcheck="false" value="${esc(this.draft.username)}" aria-label="${esc(t('profile.username'))}" placeholder="${esc(t('profile.username'))}">${fixed ? `<span class="pf-name-lock" aria-hidden="true">${icon('lock')}</span>` : `<button type="button" class="pf-edit pf-edit-name" data-act="edit-name" aria-label="${esc(t('pw.editName'))}" title="${esc(t('pw.editName'))}">${icon('edit')}</button>`}</span>
          <small>${esc(t(fixed ? 'profile.nameFixed' : online.account?.nameOpen ? 'profile.nameOpen' : 'profile.usernameHint'))}</small></label>
        </div>
        ${online.card ? `<p class="pf-fair" title="${esc(t('fair.title'))}">${stars(online.card.fair?.score)}<span>${esc(fairText(online.card.fair))}</span></p>` : ''}
        <div class="pf-rank">
          <div class="pf-rank-head">${rankInsignia(title.id, 42)}<div><span class="pf-rank-kicker">${esc(t('pw.currentRank'))}</span><b>${esc(title.name)}</b></div></div>
          <div class="pf-rank-level"><span><small>${esc(t('pw.level'))}</small><b>${two(lp.level)}</b></span><span class="pf-rank-xp" title="${esc(t('pts.game'))}"><b>${lp.into}</b> / ${lp.needed}</span></div>
          <div class="pf-xp" role="progressbar" aria-label="${esc(t('pts.game'))}" aria-valuemin="0" aria-valuemax="${lp.needed}" aria-valuenow="${lp.into}"><i style="width:${(lp.ratio * 100).toFixed(1)}%"></i></div>
          <p class="pf-next">${t('pw.toLevel', { n: '\u0001', l: two(lp.level + 1) }).split('\u0001').map(esc).join(`<b>${lp.needed - lp.into}</b>`)}</p>
        </div>`;
      requestAnimationFrame(() => this.fitName());
    });
  }

  private paintMain(): void {
    keepScroll(this.el, () => {
      const box = this.el.querySelector<HTMLElement>('[data-role="main"]')!;
      box.dataset.mode = this.mode;
      if (this.mode === 'appearance') {
        box.innerHTML = this.appearanceHTML();
        box.querySelector('[data-role="preview-board"]')?.replaceChildren(this.preview.el);
        const look = this.previewLook ?? this.draft.look;
        const set = pieceStyle(look);
        this.preview.update({ white: set, black: set, boardId: look.board, backgroundId: look.hall === CLASSIC ? undefined : look.hall });
        this.paintFoot(); // its line names a closed choice that is only looked at
      } else if (this.mode === 'achievements') {
        box.innerHTML = this.achievementsHTML();
      } else if (this.mode === 'stats') {
        box.innerHTML = this.statsHTML();
      } else {
        box.innerHTML = this.profileHTML();
      }
    }, this.held);
  }

  private paintFoot(): void {
    const dirty = this.isDirty();
    const [head, sub] = this.error
      ? [this.error, t('pw.fixName')]
      : dirty
        ? [t('profile.unsaved'), t('pw.unsavedNote')]
        : this.mode === 'appearance' && this.tryingNames().length
          ? [t('cx.previewing', { items: this.tryingNames().join(' · ') }), t('cx.previewingNote')]
        : this.mode === 'appearance'
          ? [t('pw.upToDateAppearance'), t('pw.previewOnly')]
          : [t('pw.upToDateProfile'), t('pw.profileNote')];
    const status = `<b data-role="dirty" class="${this.error ? 'is-error' : dirty ? 'is-dirty' : ''}">${esc(head)}</b><span>${esc(sub)}</span>`;
    // plates of one size in one groove under the gem; what is saved on the left, Reset on the right
    const actions = `<div class="pf-plates">
      ${this.mode === 'profile' && this.deps.account ? plate(t('account.open'), { act: 'account', icon: 'shield' }) : ''}
      ${plate(t(dirty ? 'profile.cancel' : 'common.back'), { act: 'cancel' })}
      ${plate(t('pw.saveChanges'), { act: 'save', gold: true, icon: 'check', attrs: `data-role="save" ${dirty ? '' : 'disabled'}` })}</div>
      ${this.mode === 'profile' ? `<button class="w-link-danger" data-act="reset" title="${esc(t('profile.resetHint'))}">${icon('restart')}<span>${esc(t('profile.reset'))}</span></button>` : ''}`;
    this.el.querySelector<HTMLElement>('[data-role="foot"]')!.innerHTML = footBar(status, actions);
  }

  /** The control used last: it stays under the finger when the screen is drawn again. */
  private held = '';

  private refresh(): void {
    keepScroll(this.el, () => {
      this.el.style.cssText = civStyle(this.draft.civ);
      this.paintHead();
      this.paintIdentity();
      this.paintMain();
      this.paintFoot();
    }, this.held);
  }

  private closeAvatar(): void {
    this.avatarOpen = false;
    this.paintIdentity();
  }

  // ───────────────────────── appearance ─────────────────────────

  private appearanceHTML(): string {
    const d = this.draft;
    const theme = this.colCat === 'theme';
    const stage = (c: ColTab, on: boolean) => `<button class="cx-view ${on ? 'is-on' : ''}" role="tab" aria-selected="${on}" data-col-cat="${c}">${esc(t(c === 'theme' ? 'cx.viewMenu' : 'cx.viewMatch'))}</button>`;
    return `
      <div class="cx">
        <section class="cx-stage">
          <div class="cx-views" role="tablist" aria-label="${esc(t('pw.livePreview'))}">${stage('board', !theme)}${stage('theme', theme)}</div>
          ${theme ? this.themeStageHTML() : this.matchStageHTML()}
          ${this.deps.shop ? `<div class="cx-civ">${bannerImg(d.civ, 'cx-civ-flag')}<span>${esc(t(civilizations.get(d.civ).nameKey))}<small>${esc(t('cx.civNote'))}</small></span>${plate(t('shop.open'), { act: 'shop', icon: 'shop' })}</div>` : ''}
        </section>
        <div class="cx-rows">${CATEGORIES.map((c) => this.categoryHTML(c)).join('')}${this.themesHTML()}</div>
      </div>`;
  }

  /** The stage: the board, the pieces and the hall together (the draft's, or a locked one being looked at). */
  private matchStageHTML(): string {
    const look = this.previewLook ?? this.draft.look;
    const previewing = !!this.previewLook && JSON.stringify(this.previewLook) !== JSON.stringify(this.draft.look);
    const hallImg = look.hall === CLASSIC ? null : findById(BACKGROUNDS, look.hall)?.preview;
    return `<figure class="pf-stage ${previewing ? 'is-preview' : ''}" ${hallImg ? `style="--hall:url('${new URL(hallImg, document.baseURI).href}')"` : ''} data-role="stage">
          <div class="pf-stage-board" data-role="preview-board"></div>
        </figure>
        ${previewing ? this.previewNote() : ''}`;
  }

  /** The closed choices being looked at on the stage, by name (empty: the stage shows the own choice). */
  private tryingNames(): string[] {
    if (this.colCat === 'theme') {
      const theme = this.previewTheme !== this.draft.menuThemeId ? findTheme(this.previewTheme ?? '') : null;
      return theme ? [t(theme.nameKey)] : [];
    }
    const look = this.previewLook;
    return look ? CATEGORIES.filter((c) => look[c] !== this.draft.look[c]).map((c) => this.choiceName(c, look[c])) : [];
  }

  private previewNote = () => `<p class="col-preview-note"><span>${esc(t('cx.trying'))}</span>${plate(t('col.backToSelection'), { act: 'end-preview', icon: 'back' })}</p>`;

  /** One line of the collection: a heading with what is chosen; a press opens its choices as tiles (one line at a time). */
  private rowHTML(cat: ColTab, chosen: string, thumb: string, cond: string, tiles: string[]): string {
    const open = this.openRow === cat;
    return `<section class="cx-row col-area ${open ? 'is-open' : ''}" data-area="${cat}">
        <h4 class="cx-row-head"><button type="button" data-col-row="${cat}" aria-expanded="${open}" aria-controls="cx-${cat}"><span class="cx-thumb">${thumb}</span><b>${esc(t(`col.${cat}`))}</b><span class="cx-chosen">${esc(chosen)}</span>${icon('next')}</button></h4>
        ${open ? `<div class="cx-open" id="cx-${cat}">${cond}<div class="cx-tiles" style="--n:${tiles.length}" role="group" aria-label="${esc(t(`col.${cat}`))}">${tiles.join('')}</div></div>` : ''}
      </section>`;
  }

  private tileHTML(o: { attrs: string; cls?: string; name: string; art: string; selected: boolean; open: boolean; shown: boolean; need: string }): string {
    const label = o.selected ? t('col.selectedItem', { name: o.name }) : o.open ? t('col.selectItem', { name: o.name }) : `${t('col.previewItem', { name: o.name })} – ${o.need}`;
    return `<button class="cx-tile col-card col-item ${o.cls ?? ''} ${o.selected ? 'selected' : ''} ${o.open ? '' : 'locked'} ${o.shown ? 'previewed' : ''}" ${o.attrs} aria-pressed="${o.selected || o.shown}" aria-label="${esc(label)}" title="${esc(o.open ? o.name : `${o.name} – ${o.need}`)}">
          <span class="cx-art">${o.art}${o.open ? '' : `<span class="cx-need">${icon('lock')}${esc(o.need)}</span>`}</span><span class="cx-name">${esc(o.name)}</span>
          ${o.selected ? `<span class="cx-mark">${icon('check')}</span>` : ''}
        </button>`;
  }

  private choiceName(cat: CosmeticCategory, id: string): string {
    if (id === CLASSIC) return t(`look.classic.${cat}`);
    if (cat === 'board') return findById(BOARDS, id)?.name ?? id;
    if (cat === 'hall') return findById(BACKGROUNDS, id)?.name ?? id;
    return pieceSetName(id as PieceStyle);
  }

  /** The free choices, then the player's civilization's own. An open tile selects; a locked one is only shown on the stage. */
  private categoryHTML(cat: CosmeticCategory): string {
    const progress = this.store.get().progress;
    const selected = this.draft.look[cat];
    const need = tierFor(cat);
    const art = (c: { id: string; thumb?: string }) => (cat === 'pieces' ? `<img class="is-piece" src="${pieceAssetFor(c.id)}" alt="">` : c.thumb ? `<img src="${c.thumb}" alt="">` : `<i class="col-thumb-${cat}-classic"></i>`);
    const choices = visibleChoices(cat, this.draft.civ);
    const tiles = choices.map((c) => {
      const open = isChoiceOpen(c, progress);
      return this.tileHTML({
        attrs: `data-act="${open ? 'select' : 'preview'}" data-cat="${cat}" data-choice="${c.id}"`,
        name: this.choiceName(cat, c.id),
        art: art(c),
        selected: c.id === selected,
        open,
        shown: this.previewLook?.[cat] === c.id && c.id !== selected,
        need: c.level ? t('road.level', { n: c.level }) : t('road.mmr', { n: need }),
      });
    });
    const open = (progress.rating?.peak ?? 0) >= need;
    const own = choices.find((c) => c.id === selected);
    return this.rowHTML(cat, this.choiceName(cat, selected), own ? art(own) : '', open ? '' : `<small class="cx-cond">${icon('lock')}${esc(t('cx.condition', { n: need }))}</small>`, tiles);
  }

  /** The stage with the chosen (or previewed) main-menu theme. */
  private themeStageHTML(): string {
    const theme = findTheme(this.previewTheme ?? this.draft.menuThemeId) ?? STARTER_THEMES[0];
    const previewing = !!this.previewTheme && this.previewTheme !== this.draft.menuThemeId;
    return `<figure class="pf-stage pf-theme-stage ${previewing ? 'is-preview' : ''}" data-role="stage" data-theme="${theme.id}">
        <img class="pf-theme-img" src="${themeImage(theme)}" alt="">
        <figcaption>${esc(t(theme.nameKey))}</figcaption>
      </figure>
      ${previewing ? this.previewNote() : ''}`;
  }

  /** The five main-menu themes, in order. */
  private themesHTML(): string {
    const progress = this.store.get().progress;
    const tiles = STARTER_THEMES.map((th: MenuTheme) => {
      const open = themeState(th, progress).open;
      const selected = th.id === this.draft.menuThemeId;
      return this.tileHTML({
        attrs: `data-act="${open ? 'select-theme' : 'preview-theme'}" data-theme="${th.id}"`,
        cls: 'col-theme',
        name: t(th.nameKey),
        art: `<img src="${themeImage(th)}" alt="">`,
        selected,
        open,
        shown: this.previewTheme === th.id && !selected,
        need: th.unlock.kind === 'free' ? '' : t('road.level', { n: th.unlock.level }),
      });
    });
    const own = findTheme(this.draft.menuThemeId) ?? STARTER_THEMES[0];
    return this.rowHTML('theme', t(own.nameKey), `<img src="${themeImage(own)}" alt="">`, '', tiles);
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

  // ───────────────────────── profile ─────────────────────────

  /**
   * The road of ranks: six steps, each opening one frame and one title. The road is always in sight; the frames
   * and the titles are two headings under it, and a press on one opens its six cards. The first two ask for a level,
   * the others for the highest MMR reached. The gold of the road ends where the player stands.
   */
  private profileHTML(): string {
    const d = this.draft;
    const level = levelProgress(d.xp).level;
    const peak = this.store.get().progress.rating?.peak ?? 0;
    const need = (i: number) => this.needOf(i);
    const top = topTier(level, peak);
    const next = RANK_TIERS[top + 1];
    const from = RANK_TIERS[top].mmr ?? RATING.start;
    const part = !next ? 0 : next.mmr ? Math.max(0, Math.min(1, (peak - from) / (next.mmr - from))) : (level - 1) / (next.level! - 1);
    const card = (kind: 'title' | 'frame', i: number, item: { id: string; name: string }, selected: boolean, art: string) => {
      const open = tierOpen(i, level, peak);
      const trying = kind === 'frame' && !open && item.id === this.tryFrame;
      const act = open ? `role="radio" aria-checked="${selected}" data-${kind}-pick="${item.id}"` : kind === 'frame' ? `aria-pressed="${trying}" data-frame-try="${item.id}" title="${esc(t('road.try', { need: need(i) }))}"` : `aria-disabled="true" data-title-pick="${item.id}" title="${esc(need(i))}"`;
      return `<button class="rr-card rr-${kind} ${selected ? 'selected' : ''} ${open ? '' : 'locked'} ${trying ? 'is-tried' : ''} ${i > 3 ? 'is-grand' : ''}" ${act}>
          <span class="rr-art">${art}</span><span class="rr-name">${esc(item.name)}</span>
          <span class="rr-need">${open ? '' : icon('lock')}${esc(need(i))}</span>
          ${selected ? `<span class="cx-mark">${icon('check')}</span>` : ''}
        </button>`;
    };
    const step = (i: number) => `<li class="${tierOpen(i, level, peak) ? 'is-open' : ''}" style="--i:${i}"><i></i><b>${esc(need(i))}</b></li>`;
    const road = `<ol class="rr-road" style="--at:${((top + part) / (RANK_TIERS.length - 1)).toFixed(3)}" aria-hidden="true">${RANK_TIERS.map((_, i) => step(i)).join('')}</ol>`;
    // a heading like the collection's: what is worn; a press opens the six steps under it
    const row = (kind: 'frame' | 'title', label: string, chosen: string, thumb: string, cards: string[]) => {
      const open = this.openRoad === kind;
      return `<section class="cx-row rr-part ${open ? 'is-open' : ''}" data-part="${kind}">
          <h4 class="cx-row-head"><button type="button" data-road-row="${kind}" aria-expanded="${open}" aria-controls="rr-${kind}"><span class="cx-thumb rr-thumb">${thumb}</span><b>${esc(label)}</b><span class="cx-chosen">${esc(chosen)}</span>${icon('next')}</button></h4>
          ${open ? `<div class="cx-open" id="rr-${kind}"><div class="rr-row" role="radiogroup" aria-label="${esc(label)}">${cards.join('')}</div></div>` : ''}
        </section>`;
    };
    const say = !next
      ? t('road.done')
      : next.mmr
        ? t('road.nextMmr', { name: TITLES[top + 1].name, n: next.mmr - Math.max(peak, RATING.start) })
        : t('road.nextLevel', { name: TITLES[top + 1].name, n: next.level! - level });
    return `
      <div class="rr">
        <p class="rr-say"><span>${esc(say)}</span><small>${esc(peak ? t('road.peak', { n: peak }) : t('road.unranked'))}</small></p>
        <div class="px rr-over">${road}</div>
        <div class="cx-rows rr-parts">
          ${row('frame', t('profile.frame'), FRAMES.find((f) => f.id === d.frameId)!.name, this.ringed(d), FRAMES.map((f, i) => card('frame', i, f, f.id === d.frameId, this.ringed({ ...d, frameId: f.id }))))}
          ${row('title', t('profile.title.label'), TITLES.find((x) => x.id === d.titleId)!.name, rankInsignia(d.titleId, 96), TITLES.map((ti, i) => card('title', i, ti, ti.id === d.titleId, rankInsignia(ti.id, 96))))}
        </div>
      </div>`;
  }

  /** Statistics: the record (a dial, the three results on one bar), the rating, the points and the match history. */
  private statsHTML(): string {
    const p = this.store.get();
    const s = p.stats;
    const rate = winRate(s);
    const pr = p.progress;
    const total = pr.points.tutorial + pr.points.single + pr.points.vs;
    const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
    const peak = pr.rating?.peak ?? 0;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const lastAward = [...pr.awards].reverse()[0];
    const lastName = lastAward ? ACHIEVEMENTS.find((a) => a.id === lastAward.achievementId)?.name[lang] : undefined;
    const done = ACHIEVEMENTS.filter((a) => achievementState(pr, a).complete).length;
    // the next thing the rating opens: a civilization look, or a step of the road of ranks
    const step = RANK_TIERS.findIndex((x) => x.mmr !== undefined && x.mmr > peak);
    const look = nextUnlock(pr);
    const next = look && (step < 0 || look.mmr < RANK_TIERS[step].mmr!) ? { what: t(`unlock.${look.category}`), mmr: look.mmr } : step >= 0 ? { what: t('road.both', { title: TITLES[step].name, frame: FRAMES[step].name }), mmr: RANK_TIERS[step].mmr! } : null;
    const result = (key: string, n: number, cls: string) => `<li class="${cls}" data-stat="${key}"><b>${n}</b><span>${esc(t(key))}</span></li>`;
    const mode = (m: 'tutorial' | 'single' | 'vs') => `<li data-pmode="${m}"><span>${esc(t(`pmode.${m}`))}</span><b>${pr.points[m]}</b><i style="--share:${share(pr.points[m])}%"></i></li>`;
    const bar = (value: number, max: number) => `<span class="px-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(value, max)}"><i style="width:${max ? Math.min(100, (value / max) * 100).toFixed(1) : 0}%"></i></span>`;
    return `
      <div class="sx pf-stats">
        <section class="px sx-record">
          <div class="sx-dial" style="--rate:${rate}" data-stat="stats.winRate"><b>${rate}%</b><span>${esc(t('stats.winRate'))}</span></div>
          <div class="sx-results">
            <p class="sx-totals"><span data-stat="stats.matches"><b>${s.matches}</b> ${esc(t('stats.matches'))}</span><span data-stat="stats.checkmates"><b>${s.checkmates}</b> ${esc(t('stats.checkmates'))}</span></p>
            <span class="sx-split" aria-hidden="true">${s.matches ? `<i class="is-win" style="flex:${s.victories}"></i><i class="is-draw" style="flex:${s.draws}"></i><i class="is-loss" style="flex:${s.defeats}"></i>` : ''}</span>
            <ul>${result('stats.victories', s.victories, 'is-win')}${result('stats.draws', s.draws, 'is-draw')}${result('stats.defeats', s.defeats, 'is-loss')}</ul>
          </div>
        </section>
        <section class="px sx-mmr" data-points="mmr">
          <h4 class="px-title">${esc(t('pts.mmr'))}</h4>
          <p class="sx-big"><b>${pr.rating ? pr.rating.mmr : '—'}</b><small>${esc(pr.rating ? t('pts.peak', { n: pr.rating.peak, g: pr.rating.games }) : t('pts.noRanked'))}</small></p>
          ${next ? `<p class="sx-next"><span>${esc(next.what)}</span><b>${esc(t('road.mmr', { n: next.mmr }))}</b></p>${bar(peak, next.mmr)}` : `<p class="sx-next"><span>${esc(t('road.done'))}</span></p>`}
        </section>
        <section class="px sx-points" data-points="game">
          <h4 class="px-title">${esc(t('pts.game'))}<b>${total}</b></h4>
          <ul class="sx-modes">${mode('tutorial')}${mode('single')}${mode('vs')}</ul>
        </section>
        <section class="px sx-ach" data-points="achievement">
          <h4 class="px-title">${esc(t('pts.achievement'))}<b>${pr.achievementPoints}</b></h4>
          <p class="sx-next"><span>${esc(lastName ? t('pts.lastAward', { name: lastName, n: lastAward.points }) : t('sx.noAward'))}</span><b>${done} / ${ACHIEVEMENTS.length}</b></p>${bar(done, ACHIEVEMENTS.length)}
          <button class="w-link" data-mode="achievements">${esc(t('pts.seeAll'))}</button>
        </section>
        <section class="px sx-history">
          <h4 class="px-title">${esc(t('stats.history'))}</h4>
          ${this.historyHTML(50)}
        </section>
      </div>`;
  }

  /** The achievements of one family at a time, each a medal: iron (not begun), bronze (on the way), gold (won). */
  private achievementsHTML(): string {
    const pr = this.store.get().progress;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const count = (f: Family | null) => {
      const list = ACHIEVEMENTS.filter((a) => !f || a.family === f);
      return { done: list.filter((a) => achievementState(pr, a).complete).length, all: list.length };
    };
    const every = count(null);
    const tab = (f: Family) => {
      const on = f === this.achFamily;
      const { done, all } = count(f);
      return `<button class="ax-tab ${on ? 'is-on' : ''}" role="tab" aria-selected="${on}" data-ach-family="${f}"><span class="ax-tab-icon">${icon(FAMILY_ICON[f])}</span><span class="ax-tab-text"><b>${esc(t(`ach.family.${f}`))}</b><small>${done} / ${all}</small></span><i style="--share:${(done / all) * 100}%"></i></button>`;
    };
    const card = (a: (typeof ACHIEVEMENTS)[number]) => {
      const st = achievementState(pr, a);
      const shown = Math.min(st.value, st.target);
      const pts = a.tiers.reduce((n, x) => n + x.points, 0);
      const medal = st.complete ? 'gold' : st.tiersDone || st.value ? 'bronze' : 'iron';
      const tiers = a.tiers.length > 1 ? `<span class="ax-tiers">${a.tiers.map((x, i) => `<i class="${i < st.tiersDone ? 'on' : ''}" title="${x.target} · +${x.points}"></i>`).join('')}</span>` : '';
      return `<li class="ach ax-card ${st.complete ? 'complete' : ''}" data-ach="${a.id}" data-medal="${medal}">
          <span class="ax-medal">${icon(FAMILY_ICON[a.family])}</span>
          <span class="ax-text"><b>${esc(a.name[lang])}</b><small>${esc(a.desc[lang])}</small></span>
          <span class="ax-points" title="${esc(t('reward.ach', { n: st.complete ? pts : st.nextPoints }))}">+${st.complete ? pts : st.nextPoints}</span>
          <span class="ax-foot">${st.complete ? `<b>${icon('check')}${esc(t('ach.done'))}</b>` : `<span class="px-bar"><i style="width:${st.target ? Math.min(100, (shown / st.target) * 100).toFixed(1) : 0}%"></i></span><b>${shown} / ${st.target}</b>`}${tiers}</span>
        </li>`;
    };
    return `
      <div class="ax">
        <p class="rr-say"><span>${esc(t('ax.summary', { done: every.done, all: every.all }))}</span><small>${esc(t('ax.points', { n: pr.achievementPoints }))}</small></p>
        <div class="ax-tabs" role="tablist" aria-label="${esc(t('ach.tab'))}">${FAMILY_ORDER.map(tab).join('')}</div>
        <ul class="ax-list" data-family="${this.achFamily}">${ACHIEVEMENTS.filter((a) => a.family === this.achFamily).map(card).join('')}</ul>
      </div>`;
  }

  private historyHTML(limit: number): string {
    const rows = this.store.get().history.slice(0, limit);
    if (!rows.length)
      return `<div class="w-well pf-empty"><span>${icon('pawn')}</span><p>${esc(t('profile.noMatches'))}</p>${this.deps.play ? plate(t('profile.firstBattle'), { act: 'goto-setup', icon: 'swords', gold: true }) : ''}</div>`;
    const fmt = new Intl.DateTimeFormat(getLanguage() === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    const L = (k: string) => `data-l="${esc(t(k))}"`;
    return `<div class="table-wrap"><table class="history-table">
      <thead><tr><th class="c-date">${esc(t('stats.date'))}</th><th>${esc(t('stats.result'))}</th><th>${esc(t('stats.opponent'))}</th><th>${esc(t('stats.mode'))}</th><th class="c-side">${esc(t('stats.side'))}</th><th>${esc(t('stats.moves'))}</th><th class="c-reason">${esc(t('stats.reason'))}</th><th>${esc(t('pts.game'))}</th></tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr class="res-${r.outcome}">
            <td ${L('stats.date')} class="c-date">${esc(fmt.format(new Date(r.at)))}</td>
            <td ${L('stats.result')}><b>${esc(t(`result.${r.outcome}`))}</b></td>
            <td ${L('stats.opponent')}>${esc(t(civilizations.get(r.opponentCiv).nameKey))}</td>
            <td ${L('stats.mode')} class="c-mode">${esc(t(`hist.${r.mode}`))}${r.difficulty ? ` · ${esc(t(`difficulty.${r.difficulty}`))}` : ''}</td>
            <td ${L('stats.side')} class="c-side">${esc(t(r.color === 'w' ? 'setup.white' : 'setup.black'))}</td>
            <td ${L('stats.moves')} class="c-moves">${r.moves}</td>
            <td ${L('stats.reason')} class="c-reason">${esc(t(`reason.${r.reason}`, { who: '' }).replace(/\s*\([^)]*\)\s*$/, ''))}</td>
            <td ${L('pts.game')} class="c-points">+${r.points}</td>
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

  /** The server answered while the page is open: an account's name closes, a guest's opens again. */
  accountChanged(): void {
    if (this.el.querySelector<HTMLInputElement>('#profile-username')?.readOnly === cloud.nameFixed) return;
    if (cloud.nameFixed) this.draft.username = this.store.get().username;
    this.error = '';
    this.refresh();
  }

  /** The account was given a name just now (the wanted one was taken): shown, with the pencil to choose another. */
  nameGiven(): void {
    this.draft.username = this.store.get().username;
    this.error = '';
    this.refresh();
  }

  /** A guest whose name an account has taken since: said on opening the page, so another one can be chosen. */
  private async checkOwnName(): Promise<void> {
    const { username, onboarded } = this.store.get();
    if (!onboarded || online.account || cloud.nameFixed || usernameError(username)) return;
    const taken = await cloud.takeName(username);
    if (!taken || online.account || this.isDirty() || this.mode !== 'profile' || !this.el.isConnected) return;
    this.error = t(taken);
    this.paintFoot();
  }

  private onInput(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.id !== 'profile-username' || input.readOnly) return;
    this.draft.username = input.value;
    const name = this.el.querySelector('[data-role="name"]');
    if (name) name.textContent = cleanUsername(input.value) || '—';
    this.fitName();
    this.error = '';
    this.paintFoot();
  }

  /** Long names shrink to fit the name field (up to 18 characters always show in full). */
  private fitName(): void {
    const input = this.el.querySelector<HTMLInputElement>('#profile-username');
    if (!input) return;
    // the rosette stands before the centred name: a hidden copy of the text beside it keeps its place while typing
    const copy = this.el.querySelector<HTMLElement>('.pf-name-mark');
    if (copy) copy.lastElementChild!.textContent = input.value;
    input.style.fontSize = '';
    let size = parseFloat(getComputedStyle(input).fontSize);
    while (input.scrollWidth > input.clientWidth && size > 14) {
      size -= 1;
      input.style.fontSize = `${size}px`;
    }
    if (copy) copy.style.fontSize = `${size}px`;
  }

  private validUsername(): boolean {
    const err = usernameError(this.draft.username);
    if (!err) return true;
    this.error = t(err);
    if (this.mode !== 'profile') {
      this.mode = 'profile';
      this.paint();
    } else this.paintFoot();
    this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
    return false;
  }

  /** A pressed heading keeps the focus; when a longer part closed above it, it may have left over the top of a short screen. */
  private holdHead(sel: string): void {
    const head = this.el.querySelector<HTMLElement>(sel);
    head?.focus({ preventScroll: true });
    if (head && head.getBoundingClientRect().top < 0) head.scrollIntoView({ block: 'start' });
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-mode],[data-col-cat],[data-col-row],[data-road-row],[data-ach-family],[data-frame-try],[data-avatar],[data-title-pick],[data-frame-pick],[data-act]');
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;
    this.held = selectorOf(el);
    const ds = el.dataset;
    if (ds.mode) {
      if (ds.mode === this.mode) return;
      this.mode = ds.mode as ProfileTab;
      this.el.dataset.view = this.mode;
      this.el.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
        const on = b.dataset.mode === this.mode;
        b.classList.toggle('gold', on);
        b.setAttribute('aria-selected', String(on));
      });
      this.paintMain();
      this.paintFoot();
      return;
    }
    if (ds.colCat) {
      this.colCat = ds.colCat as ColTab;
      this.paintMain();
      this.el.querySelector<HTMLElement>(`[data-col-cat="${this.colCat}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (ds.roadRow) {
      const row = ds.roadRow as 'frame' | 'title';
      this.openRoad = this.openRoad === row ? null : row;
      this.tryFrame = null;
      this.refresh();
      this.holdHead(`[data-road-row="${row}"]`);
      return;
    }
    if (ds.colRow) {
      const row = ds.colRow as ColTab;
      this.openRow = this.openRow === row ? null : row;
      if (this.openRow) this.colCat = row; // the stage shows what the open line changes
      this.paintMain();
      this.holdHead(`[data-col-row="${row}"]`);
      return;
    }
    if (ds.achFamily) {
      this.achFamily = ds.achFamily as Family;
      const list = () => this.el.querySelector<HTMLElement>('.ax-list')!;
      const height = list().offsetHeight;
      const scrolled = this.el.querySelector('.pf-main')!.scrollTop || document.scrollingElement!.scrollTop;
      // a shorter family takes the place of a longer one: the tabs stay under the finger
      keepScroll(this.el, () => {
        this.paintMain();
        if (scrolled) list().style.minHeight = `${height}px`;
      });
      this.el.querySelector<HTMLElement>(`[data-ach-family="${this.achFamily}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (ds.avatar !== undefined) {
      this.avatarOpen = false;
      this.setDraft({ avatarId: ds.avatar || null });
      this.el.querySelector<HTMLElement>('.pf-avatar-btn')?.focus({ preventScroll: true });
      return;
    }
    if (ds.titlePick) {
      this.draft = withTitle(this.draft, ds.titlePick);
      return this.setDraft({});
    }
    if (ds.frameTry) {
      this.tryFrame = this.tryFrame === ds.frameTry ? null : ds.frameTry;
      this.refresh();
      return;
    }
    this.tryFrame = null;
    if (ds.framePick) return this.setDraft({ frameId: ds.framePick });

    switch (ds.act) {
      case 'preview': {
        // the stage shows the choice; the draft (and the saved look) stay as they are
        const cat = ds.cat as CosmeticCategory;
        this.colCat = cat;
        this.previewLook = { ...(this.previewLook ?? this.draft.look), [cat]: ds.choice! };
        this.paintMain();
        this.el.querySelector<HTMLElement>(`.col-card[data-cat="${cat}"][data-choice="${ds.choice}"]`)?.focus({ preventScroll: true });
        return;
      }
      case 'select': {
        const cat = ds.cat as CosmeticCategory;
        const c = CHOICES[cat].find((x) => x.id === ds.choice);
        if (!c || !isChoiceOpen(c, this.store.get().progress)) return;
        this.previewLook = null;
        this.colCat = cat;
        this.setDraft({ look: { ...this.draft.look, [cat]: c.id } });
        this.el.querySelector<HTMLElement>(`.col-card[data-cat="${cat}"][data-choice="${c.id}"]`)?.focus({ preventScroll: true });
        return;
      }
      case 'preview-theme':
        this.colCat = 'theme';
        this.previewTheme = ds.theme!;
        this.paintMain();
        this.el.querySelector<HTMLElement>(`.col-theme[data-theme="${ds.theme}"]`)?.focus({ preventScroll: true });
        return;
      case 'select-theme': {
        const th = findTheme(ds.theme);
        if (!th || !themeState(th, this.store.get().progress).open) return;
        this.colCat = 'theme';
        this.previewTheme = null;
        this.setDraft({ menuThemeId: th.id });
        this.el.querySelector<HTMLElement>(`.col-theme[data-theme="${th.id}"]`)?.focus({ preventScroll: true });
        return;
      }
      case 'end-preview':
        this.previewTheme = null;
        this.previewLook = null;
        this.paintMain();
        return;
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
        if (this.saving || !this.isDirty() || !this.validUsername()) return;
        // signed in since the page opened: the account's name stays
        if (cloud.nameFixed) this.draft.username = this.store.get().username;
        else if (cleanUsername(this.draft.username) !== this.store.get().username) {
          this.saving = true;
          const refused = await cloud.takeName(cleanUsername(this.draft.username)).finally(() => (this.saving = false));
          if (!this.el.isConnected) return;
          if (refused) {
            this.error = t(refused);
            this.paintFoot();
            this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
            return;
          }
        }
        this.store.save(this.draft);
        this.draft = this.store.draft(); // a copy: what is typed next is a change again
        this.deps.toast(this.mode === 'appearance' ? t('appearance.saved') : t('profile.saved'));
        this.refresh();
        return;
      case 'reset':
        if (!(await this.deps.confirm(t('profile.confirmReset')))) return;
        await cloud.resetProfile();
        this.deps.afterReset();
        return;
      case 'shop':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.deps.shop?.();
        return;
      case 'account':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.deps.account?.();
        return;
      case 'goto-setup':
        if (this.isDirty() && !(await this.deps.confirm(t('profile.confirmDiscard')))) return;
        this.deps.play?.();
        return;
    }
  }
}
