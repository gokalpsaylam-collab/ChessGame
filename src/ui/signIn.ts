/**
 * Signing in with Google or Apple, shared by the first-launch screen (WelcomeView) and the account window:
 * which providers can be used, the provider's page (a popup on the web, the system browser in the apps) and
 * asking the server how it went until it ends. Also the provider buttons and the "finish over there" box.
 */
import { t, getLanguage } from '../i18n/i18n';
import type { ApiResult, OAuthPoll, OnlineClient, SignInProvider } from '../online/OnlineClient';
import { isNative } from '../platform/native';
import { esc, icon } from './kit';

/** How long a sign-in attempt is waited for, and how often it is asked about. */
const SIGN_IN_WAIT_MS = 10 * 60_000;
const POLL_MS = 1500;

/** The providers' marks, as their sign-in button guidelines ask (Google's four-colour G, Apple's logo). */
const GOOGLE_MARK = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
const APPLE_MARK = `<svg viewBox="0 0 384 512" aria-hidden="true"><path fill="currentColor" d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>`;
export const MARK: Record<SignInProvider, string> = { google: GOOGLE_MARK, apple: APPLE_MARK };

export const providerName = (p: SignInProvider): string => (p === 'google' ? 'Google' : 'Apple');

/** A server error code as a sentence. */
export function signInError(code: string): string {
  const key = `account.err.${code}`;
  const text = t(key);
  return text === key ? t('account.err.generic') : text;
}

export interface SignInHost {
  /** Something shown changed. */
  paint(): void;
  /** The sign-in ended: how, or the error code ('cancelled' when the player turned back there). */
  ended(r: ApiResult<OAuthPoll>): void;
}

export class SignInFlow {
  /** Which providers the server offers (null: not known yet). */
  providers: ApiResult<Record<SignInProvider, boolean>> | null = null;
  /** A sign-in under way on the provider's page. */
  pending: { provider: SignInProvider; id: string; popup: Window | null; until: number; timer: number } | null = null;
  private closed = false;

  constructor(
    private client: OnlineClient,
    private host: SignInHost,
  ) {}

  dispose(): void {
    this.closed = true;
    this.stop();
  }

  stop(): void {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending = null;
  }

  canUse(provider: SignInProvider): boolean {
    return !this.pending && !!this.providers?.ok && this.providers.body[provider];
  }

  /** Opens the provider's page and waits for its answer. Call it from the click itself; `run` wraps the request (busy state).
   *  `link`: connects the provider to the account signed in to. Returns the error code when it could not start. */
  async start(provider: SignInProvider, run: <T>(p: Promise<ApiResult<T>>) => Promise<ApiResult<T>>, link = false): Promise<string | null> {
    const app = isNative();
    // the popup opens on the click itself (browsers block one opened later), then goes to the provider
    const popup = app ? null : window.open('', 'cc-signin', 'popup,width=480,height=680');
    if (!app && !popup) return 'popup_blocked';
    const r = await run(this.client.startSignIn(provider, app ? 'app' : 'web', getLanguage() === 'tr' ? 'tr' : 'en', link));
    if (!r.ok || this.closed) {
      popup?.close();
      return r.ok ? null : r.error;
    }
    if (popup) popup.location.href = r.body.url;
    else window.open(r.body.url, '_blank');
    this.pending = { provider, id: r.body.id, popup, until: Date.now() + SIGN_IN_WAIT_MS, timer: 0 };
    this.host.paint();
    this.pending.timer = window.setTimeout(() => void this.poll(), POLL_MS);
    return null;
  }

  private async poll(closedOnce = false): Promise<void> {
    const p = this.pending;
    if (!p) return;
    const r = await this.client.pollSignIn(p.id);
    if (this.pending !== p) return;
    if (!r.ok || r.body.result !== 'pending') {
      this.stop();
      return this.host.ended(r);
    }
    // the popup was closed before the provider answered: one more look, then stop waiting
    const closed = !!p.popup && p.popup.closed;
    if ((closed && closedOnce) || Date.now() > p.until) {
      this.stop();
      return this.host.paint();
    }
    p.timer = window.setTimeout(() => void this.poll(closed), closed ? 1200 : POLL_MS);
  }

  /** Why a provider cannot be used right now ('' when both can). */
  statusText(): string {
    const p = this.providers;
    if (p === null) return t('account.loading');
    if (!p.ok) return signInError(p.error);
    if (!p.body.apple && !p.body.google) return t('account.err.accounts_unavailable');
    return !p.body.apple ? t('account.appleUnavailable') : !p.body.google ? t('account.googleUnavailable') : '';
  }

  buttonsHTML(disabled: boolean): string {
    const methods = this.providers?.ok ? this.providers.body : null;
    return `<div class="sso">${(['apple', 'google'] as const)
      .map((x) => `<button class="sso-btn sso-${x}" data-act="sign-in" data-provider="${x}" ${methods?.[x] && !disabled ? '' : 'disabled'}>${MARK[x]}<span>${esc(t(`account.continueWith.${x}`))}</span></button>`)
      .join('')}</div>`;
  }

  waitHTML(): string {
    const p = this.pending!;
    return `<div class="sso-wait" role="status"><span class="sso-spin" aria-hidden="true"></span><p>${esc(t(p.popup ? 'account.waitPopup' : 'account.waitBrowser').replace('{provider}', providerName(p.provider)))}</p>
          <button class="w-link" data-act="sign-in-cancel">${icon('close')}<span>${esc(t('common.cancel'))}</span></button></div>`;
  }
}
