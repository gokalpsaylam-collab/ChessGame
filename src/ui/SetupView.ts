/**
 * First-time setup – one step, then a "ready" screen:
 *   Create your identity  (username, civilization, optional avatar, live profile card)
 *   →  Profile created: the castling lesson · a Single game · the collection
 * The civilization is picked on the same form (its banner, avatars and profile card follow it);
 * the first match is still played on the classic board with the standard pieces, and everything
 * can be changed later in the profile. The separate civilization step (step 0) is kept in the code
 * but not shown. Nothing is stored until "Create profile", which saves once.
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { civilizations } from '../civ/CivilizationManager';
import { applyLanguage, getLanguage, LANGUAGE_NAMES, t, type Lang } from '../i18n/i18n';
import { settings } from '../settings/SettingsManager';
import { profiles, normalize, cleanUsername, usernameError, USERNAME_MAX, type Profile, type ProfileStore } from '../profile/ProfileStore';
import { findById, AVATARS } from '../profile/catalog';
import { h, esc, icon } from './kit';
import { appBar, windowHead, footBar, plate } from './window';
import { civCardsHTML, civFactsHTML, pieceRowHTML, avatarGridHTML, avatarForCiv, defaultAvatar } from './civPicker';
import { MatchPreview, profileCard } from './preview';
import { DEFAULT_PIECE_SET, isStarterSet, pieceAsset, STARTER_SETS, type StarterSetId } from '../board/pieceArt';
import { choiceOf, isChoiceOpen, pieceSetName } from '../profile/looks';
import { keepScroll } from './keepScroll';

/** Sample pieces on a starter-set card: the same three roles, same order and scale on every card. */
const SET_SAMPLES = ['k', 'n', 'p'] as const;

export interface SetupDeps {
  play(): void;
  /** The first lesson (castling). */
  lesson?(): void;
  customize(): void;
  menu(): void;
  store?: ProfileStore;
  /** The signed-in account the profile is made for (none: a guest). */
  provider?: string;
  /** The account had a profile before (reset): its civilization stays. */
  civFixed?: boolean;
  /** … and so does its name. */
  nameFixed?: boolean;
  /** Asks the server for the name: the i18n key of what is wrong with it, or null. */
  takeName?: (name: string) => Promise<string | null>;
  /** The name to start from (an account that has a name but no profile yet). */
  name?: string;
  /** Back to the sign-in screen (guests). */
  back?(): void;
  /** The profile was saved. */
  created?(): void;
}

type Step = 0 | 1 | 2; // 2 = done

export class SetupView {
  private store: ProfileStore;
  private draft: Profile;
  private step: Step = 1;
  private el!: HTMLElement;
  private error = '';
  private notice = '';
  private avatarTouched = false;
  private creating = false;
  private preview = new MatchPreview('sm');

  constructor(private deps: SetupDeps) {
    this.store = deps.store ?? profiles;
    this.draft = this.store.draft();
    if (deps.name && !this.draft.username) this.draft.username = deps.name;
  }

  render(): HTMLElement {
    this.el = h('section', 'setup-flow w-screen w-fit');
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    this.paint();
    return this.el;
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    // the next step opens at its top; a choice on the same step stays where it is
    if (this.el.dataset.step === String(this.step)) keepScroll(this.el, () => this.draw());
    else this.draw();
  }

  private draw(): void {
    const titles = [t('setup.civTitle'), t('setup.identityTitle'), t('setup.readyTitle')];
    this.el.dataset.step = String(this.step);
    const kicker = this.step < 2 ? t('onboard.title') : t('win.onboard.readyKicker');
    this.el.innerHTML = `
      ${appBar(t('win.onboard.section'))}
      <div class="w-window sf-window">
        ${windowHead(kicker, titles[this.step], this.step < 2 ? this.langSwitchHTML() : '')}
        <div class="w-body sf-body" data-step="${this.step}">${[() => this.civStep(), () => this.identityStep(), () => this.readyStep()][this.step]()}</div>
        ${this.step < 2 ? footBar(this.statusHTML(), this.actionsHTML()) : ''}
      </div>
      <p class="w-tagline">${esc(t('pw.tagline'))}</p>`;
    if (this.step === 0) this.mountPreview();
  }

