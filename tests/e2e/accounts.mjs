// One account on every device: a browser and a "phone" (two independent contexts) against the real online server +
// PostgreSQL. The same address through Google and through Apple, connecting the second sign-in, joining two accounts,
// progress arriving on an open device, a download that fails, signing out with unsent progress, and the reset of all
// players (scripts/reset-players.ts). Needs `npm run build` and PostgreSQL (TEST_DATABASE_URL).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pg = require('pg');

const PORT = 4195;
const URL = `http://localhost:${PORT}/`;
const OUT = 'test-results';
const DB = process.env.TEST_DATABASE_URL ?? 'postgres://chess:chess-dev@localhost:5432/chess_test';
mkdirSync(OUT, { recursive: true });

const admin = new pg.Client({ connectionString: DB });
await admin.connect();
await admin.query('DROP TABLE IF EXISTS opponent_ratings, friendships, purchases, match_commands, matches, players, schema_migrations, server_nodes, player_sockets, player_away, match_queue, spectators, rate_buckets, sessions, auth_codes, blocks, reports, password_resets, oauth_identities, oauth_states, resets CASCADE');

let server = null;
const logs = [];
async function startServer() {
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/server.mts'], {
    env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), HOST: '127.0.0.1', STATIC_DIR: 'dist', ALLOWED_ORIGINS: `http://localhost:${PORT}` },
    stdio: 'pipe',
  });
  server.stderr.on('data', (d) => logs.push(String(d)));
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server timeout')), 20000);
    server.stdout.on('data', (d) => (logs.push(String(d)), String(d).includes('"listening"') && (clearTimeout(t), resolve())));
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
}
async function stopServer() {
  const s = server;
  server = null;
  await new Promise((r) => (s.once('exit', r), s.kill('SIGTERM')));
}
await startServer();

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};
const browser = await chromium.launch();
const errors = [];
/** Which provider account each browser "chooses" on the provider's page; `cancel` turns the page down. */
const chooses = {};
const identityOf = (name) => ({ sub: `e2e-${name.toLowerCase()}`, email: `${name.toLowerCase()}@example.com` });
function signInPage(route, name) {
  const u = new globalThis.URL(route.request().url());
  const back = u.searchParams.get('redirect_uri');
  const state = u.searchParams.get('state');
  const who = chooses[name] ?? identityOf(name);
  const code = Buffer.from(JSON.stringify({ ...who, nonce: u.searchParams.get('nonce') })).toString('base64url');
  const answer = who.cancel ? { state, error: 'access_denied' } : { state, code };
  if (u.hostname === 'accounts.google.com') return route.fulfill({ status: 302, headers: { location: `${back}?${new URLSearchParams(answer)}` } });
  // Apple answers with a form POST to the callback
  const fields = Object.entries(answer).map(([k, v]) => `<input type="hidden" name="${k}" value="${v}">`).join('');
  return route.fulfill({ contentType: 'text/html', body: `<form method="post" action="${back}">${fields}</form><script>document.forms[0].submit()</script>` });
}

const KEY = 'chess-civilizations.profile.v1';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
async function device(name, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, ...options });
  await ctx.route(/^https:\/\/(accounts\.google\.com|appleid\.apple\.com)\//, (route) => signInPage(route, name));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  await page.goto(URL);
  return { ctx, page, name };
}
const prof = (d) => d.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
/** Points for a finished game, given while the page is away (the stored profile is read at the next start). */
async function earn(d, single) {
  await d.page.goto('about:blank');
  const s = await d.ctx.newPage();
  await s.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<p>' }));
  await s.goto(URL + 'blank');
  await s.evaluate(([k, n]) => { const p = JSON.parse(localStorage.getItem(k)); p.progress.points.single = n; localStorage.setItem(k, JSON.stringify(p)); }, [KEY, single]);
  await s.close();
  await d.page.goto(URL);
}
const points = async (d) => (await prof(d))?.progress?.points?.single;
const waitPoints = (d, n, timeout = 12000) => d.page.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k))?.progress?.points?.single === n, [KEY, n], { timeout }).then(() => true, () => false);
async function account(d) {
  await d.page.goto(URL);
  await d.page.click('.mm-profile');
  await d.page.click('[data-act="account"]');
  await d.page.waitForSelector('.screen-account');
}
const facts = async (d) => (await d.page.locator('.acc-facts').textContent()).replace(/\s+/g, ' ');
const signIn = async (d, provider) => {
  await d.page.click(`.sso-${provider}:not([disabled])`, { timeout: 15000 });
};
const accounts = async () => (await admin.query('SELECT count(DISTINCT player_id)::int AS n FROM oauth_identities')).rows[0].n;

