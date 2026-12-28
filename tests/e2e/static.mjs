// The static web copy (GitHub Pages): `npm run build:pages` first. Serves dist-pages/ under /ChessGame/ the way
// GitHub Pages does (no game server beside it) and checks that the game works there; online play goes to the
// game's own server (chesscivilization.com).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = 'dist-pages';
// online play always uses the game's own server (VITE_ONLINE_SERVER, else DEFAULT_ONLINE_SERVER), so the static
// copy offers it too; the checks for a copy without a server stay for a build that sets VITE_ONLINE_SERVER=off
const SERVER = process.env.VITE_ONLINE_SERVER !== 'off';
const PREFIX = '/ChessGame/';
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.wasm': 'application/wasm' };
const misses = [];
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!path.startsWith(PREFIX)) { misses.push(path); res.writeHead(404); return res.end('not found'); }
  let file = normalize(join(ROOT, path.slice(PREFIX.length)));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    misses.push(path);
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}${PREFIX}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  const apiCalls = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the game's server answers only its listed origins (the real Pages origin, not this local test copy): a refused
  // cross-origin call is expected here and the game shows the server as unreachable
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|blocked by CORS policy/.test(m.text()) && errors.push(m.text()));
  page.on('request', (r) => /\/(api|ws)(\/|$|\?)/.test(new URL(r.url()).pathname) && apiCalls.push(r.url()));
  await page.addInitScript(() => {
    if (location.protocol === 'about:') return;
    localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'tr' }));
  });

  await page.goto(URL_);
  await onboard(page, 'Ziyaretçi');
  check('the game opens under /ChessGame/ and the first launch works', true);
  await page.goto(URL_);
  await page.waitForSelector('.screen-menu .mm-modes');
  await page.waitForTimeout(1500);
  const menu = await page.evaluate(() => ({
    modes: [...document.querySelectorAll('.mm-mode')].map((b) => b.dataset.mode),
    tabs: document.querySelectorAll('.mm-tab').length,
    halls: [...document.querySelectorAll('.mm-boards [data-state]')].map((b) => b.dataset.state),
    shown: [...document.querySelectorAll('.mm-boards [data-state]')].filter((b) => b.getClientRects().length).length,
  }));
  if (SERVER) {
    check('with a server address the menu offers online play too', menu.modes.includes('friend') && menu.tabs === 2, menu.modes.join());
  } else {
    check('the menu offers the four modes that need no server (no friend game)', menu.modes.join() === 'local,hotseat,lesson,training', menu.modes.join());
    check('no Ranked tab', menu.tabs === 0, String(menu.tabs));
    check('the leaderboards are hidden instead of saying "cannot be reached"', menu.halls.length === 2 && menu.halls.every((s) => s === 'none') && menu.shown === 0, `${menu.halls.join()} shown=${menu.shown}`);
  }
  await page.screenshot({ path: `${OUT}/static-menu.png` });

  // a game against the computer: the engine (a worker under the sub-path) answers
  await page.click('.mm-mode[data-mode="local"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  await page.waitForFunction(() => window.__chess?.game?.engine?.history?.().length >= 2, null, { timeout: 20000 });
  check('a game against the computer runs (the engine answers the first move)', true, await page.evaluate(() => window.__chess.game.engine.history().map((m) => m.san ?? m).join(' ')));
  await page.screenshot({ path: `${OUT}/static-game.png` });

  // the profile has no account button; an invite link has nothing to open and leaves the menu as it is
  await page.goto(URL_);
  await page.waitForSelector('.screen-menu .mm-modes');
  await page.waitForTimeout(600);
  for (let i = 0; i < 2 && (await page.locator('.modal [data-act="discard"]').count()); i++) await page.click('.modal [data-act="discard"]');
  await page.click('.mm-profile');
  await page.waitForSelector('.screen-profile');
  if (!SERVER) check('the profile offers no account (sign-in needs the server)', (await page.locator('[data-act="account"]').count()) === 0);
  if (!SERVER) {
    await page.goto('about:blank');
    await page.goto(`${URL_}#join=ABCD-EFGH`);
    await page.waitForSelector('.screen-menu .mm-modes');
    await page.waitForTimeout(800);
    check('an invite link opens the menu and drops the code from the address', (await page.locator('.screen-lobby').count()) === 0 && !page.url().includes('#join'), page.url());
  }

  // legal pages and offline support work under the sub-path
  const legal = await page.evaluate(async () => (await fetch('./legal/gizlilik.html')).status);
  check('the privacy policy is served beside the game', legal === 200, String(legal));
  const pages = await page.evaluate(async () => {
    const bad = [];
    const seen = new Set();
    const queue = ['gizlilik.html', 'privacy.html'];
    while (queue.length) {
      const name = queue.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      const res = await fetch(`./legal/${name}`);
      if (!res.ok) { bad.push(name); continue; }
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      for (const a of doc.querySelectorAll('a[href]')) { const h = a.getAttribute('href'); if (/^[a-z-]+\.html$/.test(h)) queue.push(h); }
    }
    return { bad, n: seen.size };
  });
  check('every legal page (privacy, terms, support, deletion, product, refunds, licenses in two languages) is there and linked', pages.n === 14 && !pages.bad.length, JSON.stringify(pages));
  // a visitor (and the payment provider's review) sees what the game is and what is sold before signing in
  const visitor = await (await browser.newContext({ locale: 'tr-TR' })).newPage();
  await visitor.goto(URL_);
  await visitor.waitForSelector('.wl-about', { timeout: 20000 });
  check('a first visit is in English, in a Turkish browser too', (await visitor.evaluate(() => document.documentElement.lang)) === 'en' && (await visitor.locator('.wl-guest').textContent()).includes('Continue as a guest'));
  const about = await visitor.evaluate(() => ({ text: document.querySelector('.wl-about').textContent, links: [...document.querySelectorAll('.wl-foot a')].map((a) => a.getAttribute('href')) }));
  check('the first screen says what the game is, the price, what the buyer gets and the refund, with the five pages', /digital game/.test(about.text) && about.text.includes('$2.99') && /Its banner and avatars at once; its boards, halls and pieces as far as your rank has opened them/.test(about.text) && /30 days/.test(about.text) && about.links.map((l) => l.split('/').pop()).join() === 'pricing.html,refunds.html,terms.html,privacy.html,support.html', JSON.stringify(about.links));
  const nav = await visitor.evaluate(() => [...document.querySelectorAll('.wl-nav .legal-link')].filter((a) => a.getBoundingClientRect().width).map((a) => a.getAttribute('href')?.split('/').pop() ?? a.dataset.act));
  await visitor.click('.wl-nav [data-act="about"]');
  await visitor.waitForFunction(() => document.querySelector('.wl-about').getBoundingClientRect().top < innerHeight / 2);
  check('the site menu at the top leads to the game, the prices and the policies', nav.join() === 'about,pricing.html,refunds.html,support.html,terms.html,privacy.html', nav.join());
  const offer = await visitor.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent).offers.map((o) => `${o.name} ${o.price} ${o.priceCurrency}`));
  check('the product data for machines names the same product and price', offer.join() === 'The game 0 USD,Civilization Change 2.99 USD' && about.text.includes('Civilization Change'), offer.join());
  const price = await visitor.evaluate(() => { const a = document.querySelector('.wl-price a'); return { text: a.textContent, href: a.getAttribute('href'), bottom: a.getBoundingClientRect().bottom + scrollY, vh: innerHeight }; });
  check('the first screen names the paid item and its price without scrolling', price.text.includes('Civilization Change, $2.99') && /legal\/pricing\.html$/.test(price.href) && price.bottom < price.vh, JSON.stringify(price));
  const product = await (await browser.newContext()).newPage();
  for (const [file, amount] of [['pricing.html', 'US$2.99'], ['fiyat.html', '2,99']]) {
    await product.goto(`${URL_}legal/${file}`);
    const seen = await product.evaluate(async () => {
      const imgs = [...document.images];
      imgs.forEach((i) => (i.loading = 'eager'));
      await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
      return { text: document.body.innerText, n: imgs.length, broken: imgs.filter((i) => !i.naturalWidth).map((i) => i.src) };
    });
    check(`${file} says the price and shows every banner, avatar and piece`, seen.text.includes(amount) && seen.n === 1 + 4 * (1 + 4 + 12) && !seen.broken.length, `${seen.n} pictures ${seen.broken.slice(0, 2)}`);
  }
  await product.context().close();
  // on a phone the heading is as wide as the window: the language buttons must still take the tap
  await visitor.evaluate(() => scrollTo(0, 0));
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await visitor.setViewportSize({ width, height });
    await visitor.click('.wl-langs [data-lang="tr"]', { timeout: 4000 }).catch(() => {});
    const tr = await visitor.evaluate(() => document.documentElement.lang);
    await visitor.click('.wl-langs [data-lang="en"]', { timeout: 4000 }).catch(() => {});
    check(`the TR / EN buttons of the first screen work at ${width}×${height}`, tr === 'tr' && (await visitor.evaluate(() => document.documentElement.lang)) === 'en', tr);
  }
  await visitor.context().close();
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto(URL_);
  const words = await plain.locator('body').innerText();
  check('the page says the same without scripts', /digital game/.test(words) && words.includes('US$2.99') && /30 days/.test(words) && /video game/.test(words), words.slice(0, 80));
  await plain.context().close();
  const sw = await page.evaluate(async () => {
    const r = await navigator.serviceWorker?.getRegistration();
    return r ? new URL(r.scope).pathname : null;
  });
  check('the service worker (offline play) is registered for /ChessGame/', sw === PREFIX, String(sw));
  if (!SERVER) check('the page never calls a game server', apiCalls.length === 0, apiCalls.slice(0, 3).join(' '));
  // the game probes optional files on purpose: a .png before the shipped .webp, music and a board image that are not bundled
  const { existsSync } = await import('node:fs');
  const real = misses.filter((m) => {
    const rel = m.slice(PREFIX.length);
    if (/^assets\/(sounds\/music|boards\/default_board)\./.test(rel)) return false;
    return !(rel.endsWith('.png') && existsSync(join(ROOT, rel.replace(/\.png$/, '.webp'))));
  });
  check('every file the game needs is found under the sub-path', real.length === 0, real.slice(0, 5).join(' '));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

  // a phone browser: the address bar leaves a short window, so the page scrolls. The match must open at its top
  // (opponent, board, own strip in view), not at the scroll position the setup's Start button left behind.
  const phone = await browser.newContext({ ...devices['iPhone 14'] });
  const pp = await phone.newPage();
  await pp.goto(URL_);
  await onboard(pp, 'Telefon');
  await pp.goto(URL_);
  await pp.waitForSelector('.screen-menu .mm-modes');
  const menuBoards = await pp.evaluate(() => [...document.querySelectorAll('.mm-boards [data-state]')].filter((b) => b.getClientRects().length).length);
  await pp.click('[data-act="play"]');
  await pp.waitForSelector('[data-act="start"]');
  await pp.click('[data-act="start"]');
  await pp.waitForSelector('.screen-game .board');
  const view = await pp.evaluate(() => {
    const top = (s) => document.querySelector(s)?.getBoundingClientRect();
    const board = top('.board-frame');
    return { y: scrollY, vh: innerHeight, boardTop: Math.round(board.top), boardBottom: Math.round(board.bottom) };
  });
  if (!SERVER) check('on a phone the menu shows no empty leaderboards', menuBoards === 0, String(menuBoards));
  check('on a phone browser the match opens at its top with the whole board in view', view.y === 0 && view.boardTop >= 0 && view.boardBottom <= view.vh, JSON.stringify(view));
  await phone.close();
} catch (e) {
  check('static run completed', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
