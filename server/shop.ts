/**
 * The shop: one product, the "civilization change" (a consumable in-app purchase, 2.99 USD in the App Store).
 *
 *   GET  /api/shop                      {civ, credits}: the civilization the server holds and the unused changes
 *   POST /api/shop/redeem {jws}         a finished App Store purchase becomes one unused change (once per transaction)
 *   POST /api/shop/use    {civ}         spends one change: the player (and the account's save) has the new civilization
 *   POST /api/shop/apple/notifications  Apple's App Store Server Notifications V2 (refunds take an unused change back)
 *
 * Guests can buy too: the change belongs to the player of the device's session, and an unused one moves to the
 * account when the guest signs in (moveTo). The price is the store's; the server never sees payment details.
 *
 * A purchase is believed only when Apple signed it: the JWS names its certificate chain, which must end in
 * Apple's root below, and the payload must be this app's and this product's. No key or secret is needed.
 * Transaction ids and purchases are never written to the log.
 */
import { X509Certificate, createPublicKey, verify as verifySignature } from 'node:crypto';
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

export interface ShopOptions {
  db: Db;
  service: MatchService;
  /** Tests only: another root certificate than Apple's. */
  appleRoot?: string;
}

const UNUSED = 'used_at IS NULL AND refunded_at IS NULL';

export class Shop {
  constructor(private readonly o: ShopOptions) {}

  /** The civilization the server holds for the player (an account's is the one in its save) and the unused changes. */
  async state(playerId: string): Promise<{ civ: string; credits: number }> {
    const r = await this.o.db.query<{ civ: string; credits: number }>(
      `SELECT COALESCE(cloud_save->'profile'->>'civ', civ) AS civ,
              (SELECT count(*)::int FROM purchases WHERE player_id = $1 AND ${UNUSED}) AS credits FROM players WHERE id = $1`,
      [playerId],
    );
    if (!r.rows[0]) throw new AccountError('no_session', 401);
    return r.rows[0];
  }

  /** Records a purchase. `granted`: it was new; false: it was sent before (the device may finish it all the same). */
  async redeem(playerId: string, jws: unknown): Promise<{ granted: boolean; civ: string; credits: number }> {
    const x = transaction(verifyAppleJws(jws, this.o.appleRoot));
    if (!x || x.bundleId !== BUNDLE_ID || x.productId !== CIV_CHANGE) throw new AccountError('bad_purchase');
    if (x.revoked) throw new AccountError('purchase_refunded');
    const r = await this.o.db.query(
      `INSERT INTO purchases (store, transaction_id, product, sandbox, player_id, bought_at) VALUES ('apple', $1, $2, $3, $4, to_timestamp($5 / 1000.0))
       ON CONFLICT (store, transaction_id) DO NOTHING`,
      [x.transactionId, x.productId, x.sandbox, playerId, x.purchaseDate],
    );
    if (r.rowCount) log('purchase_recorded', { code: x.sandbox ? 'sandbox' : 'production' });
    return { granted: !!r.rowCount, ...(await this.state(playerId)) };
  }

  /** Spends one unused change. Asking for the civilization the player already has costs nothing. */
  async use(playerId: string, civ: unknown): Promise<{ civ: string; credits: number }> {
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
    await this.o.db.query(`UPDATE purchases SET refunded_at = ${type === 'REFUND_REVERSED' ? 'NULL' : 'now()'} WHERE store = 'apple' AND transaction_id = $1`, [x.transactionId]);
    log('purchase_refund', { code: type.toLowerCase() });
  }

  /** The player's purchases, for the data export. */
  async list(playerId: string) {
    const r = await this.o.db.query<{ product: string; bought_at: Date; used_at: Date | null; used_civ: string | null; refunded_at: Date | null }>(
      'SELECT product, bought_at, used_at, used_civ, refunded_at FROM purchases WHERE player_id = $1 ORDER BY id',
      [playerId],
    );
    return r.rows.map((p) => ({ product: p.product, boughtAt: p.bought_at.toISOString(), usedAt: p.used_at?.toISOString() ?? null, usedFor: p.used_civ, refundedAt: p.refunded_at?.toISOString() ?? null }));
  }
}
