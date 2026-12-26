/**
 * The shop: one product, the "civilization change" (2.99 USD), sold in the App Store, in Google Play and, on the
 * web, through Paddle. Wherever it was bought it becomes one unused change of the player.
 *
 *   GET  /api/shop                       {civ, credits, google}: the civilization the server holds, the unused changes,
 *                                        and whether Google Play purchases can be checked here (else Android sells nothing)
 *   GET  /api/shop/web                   {google, paddle}: which stores sell; for the web page what opens Paddle's checkout, or null
 *   POST /api/shop/redeem {jws}          a finished App Store purchase becomes one unused change (once per transaction)
 *   POST /api/shop/redeem {data, signature}   the same for Google Play
 *   POST /api/shop/use    {civ}          spends one change: the player (and the account's save) has the new civilization
 *   POST /api/shop/apple/notifications   Apple's App Store Server Notifications V2 (refunds take an unused change back)
 *   POST /api/shop/paddle/notifications  Paddle's webhook: paid checkouts, refunds and chargebacks
 *
 * Guests can buy too: the change belongs to the player of the device's session, and an unused one moves to the
 * account when the guest signs in (moveTo). The price is the store's; the server never sees payment details.
 *
 * A purchase is believed only when Apple signed it: the JWS names its certificate chain, which must end in
 * Apple's root below, and the payload must be this app's and this product's. No key or secret is needed.
 * Google signs a purchase with the app's own key; its public half is in Play Console (GOOGLE_PLAY_PUBLIC_KEY).
 * Paddle signs its webhook with a secret both sides know (PADDLE_WEBHOOK_SECRET); the browser is never believed.
 * Google Play refunds are not told to the server: a change that was refunded there unused stays usable.
 * Transaction ids and purchases are never written to the log.
 */
import { X509Certificate, createHmac, createPublicKey, timingSafeEqual, verify as verifySignature } from 'node:crypto';
import { withTx, type Db } from './db';
import { AccountError } from './accounts';
import { log } from './log';
import { CIVS } from './validate';
import type { MatchService } from './matchService';
import { normalizeCloudSave } from '../src/online/cloudSave';

export const BUNDLE_ID = 'com.chesscivilizations.game';
export const CIV_CHANGE = 'com.chesscivilizations.game.civchange';

/** Apple Root CA - G3, from https://www.apple.com/certificateauthority/ (its SHA-256 is checked in tests/server/shop.test.ts). */
export const APPLE_ROOT = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;
/** Marks Apple puts in the certificates that sign App Store data, as DER object ids. */
const LEAF_OID = Buffer.from('060a2a864886f7636406' + '0b01', 'hex'); // 1.2.840.113635.100.6.11.1
const INTERMEDIATE_OID = Buffer.from('060a2a864886f7636406' + '0201', 'hex'); // 1.2.840.113635.100.6.2.1

interface AppleTransaction {
  transactionId: string;
  bundleId: string;
  productId: string;
  purchaseDate: number;
  sandbox: boolean;
  revoked: boolean;
}

/** The payload of a JWS signed by Apple, or null (wrong chain, signature or shape). */
export function verifyAppleJws(jws: unknown, root = APPLE_ROOT): Record<string, unknown> | null {
  try {
    if (typeof jws !== 'string') return null;
    const parts = jws.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as { alg?: unknown; x5c?: unknown };
    if (header.alg !== 'ES256' || !Array.isArray(header.x5c) || header.x5c.length !== 3) return null;
    const [leaf, middle, top] = header.x5c.map((c) => new X509Certificate(Buffer.from(String(c), 'base64')));
    const trusted = new X509Certificate(root);
    if (top.fingerprint256 !== trusted.fingerprint256) return null;
    if (!middle.ca || !middle.checkIssued(trusted) || !middle.verify(trusted.publicKey)) return null;
    if (leaf.ca || !leaf.checkIssued(middle) || !leaf.verify(middle.publicKey)) return null;
    if (!leaf.raw.includes(LEAF_OID) || !middle.raw.includes(INTERMEDIATE_OID)) return null;
    const key = createPublicKey(leaf.publicKey.export({ type: 'spki', format: 'pem' }));
    if (!verifySignature('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'))) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as Record<string, unknown>;
    // the certificates must have been valid when Apple signed (an old purchase may be sent late)
    const at = payload.signedDate;
    if (typeof at !== 'number') return null;
    for (const c of [leaf, middle, trusted]) if (at < Date.parse(c.validFrom) || at > Date.parse(c.validTo)) return null;
    return payload;
  } catch {
    return null;
  }
}

