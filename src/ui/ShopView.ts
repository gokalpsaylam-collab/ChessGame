/**
 * The shop: one pack, the civilization change ($2.99). On the web page it is bought here (Paddle's checkout, when the
 * server has one), in the phone apps through their stores; a change that was bought and not used yet is on the server
 * and can be used here too. Everything a player needs is said on the
 * screen: what changes, what stays, that it works once. The same screen in the Unity app: unity/…/App/ShopScreen.cs.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { getLanguage, t } from '../i18n/i18n';
import { cloud } from '../online/cloudSync';
import type { OnlineClient } from '../online/OnlineClient';
import { isNative } from '../platform/native';
import { buyOnWeb, type PaddleSetup } from '../online/webCheckout';
import { profiles } from '../profile/ProfileStore';
import { civCardsHTML, pieceRowHTML } from './civPicker';
import { h, esc, icon, isDesktopShell } from './kit';
import { refundsLink } from './legal';
import { appBar, footBar, plate, sectionHead, windowHead } from './window';
import { keepScroll } from './keepScroll';

/** Shown where the store's own price is not known (the stores show it in the player's currency). */
export const PACK_PRICE = '$2.99';

export interface ShopDeps {
  client: OnlineClient;
  toast(message: string): void;
  confirm(message: string): Promise<boolean>;
  account(): void;
  back(): void;
  menu(): void;
  /** The civilization changed: the rest of the game follows. */
  changed(): void;
}

/** Paid on the web and not confirmed yet (also when the shop is left and opened again): nobody is asked to pay twice. */
let paidAt = 0;
const awaiting = () => paidAt > 0 && Date.now() - paidAt < 30 * 60_000;

export class ShopView {
  private el!: HTMLElement;
  private state: 'loading' | 'ready' | 'offline' = 'loading';
  private credits = 0;
  /** The web page's checkout, when this server sells here. */
  private paddle: PaddleSetup | null = null;
  private android = false;
  private pick: CivilizationId | null = null;
  private busy = false;
  private error = '';
  private disposed = false;

  constructor(private deps: ShopDeps) {}

  render(): HTMLElement {
    this.el = h('section', 'win shop-screen');
    this.el.addEventListener('click', (e) => void this.onClick(e));
    this.paint();
    void this.load();
    return this.el;
  }

  dispose(): void {
    this.disposed = true;
  }

  private async load(): Promise<void> {
    this.state = 'loading';
    this.paint();
    const [r, web] = await Promise.all([this.deps.client.shop(), this.deps.client.webShop()]);
    if (this.disposed) return;
    this.paddle = isNative() || isDesktopShell() ? null : web.paddle;
    this.android = web.google || (r.ok && !!r.body.google);
    // a device that never went online has no session, so nothing bought either
    this.state = r.ok || r.error === 'no_session' ? 'ready' : 'offline';
    this.credits = r.ok ? r.body.credits : 0;
    if (this.credits > 0) paidAt = 0;
    this.paint();
  }

  /** Buys one change for the chosen civilization and applies it once the server has been told of the payment. */
  private async buy(): Promise<void> {
    const civ = this.pick;
    if (!civ || this.busy || !this.paddle) return;
    const { client } = this.deps;
    const fail = (key: string) => {
      this.busy = false;
      this.error = t(key);
      if (!this.disposed) this.paint();
    };
    this.busy = true;
    this.error = '';
    this.paint();
    const p = profiles.get();
    if (!(await client.ensureSession(p.username || t('game.you'), p.civ, p.avatarId)) || !client.me) return fail('shop.buyFailed');
    if (this.disposed) return;
    const result = await buyOnWeb(this.paddle, client.me.id, getLanguage());
    if (result === 'failed') return fail('shop.buyFailed');
    if (result === 'closed') {
      this.busy = false;
      if (!this.disposed) this.paint();
      return;
    }
    paidAt = Date.now();
    // Paddle's word reaches the server within seconds as a rule
    for (let i = 0; i < 20 && !this.disposed; i++) {
      const r = await client.shop();
      if (r.ok && r.body.credits > 0) {
        paidAt = 0;
        this.credits = r.body.credits;
        this.busy = false;
        return this.use(true);
      }
      await new Promise((next) => setTimeout(next, 1500));
    }
    this.busy = false;
    if (!this.disposed) this.paint();
  }

  /** `bought`: the player has just bought it for this civilization, which was the question. */
  private async use(bought = false): Promise<void> {
    const civ = this.pick;
    if (!civ || this.busy) return;
    const names = { from: t(civilizations.get(profiles.get().civ).nameKey), to: t(civilizations.get(civ).nameKey) };
    if (!bought && !(await this.deps.confirm(t('shop.confirm', names)))) return;
    if (this.disposed) return;
    this.busy = true;
    this.error = '';
    this.paint();
    const r = await this.deps.client.changeCivilization(civ);
    this.busy = false;
    // same_civ: an earlier try went through and only its answer was lost
    if (r.ok || r.error === 'same_civ') {
      cloud.takeCivilization(civ);
      this.deps.changed();
      this.deps.toast(t('shop.done', { civ: names.to }));
      this.pick = null;
      if (!this.disposed) await this.load();
      return;
    }
    const key = r.error === 'no_credit' ? 'shop.noCredit' : r.error === 'finish_match_first' ? 'shop.inMatch' : 'shop.failed';
    this.error = t(key);
    if (r.error === 'no_credit') this.credits = 0;
    if (!this.disposed) this.paint();
  }

