// Two independent browsers against the real online server + PostgreSQL:
// Play a Friend (link + code, ready, colours, moves, clocks, refresh, server restart, draw offer,
// checkmate, result screen, PGN download, rematch, resignation) and Online Games (search, cancel,
// pairing, the same match flow). Needs `npm run build` and PostgreSQL (TEST_DATABASE_URL, default
// the local chess_test database). Screenshots go to test-results/online-*.png.
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pg = require('pg');

const PORT = 4191;
const URL = `http://localhost:${PORT}/`;
const OUT = 'test-results';
const DB = process.env.TEST_DATABASE_URL ?? 'postgres://chess:chess-dev@localhost:5432/chess_test';
mkdirSync(OUT, { recursive: true });

// fresh database
const admin = new pg.Client({ connectionString: DB });
await admin.connect();
await admin.query('DROP TABLE IF EXISTS opponent_ratings, friendships, purchases, match_commands, matches, players, schema_migrations, server_nodes, player_sockets, player_away, match_queue, spectators, rate_buckets, sessions, auth_codes, blocks, reports, password_resets, oauth_identities, oauth_states, resets CASCADE');
await admin.end();

let server = null;
const logs = [];
async function startServer() {
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/server.mts'], {
    env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), HOST: '127.0.0.1', STATIC_DIR: 'dist', PADDLE_WEBHOOK_SECRET: 'e2e-paddle', SPECTATE_DELAY_MS: '1500', ABANDON_MS: '5000', ALLOWED_ORIGINS: `http://localhost:${PORT}` },
    stdio: 'pipe',
  });
  server.stdout.on('data', (d) => logs.push(String(d)));
  server.stderr.on('data', (d) => logs.push(String(d)));
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server timeout')), 20000);
    server.stdout.on('data', (d) => String(d).includes('"listening"') && (clearTimeout(t), resolve()));
    server.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
}
async function stopServer() {
  const s = server;
  server = null;
  await new Promise((r) => {
    s.once('exit', r);
    s.kill('SIGTERM');
  });
}
await startServer();

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};

