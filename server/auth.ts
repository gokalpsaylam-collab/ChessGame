/**
 * Sign-in codes: phone numbers and e-mail addresses, and how a code reaches them.
 *
 * A code is six digits, lives ten minutes and allows five tries. Only an HMAC of it is stored. The
 * message carries the code and nothing else about the player; the phone number and e-mail address
 * are never logged and never sent in an error report.
 *
 * Delivery (server/index.ts reads these):
 *   AUTH_SMS=twilio     TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM or TWILIO_MESSAGING_SERVICE_SID
 *   AUTH_EMAIL=resend   RESEND_API_KEY, EMAIL_FROM ("Chess Civilizations <no-reply@example.com>")
 *   AUTH_OUTBOX_FILE    development and tests only: every message is appended to this file as a JSON line
 */
import { appendFile } from 'node:fs/promises';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

export type Channel = 'sms' | 'email';
export type Lang = 'en' | 'tr';

/** A phone number in E.164 (+905321234567) and its country, or null when it is not a valid mobile number. */
export function normalizePhone(raw: unknown): { e164: string; country: string } | null {
  if (typeof raw !== 'string' || raw.length > 32 || !/^\+[0-9 ()-]{6,30}$/.test(raw.trim())) return null;
  const p = parsePhoneNumberFromString(raw.trim());
  if (!p || !p.isValid() || !p.country) return null;
  const type = p.getType();
  // a code goes by SMS: landlines cannot take it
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

export type MessageKind = 'code' | 'no_account' | 'new_login';
export interface Message {
  channel: Channel;
  to: string;
  kind: MessageKind;
  lang: Lang;
  code?: string;
}

/** How messages leave the server. `sms` / `email`: whether that channel can be used at all. */
export interface Delivery {
  sms: boolean;
  email: boolean;
  send(m: Message): Promise<void>;
}

const PRODUCT = 'Chess Civilizations';

/** The text of a message (subject for e-mail). The SMS fits one segment-ish and starts with the code. */
export function messageText(m: Message, host?: string): { subject: string; text: string } {
  const tr = m.lang === 'tr';
  if (m.kind === 'code') {
    const text =
      m.channel === 'sms'
        ? `${m.code} ${tr ? `${PRODUCT} doğrulama kodunuz. Kimseyle paylaşmayın.` : `is your ${PRODUCT} code. Do not share it.`}${host ? `\n\n@${host} #${m.code}` : ''}`
        : tr
          ? `${PRODUCT} doğrulama kodunuz: ${m.code}\n\nKod 10 dakika geçerlidir. Kimseyle paylaşmayın; ekibimiz bu kodu asla sormaz.\nBu isteği siz yapmadıysanız bu iletiyi yok sayabilirsiniz.`
          : `Your ${PRODUCT} code: ${m.code}\n\nIt works for 10 minutes. Do not share it; we will never ask you for it.\nIf you did not ask for it, you can ignore this message.`;
    return { subject: tr ? `${PRODUCT} doğrulama kodu` : `${PRODUCT} sign-in code`, text };
  }
  if (m.kind === 'no_account')
    return {
      subject: tr ? `${PRODUCT} giriş denemesi` : `${PRODUCT} sign-in attempt`,
      text: tr
        ? `Bu e-posta adresine bağlı bir ${PRODUCT} hesabı yok.\n\nHesap açmak için oyunda Hesap ekranından telefon numaranızla başlayın.\nBu isteği siz yapmadıysanız bu iletiyi yok sayabilirsiniz.`
        : `There is no ${PRODUCT} account with this e-mail address.\n\nTo create one, start with your phone number on the Account screen in the game.\nIf you did not ask for this, you can ignore this message.`,
    };
  return {
    subject: tr ? `${PRODUCT}: yeni giriş` : `${PRODUCT}: new sign-in`,
    text: tr
      ? `Hesabınıza telefon koduyla yeni bir cihazdan giriş yapıldı.\n\nBu siz değilseniz oyunda Hesap → "Tüm cihazlardan çık" seçeneğini kullanın ve telefon hattınızı kontrol edin.`
      : `Someone signed in to your account on a new device with a phone code.\n\nIf this was not you, use Account → "Sign out everywhere" in the game and check your phone line.`,
  };
}

/** Twilio Messaging (SMS) + Resend (e-mail) over HTTPS; either may be missing. */
export function httpDelivery(cfg: {
  twilio?: { sid: string; token: string; from?: string; service?: string };
  resend?: { key: string; from: string };
  host?: string;
  fetchImpl?: typeof fetch;
}): Delivery {
  const f = cfg.fetchImpl ?? fetch;
  return {
    sms: !!cfg.twilio,
    email: !!cfg.resend,
    async send(m) {
      const { subject, text } = messageText(m, cfg.host);
      if (m.channel === 'sms') {
        const t = cfg.twilio;
        if (!t) throw new Error('sms_unavailable');
        const form = new URLSearchParams({ To: m.to, Body: text });
        if (t.service) form.set('MessagingServiceSid', t.service);
        else form.set('From', t.from ?? '');
        const res = await f(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(t.sid)}/Messages.json`, {
          method: 'POST',
          headers: { authorization: `Basic ${Buffer.from(`${t.sid}:${t.token}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new DeliveryError(`twilio_${res.status}`);
        return;
      }
      const r = cfg.resend;
      if (!r) throw new Error('email_unavailable');
      const res = await f('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${r.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: r.from, to: [m.to], subject, text }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new DeliveryError(`resend_${res.status}`);
    },
  };
}

/** The provider refused the message (its status only; the message and address stay out of reports). */
export class DeliveryError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'DeliveryError';
  }
}

/** Development and tests: messages go to a list (and, when given, a file) instead of a phone or inbox. */
export class Outbox implements Delivery {
  sms = true;
  email = true;
  readonly sent: Message[] = [];
  constructor(private file?: string) {}
  async send(m: Message): Promise<void> {
    this.sent.push(m);
    if (this.file) await appendFile(this.file, JSON.stringify({ ...m, t: Date.now() }) + '\n');
  }
  /** The latest code sent to an address. */
  codeFor(to: string): string | undefined {
    return [...this.sent].reverse().find((m) => m.to === to && m.kind === 'code')?.code;
  }
}

/** No channel: sign-in is turned off (production without providers). */
export const noDelivery: Delivery = {
  sms: false,
  email: false,
  async send() {
    throw new Error('unavailable');
  },
};