  /** TR / EN on the first screen: the game opens in the browser's language, one tap changes it. */
  private langSwitchHTML(): string {
    const cur = getLanguage();
    const opts = (['tr', 'en'] as Lang[])
      .map((l) => `<button type="button" class="sf-lang-opt${l === cur ? ' on' : ''}" data-lang="${l}" lang="${l}" aria-pressed="${l === cur}" aria-label="${esc(LANGUAGE_NAMES[l])}">${l.toUpperCase()}</button>`)
      .join('');
    return `<div class="sf-lang" role="group" aria-label="${esc(t('settings.language'))}">${icon('globe')}${opts}</div>`;
  }

  /** Switch the interface language in place; the name, civilization and avatar being chosen stay. */
  private setLang(l: Lang): void {
    if (l === getLanguage()) return;
    settings.update({ language: l });
    applyLanguage(l);
    if (this.error) this.validate();
    this.notice = '';
    this.paint();
    this.el.querySelector<HTMLElement>(`[data-lang="${l}"]`)?.focus({ preventScroll: true });
  }

  /** Kept for a future multi-step flow (the civilization step is not shown). */
  protected stepperHTML(): string {
    const steps = [t('onboard.step.civ'), t('onboard.step.identity')];
    return `<ol class="sf-stepper" aria-label="${esc(t('setup.progress'))}">${steps
      .map((label, i) => {
        const state = i === this.step ? 'current' : i < this.step ? 'done' : 'todo';
        const inner = `<span class="step-no">${i < this.step ? icon('check') : i + 1}</span><span>${esc(label)}</span>`;
        return `<li class="${state}" ${i === this.step ? 'aria-current="step"' : ''}>${i < this.step ? `<button data-goto="${i}">${inner}</button>` : inner}</li>`;
      })
      .join('<li class="sf-sep" aria-hidden="true"></li>')}</ol>`;
  }

  /** Who the profile is for: the account, or this device's guest. */
  private statusHTML(): string {
    const { provider, back } = this.deps;
    if (provider) return `<b>${esc(t('setup.signedInWith', { provider }))}</b><span>${esc(t('setup.accountNote'))}</span>`;
    if (back) return `<b>${esc(t('setup.asGuest'))}</b><span>${esc(t('setup.guestNote'))}</span>`;
    return `<b>${esc(t('onboard.title'))}</b><span>${esc(t(this.step === 0 ? 'win.onboard.civNote' : 'win.onboard.idNote'))}</span>`;
  }

  private actionsHTML(): string {
    if (this.step === 0) return plate(t('setup.continue'), { act: 'next', icon: 'next', gold: true });
    const back = this.deps.back && !this.deps.provider ? plate(t('common.back'), { act: 'sign-in-screen', icon: 'back' }) : '';
    return back + plate(t('setup.create'), { act: 'create', icon: 'crown', gold: true, attrs: this.creating ? 'disabled' : '' });
  }

  private civStep(): string {
    const c = civilizations.get(this.draft.civ);
    return `
      <p class="sf-help">${icon('shield')}<span>${esc(t('setup.civHelp'))}</span></p>
      ${civCardsHTML(this.draft.civ)}
      <section class="sf-detail" aria-live="polite">
        <div class="sf-detail-text">
          <h3>${esc(t(c.nameKey))}</h3>
          <p>${esc(t(`${c.nameKey}.tag`))}</p>
          <div class="field-label">${esc(t('setup.yourPieces'))}</div>
          ${pieceRowHTML(c.id)}
          ${civFactsHTML(c.id)}
        </div>
        <div class="sf-detail-board" data-role="preview"></div>
      </section>`;
  }

  private mountPreview(): void {
    const slot = this.el.querySelector('[data-role="preview"]');
    if (!slot) return;
    this.preview.update({ white: this.draft.civ, black: this.draft.civ, boardId: this.draft.boardId });
    slot.append(this.preview.el);
  }

