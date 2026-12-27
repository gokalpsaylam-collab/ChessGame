/**
 * The first screen of a new player, right after the opening film: enter with Apple, with Google, or as a guest.
 *
 *   guest                          → the profile form (SetupView)
 *   a new account                  → the profile form; the profile is saved to the account
 *   an account that has a profile  → it is loaded, straight to the main menu
 *
 * The guest button never waits for the server, so the game also starts offline. The same screen in the Unity
 * app: unity/…/App/WelcomeScreen.cs.
 */
import { applyLanguage, getLanguage, LANGUAGE_NAMES, t, type Lang } from '../i18n/i18n';
import { cloud } from '../online/cloudSync';
import type { ApiResult, OAuthPoll, OnlineClient, SignInProvider } from '../online/OnlineClient';
import { DEFAULT_THEME, findTheme, themeImage } from '../profile/menuThemes';
import { settings } from '../settings/SettingsManager';
import { h, esc, icon } from './kit';
import { introWanted, playIntro } from './intro';
import { aboutHTML, inApp, priceLine, signUpConsent, siteNav } from './legal';
import { assets } from '../assets/AssetManager';
import { civilizations } from '../civ/CivilizationManager';
import { PACK_PRICE } from './shopPack';
import { signInError, SignInFlow } from './signIn';
import { keepScroll } from './keepScroll';

export interface WelcomeDeps {
  client: OnlineClient;
  /** On to the profile form; `name`: an account's name that has no profile yet. */
  profile(name?: string): void;
  menu(): void;
  toast(message: string): void;
}

export class WelcomeView {
  private el!: HTMLElement;
  private flow: SignInFlow;
  private busy = false;
  private loading = false;
  private loadFailed = false;
  private disposed = false;
  private error = '';
  /** The server says that the web page does not sell yet. */
  private opensSoon = false;

  constructor(private deps: WelcomeDeps) {
    this.flow = new SignInFlow(deps.client, { paint: () => this.paint(), ended: (r) => this.ended(r) });
  }

  render(): HTMLElement {
    this.el = h('section', 'welcome');
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.paint();
    void this.open();
    if (!inApp()) void this.deps.client.webShop().then((s) => {
      if (this.disposed || s.paddle || this.opensSoon) return;
      this.opensSoon = true;
      this.paint();
    });
    return this.el;
  }

  dispose(): void {
    this.disposed = true;
    this.flow.dispose();
  }

  /** Signed in earlier but left before the profile was made: go on from there; else which providers there are. */
  private async open(): Promise<void> {
    await this.deps.client.checkSession();
    if (this.disposed) return;
    if (this.deps.client.account) return this.enter();
    return this.loadProviders();
  }

  private async loadProviders(): Promise<void> {
    this.flow.providers = null;
    this.error = '';
    this.paint();
    const { client } = this.deps;
    // no socket yet: only the session the sign-in belongs to
    if (!client.me) await client.nameSession('Guest', 'turkish');
    const p = await client.providers();
    if (this.disposed) return;
    this.flow.providers = p;
    this.paint();
  }

  private async signIn(provider: SignInProvider): Promise<void> {
    if (this.busy || !this.flow.canUse(provider)) return;
    this.error = '';
    const err = await this.flow.start(provider, async (p) => {
      this.busy = true;
      this.paint();
      const r = await p;
      this.busy = false;
      return r;
    });
    if (this.disposed || err === null) return;
    this.error = signInError(err);
    this.paint();
  }

  private ended(r: ApiResult<OAuthPoll>): void {
    if (this.disposed) return;
    if (r.ok) return void this.enter();
    this.error = r.error === 'cancelled' ? '' : signInError(r.error);
    this.paint();
  }

  /** Signed in: the account's profile if it has one, else the profile form. */
  private async enter(): Promise<void> {
    this.loading = true;
    this.loadFailed = false;
    this.error = '';
    this.paint();
    const first = await cloud.loadFirst();
    if (this.disposed) return;
    this.loading = false;
    if (first === 'failed') {
      this.loadFailed = true;
      return this.paint();
    }
    if (first === 'restored') {
      this.deps.menu();
      return this.deps.toast(t('account.done.signed_in'));
    }
    const name = this.deps.client.me?.name;
    this.deps.profile(name && name !== 'Guest' ? name : undefined);
  }