function transaction(p: Record<string, unknown> | null): AppleTransaction | null {
  if (!p || typeof p.transactionId !== 'string' || !/^[0-9]{1,40}$/.test(p.transactionId)) return null;
  if (typeof p.bundleId !== 'string' || typeof p.productId !== 'string' || typeof p.purchaseDate !== 'number') return null;
  if (p.environment !== 'Production' && p.environment !== 'Sandbox') return null;
  return { transactionId: p.transactionId, bundleId: p.bundleId, productId: p.productId, purchaseDate: p.purchaseDate, sandbox: p.environment === 'Sandbox', revoked: p.revocationDate != null };
}

interface GooglePurchase {
  token: string;
  packageName: string;
  productId: string;
  purchaseDate: number;
  /** 0: paid (4: still waiting for the payment). */
  state: number;
}

/** The purchase Google Play signed for this app, or null. `key`: the app's licence key from Play Console (base64). */
export function verifyGooglePurchase(data: unknown, signature: unknown, key: string): GooglePurchase | null {
  try {
    if (typeof data !== 'string' || typeof signature !== 'string' || !signature) return null;
    const pub = createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
    if (!verifySignature('RSA-SHA1', Buffer.from(data), pub, Buffer.from(signature, 'base64'))) return null;
    const p = JSON.parse(data) as Record<string, unknown>;
    if (typeof p.purchaseToken !== 'string' || !/^[\w.:-]{10,1000}$/.test(p.purchaseToken)) return null;
    if (typeof p.packageName !== 'string' || typeof p.productId !== 'string' || typeof p.purchaseTime !== 'number') return null;
    return { token: p.purchaseToken, packageName: p.packageName, productId: p.productId, purchaseDate: p.purchaseTime, state: typeof p.purchaseState === 'number' ? p.purchaseState : 0 };
  } catch {
    return null;
  }
}

/** Paddle Billing: `ts=<seconds>;h1=<hex>` over "<ts>:<the body as it was sent>". */
export function verifyPaddle(raw: string, header: unknown, secret: string, now = Date.now()): boolean {
  if (typeof header !== 'string') return false;
  const parts = header.split(';').map((p) => p.trim().split('='));
  const ts = parts.find(([k]) => k === 'ts')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(ts) || Math.abs(now - Number(ts) * 1000) > PADDLE_SKEW_MS) return false;
  const want = createHmac('sha256', secret).update(`${ts}:${raw}`).digest();
  return parts.some(([k, v]) => k === 'h1' && /^[0-9a-f]{64}$/.test(v ?? '') && timingSafeEqual(Buffer.from(v, 'hex'), want));
}
const PADDLE_SKEW_MS = 5 * 60_000;

export interface PaddleOptions {
  sandbox: boolean;
  /** Public: the page opens the checkout with it. */
  clientToken: string;
  priceId: string;
  webhookSecret: string;
}

/** The stores of this server (server/index.ts). A half-filled Paddle set-up is an error: the page would take money nobody records. */
export function storesFromEnv(env: Record<string, string | undefined>): { googleKey?: string; paddle?: PaddleOptions } {
  const v = (k: string) => env[k]?.trim() ?? '';
  const out: { googleKey?: string; paddle?: PaddleOptions } = {};
  const google = v('GOOGLE_PLAY_PUBLIC_KEY');
  if (google) {
    try {
      createPublicKey({ key: Buffer.from(google, 'base64'), format: 'der', type: 'spki' });
    } catch {
      throw new Error('GOOGLE_PLAY_PUBLIC_KEY is not the licence key from Play Console');
    }
    out.googleKey = google;
  }
  const names = ['PADDLE_CLIENT_TOKEN', 'PADDLE_PRICE_ID', 'PADDLE_WEBHOOK_SECRET'];
  const missing = names.filter((n) => !v(n));
  if (missing.length && missing.length < names.length) throw new Error(`Paddle needs ${missing.join(' and ')} as well`);
  if (!missing.length) {
    const [clientToken, priceId, webhookSecret] = names.map(v);
    if (!/^(test|live)_\w+$/.test(clientToken)) throw new Error('PADDLE_CLIENT_TOKEN must start with test_ or live_ (a client-side token, never an API key)');
    if (!/^pri_\w+$/.test(priceId)) throw new Error('PADDLE_PRICE_ID must start with pri_');
    out.paddle = { sandbox: clientToken.startsWith('test_'), clientToken, priceId, webhookSecret };
  }
  return out;
}