  private identityStep(): string {
    return `
      <div class="sf-identity">
        <div class="sf-form">
          <label class="field" for="profile-username">
            <span class="field-label">${esc(t('profile.username'))}</span>
            <span class="sf-name${this.deps.nameFixed ? ' is-fixed' : ''}"><input id="profile-username" class="text-input" type="text" maxlength="${USERNAME_MAX}" autocomplete="nickname" spellcheck="false" value="${esc(this.draft.username)}" aria-describedby="username-msg" ${this.deps.nameFixed ? 'readonly' : ''} ${this.error ? 'aria-invalid="true"' : ''}>${this.deps.nameFixed ? icon('lock') : ''}</span>
            <span id="username-msg" class="field-msg ${this.error ? 'is-error' : ''}" role="${this.error ? 'alert' : 'status'}">${esc(this.error || this.nameHint())}</span>
          </label>
          <div class="field-label" id="sf-civ-label">${esc(t('setup.civLabel'))}</div>
          <div class="sf-civs">${civCardsHTML(this.draft.civ, this.deps.civFixed)}</div>
          <p class="sf-civ-note">${esc(t(`${civilizations.get(this.draft.civ).nameKey}.tag`))} · ${esc(t(this.deps.civFixed ? 'setup.civFixed' : 'setup.civNote'))}</p>
          <div class="field-label">${esc(t('setup.avatar'))}</div>
          ${this.notice ? `<p class="sf-notice" role="status">${icon('sparkle')}<span>${esc(this.notice)}</span></p>` : ''}
          ${avatarGridHTML(this.draft.civ, this.draft.avatarId)}
        </div>
        <aside class="sf-preview" aria-label="${esc(t('setup.previewLabel'))}">
          <div class="field-label">${esc(t('setup.preview'))}</div>
          <div data-role="card">${profileCard(this.draft)}</div>
          <p class="sf-later">${esc(t(this.deps.provider ? 'setup.changeLaterAccount' : 'setup.changeLater'))}</p>
        </aside>
      </div>`;
  }

  private readyStep(): string {
    const p = this.store.get();
    return `
      <div class="sf-ready">
        ${profileCard(p, { showRank: true })}
        ${this.setPickerHTML()}
        <p class="sf-ready-text">${esc(t('setup.readyText'))}</p>
        <div class="sf-ready-actions">
          <div class="sf-ready-buttons">
            ${this.deps.lesson ? plate(t('setup.firstLesson'), { act: 'lesson', icon: 'bulb', gold: true }) : ''}
            ${plate(t('setup.startMatch'), { act: 'play', icon: 'swords', gold: !this.deps.lesson })}
            ${plate(t('setup.customize'), { act: 'customize', icon: 'sparkle' })}
          </div>
          <button class="link-quiet sf-ready-menu" data-act="menu">${esc(t('game.menu'))}</button>
        </div>
      </div>`;
  }

  /** The starter set the profile plays with (Ivory & Ebony until the player picks another one). */
  private currentSet(): StarterSetId | null {
    const id = this.store.get().look.pieces;
    return isStarterSet(id) ? id : null;
  }

