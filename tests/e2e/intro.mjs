// The opening film (`npm run build` first). Automated browsers skip it, so these pages ask for it with `?intro`.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

// under the film: the first launch's sign-in screen (Apple, Google, guest)
const GUEST = '.welcome [data-act="guest"]';
const ROOT = resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json' };
let introRequests = 0;
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    if (path.endsWith('intro.mp4')) introRequests++;
    // video is fetched in byte ranges, as a real web server answers them
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    if (range) {
      const start = Number(range[1]);
      const end = range[2] ? Number(range[2]) : body.length - 1;
      res.writeHead(206, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${body.length}`, 'content-length': end - start + 1 });
      return res.end(body.subarray(start, end + 1));
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};
const tr = () => {
  if (location.protocol === 'about:') return;
  localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'tr' }));
};
// said here, for the browser sections: left to itself Chromium now and then lets the film start with its sound
const gestureRule = () => {
  // the browser's rule: a video with sound may not start before a user gesture
  const play = HTMLMediaElement.prototype.play;
  let tapped = false;
  addEventListener('click', () => (tapped = true), true);
  HTMLMediaElement.prototype.play = function () {
    if (!this.muted && !tapped) return Promise.reject(new DOMException('needs a gesture', 'NotAllowedError'));
    return play.call(this);
  };
};
const film = (page) =>
  page.evaluate(() => {
    const v = document.querySelector('.intro video');
    return v ? { t: v.currentTime, paused: v.paused, muted: v.muted, sound: /^(Sesi aç|Sound on|Turn sound on)$/.test(document.querySelector('[data-intro="sound"]:not([hidden])')?.textContent.trim() ?? ''), w: v.videoWidth, dur: Math.round(v.duration) } : null;
  });

const browser = await chromium.launch();
// the apps allow a film with sound to start by itself: Electron with this switch (electron/main.cjs),
// Capacitor's web views by their own settings
const appBrowser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  // ── a real visitor's browser (not an automated one), first visit: the entry screen, then the film on the way in ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'commit' });
    await page.waitForFunction(() => /digital game/.test(document.body?.innerText ?? '') && /2\.99/.test(document.body.innerText));
    check('new visitor on the web: the page says at once what it is and what it costs, without the film', (await page.locator('.intro').count()) === 0);
    await page.waitForSelector('.welcome', { state: 'attached' });
    const firstText = () => page.evaluate(() => { const c = document.querySelector('.first-cover'); return c ? { alpha: Number(getComputedStyle(c.firstElementChild).opacity), ground: Number(getComputedStyle(c).opacity), age: performance.now() - performance.getEntriesByName('first-contentful-paint')[0].startTime } : null; });
    await page.waitForFunction(() => performance.now() - (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 1e9) > 2500);
    const still = await firstText();
    check('the introduction stays to be read, over the entry screen', still?.alpha === 1 && still.age > 2500, JSON.stringify(still));
    await page.waitForFunction(() => { const c = document.querySelector('.first-cover'); const a = c && Number(getComputedStyle(c.firstElementChild).opacity); return !c || (a > 0.1 && a < 0.9); });
    const fading = await firstText();
    check('… and fades slowly after three seconds', fading && fading.ground === 1 && fading.age > 3000 && fading.age < 4600, JSON.stringify(fading));
    await page.waitForSelector('.first-cover', { state: 'detached', timeout: 4000 });
    // the server's answer draws the screen again: a scroll to the description that is under way still arrives
    const slow = await (await browser.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
    let answer;
    const held = new Promise((r) => (answer = r));
    await slow.route('**/api/**', async (r) => {
      if (/providers/.test(r.request().url())) { await held; return r.fulfill({ json: { google: true, apple: true } }); }
      return /session/.test(r.request().url()) ? r.fulfill({ json: { player: { id: 'x', name: 'Guest', civ: 'roman' }, account: null, resetAt: null } }) : r.fulfill({ status: 404, json: {} });
    });
    await slow.goto(BASE);
    await slow.waitForSelector('.wl-about');
    await slow.waitForTimeout(600);
    await slow.click('.wl-nav [data-act="about"]');
    await slow.waitForTimeout(150);
    answer();
    await slow.waitForTimeout(1500);
    const top = await slow.evaluate(() => Math.round(document.querySelector('.wl-about').getBoundingClientRect().top));
    check('the link to the description arrives there also when the screen is drawn again meanwhile', top >= 0 && top < 120, String(top));
    await slow.context().close();
    // a click goes on at once; an invite is not held up
    const other = await ctx.newPage();
    await other.goto(BASE, { waitUntil: 'commit' });
    await other.waitForSelector('.first-cover');
    await other.mouse.click(5, 700);
    await other.waitForSelector('.first-cover.is-leaving', { state: 'attached' }); // as soon as the game is ready
    const left = await other.evaluate(() => Math.round(performance.now() - performance.getEntriesByName('first-contentful-paint')[0].startTime));
    check('a click beside the text goes on without the wait', left < 2500, `${left} ms`);
    await other.goto('about:blank');
    await other.goto(BASE + '#join=ABCD-EFGH');
    await other.waitForSelector('#app > :not(.first)');
    check('a friend\'s invite opens without the wait', (await other.locator('.first-cover').count()) === 0);
    await other.close();
    check('the entry screen stays free of the film', (await page.locator('.intro').count()) === 0 && (await page.locator('.wl-what').isVisible()) && (await page.locator('.first').count()) === 0);
    await page.click('.welcome [data-act="guest"]');
    await page.waitForFunction(() => (document.querySelector('.intro video')?.currentTime ?? 0) > 0.2);
    check('the film plays when the visitor goes on as a guest', true);
    await page.click('[data-intro="skip"]');
    await page.waitForSelector('.intro', { state: 'detached' });
    check('after it the profile form is there', await page.locator('[data-act="create"]').isVisible());
    await ctx.close();
  }
  // ── a player with a profile gets the film at launch, as before ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await onboard(page, 'Player');
    await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(BASE);
    await page.waitForFunction(() => (document.querySelector('.intro video')?.currentTime ?? 0) > 0.2);
    check('a player with a profile gets the film at launch; the text of the page stays hidden', !(await page.locator('.first').isVisible().catch(() => false)));
    await ctx.close();
  }

  // ── a desktop app / phone app: the film starts by itself, with its sound ──
  {
    const ctx = await appBrowser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(tr);
    await page.goto(BASE + 'index.html');
    await page.waitForSelector(GUEST);
    check('an automated browser opens straight into the game (no film)', (await page.locator('.intro').count()) === 0);

    await page.goto(BASE + '?intro');
    await page.waitForSelector('.intro video');
    await page.waitForFunction(() => document.querySelector('.intro video')?.currentTime > 0.5, null, { timeout: 10000 });
    const f = await film(page);
    check('the film plays full screen over the game, with its sound', f && !f.paused && !f.muted && !f.sound && f.w === 1280 && f.dur === 36, JSON.stringify(f));
    const box = await page.locator('.intro').boundingBox();
    check('it covers the whole window', box.width === 1280 && box.height === 720, JSON.stringify(box));
    check('the game loads underneath it meanwhile', (await page.locator(GUEST).count()) === 1);
    const skip = await page.locator('[data-intro="skip"]').textContent();
    check('a "Skip" word is offered (Esc / Enter / Space skip without it)', /Geç/.test(skip), skip.trim());
    await page.click('[data-intro="skip"]');
    await page.waitForSelector('.intro', { state: 'detached', timeout: 2000 });
    check('"Skip" ends it and the game is there', await page.locator(GUEST).isVisible());

    // the end of the film fades into the game
    await page.goto(BASE + '?intro');
    await page.waitForFunction(() => document.querySelector('.intro video')?.readyState >= 2, null, { timeout: 10000 });
    await page.evaluate(() => { const v = document.querySelector('.intro video'); v.currentTime = v.duration - 0.3; });
    await page.waitForSelector('.intro', { state: 'detached', timeout: 5000 });
    check('at its end the film gives way to the game', await page.locator(GUEST).isVisible());

    // Escape skips too
    await page.goto(BASE + '?intro');
    await page.waitForSelector('.intro video');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.intro', { state: 'detached', timeout: 2000 });
    check('Escape skips it', (await page.locator('.intro').count()) === 0);

    // the setting turns it off
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('chess-civilizations.settings.v1'));
      localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ ...s, introVideo: false }));
    });
    await page.goto(BASE + '?intro');
    await page.waitForSelector(GUEST);
    await page.waitForTimeout(300);
    check('"Opening film" off in Settings: no film', (await page.locator('.intro').count()) === 0);
    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // ── a desktop browser: the same film, muted until a click ──
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.addInitScript(tr);
    await page.addInitScript(gestureRule);
    await page.goto(BASE + '?intro');
    await page.waitForFunction(() => document.querySelector('.intro video')?.currentTime > 0.3, null, { timeout: 10000 });
    const f = await film(page);
    check('desktop browser (no sound before a click): the film starts muted with "Sound on"', f && !f.paused && f.muted && f.sound, JSON.stringify(f));
    await page.click('[data-intro="sound"]');
    const g = await film(page);
    check('"Sound on" turns the sound on', g && !g.muted && !g.sound && !g.paused, JSON.stringify(g));
    const off = (await page.locator('[data-intro="sound"]').textContent()).trim();
    await page.click('[data-intro="sound"]');
    const m = await film(page);
    check('the button then turns it off again', off === 'Sesi kapat' && m.muted && m.sound && !m.paused, `${off} ${JSON.stringify(m)}`);
    const big = await page.evaluate(() => [...document.querySelectorAll('.intro-btn')].map((b) => b.getBoundingClientRect()).map((b) => ({ w: b.width, h: b.height, right: innerWidth - b.right, bottom: innerHeight - b.bottom })));
    const bare = await page.evaluate(() => [...document.querySelectorAll('.intro-btn')].every((b) => { const s = getComputedStyle(b); return !b.children.length && s.backgroundImage === 'none' && s.backgroundColor === 'rgba(0, 0, 0, 0)' && s.borderTopWidth === '0px' && s.borderImageSource === 'none' && s.boxShadow === 'none'; }));
    check('both are only words: no plate, no frame, no icon', bare);
    check('desktop: they stand in the lower right corner, each with room for a thumb', big.every((b) => b.w >= 44 && b.h >= 44 && b.bottom >= 10 && b.bottom <= 40) && big[1].right <= 40, JSON.stringify(big));
    await ctx.close();
  }

  // ── a browser: no sound before the first tap, so it starts muted with "Sound on" ──
  {
    const ctx = await browser.newContext({ ...devices['iPhone 14'] });
    const page = await ctx.newPage();
    await page.addInitScript(tr);
    await page.addInitScript(gestureRule);
    await page.goto(BASE + '?intro');
    await page.waitForFunction(() => document.querySelector('.intro video')?.currentTime > 0.3, null, { timeout: 10000 });
    let f = await film(page);
    check('phone browser: the film still starts, muted, with a "Sound on" button', f && !f.paused && f.muted && f.sound, JSON.stringify(f));
    const fit = await page.evaluate(() => {
      const v = document.querySelector('.intro video').getBoundingClientRect();
      const filmEnds = v.top + v.height / 2 + (v.width * 9) / 32;
      const b = [...document.querySelectorAll('.intro-btn')].map((x) => x.getBoundingClientRect());
      return { full: Math.round(v.width) === innerWidth, inside: b.every((x) => x.left >= 0 && x.right <= innerWidth && x.bottom <= innerHeight - 20), size: b.map((x) => [Math.round(x.width), Math.round(x.height)]), under: Math.round(b[0].top - filmEnds), cut: [...document.querySelectorAll('.intro-btn')].some((x) => x.scrollWidth > x.clientWidth + 1), apart: Math.round(b[1].left - b[0].right) };
    });
    check('phone: the film fills the width; the two words side by side just under it, never on it', fit.full && fit.inside && !fit.cut && fit.apart >= 8 && fit.size.every(([w, h]) => w >= 44 && h >= 44) && fit.under >= 4 && fit.under <= 60, JSON.stringify(fit));
    const light = await page.evaluate(() => { const c = document.querySelector('.intro-glow'), r = c.getBoundingClientRect(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let on = 0; for (let i = 3; i < d.length; i += 4) on += d[i] > 200 ? 1 : 0; return { shown: !c.hidden, full: r.width === innerWidth && r.height === innerHeight, filled: +(on / (d.length / 4)).toFixed(2) }; });
    check('phone: the film\'s own light fills the screen around it', light.shown && light.full && light.filled > 0.97, JSON.stringify(light));
    await page.tap('.intro video');
    f = await film(page);
    check('a tap on the film turns the sound on', f && !f.muted && !f.sound && !f.paused, JSON.stringify(f));
    const longer = await page.evaluate(() => { const b = document.querySelector('[data-intro="sound"]'); return { text: b.textContent.trim(), cut: b.scrollWidth > b.clientWidth + 1 }; });
    check('phone: "Sound off" is not cut either', longer.text === 'Sesi kapat' && !longer.cut, JSON.stringify(longer));
    await page.tap('[data-intro="skip"]');
    await page.waitForSelector('.intro', { state: 'detached', timeout: 2000 });
    check('phone: "Skip" opens the game', await page.locator(GUEST).isVisible());
    await ctx.close();
  }

  // ── an invite link: a friend is waiting, so no film ──
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript(tr);
    await page.goto(BASE + '?intro#join=ABCDEF');
    await page.waitForTimeout(800);
    check('an invite link opens without the film', (await page.locator('.intro').count()) === 0);
    await ctx.close();
  }

  // ── offline / missing file: the game opens anyway ──
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript(tr);
    await page.route('**/intro.mp4', (r) => r.abort());
    await page.goto(BASE + '?intro');
    await page.waitForSelector(GUEST);
    await page.waitForSelector('.intro', { state: 'detached', timeout: 3000 });
    check('when the film cannot load, the game opens at once', await page.locator(GUEST).isVisible());
    await ctx.close();
  }

  const sw = await readFile(join(ROOT, 'sw.js'), 'utf8');
  check('the service worker neither stores nor serves the film (iOS range requests)', !/intro\.mp4/.test(sw.replace(/const DIRECT[^\n]*/, '')) && /DIRECT\.test/.test(sw));
} catch (e) {
  check('intro run completed', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  await appBrowser.close();
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
