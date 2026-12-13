// The installable web app: the manifest and its icons, the service worker caching the whole game, and a game
// against the computer (with the game's own engine), the lessons and the puzzles with the network switched off.
// Run `npm run build` first.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4196;
const URL = `http://localhost:${PORT}/`;
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && resolve());
  server.on('exit', (c) => reject(new Error('preview exited ' + c)));
  setTimeout(() => reject(new Error('preview timeout')), 20000);
});
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);

  // ── manifest ──
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const m = await (await fetch(link.href)).json();
    const icons = await Promise.all(m.icons.map(async (i) => {
      const r = await fetch(new URL(i.src, link.href));
      const b = await createImageBitmap(await r.blob());
      return { ok: r.ok, size: `${b.width}x${b.height}`, sizes: i.sizes, purpose: i.purpose };
    }));
    const apple = document.querySelector('link[rel="apple-touch-icon"]');
    return { name: m.name, display: m.display, start: m.start_url, icons, apple: apple ? (await fetch(apple.href)).ok : false };
  });
  check('the manifest names the game and opens standalone', manifest.name === 'Chess Civilizations' && manifest.display === 'standalone' && manifest.start === './', JSON.stringify(manifest).slice(0, 200));
  check('its icons load at their stated sizes (192, 512, maskable 512)', manifest.icons.length === 3 && manifest.icons.every((i) => i.ok && i.size === i.sizes) && manifest.icons.some((i) => i.purpose === 'maskable'), JSON.stringify(manifest.icons));
  check('an Apple touch icon is linked', manifest.apple);

  // ── service worker ──
  await onboard(page, 'Traveller');
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 20000 });
  check('the service worker controls the page', true);
  const status = () =>
    page.evaluate(() => new Promise((res) => {
      const on = (e) => { if (e.data?.type === 'cache-status') { navigator.serviceWorker.removeEventListener('message', on); res(e.data); } };
      navigator.serviceWorker.addEventListener('message', on);
      navigator.serviceWorker.controller.postMessage('cache-status');
    }));
  let st = await status();
  for (let i = 0; i < 120 && st.have < st.total; i++) { await page.waitForTimeout(500); st = await status(); }
  check('the whole game is cached in the background', st.have === st.total && st.total > 300, `${st.have}/${st.total} ${(st.missing ?? []).join(' ')}`);
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');
  await page.click('[data-act="settings"]');
  await page.waitForSelector('[data-role="app-offline"]');
  await page.waitForFunction(() => /Ready offline/.test(document.querySelector('[data-role="app-offline"]').textContent), null, { timeout: 8000 }).catch(() => {});
  const offText = await page.locator('[data-role="app-offline"]').textContent();
  check('Settings says the game is ready offline', /Ready offline/.test(offText), offText);

  // ── offline ──
  await context.setOffline(true);
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes', { timeout: 15000 });
  check('the menu opens with no network', true);
  const wall = await page.evaluate(() => [...document.querySelectorAll('img, [style*="background"]')].length > 0);
  await page.click('.mm-mode[data-mode="local"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 20000 });
  const engine = await page.evaluate(() => !!window.__chess.game.ai.client && !window.__chess.game.ai.client.mainThread);
  check('a game against the computer plays offline, with the engine in its worker', engine, `worker=${engine}`);
  const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src).map((i) => i.src));
  check('no picture is missing offline', broken.length === 0 && wall, broken.slice(0, 3).join(' '));
  await page.screenshot({ path: `${OUT}/offline-game.png` });
  await page.goto(URL);
  await page.waitForSelector('.modal .resume-offer', { timeout: 8000 });
  check('the unfinished game is offered again offline', true);
  await page.click('.resume-offer [data-act="discard"]');
  await page.waitForSelector('.screen-menu .mm-modes');
  await page.click('.mm-mode[data-mode="lesson"]');
  await page.click('.mm-band [data-act="play"]');
  await page.click('[data-tut-tab="puzzles"]');
  await page.waitForSelector('[data-puzzle]');
  check('lessons and puzzles open offline', (await page.locator('[data-puzzle]').count()) > 30);
  await context.setOffline(false);
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('offline flow ran to the end', false, String(err?.stack ?? err).slice(0, 400));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
