/**
 * The shop against a real server + PostgreSQL: purchases signed under a stand-in for Apple's certificate chain,
 * one right per transaction, spending it, the account's save, guests that sign in, refunds.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sign, X509Certificate } from 'node:crypto';
import { freshDb, startApp, Client, FakeClock, startInviteMatch } from './helpers';
import { APPLE_ROOT, BUNDLE_ID, CIV_CHANGE, verifyAppleJws } from '../../server/shop';
import type { Db } from '../../server/db';
import type { App } from '../../server/app';

/** A certificate chain with the marks Apple's has (or without them). */
function chain(marked = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'cc-chain-'));
  const f = (n: string) => path.join(dir, n);
  const ssl = (...a: string[]) => execFileSync('openssl', a, { stdio: 'pipe' });
  try {
    for (const n of ['root', 'mid', 'leaf']) ssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', f(`${n}.key`));
    writeFileSync(f('mid.ext'), `basicConstraints=critical,CA:TRUE\n${marked ? '1.2.840.113635.100.6.2.1=ASN1:NULL\n' : ''}`);
    writeFileSync(f('leaf.ext'), `basicConstraints=critical,CA:FALSE\n${marked ? '1.2.840.113635.100.6.11.1=ASN1:NULL\n' : ''}`);
    ssl('req', '-x509', '-new', '-key', f('root.key'), '-subj', '/CN=Test Root', '-days', '3650', '-out', f('root.pem'), '-addext', 'basicConstraints=critical,CA:TRUE');
    for (const [n, by] of [['mid', 'root'], ['leaf', 'mid']]) {
      ssl('req', '-new', '-key', f(`${n}.key`), '-subj', `/CN=Test ${n}`, '-out', f(`${n}.csr`));
      ssl('x509', '-req', '-in', f(`${n}.csr`), '-CA', f(`${by}.pem`), '-CAkey', f(`${by}.key`), '-set_serial', n === 'mid' ? '2' : '3', '-days', '3650', '-extfile', f(`${n}.ext`), '-out', f(`${n}.pem`));
    }
    const pem = (n: string) => readFileSync(f(n), 'utf8');
    return { root: pem('root.pem'), key: pem('leaf.key'), x5c: ['leaf', 'mid', 'root'].map((n) => new X509Certificate(pem(`${n}.pem`)).raw.toString('base64')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const apple = chain();
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jws(payload: Record<string, unknown>, c = apple): string {
  const head = `${b64({ alg: 'ES256', x5c: c.x5c })}.${b64({ signedDate: Date.now() + 60_000, ...payload })}`;
  return `${head}.${sign('sha256', Buffer.from(head), { key: c.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
let tx = 1000;
const purchase = (over: Record<string, unknown> = {}, c = apple) =>
  jws({ transactionId: String(++tx), bundleId: BUNDLE_ID, productId: CIV_CHANGE, purchaseDate: Date.now(), type: 'Consumable', environment: 'Sandbox', ...over }, c);

let db: Db;
let app: App;
let base: string;
const clients: Client[] = [];
const client = async (name: string, account = false) => {
  const c = await Client.create(base, name, { account });
  clients.push(c);
  return c;
};
const save = (civ: string, updatedAt = 1000) => ({
  v: 1, updatedAt,
  profile: { username: 'Ali', civ, avatar: 2, look: {}, menuThemeId: 'endless-observatory', ranks: {}, onboarded: true, createdAt: '2026-01-01T00:00:00.000Z' },
  stats: {}, history: [], progress: { points: { single: 50 } }, puzzles: { solved: {} },
});

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => {
  await db.query('TRUNCATE purchases, match_commands, matches, players, rate_buckets, server_nodes CASCADE');
  ({ app, base } = await startApp(db, new FakeClock(), { appleRoot: apple.root }));
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

describe('App Store signatures', () => {
  it("believes only Apple's own chain", () => {
    expect(verifyAppleJws(purchase(), apple.root)).toMatchObject({ productId: CIV_CHANGE });
    expect(verifyAppleJws(purchase())).toBeNull(); // the real root is the default
    expect(verifyAppleJws(purchase({}, chain()), apple.root)).toBeNull(); // someone else's chain
    // our chain in the header, another key behind the signature
    expect(verifyAppleJws(purchase({}, { ...apple, key: chain().key }), apple.root)).toBeNull();
    const plain = chain(false);
    expect(verifyAppleJws(purchase({}, plain), plain.root)).toBeNull(); // not a receipt-signing certificate
    const [h, , s] = purchase().split('.');
    expect(verifyAppleJws(`${h}.${b64({ transactionId: '1' })}.${s}`, apple.root)).toBeNull();
    expect(verifyAppleJws(purchase({ signedDate: Date.UTC(2001, 0, 1) }), apple.root)).toBeNull();
    for (const x of [null, '', 'a.b.c', 12, {}]) expect(verifyAppleJws(x, apple.root)).toBeNull();
    expect(new X509Certificate(APPLE_ROOT).fingerprint256.replace(/:/g, '')).toBe('63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179');
  });
});

describe('the civilization change', () => {
  it('a purchase gives one change, once; a guest can buy and use it', async () => {
    const g = await client('Guest1');
    expect((await g.api('GET', '/api/shop')).body).toEqual({ civ: 'roman', credits: 0 });
    expect((await g.api('POST', '/api/shop/use', { civ: 'turkish' })).body.error).toBe('no_credit');
    const p = purchase();
    expect((await g.api('POST', '/api/shop/redeem', { jws: p })).body).toEqual({ granted: true, civ: 'roman', credits: 1 });
    expect((await g.api('POST', '/api/shop/redeem', { jws: p })).body).toEqual({ granted: false, civ: 'roman', credits: 1 });
    // the same purchase from another player gives nothing
    const h = await client('Guest2');
    expect((await h.api('POST', '/api/shop/redeem', { jws: p })).body).toMatchObject({ granted: false, credits: 0 });
    expect((await g.api('POST', '/api/shop/use', { civ: 'roman' })).body.error).toBe('same_civ');
    expect((await g.api('POST', '/api/shop/use', { civ: 'viking' })).body.error).toBe('bad_civ');
    expect((await g.api('POST', '/api/shop/use', { civ: 'turkish' })).body).toEqual({ civ: 'turkish', credits: 0 });
    expect((await g.api('GET', '/api/session')).body.player.civ).toBe('turkish');
    expect((await g.api('POST', '/api/shop/use', { civ: 'japanese' })).body.error).toBe('no_credit');
  });

  it('refuses purchases that are not ours', async () => {
    const g = await client('G');
    for (const bad of [purchase({ bundleId: 'com.other.app' }), purchase({ productId: 'other' }), purchase({ environment: 'Xcode' }), purchase({}, chain()), 'x', undefined]) {
      expect((await g.api('POST', '/api/shop/redeem', { jws: bad })).body.error).toBe('bad_purchase');
    }
    expect((await g.api('POST', '/api/shop/redeem', { jws: purchase({ revocationDate: 5 }) })).body.error).toBe('purchase_refunded');
    expect((await g.api('GET', '/api/shop')).body.credits).toBe(0);
  });

  it("changes the account's civilization on every device; a later save or session cannot take it back", async () => {
    const a = await client('Ada', true);
    await a.api('POST', '/api/account/save', { save: save('japanese') });
    await a.api('POST', '/api/shop/redeem', { jws: purchase() });
    expect((await a.api('POST', '/api/shop/use', { civ: 'egyptian' })).body).toEqual({ civ: 'egyptian', credits: 0 });
    const got = (await a.api('GET', '/api/account/save')).body.save;
    expect(got.profile).toMatchObject({ civ: 'egyptian', avatar: 2 });
    expect(got.progress.points.single).toBe(50);
    // a device that has not heard of it yet
    expect((await a.api('POST', '/api/account/save', { save: save('japanese', 9000) })).body.save.profile.civ).toBe('egyptian');
    expect((await a.api('POST', '/api/session', { name: 'Ada', civ: 'japanese' })).body.player.civ).toBe('egyptian');
  });

  it('two requests at once spend one change', async () => {
    const g = await client('G');
    await g.api('POST', '/api/shop/redeem', { jws: purchase() });
    const r = await Promise.all(['egyptian', 'japanese'].map((civ) => g.api('POST', '/api/shop/use', { civ })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 402]);
  });

  it('waits for a running game', async () => {
    const [a, b] = [await client('A'), await client('B')];
    await a.api('POST', '/api/shop/redeem', { jws: purchase() });
    await startInviteMatch(a, b);
    expect((await a.api('POST', '/api/shop/use', { civ: 'japanese' })).body.error).toBe('finish_match_first');
    expect((await a.api('GET', '/api/shop')).body.credits).toBe(1);
  });

  it("a guest's unused change moves to the account it signs in to; it is in the data export", async () => {
    const a = await client('Ada', true);
    const d = await client('Device');
    await d.api('POST', '/api/shop/redeem', { jws: purchase() });
    expect((await d.oauth(a.identity!)).body.result).toBe('signed_in');
    expect((await d.api('GET', '/api/shop')).body.credits).toBe(1);
    expect((await d.api('GET', '/api/account/export')).body.purchases).toEqual([expect.objectContaining({ product: CIV_CHANGE, usedAt: null, refundedAt: null })]);
  });

  it("Apple's refund notice takes an unused change back; an unsigned one is refused", async () => {
    const g = await client('G');
    const t = { transactionId: '777', bundleId: BUNDLE_ID, productId: CIV_CHANGE, purchaseDate: 1, environment: 'Production' };
    await g.api('POST', '/api/shop/redeem', { jws: jws(t) });
    const notice = (notificationType: string, c = apple) => fetch(`${base}/api/shop/apple/notifications`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload: jws({ notificationType, data: { signedTransactionInfo: jws({ ...t, revocationDate: 2 }) } }, c) }) });
    expect((await notice('REFUND', chain())).status).toBe(400);
    expect((await notice('TEST')).status).toBe(200);
    expect((await g.api('GET', '/api/shop')).body.credits).toBe(1);
    expect((await notice('REFUND')).status).toBe(200);
    expect((await g.api('GET', '/api/shop')).body.credits).toBe(0);
    expect((await notice('REFUND_REVERSED')).status).toBe(200);
    expect((await g.api('GET', '/api/shop')).body.credits).toBe(1);
  });

  it('deleting the account keeps the transaction, without the player', async () => {
    const a = await client('Ada', true);
    const jwsText = purchase();
    await a.api('POST', '/api/shop/redeem', { jws: jwsText });
    expect((await a.api('POST', '/api/account/delete')).status).toBe(200);
    expect((await db.query('SELECT player_id FROM purchases')).rows).toEqual([{ player_id: null }]);
    const g = await client('G');
    expect((await g.api('POST', '/api/shop/redeem', { jws: jwsText })).body).toMatchObject({ granted: false, credits: 0 });
  });

  it('a player whose online play is closed can still use what was paid for', async () => {
    const g = await client('G');
    await db.query('UPDATE players SET banned_at = now()');
    expect((await g.api('POST', '/api/shop/redeem', { jws: purchase() })).body.credits).toBe(1);
    expect((await g.api('POST', '/api/shop/use', { civ: 'japanese' })).body).toMatchObject({ civ: 'japanese', credits: 0 });
    expect((await g.api('GET', '/api/blocks')).status).toBe(403);
  });
});