  private onClick(e: Event): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-lang]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const lang = el.dataset.lang as Lang | undefined;
    if (lang) {
      if (lang === getLanguage()) return;
      settings.update({ language: lang });
      applyLanguage(lang);
      this.error = '';
      this.paint();
      this.el.querySelector<HTMLElement>(`[data-lang="${lang}"]`)?.focus({ preventScroll: true });
      return;
    }
    switch (el.dataset.act) {
      case 'guest':
        // a new visitor on the web has not seen the opening film yet
        if (!inApp() && introWanted(true)) void playIntro();
        return this.deps.profile();
      case 'sign-in':
        return void this.signIn(el.dataset.provider as SignInProvider);
      case 'sign-in-cancel':
        this.flow.stop();
        return this.paint();
      case 'retry-providers':
        return void this.loadProviders();
      case 'about':
        this.toAbout = Date.now() + 1000;
        return this.showAbout();
      case 'retry-load':
        return void this.enter();
    }
  }

  // ───────────────────────── layout ─────────────────────────

  private paint(): void {
    if (this.el) keepScroll(this.el, () => this.draw());
    // the server's answer drew the screen again on the way down: the scroll goes on (a moment later: the browser ends the
    // one under way together with any that starts at the same time)
    if (Date.now() < this.toAbout) setTimeout(() => this.showAbout(), 60);
  }

  private toAbout = 0;
  private showAbout(): void {
    this.el.querySelector('.wl-about')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  private draw(): void {
    if (this.disposed) return;
    const cur = getLanguage();
    const langs = (['tr', 'en'] as Lang[])
      .map((l) => `<button type="button" class="plate wl-lang${l === cur ? ' gold' : ''}" data-lang="${l}" lang="${l}" aria-pressed="${l === cur}" aria-label="${esc(LANGUAGE_NAMES[l])}"><span>${l.toUpperCase()}</span></button>`)
      .join('');
    const banners = civilizations
      .all()
      .map((c) => assets.civImage(c.id, 'cloth') ?? assets.civImage(c.id, 'banner'))
      .map((src) => (src ? `<img src="${src}" alt="" draggable="false">` : ''))
      .join('');
    this.el.innerHTML = `
      <img class="wl-art" decoding="sync" src="${esc(themeImage(findTheme(DEFAULT_THEME)!))}" alt="" draggable="false">
      <div class="wl-first">
      ${siteNav()}
      <div class="wl-langs" role="group" aria-label="${esc(t('settings.language'))}">${langs}</div>
      <header class="wl-brand">
        <img class="wl-crown" src="${(import.meta.env?.BASE_URL ?? './') + 'assets/ui/menu/crown.webp'}" alt="" draggable="false">
        <h1 lang="en"><span class="wl-chess">Chess</span> <span class="wl-civ">Civilizations</span></h1>
        <i class="wl-rule" aria-hidden="true"></i>
        <p>${esc(t('pw.tagline'))}</p>
        ${inApp() ? '' : `<p class="wl-what">${esc(t('about.what'))}</p>`}
        ${priceLine(PACK_PRICE)}
      </header>
      <div class="wl-dock"><i class="w-gem" aria-hidden="true"></i>
        <div class="wl-in">
          <h2>${esc(t('welcome.title'))}</h2>
          ${this.waysHTML()}
          <p class="wl-why">${esc(t('welcome.why'))}</p>
          ${signUpConsent()}
          ${inApp() ? '' : `<button class="w-link wl-more" data-act="about">${esc(t('about.more'))}</button>`}
        </div>
      </div>
      </div>
      ${aboutHTML(banners, PACK_PRICE, this.opensSoon)}`;
  }

  private waysHTML(): string {
    if (this.loading) return `<div class="sso-wait wl-loading" role="status"><span class="sso-spin" aria-hidden="true"></span><p>${esc(t('welcome.loading'))}</p></div>`;
    // while the providers are asked for there is nothing to read; only a real problem is said
    const problem = this.error || (this.flow.providers ? this.flow.statusText() : '');
    const ways = this.flow.pending
      ? this.flow.waitHTML()
      : this.loadFailed
        ? `<p class="wl-problem" role="alert">${esc(t('welcome.loadFailed'))}</p><button class="plate gold wl-wide" data-act="retry-load"><span>${esc(t('menu.retry'))}</span></button>`
        : `${this.flow.buttonsHTML(this.busy)}
          ${problem ? `<p class="wl-problem" role="alert">${esc(problem)}${this.error ? '' : ` <button class="w-link" data-act="retry-providers">${esc(t('menu.retry'))}</button>`}</p>` : ''}`;
    return `${ways}
      <div class="wl-or" aria-hidden="true"><span>${esc(t('welcome.or'))}</span></div>
      <button class="sso-btn wl-guest" data-act="guest" ${this.busy || this.flow.pending ? 'disabled' : ''}>${icon('user')}<span>${esc(t('welcome.guest'))}</span></button>`;
  }
}