const browser = await chromium.launch();
const errors = [];
async function player(name, civ) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL });
  // Google's and Apple's sign-in pages: answered here, as if the player chose their account (see server.mts)
  await ctx.route(/^https:\/\/(accounts\.google\.com|appleid\.apple\.com)\//, (route) => signInPage(route, name));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await page.goto(URL);
  await onboard(page, name);
  await page.evaluate((civ) => { const p = JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')); p.civ = civ; localStorage.setItem('chess-civilizations.profile.v1', JSON.stringify(p)); }, civ);
  await page.goto(URL);
  await page.waitForSelector('.screen-menu');
  return { ctx, page, name };
}
const mode = async (p, m) => {
  await p.page.goto(URL);
  await p.page.waitForSelector('.screen-menu');
  // friend games: Play a Friend on the Play tab; ranked games: Find Match on the Ranked tab (starts the search)
  if (m === 'online') {
    await p.page.click('.mm-tab[data-tab="ranked"]');
    await p.page.click('.mm-band [data-act="find-match"]');
  } else {
    await p.page.click('.mm-mode[data-mode="friend"]');
    await p.page.click('.mm-band [data-act="play"]');
  }
};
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
/** Signs in on the account screen (already open) with Google or Apple; a new identity makes this guest the account. */
async function signUp(p, provider = 'google') {
  await p.page.waitForSelector(`.screen-account .sso-${provider}`);
  await p.page.click(`.sso-${provider}`);
  await p.page.waitForSelector('.acc-facts', { timeout: 15000 });
}
const prof = (p) => p.page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')));
const square = (p, sq) => p.page.click(`.square[data-square="${sq}"]`);
async function move(p, from, to) {
  await square(p, from);
  await square(p, to);
}
const state = (p) =>
  p.page.evaluate(() => {
    const el = (s) => document.querySelector(s);
    return {
      screen: document.body.dataset.screen,
      fen: el('.board') ? [...document.querySelectorAll('.piece')].length : 0,
      moves: [...document.querySelectorAll('.move-list .mv')].map((m) => m.textContent.trim()).filter(Boolean),
      orientation: el('.square[data-square="a1"]') && el('.square[data-square="h8"]') ? (el('.square[data-square="a1"]').getBoundingClientRect().top > el('.square[data-square="h8"]').getBoundingClientRect().top ? 'w' : 'b') : null,
      status: el('[data-role="status"]')?.textContent ?? '',
      mine: el('[data-role="clock-player"] time')?.textContent ?? '',
      theirs: el('[data-role="clock-ai"] time')?.textContent ?? '',
      oppName: el('[data-role="clock-ai"] .mc-name')?.textContent ?? '',
      net: el('[data-role="net"]')?.hidden === false ? el('[data-role="net"]').textContent : '',
      myName: el('[data-role="clock-player"] .mc-name')?.textContent ?? '',
    };
  });
const waitMoves = (p, n) => p.page.waitForFunction((n) => [...document.querySelectorAll('.move-list .mv')].filter((m) => m.textContent.trim() && m.textContent.trim() !== '…').length >= n, n, { timeout: 10000 });
const secs = (txt) => {
  const m = /^(\d+):(\d+)$/.exec(txt);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(txt);
};

try {
  const A = await player('Alice', 'turkish');
  const B = await player('Bora', 'japanese');

  // ── Play a Friend: create a private room, share link + code ──
  await mode(A, 'friend');
  await A.page.waitForSelector('.lobby-friend [data-act="create"]:not([disabled])', { timeout: 10000 });
  await A.page.click('[data-tc="5+3"]');
  await A.page.click('[data-color="w"]');
  await A.page.click('[data-act="create"]');
  await A.page.waitForSelector('.lb-code');
  const code = (await A.page.locator('.lb-code').textContent()).trim();
  const link = await A.page.locator('[data-role="link"]').inputValue();
  check('friend room: an 8-character join code and a share link', /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code) && link.endsWith(`#join=${code.replace('-', '')}`), `${code} ${link}`);
  await A.page.screenshot({ path: `${OUT}/online-room.png` });

  // a stranger with a bad code gets a clear message
  const C = await player('Cem', 'roman');
  await mode(C, 'friend');
  await C.page.waitForSelector('[data-role="code"]');
  await C.page.fill('[data-role="code"]', 'ZZZZ-ZZZZ');
  await C.page.click('[data-act="join"]');
  await C.page.waitForSelector('.lb-notice');
  check('invalid invite code: clear message', /not valid/.test(await C.page.locator('.lb-notice').textContent()));

  // the friend opens the link → joins, both press ready
  await B.page.goto(link);
  await B.page.waitForSelector('.lb-room .lb-player:nth-child(2)');
  await A.page.waitForSelector('.lb-room .lb-player:nth-child(2) b');
  check('both see each other in the room', (await A.page.locator('.lb-room').textContent()).includes('Bora') && (await B.page.locator('.lb-room').textContent()).includes('Alice'));
  check('share link no longer carries the code in the address bar', !B.page.url().includes('#join='), B.page.url());
  // a third player: room is full
  await C.page.click('[data-act="choose"]');
  await C.page.fill('[data-role="code"]', code);
  await C.page.click('[data-act="join"]');
  await C.page.waitForSelector('.lb-notice');
  check('full room: clear message', /already full/.test(await C.page.locator('.lb-notice').textContent()));

  await A.page.click('[data-act="ready"]');
  await A.page.waitForSelector('.lb-wait');
  check('one ready is not enough to start', (await A.page.evaluate(() => document.body.dataset.screen)) === 'lobby');
  await B.page.click('[data-act="ready"]');
  await Promise.all([A.page.waitForSelector('.screen-game .piece'), B.page.waitForSelector('.screen-game .piece')]);
  let sa = await state(A);
  let sb = await state(B);
  check('game starts for both; host is white (bottom), friend is black (board turned)', sa.orientation === 'w' && sb.orientation === 'b', `${sa.orientation}/${sb.orientation}`);
  check('opponent names on the clocks', sa.oppName === 'Bora' && sb.oppName === 'Alice', `${sa.oppName}/${sb.oppName}`);
  check('5+3 clocks shown on both sides', secs(sa.mine) >= 295 && secs(sb.theirs) >= 295, `${sa.mine} ${sb.theirs}`);
  check('the online dock has Resign and Offer draw (no undo / hint)', (await A.page.locator('[data-act="resign"]').count()) === 1 && (await A.page.locator('[data-act="takeback"]').count()) === 0);
  await A.page.screenshot({ path: `${OUT}/online-game-white.png` });

  // ── quick phrases: a fixed list, shown in a bubble by the sender's banner on both screens ──
  await A.page.click('[data-act="phrases"]');
  const opts = await A.page.locator('.phrase-menu:not([hidden]) .phrase-opt').count();
  check('the message button (top bar) opens eight quick phrases (no text field)', opts === 8 && (await A.page.locator('.screen-game input[type="text"], .screen-game textarea').count()) === 0, String(opts));
  await A.page.screenshot({ path: `${OUT}/online-phrases.png` });
  await A.page.click('.phrase-opt[data-phrase="good_luck"]');
  await B.page.waitForSelector('[data-role="bubble-ai"]:not([hidden])', { timeout: 5000 });
  const bubbles = { b: await B.page.locator('[data-role="bubble-ai"]').textContent(), a: await A.page.locator('[data-role="bubble-player"]').textContent(), menu: await A.page.locator('.phrase-menu').isHidden(), wait: await A.page.locator('.phrase-opt:disabled').count() };
  check('the phrase reaches the opponent by the sender\'s banner, and shows on the sender\'s own side', bubbles.b === 'Good luck!' && bubbles.a === 'Good luck!' && bubbles.menu && bubbles.wait === 8, JSON.stringify(bubbles));
  await B.page.screenshot({ path: `${OUT}/online-phrase-bubble.png` });
  await B.page.waitForSelector('[data-role="bubble-ai"]', { state: 'hidden', timeout: 6000 });
  check('the bubble goes away by itself; the phrases are ready again after three seconds', (await A.page.locator('.phrase-opt:disabled').count()) === 0);

  // black cannot move on white's turn, and cannot touch white's pieces
  await square(B, 'e7');
  check("black's pieces are locked on white's turn", (await B.page.locator('.square.selected').count()) === 0);

  await move(A, 'e2', 'e4');
  await waitMoves(B, 1);
  sb = await state(B);
  check('the move reaches the friend', sb.moves.join(' ') === 'e4', sb.moves.join(' '));
  await move(B, 'e7', 'e5');
  await waitMoves(A, 2);

  // ── refresh: the same colour, position, history and a running clock ──
  // (and with "Opponent messages" off, the friend sees no more phrases)
  await B.page.evaluate(() => { const k = 'chess-civilizations.settings.v1'; const s = JSON.parse(localStorage.getItem(k) || '{}'); s.opponentPhrases = false; localStorage.setItem(k, JSON.stringify(s)); });
  await B.page.reload();
  await B.page.waitForSelector('.screen-game .piece', { timeout: 15000 });
  await waitMoves(B, 2);
  sb = await state(B);
  check('after a refresh the player is back in the game, same colour and history', sb.orientation === 'b' && sb.moves.join(' ') === 'e4 e5', `${sb.orientation} ${sb.moves.join(' ')}`);
  await A.page.click('[data-act="phrases"]');
  await A.page.click('.phrase-opt[data-phrase="thanks"]');
  await A.page.waitForSelector('[data-role="bubble-player"]:not([hidden])');
  await B.page.waitForTimeout(800);
  check('with Opponent messages off no bubble appears', await B.page.locator('[data-role="bubble-ai"]').isHidden());

  // ── spectators: a player copies the watch link; a third player watches, read only and a little behind ──
  await A.page.click('[data-act="match-menu"]');
  await A.page.click('[data-act="watch-link"]');
  const watchLink = await A.page.evaluate(() => navigator.clipboard.readText());
  check('the match menu copies a watch link', /#watch=[A-HJ-NP-Z2-9]{10}$/.test(watchLink), watchLink);
  await C.page.goto(watchLink);
  await C.page.waitForSelector('.screen-game[data-spectator] .piece', { timeout: 15000 });
  await waitMoves(C, 2);
  let sc = await state(C);
  check('the spectator sees the game from white: both players, the moves and a "behind" strip', sc.orientation === 'w' && sc.myName === 'Alice' && sc.oppName === 'Bora' && sc.moves.join(' ') === 'e4 e5' && /behind/.test(sc.net), JSON.stringify(sc));
  check('the spectator has no game controls: no resign, draw, messages; a Leave tool', (await C.page.locator('[data-act="resign"], [data-act="offer-draw"], [data-act="phrases"]').count()) === 0 && (await C.page.locator('[data-act="leave-watch"]').count()) === 1);
  check('the watch link leaves the address bar', !C.page.url().includes('#watch='), C.page.url());
  await square(C, 'g1');
  check('the spectator cannot pick up a piece', (await C.page.locator('.square.selected').count()) === 0);
  await A.page.waitForSelector('[data-role="watchers"]:not([hidden])', { timeout: 5000 });
  check('the players see how many watch', (await A.page.locator('[data-role="watchers"]').textContent()).trim() === '1' && /1 watching/.test(await B.page.locator('[data-role="watchers"]').getAttribute('aria-label')));
  await C.page.screenshot({ path: `${OUT}/online-spectator.png` });
  await A.page.screenshot({ path: `${OUT}/online-watchers.png` });

  // ── server restart mid-game ──
  await stopServer();
  await A.page.waitForFunction(() => !document.querySelector('[data-role="net"]').hidden, null, { timeout: 10000 });
  sa = await state(A);
  check('connection loss is shown', /reconnecting|Offline/i.test(sa.net), sa.net);
  await A.page.screenshot({ path: `${OUT}/online-reconnecting.png` });
  await startServer();
  await A.page.waitForFunction(() => document.querySelector('[data-role="net"]').hidden, null, { timeout: 20000 });
  await B.page.waitForFunction(() => document.querySelector('[data-role="net"]')?.hidden, null, { timeout: 20000 });
  check('both reconnect after the server restart', true);
  await move(A, 'f1', 'c4');
  await waitMoves(B, 3);
  check('play continues after the restart', (await state(B)).moves.join(' ') === 'e4 e5 Bc4');
  // the spectator watches again by itself after the restart, still behind the players
  const behind = (await state(C)).moves.length;
  const t0 = Date.now();
  await waitMoves(C, 3);
  check('after the restart the spectator follows again, and a move reaches it only after the delay', behind === 2 && Date.now() - t0 >= 700, `${behind} ${Date.now() - t0}ms`);

  // ── draw offer: declined ──
  await B.page.click('[data-act="offer-draw"]');
  await A.page.waitForSelector('.draw-offer');
  check('incoming draw offer shown to the opponent', /offers a draw/.test(await A.page.locator('.draw-offer').textContent()));
  await A.page.click('[data-act="decline-draw"]');
  await A.page.waitForSelector('.draw-offer', { state: 'detached' });
  await B.page.waitForFunction(() => /did not accept the draw/.test(document.querySelector('.toasts')?.textContent ?? ''), null, { timeout: 5000 });
  check('who offered the draw is told that it was not accepted', true);

  // ── checkmate (scholar's mate) ──
  await move(B, 'b8', 'c6');
  await waitMoves(A, 4);
  await move(A, 'd1', 'h5');
  await waitMoves(B, 5);
  await move(B, 'g8', 'f6');
  await waitMoves(A, 6);
  await move(A, 'h5', 'f7');
  await Promise.all([A.page.waitForSelector('.modal .result', { timeout: 10000 }), B.page.waitForSelector('.modal .result', { timeout: 10000 })]);
  const ra = await A.page.locator('.modal .result').textContent();
  const rb = await B.page.locator('.modal .result').textContent();
  check('result screen on both: the winner by name (no victory / defeat) by checkmate, with the move list', /Winner\s*Alice/.test(ra) && /Winner\s*Alice/.test(rb) && !/Victory|Defeat/.test(ra + rb) && /Checkmate/.test(ra) && /Qxf7#/.test(ra), ra.replace(/\s+/g, ' ').slice(0, 120));
  sa = await state(A);
  sb = await state(B);
  check('both sides end with identical move lists and clocks', sa.moves.join(' ') === sb.moves.join(' ') && sa.mine === sb.theirs && sa.theirs === sb.mine, `${sa.mine}/${sb.theirs} ${sa.theirs}/${sb.mine}`);
  const [download] = await Promise.all([A.page.waitForEvent('download'), A.page.click('[data-act="download-pgn"]')]);
  const pgnPath = await download.path();
  const pgnText = require('node:fs').readFileSync(pgnPath, 'utf8');
  check('PGN download with players, time control and result', /\[White "Alice"\]/.test(pgnText) && /\[Black "Bora"\]/.test(pgnText) && /\[TimeControl "300\+3"\]/.test(pgnText) && /1-0\s*$/.test(pgnText.trim()), download.suggestedFilename());
  await A.page.screenshot({ path: `${OUT}/online-result.png` });
  await C.page.waitForSelector('.modal .result', { timeout: 10000 });
  const rc = await C.page.locator('.modal .result').textContent();
  check('the spectator sees the result: the winner by name, no rematch, no rewards', /Winner\s*Alice/.test(rc) && /Checkmate/.test(rc) && (await C.page.locator('.modal [data-act="rematch"]').count()) === 0, rc.replace(/\s+/g, ' ').slice(0, 100));
  await C.page.screenshot({ path: `${OUT}/online-spectator-result.png` });

  // ── rematch: both confirm → colours swap ──
  // Bob looks at the board when the request comes: a notice says so and leads back to the result window
  await B.page.click('.modal [data-act="board"].plate');
  await B.page.waitForSelector('.modal', { state: 'detached' });
  await A.page.click('[data-act="rematch"]');
  await B.page.waitForSelector('.toast .toast-act', { timeout: 10000 });
  check('the rematch request reaches a player who closed the result window', /wants a rematch/.test(await B.page.textContent('.toast:has(.toast-act)')));
  await B.page.click('.toast .toast-act');
  await B.page.waitForFunction(() => /wants a rematch/.test(document.querySelector('[data-role="rematch-note"]')?.textContent ?? ''), null, { timeout: 10000 });
  check('the opponent sees the rematch request', true);
  await B.page.click('[data-act="rematch"]');
  await Promise.all([
    A.page.waitForFunction(() => !document.querySelector('.modal .result') && document.querySelectorAll('.move-list .mv').length === 0, null, { timeout: 10000 }),
    B.page.waitForFunction(() => !document.querySelector('.modal .result') && document.querySelectorAll('.move-list .mv').length === 0, null, { timeout: 10000 }),
  ]);
  sa = await state(A);
  sb = await state(B);
  check('rematch starts with colours swapped', sa.orientation === 'b' && sb.orientation === 'w', `${sa.orientation}/${sb.orientation}`);
  await C.page.waitForFunction(() => !document.querySelector('.modal .result') && document.querySelectorAll('.move-list .mv').length === 0 && document.querySelector('[data-role="clock-player"] .mc-name')?.textContent === 'Bora', null, { timeout: 10000 });
  check('the spectator follows the players into the rematch (the new white at the bottom)', (await state(C)).orientation === 'w');
  // a player closes the game to spectators: the spectator is sent back to the menu
  await B.page.click('[data-act="match-menu"]');
  await B.page.click('[data-act="watch-toggle"]');
  await C.page.waitForSelector('body[data-screen="menu"]', { timeout: 10000 });
  check('closing the game to spectators sends the spectator away with a note', /closed this game to spectators/.test(await C.page.locator('.toast').last().textContent()));
  await B.page.click('[data-act="match-menu"]');
  check('the menu now offers to allow spectators again, without a watch link', /Allow spectators/.test(await B.page.locator('[data-act="watch-toggle"]').textContent()) && (await B.page.locator('[data-act="watch-link"]').isHidden()));
  await B.page.keyboard.press('Escape');

  // ── resignation ──
  await move(B, 'd2', 'd4');
  await waitMoves(A, 1);
  await A.page.click('[data-act="resign"]');
  await A.page.click('.confirm [data-v="1"]');
  await Promise.all([A.page.waitForSelector('.modal .result'), B.page.waitForSelector('.modal .result')]);
  check('resignation ends the game for both', /Resignation/.test(await B.page.locator('.modal .result').textContent()) && /Winner\s*Bora/.test(await B.page.locator('.modal .result').textContent()));
  await A.page.click('.modal [data-act="menu"]');
  await B.page.click('.modal [data-act="menu"]');

  const fa = (await prof(A)).progress;
  check('friend games are unrated and give no rewards (no MMR, no VS points)', (fa.rating?.games ?? 0) === 0 && fa.points.vs === 0, JSON.stringify({ rating: fa.rating, vs: fa.points.vs }));

  // ── Ranked needs an account: a guest is sent to sign in (Google, then Apple) ──
  await mode(A, 'online');
  await A.page.waitForSelector('.lb-actions [data-act="account"]', { timeout: 10000 });
  check('a guest\'s ranked search asks for an account', /account/i.test(await A.page.locator('.screen-lobby').textContent()));
  await A.page.click('.lb-actions [data-act="account"]');
  await A.page.waitForSelector('.screen-account .legal-consent');
  const consent = await A.page.evaluate(() => [...document.querySelectorAll('.screen-account .legal-consent a')].map((a) => a.getAttribute('href')));
  await A.page.waitForSelector('.screen-account .sso-google');
  check('the sign-in card offers Google and Apple', (await A.page.locator('.sso-google').count()) === 1 && (await A.page.locator('.sso-apple').count()) === 1);
  check('the sign-in card links the terms and the privacy policy', consent.length === 2 && consent.some((h) => /legal\/(terms|kosullar)\.html$/.test(h)) && consent.some((h) => /legal\/(privacy|gizlilik)\.html$/.test(h)), consent.join(' '));
  await A.page.waitForTimeout(700);
  await A.page.screenshot({ path: `${OUT}/online-signup.png` });
  await signUp(A, 'google');
  const facts = await A.page.locator('.acc-facts').textContent();
  check('signing in with Google (popup) makes the account: provider and the own address on the card', /Google/.test(facts) && /alice@example\.com/.test(facts), facts.replace(/\s+/g, ' '));
  await A.page.waitForTimeout(1500);
  check('the sign-in popup closed itself', A.ctx.pages().length === 1, String(A.ctx.pages().length));
  await A.page.screenshot({ path: `${OUT}/online-account.png` });
  check('the server log has no e-mail address or provider identity', !logs.join('').includes('alice@') && !logs.join('').includes('e2e-alice'));
  await A.page.waitForTimeout(500);
  const q = new pg.Client({ connectionString: DB });
  await q.connect();
  const stored = (await q.query("SELECT p.cloud_save FROM players p JOIN oauth_identities o ON o.player_id = p.id WHERE o.email = 'alice@example.com'")).rows[0]?.cloud_save;
  await q.end();
  check('the new account carried the guest\'s progress to the account (cloud save)', stored?.profile?.username === 'Alice' && stored?.v === 1, JSON.stringify(stored?.profile ?? null).slice(0, 120));
  await B.page.goto(URL + '#');
  await B.page.waitForSelector('.screen-menu');
  await B.page.click('.mm-profile');
  await B.page.click('[data-act="account"]');
  await signUp(B, 'apple');
  check('signing in with Apple (form POST callback) makes the account', /Apple/.test(await B.page.locator('.acc-facts').textContent()));

  // ── Ranked online: search, cancel, pairing ──
  await mode(A, 'online');
  await A.page.waitForSelector('.lb-search', { timeout: 10000 });
  check('Find Match starts the search at once: searching state with time control and elapsed time', /\d+\+\d+/.test(await A.page.locator('.lb-search').textContent()));
  await A.page.screenshot({ path: `${OUT}/online-searching.png` });
  await A.page.click('[data-act="cancel-search"]');
  await A.page.waitForSelector('[data-act="search"]');
  check('search can be cancelled', (await A.page.locator('.lb-search').count()) === 0);
  await A.page.click('[data-tc="5+3"]');
  await A.page.click('[data-act="search"]');
  // B's Find Match searches at the default 5+3 at once, so it is paired with A straight away
  await mode(B, 'online');
  await Promise.all([A.page.waitForSelector('.screen-game .piece', { timeout: 15000 }), B.page.waitForSelector('.screen-game .piece', { timeout: 15000 })]);
  sa = await state(A);
  sb = await state(B);
  check('two players with the same time control are paired into one game', new Set([sa.orientation, sb.orientation]).size === 2 && sa.oppName === 'Bora' && sb.oppName === 'Alice', `${sa.orientation}/${sb.orientation}`);
  const white = sa.orientation === 'w' ? A : B;
  const black = white === A ? B : A;
  await move(white, 'g1', 'f3');
  await waitMoves(black, 1);
  check('the paired game plays like an invite game', (await state(black)).moves.join(' ') === 'Nf3');
  await white.page.waitForTimeout(1200);
  const sw = await state(white);
  const sbk = await state(black);
  check('clocks agree on both sides (±1 s)', Math.abs(secs(sw.theirs) - secs(sbk.mine)) <= 1 && Math.abs(secs(sw.mine) - secs(sbk.theirs)) <= 1, `${sw.mine}/${sbk.theirs} ${sw.theirs}/${sbk.mine}`);
  await black.page.screenshot({ path: `${OUT}/online-queue-game.png` });

  // ── the ranked game to its end: the server rates it, both sides see their MMR change ──
  await move(black, 'f7', 'f6');
  await waitMoves(white, 2);
  await move(white, 'f3', 'd4');
  await waitMoves(black, 3);
  await move(black, 'g7', 'g5');
  await waitMoves(white, 4);
  await move(white, 'e2', 'e3');
  await waitMoves(black, 5);
  await move(black, 'a7', 'a6');
  await waitMoves(white, 6);
  await move(white, 'd1', 'h5');
  await Promise.all([white.page.waitForSelector('.modal .result', { timeout: 10000 }), black.page.waitForSelector('.modal .result', { timeout: 10000 })]);
  await Promise.all([white, black].map((p) => p.page.waitForFunction(() => /MMR/.test(document.querySelector('.modal .reward-list')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => undefined)));
  const rw = await white.page.evaluate(() => [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
  const rbk = await black.page.evaluate(() => [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
  check('ranked win: "+30 game points" (VS) and MMR 1000 → 1020 on the winner\'s screen', rw.some((l) => /Vs players victory.*\+30 game points/.test(l)) && rw.some((l) => /MMR.*1020 \(\+20\)/.test(l)), JSON.stringify(rw));
  check('ranked loss: "+8 game points" and MMR 1000 → 980 on the loser\'s screen', rbk.some((l) => /Vs players game played.*\+8 game points/.test(l)) && rbk.some((l) => /MMR.*980 \(-20\)/.test(l)), JSON.stringify(rbk));
  await white.page.screenshot({ path: `${OUT}/online-ranked-result.png` });
  // ── the result window: stars for the opponent, and add them as a friend ──
  await white.page.click('.rate-stars [data-stars="5"]');
  await white.page.waitForFunction(() => /Thank you/.test(document.querySelector('.rate-word')?.textContent ?? ''), null, { timeout: 5000 });
  check('five stars go to the opponent: "A great opponent · Thank you!"', /A great opponent/.test(await white.page.locator('.rate-word').textContent()) && (await white.page.locator('.rate-stars .on').count()) === 5);
  await white.page.click('.rate-box [data-act="add-friend"]');
  await white.page.waitForFunction(() => /Request sent/.test(document.querySelector('.rate-box .plate')?.textContent ?? ''), null, { timeout: 5000 });
  await black.page.waitForSelector('.toast', { timeout: 8000 }).catch(() => undefined);
  check('the opponent is told of the friend request', /wants to be your friend/.test((await black.page.locator('.toast').allTextContents()).join(' ')));
  await black.page.waitForSelector('.rate-friend [data-act="accept-friend"]', { timeout: 8000 });
  check('their result window answers it on the spot: Decline and Accept', (await black.page.locator('.rate-friend .plate').allTextContents()).map((x) => x.trim()).join() === 'Decline,Accept');
  await white.page.screenshot({ path: `${OUT}/online-result-rated.png` });
  const pw = (await prof(white)).progress, pb = (await prof(black)).progress;
  check('both profiles store the server\'s rating (current, peak, games)', pw.rating.mmr === 1020 && pw.rating.peak === 1020 && pw.rating.games === 1 && pb.rating.mmr === 980 && pb.rating.peak === 1000 && pb.rating.games === 1, JSON.stringify([pw.rating, pb.rating]));
  const db = new pg.Client({ connectionString: DB });
  await db.connect();
  const rows = (await db.query('SELECT name, mmr, peak_mmr, rated_games FROM players WHERE rated_games > 0 ORDER BY mmr DESC')).rows;
  await db.end();
  check('the server database holds the same ratings for both players', rows.length === 2 && rows[0].mmr === 1020 && rows[1].mmr === 980 && rows[0].peak_mmr === 1020 && rows[1].peak_mmr === 1000, JSON.stringify(rows));
  // a refresh replays the finished match from the server: the reward is not given twice
  await white.page.reload();
  await white.page.waitForTimeout(2500);
  const pw2 = (await prof(white)).progress;
  check('a refresh after the ranked game gives no second reward', pw2.points.vs === pw.points.vs && pw2.achievementPoints === pw.achievementPoints && pw2.rating.mmr === 1020, JSON.stringify({ before: pw.points.vs, after: pw2.points.vs }));
  await white.page.goto(URL);
  await white.page.waitForSelector('.screen-menu');
  await white.page.click('.mm-avatar');
  await white.page.click('.w-toggle [data-mode="stats"]');
  await white.page.waitForSelector('[data-points="mmr"]');
  const ptsW = (await white.page.locator('[data-points="mmr"]').textContent()).replace(/\s+/g, ' ');
  check('the profile shows MMR 1020 (peak, ranked games) and the next cosmetic (boards at 1060)', /1020/.test(ptsW) && /1060 MMR/.test(ptsW), ptsW);

  // the main menu's Ranked tab: rating and rated record straight from the server (local mirror wiped first)
  for (const [who, rating, values] of [[white, '1020', ['1', '0', '100%']], [black, '980', ['0', '1', '0%']]]) {
    await who.page.evaluate(() => { const k = 'chess-civilizations.profile.v1'; const p = JSON.parse(localStorage.getItem(k)); p.progress.rating = null; localStorage.setItem(k, JSON.stringify(p)); });
    await who.page.goto(URL);
    await who.page.waitForSelector('.screen-menu .mm-panel');
    await who.page.click('.mm-tab[data-tab="ranked"]');
    await who.page.waitForSelector('.mm-rk[aria-busy="false"][data-state="ready"]', { timeout: 15000 });
    const rk = await who.page.evaluate(() => ({ rating: document.querySelector('.mm-rk-rating dd')?.textContent.trim(), values: [...document.querySelectorAll('.mm-rk-stats > div:not(.mm-rk-rating) dd')].map((d) => d.textContent) }));
    check(`menu Ranked tab shows the server's rating ${rating} and record ${values.join(' / ')}`, rk.rating === rating && JSON.stringify(rk.values) === JSON.stringify(values), JSON.stringify(rk));
  }
  await white.page.screenshot({ path: `${OUT}/online-menu-ranked.png` });

  // ── friends: the request, who is here, a call to a game, watching ──
  await black.page.waitForSelector('.mm-count.has-request:not([hidden])', { timeout: 10000 });
  check('the menu shows that a friend request waits', true);
  await black.page.click('.mm-friends');
  await black.page.waitForSelector('.fr-row [data-act="accept"]', { timeout: 10000 });
  check('a request in the list has Decline beside Accept', /Decline/.test(await black.page.locator('.is-ask [data-act="decline"]').textContent()));
  const size = black.page.viewportSize();
  await black.page.setViewportSize({ width: 320, height: 568 });
  const ask = await black.page.evaluate(() => {
    const box = (s) => document.querySelector(`.is-ask ${s}`).getBoundingClientRect();
    const [who, no, yes] = ['.fr-text', '[data-act="decline"]', '[data-act="accept"]'].map(box);
    return { under: no.top >= who.bottom - 1 && yes.top >= who.bottom - 1, same: Math.abs(no.width - yes.width) < 2, tall: Math.min(no.height, yes.height) };
  });
  check('on a 320 px phone the two answers stand under the player, equal and at least 44 px tall', ask.under && ask.same && ask.tall >= 44, JSON.stringify(ask));
  await black.page.setViewportSize(size);
  await black.page.click('.is-ask [data-act="card"]');
  await black.page.waitForSelector('.pl-card');
  const acts = await black.page.locator('.pl-card [data-act]').evaluateAll((l) => l.map((e) => e.dataset.act));
  check('the card of who asks can decline, accept and block', ['decline-friend', 'accept-friend', 'block'].every((a) => acts.includes(a)), acts.join());
  await black.page.click('.pl-card [data-act="accept-friend"]');
  await black.page.waitForSelector('.fr-row .fr-state[data-state="online"]', { timeout: 10000 });
  await white.page.waitForFunction(() => document.querySelector('.mm-here')?.textContent === '1 online', null, { timeout: 10000 });
  check('accepted: each sees the other online, the menu counts the friends who are here', (await black.page.locator('.fr-row').filter({ hasText: white.name }).count()) === 1);
  await white.page.waitForFunction(() => /accepted your friend request/.test(document.querySelector('.toasts')?.textContent ?? ''), null, { timeout: 5000 });
  check('the sender hears that the request was accepted', true);
  await black.page.screenshot({ path: `${OUT}/online-friends.png` });
  await black.page.click('.fr-row [data-act="card"]');
  const card = (await black.page.locator('.pl-card').textContent()).replace(/\s+/g, ' ');
  check('the player card shows civilization, rank and MMR; stars stay hidden below five givers', /1020 MMR/.test(card) && /Recruit|Novice/.test(card) && /Not rated yet/.test(card), card);
  await black.page.click('[data-act="close-card"]');
  await black.page.click('.fr-row [data-act="invite"]');
  await black.page.waitForSelector('.lobby-friend [data-act="create"]:not([disabled])', { timeout: 10000 });
  check('Invite opens the friendly game set-up for that friend', new RegExp(`Invite ${white.name}`).test(await black.page.locator('.lobby-friend').textContent()));
  await black.page.click('[data-color="w"]');
  await black.page.click('[data-act="create"]');
  await white.page.waitForSelector('.friend-call', { timeout: 8000 });
  check('the friend is called, wherever they are', new RegExp(black.name).test(await white.page.locator('.friend-call').textContent()) && /friendly game/.test(await white.page.locator('.friend-call').textContent()));
  await white.page.screenshot({ path: `${OUT}/online-friend-call.png` });
  await white.page.click('[data-act="join-friend"]');
  await Promise.all([white, black].map((p) => p.page.waitForSelector('[data-act="ready"]', { timeout: 10000 })));
  await white.page.click('[data-act="ready"]');
  await black.page.click('[data-act="ready"]');
  await Promise.all([white, black].map((p) => p.page.waitForSelector('.screen-game .piece', { timeout: 10000 })));
  await move(black, 'e2', 'e4');
  await waitMoves(white, 1);
  await white.page.click('.mb-card');
  await white.page.waitForSelector('.pl-card [data-act="remove-friend"]');
  check('in a game the opponent\'s portrait opens their card', true);
  await white.page.click('[data-act="close-card"]');
  await white.page.click('[data-act="resign"]');
  await white.page.click('.confirm [data-v="1"]');
  await Promise.all([white, black].map((p) => p.page.waitForSelector('.modal .result', { timeout: 10000 })));
  check('a one-move game with a friend asks for neither stars nor a request', (await white.page.locator('.rate-box').count()) === 0);
  await white.page.click('.modal [data-act="menu"]');
  await black.page.click('.modal [data-act="menu"]');
  // black plays a guest; white watches from the list
  await mode(black, 'friend');
  await black.page.waitForSelector('.lobby-friend [data-act="create"]:not([disabled])', { timeout: 10000 });
  await black.page.click('[data-color="w"]');
  await black.page.click('[data-act="create"]');
  await black.page.waitForSelector('.lb-code');
  const link3 = await black.page.locator('[data-role="link"]').inputValue();
  await C.page.goto(link3);
  await Promise.all([C, black].map((p) => p.page.waitForSelector('[data-act="ready"]', { timeout: 10000 })));
  await C.page.click('[data-act="ready"]');
  await black.page.click('[data-act="ready"]');
  await Promise.all([C, black].map((p) => p.page.waitForSelector('.screen-game .piece', { timeout: 10000 })));
  await move(black, 'd2', 'd4');
  await waitMoves(C, 1);
  await white.page.click('.mm-friends');
  await white.page.waitForSelector('.fr-row [data-act="watch"]', { timeout: 25000 });
  check('a friend who plays shows as "In a game"', /In a game/.test(await white.page.locator('.fr-row').first().textContent()));
  await white.page.click('.fr-row [data-act="watch"]');
  await white.page.waitForSelector('.screen-game[data-spectator] .piece', { timeout: 15000 });
  await waitMoves(white, 1);
  check('Watch opens the friend\'s game, read only', (await state(white)).moves.join(' ') === 'd4' && (await white.page.locator('[data-act="resign"]').count()) === 0);
  await white.page.screenshot({ path: `${OUT}/online-friend-watch.png` });
  await move(C, 'd7', 'd5');
  await waitMoves(black, 2);
  await black.page.click('[data-act="resign"]');
  await black.page.click('.confirm [data-v="1"]');
  await C.page.waitForSelector('.modal .result', { timeout: 10000 });
  check('a guest is told that stars and friends need an account', /Sign in to rate/.test(await C.page.locator('.rate-box').textContent()));
  await C.page.click('.modal [data-act="menu"]');
  await black.page.click('.modal [data-act="menu"]');
  // hidden: friends see this player as offline
  await black.page.goto(URL);
  await black.page.waitForSelector('.screen-menu');
  await black.page.waitForSelector('.mm-status:not([hidden])', { timeout: 10000 });
  await black.page.click('[data-act="settings"]');
  await black.page.locator('[data-role="hide-status"]').check({ force: true });
  await white.page.goto(URL);
  await white.page.waitForSelector('.screen-menu');
  await white.page.click('.mm-friends');
  await white.page.waitForSelector('.fr-row .fr-state[data-state="offline"]', { timeout: 25000 });
  check('"Hide my online status": friends see the player as offline', true);
  await black.page.locator('[data-role="hide-status"]').uncheck({ force: true });
  await white.page.waitForSelector('.fr-row [data-act="invite"]', { timeout: 25000 });
  // busy, from the menu's friends bar: seen online, but nobody can invite
  await black.page.click('.w-foot [data-act="back"]');
  await black.page.click('.mm-status');
  await black.page.screenshot({ path: `${OUT}/online-status-menu.png` });
  await black.page.click('.mm-status-menu [data-status="busy"]');
  check('the friends bar shows the chosen status at once and closes the choice', (await black.page.locator('.mm-status b').textContent()) === 'Busy' && (await black.page.locator('.mm-status-menu').count()) === 0);
  await white.page.waitForSelector('.fr-row .fr-state[data-state="busy"]', { timeout: 25000 });
  check('Busy: friends see the player here, without an Invite button', (await white.page.locator('.fr-row [data-act="invite"]').count()) === 0);
  await black.page.goto(URL);
  await black.page.waitForSelector('.mm-status:not([hidden])', { timeout: 10000 });
  check('the status is still Busy after a reload', (await black.page.locator('.mm-status b').textContent()) === 'Busy');
  await black.page.click('.mm-friends');
  await black.page.click('.fr-mine-opt[data-id="online"]');
  await white.page.waitForSelector('.fr-row [data-act="invite"]', { timeout: 25000 });
  check('Online again, chosen on the friends screen', (await black.page.getAttribute('.fr-mine-opt[data-id="online"]', 'aria-checked')) === 'true');
  await white.page.click('.w-foot [data-act="back"]');

  // ── a vanished opponent: a countdown, then the player still here takes the game ──
  await mode(A, 'friend');
  await A.page.waitForSelector('.lobby-friend [data-act="create"]:not([disabled])', { timeout: 10000 });
  await A.page.click('[data-tc="5+3"]');
  await A.page.click('[data-color="w"]');
  await A.page.click('[data-act="create"]');
  await A.page.waitForSelector('.lb-code');
  const link2 = await A.page.locator('[data-role="link"]').inputValue();
  await B.page.goto(link2);
  await B.page.waitForSelector('.lb-room .lb-player:nth-child(2)');
  await A.page.waitForSelector('.lb-room .lb-player:nth-child(2) b');
  await A.page.click('[data-act="ready"]');
  await B.page.click('[data-act="ready"]');
  await Promise.all([A.page.waitForSelector('.screen-game .piece'), B.page.waitForSelector('.screen-game .piece')]);
  await move(A, 'e2', 'e4');
  await waitMoves(B, 1);
  await B.page.close();
  await A.page.waitForFunction(() => /claim the game in \d+ s/.test(document.querySelector('[data-role="net"]')?.textContent ?? ''), null, { timeout: 10000 });
  check('the opponent leaves: a countdown to the claim, no buttons yet', (await A.page.locator('[data-act="claim-win"]').count()) === 0, (await state(A)).net);
  await A.page.screenshot({ path: `${OUT}/online-abandon-wait.png` });
  await A.page.waitForSelector('[data-act="claim-win"]', { timeout: 15000 });
  check('after the wait: "Claim the win" and "Call it a draw" in the banner', (await A.page.locator('[data-act="claim-draw"]').count()) === 1);
  await A.page.screenshot({ path: `${OUT}/online-abandon-claim.png` });
  await A.page.click('[data-act="claim-win"]');
  await A.page.waitForSelector('.modal .result', { timeout: 10000 });
  const ab = await A.page.locator('.modal .result').textContent();
  check('claiming ends the game as a win: "The opponent left the game"', /Winner/.test(ab) && /opponent left the game/.test(ab), ab.replace(/\s+/g, ' ').slice(0, 160));
  await A.page.click('.modal [data-act="menu"]');

  // ── The account's progress on another device: sign in with the same Google account, sign out again ──
  const aPoints = (await prof(A)).progress.points;
  const D = await player('Dora', 'japanese');
  await D.page.click('.mm-profile');
  await D.page.click('[data-act="account"]');
  chooses.Dora = { cancel: true };
  await D.page.waitForSelector('.sso-google');
  await D.page.click('.sso-google');
  await D.page.waitForSelector('.sso-wait');
  await D.page.waitForSelector('.sso-google', { timeout: 15000 });
  check('cancelling on the provider\'s page leaves the guest as it was', (await D.page.locator('.acc-facts').count()) === 0 && (await prof(D)).username === 'Dora');
  chooses.Dora = identityOf('Alice');
  await D.page.click('.sso-google');
  await D.page.waitForSelector('.acc-facts', { timeout: 15000 });
  await D.page.waitForFunction(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).username === 'Alice', null, { timeout: 10000 });
  const dp = await prof(D);
  check('signing in on another device brings the account\'s progress, name and rating', dp.username === 'Alice' && dp.civ === (await prof(A)).civ && dp.progress.points.vs === aPoints.vs && dp.progress.rating?.mmr === (await prof(A)).progress.rating?.mmr, JSON.stringify({ name: dp.username, vs: dp.progress.points.vs, mmr: dp.progress.rating?.mmr }));
  await D.page.screenshot({ path: `${OUT}/online-signed-in.png` });
  await D.page.click('[data-act="logout"]');
  await D.page.click('.modal [data-v="1"]');
  await D.page.waitForFunction(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).username === 'Dora', null, { timeout: 10000 });
  check('signing out gives the device its guest profile back', (await prof(D)).civ === 'japanese');

  // ── The first launch: signing in before there is a profile ──
  const first = async (name, viewport) => {
    const ctx = await browser.newContext({ viewport, locale: 'tr-TR' });
    await ctx.route(/^https:\/\/(accounts\.google\.com|appleid\.apple\.com)\//, (route) => signInPage(route, name));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
    await page.goto(URL);
    await page.waitForSelector('.welcome .sso-google:not([disabled])');
    return { ctx, page, name };
  };
  chooses.Known = identityOf('Alice');
  const K = await first('Known', { width: 1366, height: 860 });
  await K.page.screenshot({ path: `${OUT}/online-welcome.png` });
  await K.page.click('.sso-google');
  await K.page.waitForSelector('.screen-menu', { timeout: 15000 });
  const kp = await prof(K);
  check('first launch: an account with a profile goes straight to the menu with it', kp.username === 'Alice' && kp.onboarded && kp.progress.points.vs === aPoints.vs, kp.username);
  await K.ctx.close();
  const N = await first('Newcomer', { width: 390, height: 844 });
  await N.page.screenshot({ path: `${OUT}/online-welcome-phone.png` });
  chooses.Newcomer = { ...identityOf('Newcomer'), cancel: true };
  await N.page.click('.sso-apple');
  await N.page.waitForSelector('.sso-wait');
  await N.page.waitForSelector('.welcome .sso-apple:not([disabled])', { timeout: 15000 });
  check('first launch: cancelling on the provider\'s page comes back to the choice', (await N.page.locator('.wl-problem').count()) === 0);
  delete chooses.Newcomer;
  await N.page.click('.sso-apple');
  await N.page.waitForSelector('.setup-flow #profile-username', { timeout: 15000 });
  check('first launch: a new account makes its profile next, saved to the account', /Apple/.test(await N.page.locator('.w-foot-status').textContent()) && (await N.page.locator('[data-act="sign-in-screen"]').count()) === 0);
  await N.page.screenshot({ path: `${OUT}/online-welcome-profile.png` });
  // left before the profile was made: the next visit knows the account
  await N.page.goto(URL);
  await N.page.waitForSelector('.setup-flow #profile-username', { timeout: 15000 });
  check('first launch: a player who left before making the profile goes on from there', /Apple/.test(await N.page.locator('.w-foot-status').textContent()));
  await N.page.fill('#profile-username', 'Yenigelen');
  await N.page.click('[data-civ-pick="japanese"]');
  await N.page.click('[data-act="create"]');
  await N.page.waitForSelector('.sf-ready');
  const me = async () => N.page.evaluate(async () => ({ s: await (await fetch('/api/session')).json(), save: (await (await fetch('/api/account/save')).json()).save }));
  let nm = await me();
  for (let i = 0; i < 30 && !nm.save; i++) { await N.page.waitForTimeout(250); nm = await me(); }
  check('first launch: the server has the new name and the profile', nm.s.player.name === 'Yenigelen' && nm.save?.profile?.username === 'Yenigelen', JSON.stringify([nm.s.player?.name, nm.save?.profile?.username]));
  // the shop: nothing bought yet; then a bought change (as the App Store purchase leaves it) is used
  await N.page.route('**/api/shop/web', (route) => route.fulfill({ json: { google: false, paddle: null } })); // a server that sells nothing yet
  await N.page.goto(URL);
  await N.page.click('.mm-shop');
  await N.page.waitForSelector('.shop-window .shop-own .icon');
  const shopText = (await N.page.textContent('.shop-window')).replace(/\s+/g, ' ');
  check('shop: where nothing is sold yet it says so, and names no other store', /open soon/.test(shopText) && !/iPhone|Android/.test(shopText), shopText.slice(0, 700));
  await N.page.unroute('**/api/shop/web');
  await N.page.goto(URL);
  await N.page.click('.mm-shop');
  await N.page.waitForSelector('.shop-window .shop-own .icon');
  check('shop: the pack and its price are shown; without a change nothing can be applied', /\$2\.99/.test(await N.page.textContent('.shop-price')) && (await N.page.locator('.w-foot .plate.gold').isDisabled()));
  const buy = new pg.Client({ connectionString: DB });
  await buy.connect();
  await buy.query("INSERT INTO purchases (store, transaction_id, product, player_id, bought_at) VALUES ('apple', '1', 'test', $1, now())", [nm.s.player.id]);
  await buy.end();
  await N.page.click('.w-foot [data-act="back"]');
  await N.page.click('.mm-shop');
  await N.page.waitForSelector('.shop-has');
  check('shop: the civilization of now cannot be picked', await N.page.locator('[data-civ-pick="japanese"]').isDisabled());
  await N.page.click('[data-civ-pick="roman"]');
  await N.page.screenshot({ path: `${OUT}/online-shop.png`, fullPage: true });
  await N.page.click('[data-act="use"]');
  await N.page.click('.modal [data-v="1"]');
  await N.page.waitForSelector('[data-civ-pick="roman"]:disabled');
  await N.page.waitForTimeout(600);
  let sm = await me();
  for (let i = 0; i < 30 && sm.save.profile.civ !== 'roman'; i++) { await N.page.waitForTimeout(250); sm = await me(); }
  const local = () => N.page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')));
  check('shop: a used change moves the profile, the session and the account', sm.s.player.civ === 'roman' && sm.save.profile.civ === 'roman' && sm.save.profile.username === 'Yenigelen' && (await local())?.civ === 'roman', JSON.stringify([sm.s.player.civ, sm.save.profile.civ]));
  // a reset on an account starts the progress over but keeps the civilization
  await N.page.goto(URL);
  await N.page.click('.mm-avatar');
  await N.page.click('[data-act="reset"]');
  await N.page.click('.modal [data-v="1"]');
  await N.page.waitForSelector('.setup-flow #profile-username');
  const locks = () => N.page.evaluate(() => [...document.querySelectorAll('.sf-civs [data-civ-pick]')].map((b) => `${b.dataset.civPick}:${b.disabled ? 'locked' : 'open'}`).join(' '));
  const L1 = await locks();
  const fixedName = () => N.page.evaluate(() => { const i = document.querySelector('.setup-flow #profile-username'); return `${i.value} ${i.readOnly}`; });
  const F1 = await fixedName();
  await N.page.screenshot({ path: `${OUT}/online-reset-civ.png`, fullPage: true });
  await N.page.waitForTimeout(600);
  await N.page.goto(URL);
  await N.page.waitForSelector('.setup-flow #profile-username', { timeout: 15000 });
  const L2 = await locks();
  const F2 = await fixedName();
  check('… and its name, which cannot be typed over', F1 === 'Yenigelen true' && F2 === F1, `${F1} / ${F2}`);
  check('a reset on an account keeps its civilization locked, also after a restart', L1 === L2 && L1 === 'turkish:locked japanese:locked egyptian:locked roman:open', `${L1} / ${L2}`);
  await N.ctx.close();

  // buying on the web: Paddle's script is answered here, its webhook is signed here
  const W = await player('Webbuyer', 'turkish');
  await W.ctx.route('https://cdn.paddle.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: `window.Paddle = {
    Environment: { set: (e) => (window.__env = e) },
    Initialize: (o) => (window.__init = o),
    Checkout: { open: (o) => (window.__open = o), close: () => (window.__closed = true) } };` }));
  await W.page.goto(URL);
  await W.page.click('.mm-shop');
  await W.page.waitForSelector('[data-act="buy"]');
  check('web shop: sold here, with its price; nothing to buy before a civilization is chosen', /\$2\.99/.test(await W.page.textContent('[data-act="buy"]')) && (await W.page.locator('[data-act="buy"]').isDisabled()));
  await W.page.click('[data-civ-pick="egyptian"]');
  await W.page.screenshot({ path: `${OUT}/online-shop-buy.png`, fullPage: true });
  await W.page.click('[data-act="buy"]');
  await W.page.waitForFunction(() => window.__open);
  await W.page.evaluate(() => { window.__init.eventCallback({ name: 'checkout.closed' }); });
  await W.page.waitForSelector('[data-act="buy"]:not([disabled])');
  check('web shop: a closed checkout leaves everything as it was', (await W.page.locator('.shop-err').count()) === 0 && (await prof(W)).civ === 'turkish');
  await W.page.evaluate(() => { window.__open = null; });
  await W.page.click('[data-act="buy"]');
  await W.page.waitForFunction(() => window.__open);
  const co = await W.page.evaluate(async () => ({ open: window.__open, env: window.__env, token: window.__init.token, id: (await (await fetch('/api/session')).json()).player.id }));
  check('web shop: the checkout is for this product and this player', co.open.items[0].priceId === 'pri_e2e' && co.open.customData.player === co.id && co.env === 'sandbox' && co.token === 'test_e2e');
  await W.page.evaluate(() => window.__init.eventCallback({ name: 'checkout.completed' }));
  await W.page.waitForTimeout(2000);
  check('web shop: the browser saying "paid" changes nothing by itself', (await prof(W)).civ === 'turkish' && (await W.page.locator('.w-foot .plate.gold').isDisabled()));
  const raw = JSON.stringify({ event_type: 'transaction.completed', data: { id: 'txn_e2e', items: [{ price: { id: 'pri_e2e' }, quantity: 1 }], custom_data: co.open.customData, billed_at: new Date().toISOString() } });
  const ts = Math.floor(Date.now() / 1000);
  const hook = await fetch(`${URL}api/shop/paddle/notifications`, { method: 'POST', headers: { 'paddle-signature': `ts=${ts};h1=${createHmac('sha256', 'e2e-paddle').update(`${ts}:${raw}`).digest('hex')}` }, body: raw });
  await W.page.waitForSelector('[data-civ-pick="egyptian"]:disabled', { timeout: 10000 });
  check("web shop: with Paddle's word the chosen civilization is applied", hook.status === 200 && (await prof(W)).civ === 'egyptian');
  await W.page.screenshot({ path: `${OUT}/online-shop-bought.png`, fullPage: true });
  await W.ctx.close();

  const leaked = logs.join('').match(new RegExp(code.replace('-', ''), 'g'));
  check('server log never contains the invite code', !leaked);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('online flow ran to the end', false, String(err?.stack ?? err).slice(0, 400));
} finally {
  await browser.close();
  if (server) await stopServer();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