  /** Ready screen: choose one of the three free starter piece sets (saved at once). */
  private setPickerHTML(): string {
    const current = this.currentSet();
    // with a civilization set chosen elsewhere none is checked; the first card still takes focus
    const focusId = current ?? DEFAULT_PIECE_SET;
    const card = (id: StarterSetId) => {
      const on = id === current;
      const need = this.setLevel(id);
      const row = (c: 'w' | 'b') => `<span class="sf-set-row side-${c === 'w' ? 'white' : 'black'}">${SET_SAMPLES.map((r) => `<img src="${pieceAsset(id, r, c)}" alt="" draggable="false">`).join('')}</span>`;
      return `<button type="button" class="sf-set ${on ? 'selected' : ''} ${need ? 'locked' : ''}" role="radio" aria-checked="${on}" ${need ? 'aria-disabled="true"' : ''} tabindex="${id === focusId ? 0 : -1}" data-piece-set="${id}" aria-describedby="sf-set-${id}-desc">
          <span class="sf-set-check" aria-hidden="true">${icon(need ? 'lock' : 'check')}</span>
          <span class="sf-set-art" aria-hidden="true">${row('w')}${row('b')}</span>
          <span class="sf-set-name">${esc(pieceSetName(id))}</span>
          <small class="sf-set-desc" id="sf-set-${id}-desc">${need ? `<b class="sf-set-lock">${esc(t('setup.setLocked', { n: need }))}</b> ` : ''}${esc(t(`pieceSet.${id}.desc`))}</small>
        </button>`;
    };
    return `<section class="sf-sets" aria-labelledby="sf-sets-title">
        <h3 class="sf-sets-title" id="sf-sets-title">${esc(t('setup.setsTitle'))}</h3>
        <div class="sf-sets-grid" role="radiogroup" aria-labelledby="sf-sets-title">${STARTER_SETS.map(card).join('')}</div>
        <p class="sf-sets-note" role="status" aria-live="polite">${current ? esc(t('setup.setsSelected', { set: pieceSetName(current) })) : esc(t('setup.setsHint'))}</p>
      </section>`;
  }

  /** The player level a starter set still needs (0 when it is open). */
  private setLevel(id: StarterSetId): number {
    const c = choiceOf('pieces', id);
    return c && !isChoiceOpen(c, this.store.get().progress) ? (c.level ?? 0) : 0;
  }

