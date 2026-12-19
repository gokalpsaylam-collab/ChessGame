/**
 * Links to the privacy policy, the terms of use and the support page (static pages in public/legal, in Turkish and English).
 * On the web they sit next to the game; a native build points at the public web address when one is set,
 * so the page opens in the system browser, and otherwise at its own bundled copy.
 */
import { getLanguage, t } from '../i18n/i18n';
import { isNative, publicWebUrl } from '../platform/native';
import { esc } from './kit';

export type LegalPage = 'privacy' | 'terms' | 'support';

const FILES: Record<'tr' | 'en', Record<LegalPage, string>> = {
  tr: { privacy: 'gizlilik.html', terms: 'kosullar.html', support: 'destek.html' },
  en: { privacy: 'privacy.html', terms: 'terms.html', support: 'support.html' },
};

/** Address of a legal page in the current language. */
export function legalUrl(page: LegalPage): string {
  const file = `legal/${FILES[getLanguage() === 'tr' ? 'tr' : 'en'][page]}`;
  const base = inApp() ? publicWebUrl().replace(/\/+$/, '') : '';
  return base ? `${base}/${file}` : `./${file}`;
}

/** A native or desktop build (not a page served over http). */
const inApp = () => isNative() || !/^https?:$/.test(location.protocol);

/** On the web a new tab; in an app the system browser when the page is on the web, else the bundled copy in place (it links back). */
const link = (page: LegalPage, label: string) => {
  const url = legalUrl(page);
  const target = /^https?:\/\//.test(url) || !inApp() ? ' target="_blank" rel="noopener"' : '';
  return `<a class="legal-link" href="${esc(url)}"${target} data-legal="${page}">${esc(label)}</a>`;
};

/** "Privacy policy · Terms of use · Support" as a small line of links. */
export function legalLinks(): string {
  const dot = '<span aria-hidden="true">·</span>';
  return `<p class="legal-links">${link('privacy', t('legal.privacy'))}${dot}${link('terms', t('legal.terms'))}${dot}${link('support', t('legal.support'))}</p>`;
}

/** The sign-up note: by creating an account you accept the terms and have read the privacy policy. */
export function signUpConsent(): string {
  const text = esc(t('legal.consent'))
    .replace('{terms}', link('terms', t('legal.termsLink')))
    .replace('{privacy}', link('privacy', t('legal.privacyLink')));
  return `<p class="lb-hint legal-consent">${text}</p>`;
}