  private async onClick(e: MouseEvent): Promise<void> {
    const target = e.target as HTMLElement;
    const civ = target.closest<HTMLElement>('[data-civ-pick]')?.dataset.civPick as CivilizationId | undefined;
    if (civ && !this.busy) {
      this.pick = civ;
      this.error = '';
      return this.paint(`[data-civ-pick="${civ}"]`);
    }
    const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'back') this.deps.back();
    if (act === 'close') this.deps.menu();
    if (act === 'account') this.deps.account();
    if (act === 'retry') void this.load();
    if (act === 'use') void this.use();
    if (act === 'buy') void this.buy();
  }

  private paint(focus?: string): void {
    if (this.el) keepScroll(this.el, () => this.draw(focus));
  }

  private draw(focus?: string): void {
    const now = profiles.get().civ;
    const pick = this.pick;
    const guest = !this.deps.client.account;
    const banners = civilizations
      .all()
      .map((c) => assets.civImage(c.id, 'cloth') ?? assets.civImage(c.id, 'banner'))
      .map((src) => (src ? `<img src="${src}" alt="" draggable="false">` : ''))
      .join('');
    const has = this.credits > 0;
    const line = (what: string) => `<li>${icon('check')}<span>${esc(t(what))}</span></li>`;
    const pack = `<article class="shop-pack">
        <div class="shop-banners" aria-hidden="true">${banners}</div>
        <div class="shop-pack-text">
          <h3 class="w-h">${esc(t('shop.pack'))}</h3>
          <p>${esc(t('shop.packNote'))}</p>
          <ul class="shop-points">${line('shop.point.once')}${line('shop.point.keep')}${line('shop.point.rules')}</ul>
        </div>
        ${isNative() ? '' : `<div class="shop-price"><b>${esc(PACK_PRICE)}</b><span>${esc(t('shop.perChange'))}</span>${refundsLink()}</div>`}
      </article>`;
    const owned =
      this.state === 'offline'
        ? `<p class="shop-own shop-problem" role="alert">${icon('alert')}<span>${esc(t('shop.offline'))}</span><button class="w-link" data-act="retry">${esc(t('menu.retry'))}</button></p>`
        : has
          ? `<p class="shop-own shop-has">${icon('sparkle')}<span>${esc(t('shop.credits', { n: this.credits }))}</span></p>`
          : this.state === 'loading'
            ? `<p class="shop-own"><span>${esc(t('shop.loading'))}</span></p>`
            : awaiting() && !this.busy
              ? `<p class="shop-own shop-has" role="status">${icon('sparkle')}<span>${esc(t('shop.paidWait'))}</span><button class="w-link" data-act="retry">${esc(t('shop.check'))}</button></p>`
              : `<p class="shop-own">${icon(this.paddle ? 'sparkle' : 'alert')}<span>${esc(t(this.paddle ? 'shop.buyNote' : isNative() ? 'shop.whereNative' : this.android ? 'shop.whereApps' : 'shop.where'))}${this.paddle && guest ? ` ${esc(t('shop.buyGuest'))}` : ''}</span></p>`;
    const status = this.error
      ? `<b class="shop-err">${esc(this.error)}</b>`
      : guest
        ? `<b>${esc(t('shop.guest'))}</b><span>${esc(t('shop.guestNote'))} <button class="w-link" data-act="account">${esc(t('shop.signIn'))}</button></span>`
        : `<b>${esc(t('shop.account'))}</b><span>${esc(t('shop.accountNote'))}</span>`;
    const sells = !!this.paddle && !has && this.state === 'ready' && (this.busy || !awaiting());
    const cta = plate(this.busy ? t(sells ? 'shop.buying' : 'shop.busy') : sells ? t('shop.buy', { price: PACK_PRICE }) : t('shop.use'), {
      act: sells ? 'buy' : 'use',
      gold: true,
      icon: 'swap',
      attrs: (has || sells) && pick && !this.busy ? '' : 'disabled',
    });
    this.el.innerHTML = `
      ${appBar(t('shop.title'))}
      <div class="w-window shop-window">
        ${windowHead(t('shop.kicker'), t('shop.title'))}
        <div class="w-body shop-body" aria-busy="${this.busy || this.state === 'loading'}">
          ${pack}
          ${owned}
          ${sectionHead(t('shop.newKicker'), t('shop.new'), t('shop.now', { civ: t(civilizations.get(now).nameKey) }))}
          <div class="shop-civs">${civCardsHTML(pick ?? now, false, now)}</div>
          ${pieceRowHTML(pick ?? now)}
        </div>
        ${footBar(status, `${plate(t('common.back'), { act: 'back', icon: 'back' })}${cta}`)}
      </div>`;
    if (focus) this.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }
}
