/**
 * Accounts against a real server + PostgreSQL: sign-up with a phone code then an e-mail code,
 * one account per number, sign-in on another device, the code rules, changing addresses,
 * signing out, deleting, the archive, data export, blocking and reporting.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb, startApp, Client, FakeClock, startInviteMatch, play, outbox, testAddresses } from './helpers';
import { normalizeEmail, normalizePhone, maskPhone, maskEmail, httpDelivery, messageText } from '../../server/auth';
import { configureReporter, lastReports } from '../../server/report';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

let db: Db;
let app: App;
let base: string;
let clock: FakeClock;
const clients: Client[] = [];
const client = async (name: string, account = false) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
};
const code = (c: Client, body: Record<string, unknown>) => c.api('POST', '/api/auth/code', { lang: 'en', ...body });
const verify = (c: Client, body: Record<string, unknown>) => c.api('POST', '/api/auth/verify', { lang: 'en', ...body });

beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE match_commands, matches, players, rate_buckets, server_nodes CASCADE');
  outbox.sent.length = 0;
  clock = new FakeClock();
  ({ app, base } = await startApp(db, clock));
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

/** Finishes a game between two connected players (white resigns after one move each). */
async function finishedGame(a: Client, b: Client) {
  const g = await startInviteMatch(a, b);
  let v = (await play(a, g.id, 'e2e4', g.a.version)).match.version;
  v = (await play(b, g.id, 'e7e5', v)).match.version;
  await a.send({ type: 'match.resign', matchId: g.id, version: v });
  await b.state(g.id, (m) => m.status === 'finished');
  return g;
}

describe('addresses', () => {
  it('normalises phone numbers and e-mail addresses, and masks them', () => {
    expect(normalizePhone('+90 532 123 45 67')).toEqual({ e164: '+905321234567', country: 'TR' });
    expect(normalizePhone('+1 (415) 555-2671')?.e164).toBe('+14155552671');
    expect(normalizePhone('05321234567')).toBeNull(); // the country code is required
    expect(normalizePhone('+90 212 123 45 67')).toBeNull(); // an Istanbul landline cannot take an SMS
    expect(normalizePhone('+90 532')).toBeNull();
    expect(normalizeEmail('  Ali.Veli@Example.COM ')).toBe('ali.veli@example.com');
    for (const bad of ['a@b', 'a..b@example.com', '@example.com', 'a@example..com', 'x'.repeat(65) + '@example.com', 'a b@example.com']) expect(normalizeEmail(bad)).toBeNull();
    expect(maskPhone('+905321234567')).toBe('+90 ••• 45 67');
    expect(maskEmail('ali.veli@example.com')).toBe('a•••@example.com');
  });

  it('sends SMS through Twilio and e-mail through Resend with the code only', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const d = httpDelivery({
      twilio: { sid: 'AC123', token: 'tok', from: '+15005550006' },
      resend: { key: 're_key', from: 'Game <no-reply@example.com>' },
      host: 'chess.example.com',
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
    });
    await d.send({ channel: 'sms', to: '+905321234567', kind: 'code', code: '123456', lang: 'tr' });
    await d.send({ channel: 'email', to: 'a@example.com', kind: 'code', code: '654321', lang: 'en' });
    expect(calls[0].url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get('To')).toBe('+905321234567');
    expect(form.get('Body')).toMatch(/^123456 .*\n\n@chess\.example\.com #123456$/s);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('AC123:tok').toString('base64')}`);
    expect(calls[1].url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(String(calls[1].init.body))).toMatchObject({ to: ['a@example.com'], subject: 'Chess Civilizations sign-in code' });
    expect(messageText({ channel: 'email', to: 'x', kind: 'no_account', lang: 'tr' }).text).not.toMatch(/\d{6}/);
  });
});

