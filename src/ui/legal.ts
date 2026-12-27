/**
 * Links to the privacy policy, the terms of use and the support page (static pages in public/legal, in Turkish and English).
 * On the web they sit next to the game; a native build points at the public web address when one is set,
 * so the page opens in the system browser, and otherwise at its own bundled copy.
 */
import { getLanguage, t } from '../i18n/i18n';
import { isNative, publicWebUrl } from '../platform/native';
import { icon } from './icons';
import { esc } from './kit';

export type LegalPage = 'privacy' | 'terms' | 'support' | 'refunds' | 'pricing';

const FILES: Record<'tr' | 'en', Record<LegalPage, string>> = {
  tr: { privacy: 'gizlilik.html', terms: 'kosullar.html', support: 'destek.html', refunds: 'fiyat-iade.html', pricing: 'fiyat.html' },
  en: { privacy: 'privacy.html', terms: 'terms.html', support: 'support.html', refunds: 'refunds.html', pricing: 'pricing.html' },
};

/** Address of a legal page in the current language. */
export function legalUrl(page: LegalPage): string {
  const file = `legal/${FILES[getLanguage() === 'tr' ? 'tr' : 'en'][page]}`;
  const base = inApp() ? publicWebUrl().replace(/\/+$/, '') : '';
  return base ? `${base}/${file}` : `./${file}`;
}

/** A native or desktop build (not a page served over http). */
export const inApp = () => isNative() || !/^https?:$/.test(location.protocol);

/** On the web a new tab; in an app the system browser when the page is on the web, else the bundled copy in place (it links back). */
const link = (page: LegalPage, label: string, inner = esc(label)) => {
  const url = legalUrl(page);
  const target = /^https?:\/\//.test(url) || !inApp() ? ' target="_blank" rel="noopener"' : '';
  return `<a class="legal-link" href="${esc(url)}"${target} data-legal="${page}">${inner}</a>`;
};

const BADGE_ICONS = { privacy: 'shield', support: 'chat', terms: 'book', refunds: 'shop', pricing: 'shop' } as const;

/** "Pricing and refunds" as a plain link in the shop; empty in the apps, whose stores have their own prices and refunds. */
export const refundsLink = (): string => (inApp() ? '' : link('refunds', t('legal.refunds')));

/** Privacy policy, Support, Terms of use as equal recessed badges in one row (stacked on a phone); on the web also
 *  Pricing and refunds, two by two. */
export function legalLinks(): string {
  const badge = (page: LegalPage, key: string) => link(page, t(key), `${icon(BADGE_ICONS[page])}<span>${esc(t(key))}</span>`);
  return `<nav class="legal-links" aria-label="${esc(t('legal.nav'))}">${badge('privacy', 'legal.privacy')}${badge('support', 'legal.support')}${badge('terms', 'legal.terms')}${inApp() ? '' : badge('refunds', 'legal.refunds')}</nav>`;
}

/** The site's menu at the top of the web page: the game, its price and the policies are one click away from the first screen. */
export function siteNav(): string {
  if (inApp()) return '';
  return `<nav class="wl-nav" aria-label="${esc(t('about.nav'))}"><button type="button" class="legal-link" data-act="about">${esc(t('about.navGame'))}</button>${link('pricing', t('legal.pricing'))}${link('refunds', t('about.refunds'))}${link('support', t('legal.support'))}${link('terms', t('legal.terms'))}${link('privacy', t('legal.privacy'))}</nav>`;
}

/** What is sold and its price on the first screen itself, as a link to the product page; empty in the apps. */
export const priceLine = (price: string): string => (inApp() ? '' : `<p class="wl-price">${link('pricing', t('about.price', { price }))}</p>`);

/** What the game is and what is sold, under the first screen of the web page: a visitor (and the payment provider's
 *  review) sees the product before signing in. Not in the apps, whose store page says it. index.html says the same without scripts. */
export function aboutHTML(banners: string, price: string, opensSoon: boolean): string {
  if (inApp()) return '';
  const list = (keys: string[]) => `<ul>${keys.map((k) => `<li>${icon('check')}<span>${esc(t(k))}</span></li>`).join('')}</ul>`;
  const page = (p: LegalPage, key: string) => link(p, t(key));
  return `<section class="wl-about" aria-labelledby="wl-about-h"><div class="wl-about-in">
    <h2 id="wl-about-h">${esc(t('about.title'))}</h2>
    <p class="wl-lead">${esc(t('about.lead'))}</p>
    <div class="wl-offers">
      <article class="wl-offer"><header><h3>${esc(t('about.game'))}</h3><b>${esc(t('about.free'))}</b></header><img class="wl-shot" src="${(import.meta.env?.BASE_URL ?? './') + 'assets/ui/menu/match.webp'}" width="900" height="480" loading="lazy" alt="${esc(t('about.shot'))}">${list(['about.game1', 'about.game2', 'about.game3', 'about.game4'])}</article>
      <article class="wl-offer wl-paid"><header><h3>${esc(t('shop.pack'))}</h3><b>${esc(price)}</b></header>
        <div class="shop-banners" aria-hidden="true">${banners}</div>
        <p>${esc(t('about.pack'))}</p>${list(['about.pack1', 'about.pack2', 'about.pack3', 'about.pack4'])}<p class="wl-see">${page('pricing', 'about.see')}</p>${opensSoon ? `<p class="wl-soon">${esc(t('about.soon'))}</p>` : ''}</article>
    </div>
    <nav class="wl-foot" aria-label="${esc(t('legal.nav'))}">${page('pricing', 'legal.pricing')}${page('refunds', 'about.refunds')}${page('terms', 'legal.terms')}${page('privacy', 'legal.privacy')}${page('support', 'legal.support')}</nav>
    <p class="wl-maker">${esc(t('about.maker'))} · <a class="legal-link" href="mailto:chesscivilizations@gmail.com">chesscivilizations@gmail.com</a></p>
  </div></section>`;
}

/** The sign-up note: by creating an account you accept the terms and have read the privacy policy. */
export function signUpConsent(): string {
  const text = esc(t('legal.consent'))
    .replace('{terms}', link('terms', t('legal.termsLink')))
    .replace('{privacy}', link('privacy', t('legal.privacyLink')));
  return `<p class="lb-hint legal-consent">${text}</p>`;
}
