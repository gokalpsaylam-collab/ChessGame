/**
 * Sign in with Google and Sign in with Apple, through the providers' own web pages (OAuth 2.0 / OpenID Connect,
 * authorization-code flow). No password, e-mail code or phone number of ours: the provider proves who the player is.
 *
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   a "Web application" OAuth client in Google Cloud Console;
 *                                            authorised redirect URI: <PUBLIC_URL>/auth/google/callback
 *   APPLE_CLIENT_ID                          the Services ID (e.g. com.chesscivilizations.signin)
 *   APPLE_TEAM_ID, APPLE_KEY_ID              the developer team and the "Sign in with Apple" key
 *   APPLE_PRIVATE_KEY_FILE                   path to that key's .p8 file (readable by the server only)
 *                                            return URL: <PUBLIC_URL>/auth/apple/callback
 *   PUBLIC_URL                               the site, e.g. https://chesscivilization.com
 *
 * A provider without its settings is unavailable (its button stays visible). The ID token comes straight from the provider's
 * token endpoint over TLS, so its claims are trusted without checking the signature (OpenID Connect Core 3.1.3.7);
 * the issuer, audience, expiry and our nonce are still checked. Codes, tokens and addresses never reach the log.
 */
import { createHash, createPrivateKey, randomBytes, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const PROVIDERS = ['google', 'apple'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const isProvider = (x: unknown): x is Provider => x === 'google' || x === 'apple';

/** What the provider says about the player. */
export interface Claims {
  sub: string;
  email: string | null;
  nonce?: string;
}

export interface OAuthOptions {
  publicUrl: string;
  google?: { clientId: string; clientSecret: string };
  apple?: { clientId: string; teamId: string; keyId: string; privateKey: string };
  /** Tests: stands in for the provider's token endpoint (code → claims). */
  exchange?: (provider: Provider, code: string, verifier: string) => Promise<Claims>;
  now?: () => number;
}

export class OAuthError extends Error {}

const b64url = (b: Buffer) => b.toString('base64url');
export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));
export const challenge = (verifier: string) => b64url(createHash('sha256').update(verifier).digest());

export function oauthFromEnv(env: NodeJS.ProcessEnv): OAuthOptions | undefined {
  const publicUrl = (env.PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+$/.test(publicUrl)) return undefined;
  const o: OAuthOptions = { publicUrl };
  if (env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()) o.google = { clientId: env.GOOGLE_CLIENT_ID.trim(), clientSecret: env.GOOGLE_CLIENT_SECRET.trim() };
  const file = env.APPLE_PRIVATE_KEY_FILE?.trim();
  if (env.APPLE_CLIENT_ID?.trim() && env.APPLE_TEAM_ID?.trim() && env.APPLE_KEY_ID?.trim() && file) {
    try {
      o.apple = { clientId: env.APPLE_CLIENT_ID.trim(), teamId: env.APPLE_TEAM_ID.trim(), keyId: env.APPLE_KEY_ID.trim(), privateKey: readFileSync(file, 'utf8') };
    } catch {
      console.error('APPLE_PRIVATE_KEY_FILE cannot be read; Sign in with Apple stays off');
    }
  }
  return o.google || o.apple ? o : undefined;
}

export class OAuth {
  private readonly now: () => number;
  private appleKey: KeyObject | null = null;

  constructor(private o: OAuthOptions) {
    this.now = o.now ?? Date.now;
    if (o.apple) this.appleKey = createPrivateKey(o.apple.privateKey);
  }

  has(p: Provider): boolean {
    return !!this.o[p];
  }

  providers(): Record<Provider, boolean> {
    return { google: this.has('google'), apple: this.has('apple') };
  }

  redirectUri(p: Provider): string {
    return `${this.o.publicUrl}/auth/${p}/callback`;
  }

  /** The provider's sign-in page for this attempt. */
  authUrl(p: Provider, state: string, nonce: string, verifier: string): string {
    if (p === 'google') {
      const q = new URLSearchParams({
        client_id: this.o.google!.clientId,
        redirect_uri: this.redirectUri(p),
        response_type: 'code',
        scope: 'openid email',
        state,
        nonce,
        code_challenge: challenge(verifier),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
    }
    const q = new URLSearchParams({
      client_id: this.o.apple!.clientId,
      redirect_uri: this.redirectUri(p),
      response_type: 'code',
      response_mode: 'form_post', // Apple requires it when the e-mail scope is asked
      scope: 'email',
      state,
      nonce,
    });
    return `https://appleid.apple.com/auth/authorize?${q}`;
  }

  /** Trades the code for the player's identity and checks it belongs to this attempt. */
  async exchange(p: Provider, code: string, verifier: string, nonce: string): Promise<Claims> {
    if (!this.has(p)) throw new OAuthError('provider_off');
    const claims = this.o.exchange ? await this.o.exchange(p, code, verifier) : await this.tokenEndpoint(p, code, verifier);
    if (!claims.sub || claims.nonce !== nonce) throw new OAuthError('bad_token');
    return claims;
  }

  private async tokenEndpoint(p: Provider, code: string, verifier: string): Promise<Claims> {
    const google = p === 'google';
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri(p),
      client_id: google ? this.o.google!.clientId : this.o.apple!.clientId,
      client_secret: google ? this.o.google!.clientSecret : this.appleSecret(),
      ...(google ? { code_verifier: verifier } : {}),
    });
    const res = await fetch(google ? 'https://oauth2.googleapis.com/token' : 'https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new OAuthError('token_refused');
    const json = (await res.json()) as { id_token?: unknown };
    if (typeof json.id_token !== 'string') throw new OAuthError('no_id_token');
    const c = decodeJwt(json.id_token);
    const iss = google ? ['https://accounts.google.com', 'accounts.google.com'] : ['https://appleid.apple.com'];
    const aud = google ? this.o.google!.clientId : this.o.apple!.clientId;
    const audOk = Array.isArray(c.aud) ? c.aud.includes(aud) : c.aud === aud;
    if (!iss.includes(String(c.iss)) || !audOk || typeof c.exp !== 'number' || c.exp * 1000 < this.now() - 60_000) throw new OAuthError('bad_token');
    const verified = c.email_verified === true || c.email_verified === 'true';
    return {
      sub: String(c.sub ?? ''),
      email: typeof c.email === 'string' && verified ? c.email.toLowerCase() : null,
      nonce: typeof c.nonce === 'string' ? c.nonce : undefined,
    };
  }

  /** Apple's client secret: a short-lived ES256 JWT signed with the "Sign in with Apple" key. */
  private appleSecret(): string {
    const a = this.o.apple!;
    const iat = Math.floor(this.now() / 1000);
    const head = b64url(Buffer.from(JSON.stringify({ alg: 'ES256', kid: a.keyId })));
    const claims = b64url(Buffer.from(JSON.stringify({ iss: a.teamId, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: a.clientId })));
    const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: this.appleKey!, dsaEncoding: 'ieee-p1363' });
    return `${head}.${claims}.${b64url(sig)}`;
  }
}

export function decodeJwt(jwt: string): Record<string, unknown> {
  const part = jwt.split('.')[1];
  if (!part) throw new OAuthError('bad_token');
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new OAuthError('bad_token');
  }
}