  /** Save the chosen starter set in the profile's look and update the cards in place (focus stays). */
  private setPieceSet(id: StarterSetId): void {
    const need = this.setLevel(id);
    if (need) {
      // a level-locked set is shown but cannot be chosen yet
      const note = this.el.querySelector('.sf-sets-note');
      if (note) note.textContent = t('setup.setLockedNote', { set: pieceSetName(id), n: need });
      return;
    }
    const p = this.store.get();
    if (p.look.pieces !== id) this.store.save({ ...p, look: { ...p.look, pieces: id } } as Profile);
    this.el.querySelectorAll<HTMLElement>('[data-piece-set]').forEach((b) => {
      const on = b.dataset.pieceSet === id;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const note = this.el.querySelector('.sf-sets-note');
    if (note) note.textContent = t('setup.setsSelected', { set: pieceSetName(id) });
  }

  // ───────────────────────── behaviour ─────────────────────────

  private setCiv(civ: CivilizationId): void {
    if (civ === this.draft.civ) return;
    const before = this.draft.avatarId;
    const { avatarId, changed } = avatarForCiv(civ, before);
    this.draft = normalize({ ...this.draft, civ, avatarId });
    if (changed) {
      const name = findById(AVATARS, avatarId)?.name ?? t('setup.emblemAvatar');
      this.notice = t('setup.avatarSwitched', { avatar: name, civ: t(civilizations.get(civ).nameKey) });
    }
    this.paint();
    this.el.querySelector<HTMLElement>(`[data-civ-pick="${civ}"]`)?.focus({ preventScroll: true });
  }

  private validate(): boolean {
    const err = usernameError(this.draft.username);
    this.error = err ? t(err) : '';
    return !this.error;
  }

  /** Under the name: an account's cannot be changed once it is saved. */
  private nameHint(): string {
    return t(this.deps.nameFixed ? 'profile.nameFixed' : this.deps.provider ? 'setup.nameOnce' : 'profile.usernameHint');
  }

  private onInput(e: Event): void {
    const input = e.target as HTMLInputElement;
    if (input.id !== 'profile-username' || this.deps.nameFixed) return;
    this.draft.username = input.value;
    if (this.error && !usernameError(input.value)) {
      this.error = '';
      const msg = this.el.querySelector<HTMLElement>('#username-msg')!;
      msg.textContent = this.nameHint();
      msg.classList.remove('is-error');
      input.removeAttribute('aria-invalid');
    }
    this.el.querySelector('[data-role="card"]')!.innerHTML = profileCard(this.draft);
  }

  private onKey(e: KeyboardEvent): void {
    // arrow keys move between radio cards
    const card = (e.target as HTMLElement).closest<HTMLElement>('[role="radio"]');
    if (!card || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const group = [...card.parentElement!.querySelectorAll<HTMLElement>('[role="radio"]')];
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    // locked (aria-disabled) choices are skipped, as in a native radio group
    let i = group.indexOf(card);
    do i = (i + step + group.length) % group.length;
    while (group[i].getAttribute('aria-disabled') === 'true' && group[i] !== card);
    const next = group[i];
    e.preventDefault();
    next.click();
    // the civilization step repaints, so look the card up again
    const d = next.dataset;
    this.el.querySelector<HTMLElement>(d.civPick ? `[data-civ-pick="${d.civPick}"]` : d.pieceSet ? `[data-piece-set="${d.pieceSet}"]` : `[data-avatar="${d.avatar}"]`)?.focus({ preventScroll: true });
  }

  private async onClick(e: Event): Promise<void> {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-civ-pick],[data-avatar],[data-piece-set],[data-act],[data-goto],[data-lang]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const ds = el.dataset;
    if (ds.lang === 'tr' || ds.lang === 'en') return this.setLang(ds.lang);
    if (ds.civPick) return this.setCiv(ds.civPick as CivilizationId);
    if (ds.pieceSet && isStarterSet(ds.pieceSet)) return this.setPieceSet(ds.pieceSet);
    if (ds.avatar !== undefined) {
      this.avatarTouched = true;
      this.notice = '';
      this.draft = normalize({ ...this.draft, avatarId: ds.avatar || null });
      this.el.querySelectorAll<HTMLElement>('.avatar-choice').forEach((b) => {
        const on = b.dataset.avatar === ds.avatar;
        b.classList.toggle('selected', on);
        b.setAttribute('aria-checked', String(on));
      });
      this.el.querySelector('.sf-notice')?.remove();
      this.el.querySelector('[data-role="card"]')!.innerHTML = profileCard(this.draft);
      return;
    }
    if (ds.goto !== undefined) {
      this.step = Number(ds.goto) as Step;
      return this.paint();
    }
    switch (ds.act) {
      case 'next':
        // a sensible avatar default the first time the identity step opens
        if (!this.avatarTouched && !this.draft.avatarId) this.draft = normalize({ ...this.draft, avatarId: defaultAvatar(this.draft.civ) });
        this.step = 1;
        this.paint();
        this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
        return;
      case 'back':
        this.step = 0;
        this.notice = '';
        return this.paint();
      case 'create': {
        if (this.creating) return;
        if (!this.validate()) {
          this.paint();
          this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
          return;
        }
        this.creating = true;
        (el as HTMLButtonElement).disabled = true;
        if (this.deps.takeName && !this.deps.nameFixed) {
          this.draft.username = cleanUsername(this.draft.username);
          const refused = await this.deps.takeName(this.draft.username);
          if (!this.el.isConnected) return; // left meanwhile
          if (refused) {
            this.creating = false;
            this.error = t(refused);
            this.paint();
            this.el.querySelector<HTMLInputElement>('#profile-username')?.focus();
            return;
          }
        }
        // a new profile keeps the classic look (board, hall, pieces); civilization looks open with MMR
        this.store.save({ ...this.draft, onboarded: true });
        this.deps.created?.();
        this.step = 2;
        this.paint();
        this.el.querySelector<HTMLElement>('[data-act="play"]')?.focus();
        return;
      }
      case 'sign-in-screen':
        return this.deps.back?.();
      case 'play':
        return this.deps.play();
      case 'lesson':
        return this.deps.lesson?.();
      case 'customize':
        return this.deps.customize();
      case 'close':
        if (this.step < 2) return; // no profile yet: the app bar leads nowhere until it is created
        return this.deps.menu();
      case 'menu':
        return this.deps.menu();
    }
  }
}
