// Sound on phones (`npm run build` first). Desktop Chromium starts audio from any click, so a phone's
// stricter rules are recreated in the page: an AudioContext starts suspended and resume() works only
// in the events a phone accepts as a user gesture for audio (the end of a touch: pointerup, touchend,
// click; or a key), never in pointerdown/touchstart. A phone also suspends audio in the background
// ("interrupted" on iOS). Runs as an Android phone and as an iPhone.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const ROOT = resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  let file = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};

/** The phone's audio rules, installed before the game's own code. */
function phoneAudioRules() {
  if (location.protocol === 'about:') return;
  const GESTURE = new Set(['pointerup', 'touchend', 'click', 'keydown']);
  window.__gesture = null;
  for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => {
      window.__gesture = type;
      setTimeout(() => window.__gesture === type && (window.__gesture = null), 0);
    }, true);
  }
  const Real = window.AudioContext;
  window.__started = 0;
  class PhoneAudioContext extends Real {
    constructor() {
      super();
      this.__state = 'suspended';
    }
    get state() {
      return this.__state;
    }
    resume() {
      if (GESTURE.has(window.__gesture)) this.__state = 'running';
      return Promise.resolve();
    }
    createBufferSource() {
      const src = super.createBufferSource();
      const ctx = this;
      const start = src.start.bind(src);
      // a sound is heard only when it starts while audio runs
      src.start = (...a) => {
        if (ctx.__state === 'running' && src.buffer && src.buffer.length > 1) window.__started++;
        return start(...a);
      };
      return src;
    }
  }
  window.AudioContext = PhoneAudioContext;
}

const browser = await chromium.launch();
try {
  for (const [label, device] of [['Android', devices['Pixel 7']], ['iPhone', devices['iPhone 14']]]) {
    const ctx = await browser.newContext({ ...device });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript(phoneAudioRules);
    await page.addInitScript(() => {
      if (location.protocol === 'about:') return;
      localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' }));
    });
    await page.goto(URL_);
    await page.waitForSelector('.welcome [data-act="guest"]');
    const state = () => page.evaluate(() => window.__chess.audio.ctx?.state ?? 'none');

    await page.tap('.welcome [data-act="guest"]');
    check(`${label}: the first tap turns the sound on`, (await state()) === 'running', await state());

    // the background music: from the first tap on, in the menus and (softer) in a match
    const music = () => page.evaluate(() => window.__chess.audio.music.state);
    const plays = async (want) => {
      await page.waitForFunction((w) => window.__chess.audio.music.state.playing === w, want, { timeout: 8000 }).catch(() => {});
      return music();
    };
    const first = await plays(true);
    check(`${label}: the first tap starts the background music`, first.playing && first.key === 'amber', JSON.stringify(first));

    const before = await page.evaluate(() => window.__started);
    await page.fill('#profile-username', 'Telefon');
    await page.tap('[data-act="create"]');
    await page.waitForSelector('.sf-ready');
    await page.tap('.sf-ready [data-act="play"]');
    await page.waitForSelector('.screen-setup [data-act="start"], .screen-game .board');
    if (await page.locator('[data-act="start"]').count()) await page.tap('[data-act="start"]');
    await page.waitForSelector('.screen-game .board');
    await page.waitForTimeout(400);
    // the player's move by two taps (e2, then e4)
    await page.tap('.board [data-square="e2"]');
    await page.tap('.board [data-square="e4"]');
    await page.waitForTimeout(300);
    const heard = await page.evaluate(() => ({ started: window.__started, log: window.__chess.audio.log.slice(-6).map((l) => l.name) }));
    check(`${label}: sounds are heard in a match (game start, move)`, heard.started - before >= 2 && heard.log.includes('move'), JSON.stringify({ ...heard, before }));

    const t1 = await music();
    await page.waitForFunction((t) => window.__chess.audio.music.state.time > t, t1.time, { timeout: 8000 }).catch(() => {});
    const t2 = await music();
    check(`${label}: the music goes on in the match, softer than in the menus`, t2.playing && t2.time > t1.time && t2.volume > 0 && t2.volume < first.volume, JSON.stringify(t2));
    const musicItem = async () => {
      await page.tap('[data-act="match-menu"]');
      await page.tap('.match-menu [data-act="match-music"]');
    };
    await musicItem();
    const off = await plays(false);
    await musicItem();
    const on = await plays(true);
    check(`${label}: the match menu turns the music off and on`, !off.playing && on.playing, JSON.stringify({ off, on }));

    // the phone suspends audio (another app, a call, the lock screen); back in the game the next tap brings it back
    await page.evaluate(() => (window.__chess.audio.ctx.__state = 'interrupted'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.tap('.match-panel, .board-frame');
    check(`${label}: after the phone suspended audio, the next tap turns it back on`, (await state()) === 'running', await state());
    const n = await page.evaluate(() => window.__started);
    await page.evaluate(() => window.__chess.audio.play('capture'));
    check(`${label}: and the next sound is heard`, (await page.evaluate(() => window.__started)) === n + 1);
    // behind another app the music stops; it comes back with the game
    const hide = (hidden) => page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await hide(true);
    const behind = await plays(false);
    await hide(false);
    const back = await plays(true);
    check(`${label}: the music stops behind another app and comes back`, !behind.playing && back.playing, JSON.stringify({ behind, back }));
    check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
} catch (e) {
  check('phone audio run completed', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
