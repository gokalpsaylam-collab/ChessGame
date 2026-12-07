/**
 * Player Profile – one framed window with four modes:
 *   PROFILE       name, title and frame, points (game points per mode, achievement points, MMR),
 *                 the next cosmetic unlock, statistics and the match history
 *   COLLECTION    civilization (identity: banner, avatar, battle cry) and the three independent
 *                 match looks – board, hall, piece set – each locked/open by MMR, with a preview
 *   ACHIEVEMENTS  every achievement with its progress, target, points and completion
 *   ARMY          the civilization's characters
 * A left column always shows who the player is (banner, avatar, name, rank, civilization).
 *
 * Everything edits a draft: SAVE CHANGES commits it, CANCEL discards it (asking first when
 * something changed). Previewing a look never changes the draft: only SELECT does, and only
 * for an open choice.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { getLanguage, t } from '../i18n/i18n';
import { profiles, normalize, cleanUsername, winRate, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { rankInsignia } from './ranks';
import { TITLES, FRAMES, AVATARS, BACKGROUNDS, BOARDS, findById, avatarsFor } from '../profile/catalog';
import { levelProgress } from '../profile/progression';
import { CHOICES, CLASSIC, isChoiceOpen, pieceSetName, pieceStyle, visibleChoices, type Look, type LookChoice } from '../profile/looks';
import { ACHIEVEMENTS, FAMILY_ORDER } from '../progress/achievements';
import { achievementState, nextUnlock } from '../progress/progress';
import { tierFor, type CosmeticCategory } from '../core/balance';
import { h, esc, icon, hangingBanner, bannerImg, identity, civStyle } from './kit';
import { appBar, toggle, plate, footBar, sectionHead } from './window';
import { avatarForCiv } from './civPicker';
import { pieceAsset, type PieceStyle } from '../board/pieceArt';
import { CivShowcase, type ShowcaseState } from './civShowcase';
import { MatchPreview } from './preview';

export type ProfileTab = 'profile' | 'appearance' | 'achievements' | 'army';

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
const CATEGORIES: CosmeticCategory[] = ['board', 'hall', 'pieces'];
/** The white king of a piece set, as its swatch. */
const pieceAssetFor = (id: string) => pieceAsset(id as PieceStyle, 'k', 'w', true);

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
  /** The look on the preview stage (the draft's, or one being previewed – never saved by itself). */
  private previewLook: Look | null = null;
  /** The collection category on show (board, hall or pieces). */
  private colCat: CosmeticCategory = 'board';

  constructor(private deps: ProfileViewDeps, initial: ProfileTab = 'profile', colCat?: CosmeticCategory) {
    this.store = deps.store ?? profiles;
    if (colCat) this.colCat = colCat;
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
    this.el.innerHTML = `
      ${appBar(t('pw.kicker'), t('profile.title'))}
      <div class="w-window pf-window">
        <header class="w-head pf-head">
          <div class="pf-head-civ" data-role="head-civ"></div>
          ${toggle('mode', [{ value: 'profile', label: t('pw.profile') }, { value: 'appearance', label: t('pw.appearance') }, { value: 'achievements', label: t('ach.tab') }, { value: 'army', label: t('pw.army') }], this.mode, t('profile.title'))}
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
        <div class="pf-rank-level"><span><small>${esc(t('pw.level'))}</small><b>${two(lp.level)}</b></span><span class="pf-rank-xp"><b>${lp.into}</b> / ${lp.needed} ${esc(t('pts.gameShort'))}</span></div>
        <div class="pf-xp" role="progressbar" aria-label="${esc(t('pts.game'))}" aria-valuemin="0" aria-valuemax="${lp.needed}" aria-valuenow="${lp.into}"><i style="width:${(lp.ratio * 100).toFixed(1)}%"></i></div>
        <div class="pf-rank-foot"><span class="pf-next"><b>${lp.needed - lp.into}</b> ${esc(t('pw.toNextXp'))}</span><span>${esc(t('pw.level'))} ${two(lp.level + 1)}</span></div>
      </div>`;
  }

  private paintMain(): void {
    const box = this.el.querySelector<HTMLElement>('[data-role="main"]')!;
    box.dataset.mode = this.mode;
    if (this.mode === 'appearance') {
      box.innerHTML = this.appearanceHTML();
      box.querySelector('[data-role="preview-board"]')!.replaceChildren(this.preview.el);
      const look = this.previewLook ?? this.draft.look;
      const set = pieceStyle(look);
      this.preview.update({ white: set, black: set, boardId: look.board, backgroundId: look.hall === CLASSIC ? undefined : look.hall });
    } else if (this.mode === 'achievements') {
      box.innerHTML = this.achievementsHTML();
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
    const look = this.previewLook ?? d.look;
    const previewing = !!this.previewLook && JSON.stringify(this.previewLook) !== JSON.stringify(d.look);
    const hallName = look.hall === CLASSIC ? t('look.classic.hall') : (findById(BACKGROUNDS, look.hall)?.name ?? '');
    const hallImg = look.hall === CLASSIC ? null : findById(BACKGROUNDS, look.hall)?.preview;
    const civName = t(civilizations.get(d.civ).nameKey);
    return `
      ${sectionHead(t('pw.studio'), t('col.title'), t('col.note2', { civ: civName }))}
      <div class="w-well pf-civs col-civs" role="radiogroup" aria-label="${esc(t('setup.civTitle'))}">${civilizations
        .all()
        .map((c) => {
          const sel = c.id === d.civ;
          return `<button class="plate pf-civ ${sel ? 'gold' : ''}" role="radio" aria-checked="${sel}" data-civ-pick="${c.id}">
              ${bannerImg(c.id, 'pf-civ-flag')}
              <span class="pf-civ-text"><b>${esc(t(c.nameKey))}</b><small>${esc(t(`${c.nameKey}.tag`))}</small></span>
            </button>`;
        })
        .join('')}</div>
      <div class="pf-studio col-studio">
        <section class="pf-pick pf-stage-col">
        <figure class="pf-stage ${previewing ? 'is-preview' : ''}" ${hallImg ? `style="--hall:url('${new URL(hallImg, document.baseURI).href}')"` : ''} data-role="stage">
          <figcaption class="pf-stage-head"><small class="w-kicker">${esc(t(previewing ? 'col.previewing' : 'pw.livePreview'))}</small><b>${esc(hallName)}</b></figcaption>
          <div class="pf-stage-board" data-role="preview-board"></div>
          <div class="pf-stage-foot"><span>${esc(this.choiceName('pieces', look.pieces))}</span><span>◇ ${esc(this.choiceName('board', look.board))}</span></div>
        </figure>
        ${previewing ? `<p class="col-preview-note">${esc(t('col.previewNote'))} ${plate(t('col.backToSelection'), { act: 'end-preview', icon: 'back' })}</p>` : ''}
        </section>
        <section class="col-panel" aria-label="${esc(t('col.title'))}">
          <div class="col-tabs" role="tablist" aria-label="${esc(t('col.title'))}">${CATEGORIES.map((c) => {
            const on = c === this.colCat;
            return `<button class="col-tab ${on ? 'is-on' : ''}" role="tab" id="col-tab-${c}" aria-selected="${on}" aria-controls="col-tabpanel" tabindex="${on ? 0 : -1}" data-col-cat="${c}">
                <span>${esc(t(`col.${c}`))}</span><small>${esc(this.choiceName(c, d.look[c]))}</small>
              </button>`;
          }).join('')}</div>
          <div class="col-tabpanel" id="col-tabpanel" role="tabpanel" aria-labelledby="col-tab-${this.colCat}">${this.categoryHTML(this.colCat)}</div>
        </section>
      </div>`;
  }

  private choiceName(cat: CosmeticCategory, id: string): string {
    if (id === CLASSIC) return t(`look.classic.${cat}`);
    if (cat === 'board') return findById(BOARDS, id)?.name ?? id;
    if (cat === 'hall') return findById(BACKGROUNDS, id)?.name ?? id;
    return pieceSetName(id as PieceStyle);
  }

  /**
   * One category of the collection: the free choices, then the player's civilization's own
   * (another civilization's items are not shown). An open card selects on click; a locked one
   * previews on the stage. The civilization group names its MMR condition once.
   */
  private categoryHTML(cat: CosmeticCategory): string {
    const progress = this.store.get().progress;
    const peak = progress.rating?.peak ?? 0;
    const selected = this.draft.look[cat];
    const previewed = this.previewLook?.[cat];
    const choices = visibleChoices(cat, this.draft.civ);
    const card = (c: LookChoice) => {
      const open = isChoiceOpen(c, progress);
      const sel = c.id === selected;
      const name = this.choiceName(cat, c.id);
      const thumb = cat === 'pieces' ? `<img src="${pieceAssetFor(c.id)}" alt="">` : c.thumb ? `<img src="${c.thumb}" alt="" loading="lazy">` : `<i class="col-thumb-${cat}-classic"></i>`;
      const badge = sel ? `<span class="col-badge is-sel" aria-hidden="true">${icon('check')}</span>` : open ? '' : `<span class="col-badge is-locked" aria-hidden="true">${icon('lock')}</span>`;
      const label = sel ? t('col.selectedItem', { name }) : open ? t('col.selectItem', { name }) : t('col.previewItem', { name });
      return `<button class="col-item col-card ${sel ? 'selected' : ''} ${open ? '' : 'locked'} ${previewed === c.id ? 'previewed' : ''}" data-act="${open ? 'select' : 'preview'}" data-cat="${cat}" data-choice="${c.id}" aria-pressed="${sel || previewed === c.id}" aria-label="${esc(label)}">
          <span class="col-thumb">${thumb}</span><span class="col-name">${esc(name)}</span>${!open && c.level ? `<small class="col-card-cond">${icon('lock')}${esc(t('col.needsLevel', { n: c.level }))}</small>` : ''}${badge}
        </button>`;
    };
    const free = choices.filter((c) => !c.civ);
    const own = choices.filter((c) => c.civ);
    const need = tierFor(cat);
    const open = peak >= need;
    const civName = t(civilizations.get(this.draft.civ).nameKey);
    const cond = open
      ? `<small class="col-group-state is-open">${icon('check')}${esc(t('col.areaOpen'))}</small>`
      : `<small class="col-group-state">${icon('lock')}${esc(t('col.needs', { n: need }))}</small>`;
    const bar = open
      ? ''
      : `<div class="col-cond-row"><span class="col-progress" role="progressbar" aria-label="${esc(t('col.progress'))}" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${Math.min(peak, need)}"><i style="width:${Math.min(100, (peak / need) * 100).toFixed(1)}%"></i></span><small class="col-cond">${esc(t('col.condition', { n: need, peak: peak || '—' }))}</small></div>`;
    return `<section class="col-area" data-area="${cat}">
        <h4 class="col-group-title">${esc(t(cat === 'pieces' ? 'col.starterSets' : 'col.freeGroup'))}</h4>
        <div class="col-grid" data-group="free">${free.map(card).join('')}</div>
        <h4 class="col-group-title">${esc(t('col.civGroup', { civ: civName }))}${cond}</h4>
        ${bar}
        <div class="col-grid" data-group="civ">${own.map(card).join('')}</div>
      </section>`;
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
      ${this.pointsHTML()}
      <div class="pf-stats">${tiles.map(([k, v]) => `<div class="w-well pf-stat" data-stat="${k}"><b>${esc(v)}</b><span>${esc(t(k))}</span></div>`).join('')}</div>
      <h4 class="pf-pick-title">${esc(t('stats.history'))}</h4>
      ${this.historyHTML(50)}`;
  }

  /**
   * The three kinds of points side by side: game points (total and each mode's share), achievement
   * points, MMR (current and peak) – and the next cosmetic with the MMR it needs.
   */
  private pointsHTML(): string {
    const pr = this.store.get().progress;
    const total = pr.points.tutorial + pr.points.single + pr.points.vs;
    const share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
    const next = nextUnlock(pr);
    const peak = pr.rating?.peak ?? 0;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const lastAward = [...pr.awards].reverse()[0];
    const lastName = lastAward ? ACHIEVEMENTS.find((a) => a.id === lastAward.achievementId)?.name[lang] : undefined;
    const mode = (m: 'tutorial' | 'single' | 'vs') =>
      `<li data-pmode="${m}"><span>${esc(t(`pmode.${m}`))}</span><b>${pr.points[m]}</b><i style="--share:${share(pr.points[m])}%"></i><small>${share(pr.points[m])}%</small></li>`;
    return `<div class="pts-grid">
        <section class="w-well pts-card" data-points="game">
          <span class="w-label">${esc(t('pts.game'))}</span>
          <b class="pts-big">${total}</b>
          <ul class="pts-modes">${mode('tutorial')}${mode('single')}${mode('vs')}</ul>
        </section>
        <section class="w-well pts-card" data-points="achievement">
          <span class="w-label">${esc(t('pts.achievement'))}</span>
          <b class="pts-big">${pr.achievementPoints}</b>
          <small>${esc(t('pts.achCount', { n: pr.awards.length }))}</small>
          ${lastName ? `<small>${esc(t('pts.lastAward', { name: lastName, n: lastAward.points }))}</small>` : ''}
          <button class="w-link" data-mode="achievements">${esc(t('pts.seeAll'))}</button>
        </section>
        <section class="w-well pts-card" data-points="mmr">
          <span class="w-label">${esc(t('pts.mmr'))}</span>
          <b class="pts-big">${pr.rating ? pr.rating.mmr : '—'}</b>
          <small>${esc(pr.rating ? t('pts.peak', { n: pr.rating.peak, g: pr.rating.games }) : t('pts.noRanked'))}</small>
          <div class="pts-next">${
            next
              ? `<span>${esc(t('pts.next', { what: t(`unlock.${next.category}`), n: next.mmr }))}</span>
                 <span class="col-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${next.mmr}" aria-valuenow="${Math.min(peak, next.mmr)}"><i style="width:${Math.min(100, (peak / next.mmr) * 100).toFixed(1)}%"></i></span>
                 <small>${esc(t('pts.toGo', { n: Math.max(0, next.mmr - peak) }))}</small>`
              : `<span>${esc(t('unlock.all'))}</span>`
          }</div>
        </section>
      </div>`;
  }

  /** Every achievement, by family: progress, target, points and completion (tiers shown as steps). */
  private achievementsHTML(): string {
    const pr = this.store.get().progress;
    const lang = getLanguage() === 'tr' ? 'tr' : 'en';
    const done = ACHIEVEMENTS.filter((a) => achievementState(pr, a).complete).length;
    const fam = FAMILY_ORDER.map((f) => {
      const list = ACHIEVEMENTS.filter((a) => a.family === f);
      return `<section class="ach-family" data-family="${f}">
          <h4 class="pf-pick-title">${esc(t(`ach.family.${f}`))}<small>${list.filter((a) => achievementState(pr, a).complete).length} / ${list.length}</small></h4>
          <ul class="ach-list">${list
            .map((a) => {
              const st = achievementState(pr, a);
              const shown = Math.min(st.value, st.target);
              const pts = a.tiers.reduce((n, x) => n + x.points, 0);
              const tiers = a.tiers.length > 1 ? `<span class="ach-tiers">${a.tiers.map((x, i) => `<i class="${i < st.tiersDone ? 'on' : ''}" title="${x.target} · +${x.points}"></i>`).join('')}</span>` : '';
              return `<li class="ach ${st.complete ? 'complete' : ''}" data-ach="${a.id}">
                  <span class="ach-mark">${st.complete ? icon('check') : st.tiersDone ? icon('sparkle') : icon('lock')}</span>
                  <span class="ach-text"><b>${esc(a.name[lang])}</b><small>${esc(a.desc[lang])}</small>
                    <span class="col-progress"><i style="width:${st.target ? Math.min(100, (shown / st.target) * 100).toFixed(1) : 0}%"></i></span></span>
                  <span class="ach-side"><b>${st.complete ? esc(t('ach.done')) : `${shown} / ${st.target}`}</b><small>${esc(st.complete ? t('reward.ach', { n: pts }) : t('reward.ach', { n: st.nextPoints }))}</small>${tiers}</span>
                </li>`;
            })
            .join('')}</ul>
        </section>`;
    }).join('');
    return `${sectionHead(t('ach.kicker'), t('ach.title'), t('ach.summary', { done, all: ACHIEVEMENTS.length, pts: pr.achievementPoints }))}<div class="ach-families">${fam}</div>`;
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
            <td ${L('stats.mode')}>${esc(t(`hist.${r.mode}`))}${r.difficulty ? ` · ${esc(t(`difficulty.${r.difficulty}`))}` : ''}</td>
            <td ${L('stats.side')} class="c-side">${esc(t(r.color === 'w' ? 'setup.white' : 'setup.black'))}</td>
            <td ${L('stats.moves')}>${r.moves}</td>
            <td ${L('stats.reason')} class="c-reason">${esc(t(`reason.${r.reason}`, { who: '' }).replace(/\s*\([^)]*\)\s*$/, ''))}</td>
            <td ${L('pts.game')}>+${r.points}</td>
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
    // the civilization is the player's identity (banner, avatar, battle cry) and owns its cosmetics:
    // free items stay as chosen, the previous civilization's board/hall/pieces fall back
    const avatar = avatarForCiv(civ, this.draft.avatarId);
    const before = JSON.stringify(this.draft.look);
    const prevName = t(civilizations.get(this.draft.civ).nameKey);
    this.previewLook = null;
    this.setDraft({ civ, avatarId: avatar.avatarId });
    if (JSON.stringify(this.draft.look) !== before) this.deps.toast(t('col.civReset', { civ: prevName, next: civName }));
    else if (avatar.changed) this.deps.toast(t('setup.avatarSwitched', { avatar: findById(AVATARS, avatar.avatarId)?.name ?? t('setup.emblemAvatar'), civ: civName }));
    this.el.querySelector<HTMLElement>(`[data-civ-pick="${civ}"]`)?.focus({ preventScroll: true });
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-mode],[data-col-cat],[data-civ-pick],[data-avatar],[data-title-pick],[data-frame-pick],[data-act]');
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
    if (ds.colCat) {
      this.colCat = ds.colCat as CosmeticCategory;
      this.paintMain();
      this.el.querySelector<HTMLElement>(`[data-col-cat="${this.colCat}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (ds.civPick) return this.pickCiv(ds.civPick as CivilizationId);
    if (ds.avatar !== undefined) {
      this.avatarOpen = false;
      this.setDraft({ avatarId: ds.avatar || null });
      this.el.querySelector<HTMLElement>('.pf-avatar-btn')?.focus({ preventScroll: true });
      return;
    }
    if (ds.titlePick) return this.setDraft({ titleId: ds.titlePick });
    if (ds.framePick) return this.setDraft({ frameId: ds.framePick });

    switch (ds.act) {
      case 'preview': {
        // the stage shows the choice; the draft (and the saved look) stay as they are
        const cat = ds.cat as CosmeticCategory;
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
        this.setDraft({ look: { ...this.draft.look, [cat]: c.id } });
        this.el.querySelector<HTMLElement>(`.col-card[data-cat="${cat}"][data-choice="${c.id}"]`)?.focus({ preventScroll: true });
        return;
      }
      case 'end-preview':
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
