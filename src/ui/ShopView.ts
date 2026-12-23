/**
 * The shop: one pack, the civilization change ($2.99). It is bought in the iPhone app (App Store); a change that
 * was bought and not used yet is on the server and can be used here too. Everything a player needs is said on the
 * screen: what changes, what stays, that it works once. The same screen in the Unity app: unity/…/App/ShopScreen.cs.
 */
import { civilizations, type CivilizationId } from '../civ/CivilizationManager';
import { assets } from '../assets/AssetManager';
import { t } from '../i18n/i18n';
import { cloud } from '../online/cloudSync';
import type { OnlineClient } from '../online/OnlineClient';
import { isNative } from '../platform/native';
import { profiles } from '../profile/ProfileStore';
import { civCardsHTML, pieceRowHTML } from './civPicker';
import { h, esc, icon } from './kit';
import { appBar, footBar, plate, sectionHead, windowHead } from './window';
import { keepScroll } from './keepScroll';

/** Shown where the store's own price is not known (the App Store shows it in the player's currency). */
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

export class ShopView {
  private el!: HTMLElement;
  private state: 'loading' | 'ready' | 'offline' = 'loading';
  private credits = 0;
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
    const r = await this.deps.client.shop();
    if (this.disposed) return;
    // a device that never went online has no session, so nothing bought either
    this.state = r.ok || r.error === 'no_session' ? 'ready' : 'offline';
    this.credits = r.ok ? r.body.credits : 0;
    this.paint();
  }

  private async use(): Promise<void> {
    const civ = this.pick;
    if (!civ || this.busy) return;
    const names = { from: t(civilizations.get(profiles.get().civ).nameKey), to: t(civilizations.get(civ).nameKey) };
    if (!(await this.deps.confirm(t('shop.confirm', names))) || this.disposed) return;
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
        ${isNative() ? '' : `<div class="shop-price"><b>${esc(PACK_PRICE)}</b><span>${esc(t('shop.perChange'))}</span></div>`}
      </article>`;
    const owned =
      this.state === 'offline'
        ? `<p class="shop-own shop-problem" role="alert">${icon('alert')}<span>${esc(t('shop.offline'))}</span><button class="w-link" data-act="retry">${esc(t('menu.retry'))}</button></p>`
        : has
          ? `<p class="shop-own shop-has">${icon('sparkle')}<span>${esc(t('shop.credits', { n: this.credits }))}</span></p>`
          : this.state === 'loading'
            ? `<p class="shop-own"><span>${esc(t('shop.loading'))}</span></p>`
            : `<p class="shop-own">${icon('alert')}<span>${esc(t(isNative() ? 'shop.whereNative' : 'shop.where'))}</span></p>`;
    const status = this.error
      ? `<b class="shop-err">${esc(this.error)}</b>`
      : guest
        ? `<b>${esc(t('shop.guest'))}</b><span>${esc(t('shop.guestNote'))} <button class="w-link" data-act="account">${esc(t('shop.signIn'))}</button></span>`
        : `<b>${esc(t('shop.account'))}</b><span>${esc(t('shop.accountNote'))}</span>`;
    const cta = plate(this.busy ? t('shop.busy') : t('shop.use'), { act: 'use', gold: true, icon: 'swap', attrs: has && pick && !this.busy ? '' : 'disabled' });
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