export interface ShopOptions {
  db: Db;
  service: MatchService;
  /** The app's licence key from Play Console; without it no Google Play purchase is accepted. */
  googleKey?: string;
  /** Paddle's checkout for the web page; without it the web sells nothing. */
  paddle?: PaddleOptions;
  now?: () => number;
  /** Tests only: another root certificate than Apple's. */
  appleRoot?: string;
}

const UNUSED = 'used_at IS NULL AND refunded_at IS NULL';

export class Shop {
  constructor(private readonly o: ShopOptions) {}

  /** The civilization the server holds for the player (an account's is the one in its save) and the unused changes. */
  async state(playerId: string): Promise<{ civ: string; credits: number; google: boolean }> {
    const r = await this.o.db.query<{ civ: string; credits: number }>(
      `SELECT COALESCE(cloud_save->'profile'->>'civ', civ) AS civ,
              (SELECT count(*)::int FROM purchases WHERE player_id = $1 AND ${UNUSED}) AS credits FROM players WHERE id = $1`,
      [playerId],
    );
    if (!r.rows[0]) throw new AccountError('no_session', 401);
    return { ...r.rows[0], google: !!this.o.googleKey };
  }

  /** For the web page, with or without a session; nothing here is secret. */
  web(): { google: boolean; paddle: { sandbox: boolean; token: string; price: string } | null } {
    const p = this.o.paddle;
    return { google: !!this.o.googleKey, paddle: p ? { sandbox: p.sandbox, token: p.clientToken, price: p.priceId } : null };
  }

  /** One paid purchase = one row; true: it was new. A player who is gone leaves the purchase without an owner. */
  private async record(store: 'apple' | 'google' | 'paddle', id: string, playerId: string | null, boughtAt: number, sandbox: boolean): Promise<boolean> {
    const r = await this.o.db.query(
      `INSERT INTO purchases (store, transaction_id, product, sandbox, player_id, bought_at)
       VALUES ($1, $2, $3, $4, (SELECT id FROM players WHERE id = $5::uuid), to_timestamp($6 / 1000.0)) ON CONFLICT (store, transaction_id) DO NOTHING`,
      [store, id, CIV_CHANGE, sandbox, playerId, boughtAt],
    );
    if (r.rowCount) log('purchase_recorded', { code: `${store}_${sandbox ? 'sandbox' : 'production'}` });
    return !!r.rowCount;
  }

  /** Records a purchase of the phone apps. `granted`: it was new; false: it was sent before (the device may finish it all the same). */
  async redeem(playerId: string, body: Record<string, unknown>): Promise<{ granted: boolean; civ: string; credits: number }> {
    let granted: boolean;
    if (body.signature !== undefined) {
      if (!this.o.googleKey) throw new AccountError('store_closed', 503);
      const g = verifyGooglePurchase(body.data, body.signature, this.o.googleKey);
      if (!g || g.packageName !== BUNDLE_ID || g.productId !== CIV_CHANGE) throw new AccountError('bad_purchase');
      if (g.state !== 0) throw new AccountError('not_paid');
      granted = await this.record('google', g.token, playerId, g.purchaseDate, false);
    } else {
      const x = transaction(verifyAppleJws(body.jws, this.o.appleRoot));
      if (!x || x.bundleId !== BUNDLE_ID || x.productId !== CIV_CHANGE) throw new AccountError('bad_purchase');
      if (x.revoked) throw new AccountError('purchase_refunded');
      granted = await this.record('apple', x.transactionId, playerId, x.purchaseDate, x.sandbox);
    }
    return { granted, ...(await this.state(playerId)) };
  }

  /**
   * Paddle's webhook. The buyer is the player id the page gave to the checkout: at worst someone pays for another
   * player's change. Events that do not concern the shop are answered and left alone (Paddle would send them again).
   */
  async paddleNotification(raw: string, signature: unknown): Promise<void> {
    const o = this.o.paddle;
    if (!o || !verifyPaddle(raw, signature, o.webhookSecret, this.o.now?.())) throw new AccountError('bad_signature');
    const event = JSON.parse(raw) as { event_type?: unknown; data?: Record<string, unknown> };
    const d = event.data ?? {};
    if (event.event_type === 'transaction.completed') {
      const items = Array.isArray(d.items) ? (d.items as { price?: { id?: unknown }; price_id?: unknown }[]) : [];
      if (typeof d.id !== 'string' || !items.some((i) => (i.price?.id ?? i.price_id) === o.priceId)) return;
      const player = (d.custom_data as { player?: unknown } | null | undefined)?.player;
      const at = Date.parse(String(d.billed_at ?? d.created_at));
      const buyer = typeof player === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(player) ? player : null;
      await this.record('paddle', d.id, buyer, Number.isFinite(at) ? at : Date.now(), o.sandbox);
    } else if (event.event_type === 'adjustment.created' || event.event_type === 'adjustment.updated') {
      if (d.status !== 'approved' || d.type === 'partial') return;
      const back = d.action === 'chargeback_reverse';
      if (!back && d.action !== 'refund' && d.action !== 'chargeback') return;
      await this.refund('paddle', String(d.transaction_id), back);
      log('purchase_refund', { code: `paddle_${d.action}` });
    }
  }