describe('sign-up and sign-in', () => {
  it('signs a guest up with a phone code and then an e-mail code; the guest keeps its id and becomes the account', async () => {
    const a = await client('Ayşe');
    const guestId = a.welcome.you.id;
    const addr = testAddresses();
    const sent = await code(a, { channel: 'sms', to: addr.phone, purpose: 'login' });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ ok: true, ttlMs: 600_000, resendMs: 60_000, to: maskPhone(addr.phone) });
    // the code went by SMS to the number, and only a hash of it is stored
    expect(outbox.sent.at(-1)).toMatchObject({ channel: 'sms', to: addr.phone, kind: 'code', lang: 'en' });
    const stored = await db.query('SELECT code_hash FROM auth_codes');
    expect(String(stored.rows[0].code_hash)).not.toContain(outbox.codeFor(addr.phone));
    const v1 = await verify(a, { channel: 'sms', to: addr.phone, purpose: 'login', code: outbox.codeFor(addr.phone) });
    expect(v1.body).toEqual({ result: 'next', next: 'email' });
    // the e-mail step: the number is not an account yet
    expect((await a.api('GET', '/api/session')).body.account).toBeNull();
    expect((await code(a, { channel: 'email', to: addr.email, purpose: 'signup' })).status).toBe(200);
    const v2 = await verify(a, { channel: 'email', to: addr.email, purpose: 'signup', code: outbox.codeFor(addr.email) });
    expect(v2.body.result).toBe('account_created');
    expect(v2.body.account).toMatchObject({ phone: maskPhone(addr.phone), email: maskEmail(addr.email) });
    const me = await a.api('GET', '/api/session');
    expect(me.body.player.id).toBe(guestId);
    expect(me.body.account.phone).toBe(maskPhone(addr.phone));
    // the full addresses never come back to the client
    expect(JSON.stringify(me.body)).not.toContain(addr.phone);
    expect(JSON.stringify(me.body)).not.toContain(addr.email);
    // and the account may play ranked
    expect((await a.send({ type: 'queue.join', tc: '5+3' })).ok).toBe(true);
  });

  it('one account per phone number: the number signs in to its account instead; an address in use is refused', async () => {
    const a = await client('Ali', true);
    const accountId = a.welcome.you.id;
    // another device (a new guest) with the same number: the code signs it in to Ali's account
    const b = await client('NewPhone');
    await code(b, { channel: 'sms', to: a.addresses!.phone, purpose: 'login' });
    const v = await verify(b, { channel: 'sms', to: a.addresses!.phone, purpose: 'login', code: outbox.codeFor(a.addresses!.phone) });
    expect(v.body.result).toBe('signed_in');
    expect(v.body.player).toMatchObject({ id: accountId, name: 'Ali' });
    expect(v.setCookie).toMatch(/^cc_session=[A-Za-z0-9_-]{40,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=15552000/);
    // the account's e-mail hears about the new device (no code in it)
    const notice = outbox.sent.find((m) => m.kind === 'new_login');
    expect(notice).toMatchObject({ channel: 'email', to: a.addresses!.email });
    expect(notice!.code).toBeUndefined();
    // the guest that device used before is gone (it had no games)
    await b.close();
    expect((await db.query('SELECT 1 FROM players WHERE name = $1', ['NewPhone'])).rowCount).toBe(0);
    await b.connect();
    expect(b.welcome.you.id).toBe(accountId);
    // a third device signs up with a new number but Ali's e-mail address: refused
    const c = await client('Cem');
    const addr = testAddresses();
    await code(c, { channel: 'sms', to: addr.phone, purpose: 'login' });
    await verify(c, { channel: 'sms', to: addr.phone, purpose: 'login', code: outbox.codeFor(addr.phone) });
    expect((await code(c, { channel: 'email', to: a.addresses!.email, purpose: 'signup' })).body.error).toBe('email_taken');
    // the database itself keeps both unique
    await expect(db.query('UPDATE players SET phone = $1, email = $2, account_at = now() WHERE name = $3', [a.addresses!.phone, 'other@example.com', 'Cem'])).rejects.toThrow(/players_phone_key/);
  });

  it('signs in on a new device with an e-mail code; an unknown address gets a notice instead of a code', async () => {
    const a = await client('Deniz', true);
    const b = await client('Laptop');
    await code(b, { channel: 'email', to: a.addresses!.email.toUpperCase(), purpose: 'login' });
    const v = await verify(b, { channel: 'email', to: a.addresses!.email, purpose: 'login', code: outbox.codeFor(a.addresses!.email) });
    expect(v.body).toMatchObject({ result: 'signed_in', player: { id: a.welcome.you.id } });
    // nothing about the new sign-in by e-mail goes out by SMS (cost)
    expect(outbox.sent.filter((m) => m.channel === 'sms' && m.kind !== 'code')).toHaveLength(0);
    const c = await client('Nobody');
    const r = await code(c, { channel: 'email', to: 'nobody@example.com', purpose: 'login' });
    expect(r.status).toBe(200); // the answer is the same as for a known address
    expect(outbox.sent.at(-1)).toMatchObject({ to: 'nobody@example.com', kind: 'no_account' });
    expect(outbox.sent.at(-1)!.code).toBeUndefined();
    expect((await verify(c, { channel: 'email', to: 'nobody@example.com', purpose: 'login', code: '000000' })).body.error).toBe('invalid_code');
  });

  it('the app gets its new token in the body (no cookie)', async () => {
    await app.close();
    const APP = 'capacitor://localhost';
    ({ app, base } = await startApp(db, clock, { appOrigins: [APP] }));
    const a = await client('Web', true);
    const post = (path: string, body: unknown, token: string) =>
      fetch(`${base}${path}`, { method: 'POST', headers: { origin: APP, 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const s = (await (await fetch(`${base}/api/session`, { method: 'POST', headers: { origin: APP, 'content-type': 'application/json' }, body: '{"name":"Phone","civ":"roman"}' })).json()) as any;
    await post('/api/auth/code', { channel: 'sms', to: a.addresses!.phone, purpose: 'login' }, s.token);
    const res = await post('/api/auth/verify', { channel: 'sms', to: a.addresses!.phone, purpose: 'login', code: outbox.codeFor(a.addresses!.phone) }, s.token);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe(APP);
    const body = (await res.json()) as any;
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    // the old token is dead, the new one is the account
    expect((await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${s.token}` } })).status).toBe(401);
    const me = (await (await fetch(`${base}/api/session`, { headers: { origin: APP, authorization: `Bearer ${body.token}` } })).json()) as any;
    expect(me.player.id).toBe(a.welcome.you.id);
  });
});

describe('code rules', () => {
  it('five wrong tries spend a code; a code expires; a resend waits a minute; a code works only where it was asked for', async () => {
    const a = await client('A');
    const { phone } = testAddresses();
    await code(a, { channel: 'sms', to: phone, purpose: 'login' });
    const right = outbox.codeFor(phone)!;
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 4; i >= 1; i--) expect((await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: wrong })).body).toEqual({ error: 'invalid_code', attemptsLeft: i });
    expect((await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: wrong })).body.error).toBe('too_many_attempts');
    expect((await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: right })).body.error).toBe('too_many_attempts');
    // a resend too soon says how long to wait
    const soon = await code(a, { channel: 'sms', to: phone, purpose: 'login' });
    expect(soon.status).toBe(429);
    expect(soon.body.error).toBe('too_soon');
    expect(soon.body.retryMs).toBeGreaterThan(0);
    clock.advance(61_000);
    expect((await code(a, { channel: 'sms', to: phone, purpose: 'login' })).status).toBe(200);
    // the code expires after ten minutes
    clock.advance(10 * 60_000 + 1);
    expect((await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: outbox.codeFor(phone) })).body.error).toBe('invalid_code');
    // another device cannot use a code asked for here
    await code(a, { channel: 'sms', to: phone, purpose: 'login' });
    const b = await client('B');
    expect((await verify(b, { channel: 'sms', to: phone, purpose: 'login', code: outbox.codeFor(phone) })).body.error).toBe('invalid_code');
    expect((await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: outbox.codeFor(phone) })).body.result).toBe('next');
  });

  it('at most five codes an hour to one address; the e-mail step expires; bad input is refused', async () => {
    const a = await client('A');
    const { phone, email } = testAddresses();
    for (let i = 0; i < 5; i++) {
      expect((await code(a, { channel: 'sms', to: phone, purpose: 'login' })).status).toBe(200);
      clock.advance(61_000);
    }
    expect((await code(a, { channel: 'sms', to: phone, purpose: 'login' })).body.error).toBe('too_soon');
    clock.advance(3_600_000);
    expect((await code(a, { channel: 'sms', to: phone, purpose: 'login' })).status).toBe(200);
    await verify(a, { channel: 'sms', to: phone, purpose: 'login', code: outbox.codeFor(phone) });
    // the e-mail must follow within 15 minutes
    clock.advance(15 * 60_000 + 1);
    expect((await code(a, { channel: 'email', to: email, purpose: 'signup' })).body.error).toBe('signup_expired');
    expect((await code(a, { channel: 'sms', to: '+90 212 123 45 67', purpose: 'login' })).body.error).toBe('invalid_phone');
    expect((await code(a, { channel: 'email', to: 'not-an-address', purpose: 'login' })).body.error).toBe('invalid_email');
    expect((await code(a, { channel: 'fax', to: email, purpose: 'login' })).body.error).toBe('bad_channel');
    expect((await code(a, { channel: 'sms', to: phone, purpose: 'admin' })).body.error).toBe('bad_purpose');
    // a cross-site page cannot ask for codes with the player's cookie
    expect((await a.api('POST', '/api/auth/code', { channel: 'sms', to: phone, purpose: 'login' }, { origin: 'https://evil.example' })).status).toBe(403);
    // no session, no code
    const anon = await fetch(`${base}/api/auth/code`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: '{}' });
    expect(anon.status).toBe(401);
  });

  it('SMS only to allowed countries, a daily SMS cap, and the per-IP limit', async () => {
    await app.close();
    ({ app, base } = await startApp(db, clock, { smsCountries: ['TR'], smsDailyCap: 2, ipCodesPerHour: 3 }));
    const a = await client('A');
    expect((await code(a, { channel: 'sms', to: '+14155552671', purpose: 'login' })).body.error).toBe('sms_country');
    expect((await code(a, { channel: 'sms', to: testAddresses().phone, purpose: 'login' })).status).toBe(200);
    expect((await code(a, { channel: 'sms', to: testAddresses().phone, purpose: 'login' })).status).toBe(200);
    expect((await code(a, { channel: 'sms', to: testAddresses().phone, purpose: 'login' })).body.error).toBe('accounts_busy');
    expect((await code(a, { channel: 'email', to: 'x@example.com', purpose: 'login' })).body.error).toBe('rate_limited');
  });

  it('without a delivery service accounts are off (and ranked play with them)', async () => {
    await app.close();
    const { noDelivery } = await import('../../server/auth');
    ({ app, base } = await startApp(db, clock, { delivery: noDelivery }));
    const a = await client('A');
    expect((await code(a, { channel: 'sms', to: testAddresses().phone, purpose: 'login' })).status).toBe(503);
  });

  it('a provider failure is reported without the address or the code', async () => {
    await app.close();
    const sent: string[] = [];
    configureReporter({ webhookUrl: 'http://127.0.0.1:9/none' });
    ({ app, base } = await startApp(db, clock, {
      delivery: { sms: true, email: true, send: async (m: { to: string }) => (sent.push(m.to), Promise.reject(new Error(`boom for ${m.to}`))) },
    }));
    const a = await client('A');
    const { phone } = testAddresses();
    const r = await code(a, { channel: 'sms', to: phone, purpose: 'login' });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe('delivery_failed');
    expect(sent).toEqual([phone]);
    const rep = lastReports.find((x) => x.event === 'code_delivery_failed')!;
    expect(rep.code).toBe('sms');
    expect(JSON.stringify(rep)).not.toContain(phone.slice(3));
    // the failed code was not kept: asking again works at once
    expect((await code(a, { channel: 'sms', to: phone, purpose: 'login' })).status).toBe(502);
    configureReporter({});
  });
});

describe('changing addresses, signing out, deleting', () => {
  it('a new e-mail address needs its own code and a code to the phone; a new number its code and one to the e-mail', async () => {
    const a = await client('A', true);
    const old = a.addresses!;
    const newEmail = testAddresses().email;
    const r = await code(a, { channel: 'email', to: newEmail, purpose: 'change' });
    expect(r.body).toMatchObject({ to: maskEmail(newEmail), confirmTo: maskPhone(old.phone) });
    expect(outbox.codeFor(old.phone)).toBeDefined();
    // the new address's code alone is not enough
    expect((await verify(a, { channel: 'email', to: newEmail, purpose: 'change', code: outbox.codeFor(newEmail) })).body.error).toBe('invalid_code');
    const ok = await verify(a, { channel: 'email', to: newEmail, purpose: 'change', code: outbox.codeFor(newEmail), confirmCode: outbox.codeFor(old.phone) });
    expect(ok.body).toMatchObject({ result: 'changed', account: { email: maskEmail(newEmail) } });
    const newPhone = testAddresses().phone;
    clock.advance(61_000);
    await code(a, { channel: 'sms', to: newPhone, purpose: 'change' });
    const ok2 = await verify(a, { channel: 'sms', to: newPhone, purpose: 'change', code: outbox.codeFor(newPhone), confirmCode: outbox.codeFor(newEmail) });
    expect(ok2.body.result).toBe('changed');
    expect((await db.query('SELECT phone, email FROM players WHERE id = $1', [a.welcome.you.id])).rows[0]).toEqual({ phone: newPhone, email: newEmail });
    // the old number is free again; someone else's number is not
    const b = await client('B', true);
    expect((await code(b, { channel: 'sms', to: newPhone, purpose: 'change' })).body.error).toBe('phone_taken');
    expect((await code(b, { channel: 'sms', to: b.addresses!.phone, purpose: 'change' })).body.error).toBe('same_address');
    // a guest has nothing to change
    const g = await client('G');
    expect((await code(g, { channel: 'sms', to: old.phone, purpose: 'change' })).status).toBe(403);
  });

  it('signs out this device, or every device (their sockets close)', async () => {
    const a = await client('A', true);
    const other = await client('Other');
    await code(other, { channel: 'email', to: a.addresses!.email, purpose: 'login' });
    await verify(other, { channel: 'email', to: a.addresses!.email, purpose: 'login', code: outbox.codeFor(a.addresses!.email) });
    await other.close();
    await other.connect();
    // this device only: its cookie is cleared, the other device stays in
    const cookieA = a.cookie;
    const out = await a.api('POST', '/api/auth/logout', {});
    expect(out.setCookie).toMatch(/^cc_session=; .*Max-Age=0/);
    expect((await fetch(`${base}/api/session`, { headers: { cookie: cookieA } })).status).toBe(401);
    expect((await other.api('GET', '/api/session')).status).toBe(200);
    // everywhere: the other device's socket hears it and closes
    const closed = new Promise<number>((r) => other.ws.once('close', (c) => r(c)));
    const cookieOther = other.cookie;
    await other.api('POST', '/api/auth/logout', { all: true });
    expect(await other.waitFor((m) => m.type === 'session_end')).toBeTruthy();
    expect(await closed).toBe(4001);
    expect((await fetch(`${base}/api/session`, { headers: { cookie: cookieOther } })).status).toBe(401);
  });

  it('deletes an account with codes to both addresses; old games stay for the opponent as "Deleted"; the number is free again', async () => {
    const a = await client('Silinecek', true);
    const b = await client('B', true);
    const g = await startInviteMatch(a, b);
    await code(a, { purpose: 'delete' });
    const codes = { code: outbox.codeFor(a.addresses!.phone), confirmCode: outbox.codeFor(a.addresses!.email) };
    // not in the middle of a game
    expect((await verify(a, { purpose: 'delete', ...codes })).body.error).toBe('finish_match_first');
    await a.send({ type: 'match.resign', matchId: g.id, version: g.a.version });
    await b.state(g.id, (m) => m.status === 'finished');
    clock.advance(61_000);
    await code(a, { purpose: 'delete' });
    const res = await verify(a, { purpose: 'delete', code: outbox.codeFor(a.addresses!.phone), confirmCode: outbox.codeFor(a.addresses!.email) });
    expect(res.body.result).toBe('deleted');
    expect(res.setCookie).toMatch(/Max-Age=0/);
    expect((await a.api('GET', '/api/session')).status).toBe(401);
    const row = (await db.query('SELECT name, phone, email, avatar, deleted_at FROM players WHERE id = $1', [a.welcome.you.id])).rows[0];
    expect(row).toMatchObject({ name: 'Deleted', phone: null, email: null, avatar: null });
    expect(row.deleted_at).not.toBeNull();
    const arch = await b.api('GET', '/api/matches');
    expect(arch.body.matches[0].opponent).toMatchObject({ name: 'Deleted', deleted: true });
    // the number can open a new account
    const c = await client('C');
    await code(c, { channel: 'sms', to: a.addresses!.phone, purpose: 'login' });
    expect((await verify(c, { channel: 'sms', to: a.addresses!.phone, purpose: 'login', code: outbox.codeFor(a.addresses!.phone) })).body.result).toBe('next');
  });

  it('a guest deletes itself with its session alone; an account cannot skip the codes', async () => {
    const g = await client('Guesty');
    expect((await g.api('DELETE', '/api/account')).body.result).toBe('deleted');
    expect((await db.query('SELECT name FROM players WHERE id = $1', [g.welcome.you.id])).rows[0].name).toBe('Deleted');
    const a = await client('A', true);
    expect((await a.api('DELETE', '/api/account')).body.error).toBe('codes_required');
  });
});

describe('archive and data export', () => {
  it('lists the player\'s finished games newest first, pages, opens one with its moves, and hides others\' games', async () => {
    const a = await client('Arşiv');
    const b = await client('Rakip');
    const c = await client('Başka');
    const g1 = await finishedGame(a, b);
    clock.advance(1000);
    await b.send({ type: 'match.rematch', matchId: g1.id });
    await a.send({ type: 'match.rematch', matchId: g1.id });
    const next = (await a.state(g1.id, (m) => !!m.nextMatchId)).nextMatchId;
    const n = await a.state(next, (m) => m.status === 'active');
    await a.send({ type: 'match.resign', matchId: next, version: n.version });
    await b.state(next, (m) => m.status === 'finished');
    const list = await a.api('GET', '/api/matches?limit=1');
    expect(list.body.more).toBe(true);
    expect(list.body.matches).toHaveLength(1);
    expect(list.body.matches[0]).toMatchObject({ id: next, kind: 'invite', rated: false, tc: '5+3', opponent: { id: b.welcome.you.id, name: 'Rakip', civ: 'roman' } });
    const page2 = await a.api('GET', `/api/matches?limit=1&before=${list.body.matches[0].endedAt}`);
    expect(page2.body.matches[0]).toMatchObject({ id: g1.id, plies: 2, result: '0-1', reason: 'resignation', you: 'w' });
    const one = await a.api('GET', `/api/matches/${g1.id}`);
    expect(one.body.match.moves).toEqual([{ uci: 'e2e4', san: 'e4' }, { uci: 'e7e5', san: 'e5' }]);
    expect(one.body.match.startFen).toMatch(/^rnbqkbnr\//);
    expect((await c.api('GET', `/api/matches/${g1.id}`)).status).toBe(404);
    expect((await c.api('GET', '/api/matches')).body.matches).toEqual([]);
    expect((await c.api('GET', '/api/matches/not-a-uuid')).status).toBe(404);
  });

  it('after the retention period a game\'s moves go; its result stays for the record', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await finishedGame(a, b);
    clock.advance(366 * 86_400_000);
    expect(await app.service.purgeArchive()).toBe(1);
    expect((await a.api('GET', '/api/matches')).body.matches).toEqual([]);
    expect((await db.query('SELECT result, moves FROM matches WHERE id = $1', [g.id])).rows[0]).toEqual({ result: '0-1', moves: [] });
  });

  it('exports everything kept about the player as one file', async () => {
    const a = await client('Veri', true);
    const b = await client('B');
    await finishedGame(a, b);
    const r = await a.api('GET', '/api/account/export');
    expect(r.status).toBe(200);
    expect(r.body.player).toMatchObject({ name: 'Veri', account: { phone: a.addresses!.phone, email: a.addresses!.email } });
    expect(r.body.games[0].moves).toHaveLength(2);
    expect(r.body.devicesSignedIn).toBe(1);
  });
});

describe('blocking and reporting', () => {
  it('blocked players do not meet: invite codes and watch codes stop working, the queue pairs around them, phrases stop', async () => {
    const a = await client('A', true);
    const b = await client('B', true);
    const g = await finishedGame(a, b);
    // block someone never met: refused
    const stranger = await client('S');
    expect((await a.api('POST', '/api/blocks', { playerId: stranger.welcome.you.id })).status).toBe(404);
    expect((await a.api('POST', '/api/blocks', { playerId: b.welcome.you.id })).body).toEqual({ ok: true });
    expect((await a.api('GET', '/api/blocks')).body.blocked).toEqual([{ id: b.welcome.you.id, name: 'B', civ: 'roman' }]);
    // B cannot join A's room (the code just does not work), nor A B's
    const room = await a.send({ type: 'room.create', tc: '5+3', color: 'w' });
    expect((await b.send({ type: 'room.join', code: room.match.inviteCode })).error).toBe('invite_invalid');
    await a.send({ type: 'match.leave', matchId: room.match.id });
    // a rematch of their old game is off
    expect((await b.send({ type: 'match.rematch', matchId: g.id })).error).toBe('opponent_unavailable');
    // the queue: A and B wait; C comes and is paired with A (the oldest), B keeps waiting
    await a.send({ type: 'queue.join', tc: '5+3' });
    clock.advance(1000);
    await b.send({ type: 'queue.join', tc: '5+3' });
    clock.advance(1000);
    await new Promise((r) => setTimeout(r, 150));
    expect((await a.send({ type: 'session.sync' })).queued).toBe('5+3');
    const c = await client('C', true);
    await c.send({ type: 'queue.join', tc: '5+3' });
    const pa = await a.waitFor((x) => x.type === 'state' && x.match.kind === 'queue');
    expect(pa.match.opponent.id === c.welcome.you.id || pa.match.creator.id === c.welcome.you.id).toBe(true);
    expect((await b.send({ type: 'session.sync' })).queued).toBe('5+3');
    // B watching A's game: as a wrong code
    expect((await b.send({ type: 'queue.leave' })).ok).toBe(true);
    expect((await b.send({ type: 'match.watch', code: pa.match.watch.code })).error).toBe('watch_invalid');
    // unblocked: B may watch
    expect((await a.api('DELETE', `/api/blocks/${b.welcome.you.id}`)).body).toEqual({ ok: true });
    expect((await b.send({ type: 'match.watch', code: pa.match.watch.code })).ok).toBe(true);
  });

  it('phrases from a blocked player are not delivered', async () => {
    const a = await client('A');
    const b = await client('B');
    const g = await startInviteMatch(a, b);
    await a.api('POST', '/api/blocks', { playerId: b.welcome.you.id });
    expect((await b.send({ type: 'match.say', matchId: g.id, phrase: 'good_luck' })).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 150));
    expect(a.messages.some((m) => m.type === 'phrase')).toBe(false);
  });

  it('reports a player from a shared game (once), optionally blocking them too', async () => {
    const a = await client('A');
    const b = await client('B');
    const c = await client('C');
    const g = await finishedGame(a, b);
    const rep = (body: Record<string, unknown>) => a.api('POST', '/api/reports', body);
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'spam' })).body.error).toBe('bad_reason');
    expect((await rep({ playerId: c.welcome.you.id, matchId: g.id, reason: 'abuse' })).status).toBe(404);
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'cheating', block: true })).body).toEqual({ ok: true });
    expect((await rep({ playerId: b.welcome.you.id, matchId: g.id, reason: 'cheating' })).body).toEqual({ ok: true });
    expect((await db.query('SELECT reason FROM reports')).rows).toEqual([{ reason: 'cheating' }]);
    expect((await a.api('GET', '/api/blocks')).body.blocked).toHaveLength(1);
  });
});

describe('privacy of accounts', () => {
  it('never logs a phone number, an e-mail address or a code', async () => {
    const lines: string[] = [];
    const orig = console.log;
    const { setQuiet } = await import('../../server/log');
    setQuiet(false);
    console.log = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
    try {
      const a = await client('A', true);
      const b = await client('B');
      await code(b, { channel: 'email', to: a.addresses!.email, purpose: 'login' });
      await verify(b, { channel: 'email', to: a.addresses!.email, purpose: 'login', code: '123456' });
      const text = lines.join('\n');
      expect(lines.length).toBeGreaterThan(2);
      expect(text).not.toContain(a.addresses!.phone.slice(3));
      expect(text).not.toContain(a.addresses!.email);
      for (const m of outbox.sent) if (m.code) expect(text).not.toContain(m.code);
      for (const l of lines) expect(Object.keys(JSON.parse(l)).every((k) => ['t', 'event', 'matchId', 'code', 'n'].includes(k))).toBe(true);
    } finally {
      console.log = orig;
      setQuiet(true);
    }
  });
});
