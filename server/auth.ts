/**
 * Sign-in identifiers (an e-mail address or a phone number) and passwords.
 *
 * Phase 1 has no verification codes: an account is an e-mail address AND a phone number (each used by
 * one account only) and a password; signing in takes either of them. Only a scrypt hash of the password is kept; the password, the
 * address and the number never reach the log or an error report.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

export type IdKind = 'email' | 'phone';
export interface Identifier {
  kind: IdKind;
  /** E.164 for a phone, lower case for an e-mail address. */
  value: string;
}

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** A phone number in E.164 (+905321234567), or null when it is not a valid mobile number. A number
 *  without "+" is read in `region` (default Turkey: 0532 123 45 67). */
export function normalizePhone(raw: unknown, region = 'TR'): { e164: string; country: string } | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (s.length > 32 || !/^\+?[0-9 ()-]{6,30}$/.test(s)) return null;
  const p = parsePhoneNumberFromString(s, /^[A-Z]{2}$/.test(region) ? (region as CountryCode) : 'TR');
  if (!p || !p.isValid() || !p.country) return null;
  const type = p.getType();
  // phase 2 sends codes by SMS: landlines are refused from the start
  if (type && type !== 'MOBILE' && type !== 'FIXED_LINE_OR_MOBILE') return null;
  return { e164: p.number, country: p.country };
}

/** A lower-cased e-mail address, or null when it does not look like one. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(e)) return null;
  if (e.includes('..') || e.startsWith('.') || e.split('@')[0].endsWith('.')) return null;
  return e;
}

/** "a@b.com" → e-mail, anything else → phone. */
export function parseIdentifier(raw: unknown, region?: string): Identifier | null {
  if (typeof raw !== 'string') return null;
  if (raw.includes('@')) {
    const e = normalizeEmail(raw);
    return e ? { kind: 'email', value: e } : null;
  }
  const p = normalizePhone(raw, region);
  return p ? { kind: 'phone', value: p.e164 } : null;
}

/** What the player sees of their own number: "+90 ••• ••• 45 67". */
export function maskPhone(e164: string): string {
  const p = parsePhoneNumberFromString(e164);
  const cc = p ? `+${p.countryCallingCode}` : e164.slice(0, 3);
  return `${cc} ••• ${e164.slice(-4, -2)} ${e164.slice(-2)}`;
}

/** What the player sees of their own address: "g•••@gmail.com". */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** Why a password cannot be used, or null. */
export function passwordProblem(pw: unknown): 'weak_password' | null {
  if (typeof pw !== 'string') return 'weak_password';
  const n = [...pw].length;
  return n < PASSWORD_MIN || n > PASSWORD_MAX || !pw.trim() ? 'weak_password' : null;
}

// scrypt: N=2^15, r=8, p=1 (≈32 MiB, tens of ms per check)
const N = 1 << 15;
const R = 8;
const P = 1;
const KEYLEN = 32;
const scrypt = (pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scryptCb(pw.normalize('NFKC'), salt, KEYLEN, { N: n, r, p, maxmem: 128 * n * r * 2 } as ScryptOptions, (err, key) => (err ? reject(err) : resolve(key))),
  );

/** "scrypt$N$r$p$salt$hash" (base64url). */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Checks a password against a stored hash in constant time. A missing hash still costs one scrypt
 *  (an unknown address answers as slowly as a wrong password). */
export async function verifyPassword(pw: unknown, stored: string | null | undefined): Promise<boolean> {
  const parts = (stored ?? '').split('$');
  const ok = parts.length === 6 && parts[0] === 'scrypt';
  const n = ok ? Number(parts[1]) : N;
  const r = ok ? Number(parts[2]) : R;
  const p = ok ? Number(parts[3]) : P;
  const salt = ok ? Buffer.from(parts[4], 'base64url') : randomBytes(16);
  const want = ok ? Buffer.from(parts[5], 'base64url') : randomBytes(KEYLEN);
  if (!Number.isInteger(n) || n < 1024 || n > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 4) return false;
  const got = await scrypt(typeof pw === 'string' ? pw : '', salt, n, r, p);
  return ok && typeof pw === 'string' && got.length === want.length && timingSafeEqual(got, want);
}