  /** A refunded purchase that was not used yet is gone; `back`: the refund was taken back. */
  private async refund(store: 'apple' | 'paddle', id: string, back: boolean): Promise<void> {
    await this.o.db.query(`UPDATE purchases SET refunded_at = ${back ? 'NULL' : 'now()'} WHERE store = $1 AND transaction_id = $2`, [store, id]);
  }

  /** Spends one unused change. Asking for the civilization the player already has costs nothing. */
  async use(playerId: string, civ: unknown): Promise<{ civ: string; credits: number; google: boolean }> {
    if (typeof civ !== 'string' || !(CIVS as readonly string[]).includes(civ)) throw new AccountError('bad_civ');
    await withTx(this.o.db, async (tx) => {
      const p = (await tx.query<{ civ: string; cloud_save: unknown }>('SELECT civ, cloud_save FROM players WHERE id = $1 FOR UPDATE', [playerId])).rows[0];
      if (!p) throw new AccountError('no_session', 401);
      const save = p.cloud_save ? normalizeCloudSave(p.cloud_save) : null;
      if ((save?.profile.civ ?? p.civ) === civ) throw new AccountError('same_civ');
      if (await this.o.service.hasLiveMatch(playerId, tx)) throw new AccountError('finish_match_first', 409);
      const used = await tx.query(
        `UPDATE purchases SET used_at = now(), used_civ = $2 WHERE id = (SELECT id FROM purchases WHERE player_id = $1 AND ${UNUSED} ORDER BY id LIMIT 1 FOR UPDATE)`,
        [playerId, civ],
      );
      if (!used.rowCount) throw new AccountError('no_credit', 402);
      if (save) save.profile = { ...save.profile, civ: civ as typeof save.profile.civ };
      // the portrait belongs to the old civilization: the emblem until the game names the new one
      await tx.query('UPDATE players SET civ = $2, avatar = NULL, cloud_save = $3 WHERE id = $1', [playerId, civ, save ? JSON.stringify(save) : null]);
    });
    await this.o.service.forget(playerId);
    log('civilization_changed');
    return this.state(playerId);
  }

  /** A guest signed in to an existing account: its unused changes go along (called before the guest is dropped). */
  async moveTo(guestId: string, accountId: string): Promise<void> {
    await this.o.db.query(`UPDATE purchases SET player_id = $2 WHERE player_id = $1 AND ${UNUSED}`, [guestId, accountId]);
  }

  /** Apple tells of a refund: the purchase is marked, so an unused change is gone. A used one stays used. */
  async appleNotification(body: Record<string, unknown>): Promise<void> {
    const n = verifyAppleJws(body.signedPayload, this.o.appleRoot);
    if (!n) throw new AccountError('bad_signature');
    const type = n.notificationType;
    if (type !== 'REFUND' && type !== 'REVOKE' && type !== 'REFUND_REVERSED') return;
    const x = transaction(verifyAppleJws((n.data as Record<string, unknown> | undefined)?.signedTransactionInfo, this.o.appleRoot));
    if (!x || x.bundleId !== BUNDLE_ID) throw new AccountError('bad_signature');
    await this.refund('apple', x.transactionId, type === 'REFUND_REVERSED');
    log('purchase_refund', { code: type.toLowerCase() });
  }

  /** The player's purchases, for the data export. */
  async list(playerId: string) {
    const r = await this.o.db.query<{ store: string; product: string; bought_at: Date; used_at: Date | null; used_civ: string | null; refunded_at: Date | null }>(
      'SELECT store, product, bought_at, used_at, used_civ, refunded_at FROM purchases WHERE player_id = $1 ORDER BY id',
      [playerId],
    );
    return r.rows.map((p) => ({ store: p.store, product: p.product, boughtAt: p.bought_at.toISOString(), usedAt: p.used_at?.toISOString() ?? null, usedFor: p.used_civ, refundedAt: p.refunded_at?.toISOString() ?? null }));
  }
}