try {
  // ── the computer: a profile, some progress, Google ──
  const web = await device('Ada');
  await onboard(web.page, 'Ada');
  await earn(web, 100);
  // a guest may change the name; the sign-in page says that an account's stays
  const nameField = (d) => d.page.evaluate(() => { const i = document.querySelector('#profile-username'); return { value: i.value, fixed: i.readOnly, pencil: !!document.querySelector('[data-act="edit-name"]'), hint: document.querySelector('.pf-name-field small').textContent }; });
  await web.page.goto(URL);
  await web.page.click('.mm-profile');
  await web.page.waitForSelector('#profile-username');
  const asGuest = await nameField(web);
  await web.page.fill('#profile-username', 'Adam');
  await web.page.click('[data-act="save"]');
  const named = (d, name) => d.page.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k))?.username === n, [KEY, name], { timeout: 8000 }).catch(() => undefined);
  await named(web, 'Adam');
  const renamed = (await prof(web)).username;
  await web.page.fill('#profile-username', 'Ada');
  await web.page.click('[data-act="save"]');
  await named(web, 'Ada');
  check('a guest can change the name', !asGuest.fixed && asGuest.pencil && renamed === 'Adam' && (await prof(web)).username === 'Ada', JSON.stringify(asGuest));
  await account(web);
  check('before signing in the page says which name stays', /“Ada”.*can’t be changed later/.test(await web.page.textContent('.acc-connect')));
  await web.page.screenshot({ path: `${OUT}/accounts-name-note.png` });
  await signIn(web, 'google');
  await web.page.waitForSelector('.acc-facts', { timeout: 15000 });
  check('the account shows both ways in: Google with its address, Apple to be connected', /Google.*ada@example\.com/.test(await facts(web)) && /Apple.*Not connected/.test(await facts(web)), await facts(web));
  await web.page.waitForTimeout(500);
  await web.page.screenshot({ path: `${OUT}/accounts-one.png` });

  await web.page.goto(URL);
  await web.page.click('.mm-profile');
  await web.page.waitForSelector('#profile-username');
  await web.page.waitForTimeout(700);
  const asAccount = await nameField(web);
  await web.page.focus('#profile-username');
  await web.page.keyboard.type('Zed');
  check('signed in, the name is fixed: no pencil, typing changes nothing', asAccount.fixed && !asAccount.pencil && /can’t be changed/.test(asAccount.hint) && (await nameField(web)).value === 'Ada', JSON.stringify(asAccount));
  await web.page.screenshot({ path: `${OUT}/accounts-name-fixed.png` });
  // the page opened before the server has answered: the name closes when it does
  let answer;
  const held = new Promise((r) => (answer = r));
  await web.ctx.route('**/api/session', async (r) => { await held; await r.continue(); });
  await web.page.evaluate(() => localStorage.removeItem('chess-civilizations.signedIn.v1'));
  await web.page.goto(URL);
  await web.page.click('.mm-profile');
  await web.page.waitForSelector('#profile-username');
  const early = (await nameField(web)).fixed;
  await web.page.fill('#profile-username', 'Zed');
  answer();
  await web.page.waitForFunction(() => document.querySelector('#profile-username')?.readOnly, null, { timeout: 8000 }).catch(() => undefined);
  const late = await nameField(web);
  await web.ctx.unroute('**/api/session');
  check('an open profile page closes the name when the server says there is an account', !early && late.fixed && late.value === 'Ada', JSON.stringify([early, late]));
  // an older app or an edited page: what it sends does not change the name
  const tried = await web.page.evaluate(async () => {
    const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    const { save } = await fetch('/api/account/save').then((r) => r.json());
    const put = await post('/api/account/save', { save: { ...save, updatedAt: Date.now() + 5000, profile: { ...save.profile, username: 'Zed' } } });
    const s = await post('/api/session', { name: 'Zed', civ: save.profile.civ });
    return [put.save.profile.username, s.player.name];
  });
  check('the server keeps the name whatever a device sends', tried.join() === 'Ada,Ada', tried.join());

  // ── the phone: Apple with the same address, right from the entry screen ──
  chooses.Phone = { sub: 'apple-ada', email: 'ada@example.com' };
  const phone = await device('Phone', PHONE);
  await signIn(phone, 'apple');
  await phone.page.waitForSelector('.screen-menu', { timeout: 15000 });
  const pp = await prof(phone);
  check('Apple on the phone with the same address opens the same account and progress', pp.username === 'Ada' && pp.progress.points.single === 100 && (await accounts()) === 1, `${pp.username} ${pp.progress.points.single}`);

  // ── both open: what one earns shows on the other ──
  await account(phone);
  check('the phone now shows both sign-ins connected', /Apple.*ada@example\.com/.test(await facts(phone)) && /Google.*ada@example\.com/.test(await facts(phone)) && (await phone.page.locator('[data-act="connect"]').count()) === 0, await facts(phone));
  await phone.page.waitForTimeout(500);
  await phone.page.screenshot({ path: `${OUT}/accounts-both-phone.png` });
  await phone.page.evaluate(() => localStorage.setItem('chess-civilizations.online.v1', '1'));
  await earn(web, 180);
  check('progress made on the computer reaches the phone', await (async () => { await phone.page.goto(URL); return waitPoints(phone, 180); })());
  await phone.page.waitForTimeout(6000); // both are open and settled
  await earn(web, 230);
  check('… also while the phone just stays open (no reload)', await waitPoints(phone, 230));

  // ── a hidden Apple address: another account, connected by hand ──
  chooses.Eve = { sub: 'google-eve', email: 'eve@example.com' };
  const eve = await device('Eve');
  await onboard(eve.page, 'Eve');
  await earn(eve, 60);
  await account(eve);
  await signIn(eve, 'google');
  await eve.page.waitForSelector('.acc-facts', { timeout: 15000 });
  chooses.EvePhone = { sub: 'apple-eve', email: 'x1y2z3@privaterelay.appleid.com' };
  const evePhone = await device('EvePhone', PHONE);
  await onboard(evePhone.page, 'Evie');
  await earn(evePhone, 300);
  await account(evePhone);
  await signIn(evePhone, 'apple');
  await evePhone.page.waitForSelector('.acc-facts', { timeout: 15000 });
  check('a hidden address cannot be recognised: an account of its own at first', (await accounts()) === 3);
  await evePhone.page.waitForTimeout(500);
  await evePhone.page.screenshot({ path: `${OUT}/accounts-connect-phone.png` });
  chooses.EvePhone = { sub: 'google-eve', email: 'eve@example.com' };
  await evePhone.page.click('[data-act="connect"][data-provider="google"]:not([disabled])');
  await evePhone.page.waitForSelector('.modal [data-v="1"]', { timeout: 15000 });
  const ask = await evePhone.page.locator('.modal').textContent();
  check('connecting a Google that has its own progress asks first, naming it', /Eve/.test(ask) && /60 game points/.test(ask) && /Evie/.test(ask), ask.replace(/\s+/g, ' ').slice(0, 200));
  await evePhone.page.waitForTimeout(400);
  await evePhone.page.screenshot({ path: `${OUT}/accounts-join-phone.png` });
  await evePhone.page.click('.modal [data-v="0"]');
  check('"no" leaves both as they were', (await accounts()) === 3 && (await points(evePhone)) === 300);
  await evePhone.page.click('[data-act="connect"][data-provider="google"]:not([disabled])');
  await evePhone.page.click('.modal [data-v="1"]', { timeout: 15000 });
  await evePhone.page.waitForFunction(() => !document.querySelector('[data-act="connect"]') && document.querySelector('.acc-facts'), null, { timeout: 10000 });
  check('"yes" makes them one account with both sign-ins', (await accounts()) === 2 && /Google.*eve@example\.com/.test(await facts(evePhone)), await facts(evePhone));
  await eve.page.goto(URL);
  check('the computer that was signed in to the other account now has the joined progress', (await waitPoints(eve, 300)) && (await prof(eve)).username === 'Evie', JSON.stringify([(await prof(eve)).username, await points(eve)]));

  // ── connecting a sign-in nobody used yet ──
  chooses.Kim = { sub: 'google-kim', email: 'kim@example.com' };
  const kim = await device('Kim');
  await onboard(kim.page, 'Kim');
  await account(kim);
  await signIn(kim, 'google');
  await kim.page.waitForSelector('.acc-facts', { timeout: 15000 });
  chooses.Kim = { sub: 'apple-kim', email: 'k9@privaterelay.appleid.com' };
  await kim.page.click('[data-act="connect"][data-provider="apple"]:not([disabled])', { timeout: 15000 });
  await kim.page.waitForFunction(() => !document.querySelector('[data-act="connect"]') && document.querySelector('.acc-facts'), null, { timeout: 15000 });
  check('a new Apple sign-in connects without a question', /k9@privaterelay/.test(await facts(kim)) && (await kim.page.locator('.modal [data-v]').count()) === 0);
  await earn(kim, 40);
  await kim.page.waitForTimeout(4000);
  chooses.KimPhone = chooses.Kim;
  const kimPhone = await device('KimPhone', PHONE);
  await signIn(kimPhone, 'apple');
  await kimPhone.page.waitForSelector('.screen-menu', { timeout: 15000 });
  check('… and from then on opens the same progress on a new phone', (await points(kimPhone)) === 40);

  // ── the progress cannot be loaded at first: the guest's must not go to the account ──
  chooses.Slow = { sub: 'google-kim', email: 'kim@example.com' };
  const slow = await device('Slow');
  await onboard(slow.page, 'Guesty');
  await earn(slow, 999);
  let down = true;
  await slow.ctx.route('**/api/account/save', (r) => (down ? r.abort() : r.continue()));
  await account(slow);
  await signIn(slow, 'google');
  await slow.page.waitForSelector('.acc-facts', { timeout: 15000 });
  await slow.page.waitForTimeout(5000);
  await slow.page.reload(); // … not even after a restart
  await slow.page.waitForTimeout(1500);
  down = false;
  const got = await waitPoints(slow, 40, 30000);
  await slow.page.waitForTimeout(4000);
  const kimSave = (await admin.query("SELECT p.cloud_save->'progress'->'points'->>'single' AS n, p.name FROM players p JOIN oauth_identities o ON o.player_id = p.id WHERE o.subject = 'google-kim'")).rows[0];
  check('a failed download is tried again and never mixes the guest into the account', got && Number(kimSave.n) === 40 && kimSave.name === 'Kim' && (await prof(slow)).username === 'Kim', JSON.stringify(kimSave));
  await account(slow);
  await slow.page.click('[data-act="logout"]');
  await slow.page.click('.modal [data-v="1"]');
  await slow.page.waitForFunction((k) => JSON.parse(localStorage.getItem(k)).username === 'Guesty', KEY, { timeout: 10000 });
  check('signing out gives the guest back as it was', (await points(slow)) === 999);

  // ── a name belongs to one account ──
  chooses.Max = { sub: 'google-max', email: 'max@example.com' };
  const max = await device('Max');
  await max.page.click('[data-act="guest"]');
  await max.page.fill('.screen-onboarding input', 'KIM');
  await max.page.click('[data-act="create"]');
  await max.page.waitForSelector('#username-msg.is-error', { timeout: 8000 });
  check('a new profile cannot take the name of an account', /This name is taken/.test(await max.page.textContent('#username-msg')) && !(await prof(max))?.onboarded);
  await max.page.waitForTimeout(300);
  await max.page.screenshot({ path: `${OUT}/accounts-name-taken.png` });
  await max.page.fill('.screen-onboarding input', 'Max');
  await max.page.click('[data-act="create"]');
  await named(max, 'Max');
  await max.page.goto(URL);
  await max.page.click('.mm-profile');
  await max.page.fill('#profile-username', 'kim');
  await max.page.click('[data-act="save"]');
  await max.page.waitForSelector('[data-role="dirty"].is-error', { timeout: 8000 });
  check('… nor can a guest change theirs to it', /This name is taken.*sign in/.test(await max.page.textContent('[data-role="dirty"]')) && (await prof(max)).username === 'Max');
  await max.page.screenshot({ path: `${OUT}/accounts-name-taken-profile.png` });
  // somebody else took "Max" before this guest signs in
  await admin.query("UPDATE players SET name_key = 'max' WHERE id = (SELECT player_id FROM oauth_identities WHERE subject = 'google-kim')");
  await account(max);
  await max.page.waitForFunction(() => /belongs to another account/.test(document.querySelector('.acc-connect')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  check('the sign-in page says that the name went to somebody else', /“Max” belongs to another account/.test(await max.page.textContent('.acc-connect')));
  await signIn(max, 'google');
  await max.page.waitForSelector('.acc-facts', { timeout: 15000 });
  await named(max, 'Max2');
  await max.page.waitForTimeout(400);
  await max.page.screenshot({ path: `${OUT}/accounts-name-given.png` });
  await max.page.goto(URL);
  await max.page.click('.mm-profile');
  await max.page.waitForFunction(() => document.querySelector('#profile-username')?.readOnly === false, null, { timeout: 8000 }).catch(() => undefined);
  const given = await nameField(max);
  check('a new account whose name is taken gets a free one it may change once', given.value === 'Max2' && !given.fixed && /change this one once/.test(given.hint), JSON.stringify(given));
  await max.page.screenshot({ path: `${OUT}/accounts-name-open.png` });
  await max.page.fill('#profile-username', 'max');
  await max.page.click('[data-act="save"]');
  await max.page.waitForSelector('[data-role="dirty"].is-error', { timeout: 8000 });
  await max.page.fill('#profile-username', 'Maxim');
  await max.page.click('[data-act="save"]');
  await named(max, 'Maxim');
  await max.page.waitForTimeout(4500);
  const own = await nameField(max);
  const kept = (await admin.query("SELECT name, name_key, name_open FROM players WHERE id = (SELECT player_id FROM oauth_identities WHERE subject = 'google-max')")).rows[0];
  check('… and the one it chooses stays', own.value === 'Maxim' && own.fixed && kept.name === 'Maxim' && kept.name_key === 'maxim' && !kept.name_open, JSON.stringify([own, kept]));

  // ── every player removed ──
  await stopServer();
  await admin.query("UPDATE server_nodes SET heartbeat_at = now() - interval '1 hour'");
  const run = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/reset-players.ts', '--erase-all'], { env: { ...process.env, DATABASE_URL: DB }, encoding: 'utf8' });
  check('the reset script removes every player', run.status === 0 && (await admin.query('SELECT count(*)::int AS n FROM players')).rows[0].n === 0, (run.stdout + run.stderr).trim().slice(0, 200));
  await startServer();
  await web.page.goto(URL);
  await web.page.waitForSelector('.welcome', { timeout: 15000 });
  check('a device that was signed in starts at the entry screen again, without the old progress', !(await prof(web))?.onboarded && !(await points(web)));
  await web.page.waitForTimeout(400);
  await web.page.screenshot({ path: `${OUT}/accounts-reset.png` });
  await signIn(web, 'google');
  await web.page.waitForSelector('[data-act="create"]', { timeout: 15000 });
  await web.page.fill('.screen-onboarding input', 'Ada2');
  await web.page.click('[data-act="create"]');
  await web.page.waitForFunction((k) => JSON.parse(localStorage.getItem(k))?.onboarded, KEY, { timeout: 15000 });
  await earn(web, 20);
  await web.page.waitForTimeout(4000);
  await phone.page.goto(URL);
  await phone.page.waitForSelector('.welcome', { timeout: 15000 });
  await signIn(phone, 'apple');
  await phone.page.waitForSelector('.screen-menu', { timeout: 15000 });
  check('after the reset the same address is again one account on both devices', (await prof(phone)).username === 'Ada2' && (await points(phone)) === 20 && (await accounts()) === 1, JSON.stringify([(await prof(phone)).username, await points(phone)]));
  await web.page.reload();
  await web.page.waitForTimeout(1500);
  check('the new profile is not reset a second time', (await prof(web)).username === 'Ada2' && (await points(web)) === 20);

  check('the server log has no address or identity', !/@example\.com|privaterelay|google-|apple-/.test(logs.join('')));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('the accounts flow ran to the end', false, String(err?.stack ?? err).slice(0, 600));
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}/accounts-fail-${browser.contexts().indexOf(c)}.png` }).catch(() => {});
} finally {
  await browser.close();
  if (server) await stopServer();
  await admin.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
