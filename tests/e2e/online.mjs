// Two independent browsers against the real online server + PostgreSQL:
// Play a Friend (link + code, ready, colours, moves, clocks, refresh, server restart, draw offer,
// checkmate, result screen, PGN download, rematch, resignation) and Online Games (search, cancel,
// pairing, the same match flow). Needs `npm run build` and PostgreSQL (TEST_DATABASE_URL, default
// the local chess_test database). Screenshots go to test-results/online-*.png.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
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
await admin.query('DROP TABLE IF EXISTS match_commands, matches, players, schema_migrations CASCADE');
await admin.end();

let server = null;
const logs = [];
async function startServer() {
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], {
    env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), HOST: '127.0.0.1', STATIC_DIR: 'dist', ALLOWED_ORIGINS: `http://localhost:${PORT}` },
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
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  await page.goto(URL);
  await page.waitForSelector('.setup-flow');
  await page.click(`[data-civ-pick="${civ}"]`);
  await page.click('[data-act="next"]');
  await page.fill('#profile-username', name);
  await page.click('[data-act="create"]');
  await page.goto(URL);
  await page.waitForSelector('.screen-menu');
  return { ctx, page, name };
}
const mode = async (p, m) => {
  await p.page.goto(URL);
  await p.page.waitForSelector('.screen-menu');
  await p.page.click(`.mm-mode[data-mode="${m}"]`);
  await p.page.click('.mm-band [data-act="play"]');
};
const square = (p, sq) => p.page.click(`.square[data-square="${sq}"]`);
async function move(p, from, to) {
  await p.page.waitForFunction(() => document.querySelector('.board')?.classList.contains('interactive') !== false, null, { timeout: 5000 }).catch(() => undefined);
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
  await B.page.reload();
  await B.page.waitForSelector('.screen-game .piece', { timeout: 15000 });
  await waitMoves(B, 2);
  sb = await state(B);
  check('after a refresh the player is back in the game, same colour and history', sb.orientation === 'b' && sb.moves.join(' ') === 'e4 e5', `${sb.orientation} ${sb.moves.join(' ')}`);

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

  // ── draw offer: declined ──
  await B.page.click('[data-act="offer-draw"]');
  await A.page.waitForSelector('.draw-offer');
  check('incoming draw offer shown to the opponent', /offers a draw/.test(await A.page.locator('.draw-offer').textContent()));
  await A.page.click('[data-act="decline-draw"]');
  await A.page.waitForSelector('.draw-offer', { state: 'detached' });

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
  check('result screen on both: victory / defeat by checkmate, with the move list', /Victory/.test(ra) && /Defeat/.test(rb) && /Checkmate/.test(ra) && /Qxf7#/.test(ra), ra.replace(/\s+/g, ' ').slice(0, 120));
  sa = await state(A);
  sb = await state(B);
  check('both sides end with identical move lists and clocks', sa.moves.join(' ') === sb.moves.join(' ') && sa.mine === sb.theirs && sa.theirs === sb.mine, `${sa.mine}/${sb.theirs} ${sa.theirs}/${sb.mine}`);
  const [download] = await Promise.all([A.page.waitForEvent('download'), A.page.click('[data-act="download-pgn"]')]);
  const pgnPath = await download.path();
  const pgnText = require('node:fs').readFileSync(pgnPath, 'utf8');
  check('PGN download with players, time control and result', /\[White "Alice"\]/.test(pgnText) && /\[Black "Bora"\]/.test(pgnText) && /\[TimeControl "300\+3"\]/.test(pgnText) && /1-0\s*$/.test(pgnText.trim()), download.suggestedFilename());
  await A.page.screenshot({ path: `${OUT}/online-result.png` });

  // ── rematch: both confirm → colours swap ──
  await A.page.click('[data-act="rematch"]');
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

  // ── resignation ──
  await move(B, 'd2', 'd4');
  await waitMoves(A, 1);
  await A.page.click('[data-act="resign"]');
  await A.page.click('.confirm [data-v="1"]');
  await Promise.all([A.page.waitForSelector('.modal .result'), B.page.waitForSelector('.modal .result')]);
  check('resignation ends the game for both', /Resignation/.test(await B.page.locator('.modal .result').textContent()) && /Victory/.test(await B.page.locator('.modal .result').textContent()));
  await A.page.click('.modal [data-act="menu"]');
  await B.page.click('.modal [data-act="menu"]');

  // ── Online Games: search, cancel, pairing ──
  await mode(A, 'online');
  await A.page.waitForSelector('[data-act="search"]:not([disabled])', { timeout: 10000 });
  await A.page.click('[data-tc="10+0"]');
  await A.page.click('[data-act="search"]');
  await A.page.waitForSelector('.lb-search');
  check('searching state with time control and elapsed time', /10\+0/.test(await A.page.locator('.lb-search').textContent()));
  await A.page.screenshot({ path: `${OUT}/online-searching.png` });
  await A.page.click('[data-act="cancel-search"]');
  await A.page.waitForSelector('[data-act="search"]');
  check('search can be cancelled', (await A.page.locator('.lb-search').count()) === 0);
  await A.page.click('[data-tc="5+3"]');
  await A.page.click('[data-act="search"]');
  await mode(B, 'online');
  await B.page.waitForSelector('[data-act="search"]:not([disabled])', { timeout: 10000 });
  await B.page.click('[data-tc="5+3"]');
  await B.page.click('[data-act="search"]');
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
