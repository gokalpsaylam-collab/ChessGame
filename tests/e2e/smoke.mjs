// End-to-end smoke test: builds nothing itself – run `npm run build` first.
// Serves dist/ with `vite preview`, drives the game in Chromium via Playwright
// and saves screenshots to test-results/.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4179;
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
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  – ' + detail : ''}`);
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/404|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));

  await page.goto(URL);
  await page.waitForSelector('.screen-menu');
  check('main menu renders Play/Settings', (await page.locator('.menu-nav .btn').count()) >= 2);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/01-menu.png` });

  // Settings round trip.
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.screen-settings');
  check('settings screen has 4 options', (await page.locator('.setting').count()) === 4);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/01b-settings.png` });
  await page.click('[data-act="back"]');

  // Setup.
  await page.click('[data-act="play"]');
  await page.waitForSelector('.screen-setup');
  check('setup shows 4+4 civilization cards', (await page.locator('.civ-card').count()) === 8);
  await page.click('.civ-card[data-group="playerCiv"][data-civ="egyptian"]');
  await page.click('.civ-card[data-group="aiCiv"][data-civ="japanese"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  check('selected civ is highlighted', await page.locator('.civ-card.selected[data-group="playerCiv"][data-civ="egyptian"]').isVisible());
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/02-setup.png` });
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  check('32 pieces on board', (await page.locator('.piece').count()) === 32);
  check('coordinates A–H and 1–8', (await page.locator('.coords-files span').allTextContents()).join('') === 'ABCDEFGH' && (await page.locator('.coords-ranks span').allTextContents()).join('') === '87654321');

  // Player (white) e2 → e4.
  await page.click('.piece[data-square="e2"] .token', { force: true });
  const targets = await page.locator('.square.target').evaluateAll((els) => els.map((e) => e.dataset.square).sort());
  check('legal targets shown for e2', JSON.stringify(targets) === '["e3","e4"]', targets.join(','));
  await page.click('.square[data-square="e5"]', { force: true }); // illegal – should not move
  check('illegal square rejected', (await page.evaluate(() => window.__chess.game.engine.history().length)) === 0);
  await page.click('.piece[data-square="e2"] .token', { force: true });
  await page.click('.square[data-square="e4"]', { force: true });
  check('last move highlighted', await page.locator('.square.last-to[data-square="e4"]').isVisible());

  // AI reply.
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 30000 });
  const aiMove = await page.evaluate(() => window.__chess.game.engine.history()[1].san);
  check('AI replied with a legal move', !!aiMove, aiMove);
  const fallback = await page.evaluate(() => window.__chess.game.aiUsesFallback);
  check('Stockfish engine in use (not fallback)', !fallback);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/03-game.png` });

  // Back to the main menu (game in progress → confirmation dialog).
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.modal .confirm');
  check('leaving a game asks for confirmation', true);
  await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.screen-menu');

  // Fresh game as black vs Hard: board must be flipped and AI moves first.
  await page.click('[data-act="play"]');
  await page.click('[data-seg="color"][data-value="b"]');
  await page.click('[data-seg="difficulty"][data-value="hard"]');
  await page.click('.civ-card[data-group="playerCiv"][data-civ="roman"]');
  await page.click('.civ-card[data-group="aiCiv"][data-civ="roman"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  check('board flipped for black (ranks 1→8 top-down)', (await page.locator('.coords-ranks span').allTextContents()).join('') === '12345678');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 1, null, { timeout: 30000 });
  check('AI (white) opened the game', true, await page.evaluate(() => window.__chess.game.engine.history()[0].san));
  const frames = await page.evaluate(() => ({
    white: document.querySelectorAll('.piece .portrait.side-white').length,
    black: document.querySelectorAll('.piece .portrait.side-black').length,
  }));
  check('same civ on both sides still distinguishable by frame', frames.white === 16 && frames.black === 16, JSON.stringify(frames));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/04-black-same-civ.png` });

  // UI responsiveness while the AI thinks: the engine runs in a Worker, so the
  // main thread's event loop must stay free (rendering cost is reported separately,
  // since this headless Chromium draws without a GPU).
  const resp = await page.evaluate(async () => {
    const g = window.__chess.game;
    const legal = g.engine.legalMovesUci();
    const mv = legal[0]; // triggers a Hard search (1.2 s)
    g.playerMove(mv.slice(0, 2), mv.slice(2, 4), mv[4]);
    let maxLag = 0, maxFrame = 0;
    let lastT = performance.now(), lastF = performance.now();
    await new Promise((resolve) => {
      const timer = () => {
        const now = performance.now();
        maxLag = Math.max(maxLag, now - lastT - 10);
        lastT = now;
        if (g.isAiThinking) setTimeout(timer, 10); else resolve();
      };
      const frame = () => {
        const now = performance.now();
        maxFrame = Math.max(maxFrame, now - lastF);
        lastF = now;
        if (g.isAiThinking) requestAnimationFrame(frame);
      };
      setTimeout(timer, 10);
      requestAnimationFrame(frame);
    });
    return { maxLag, maxFrame };
  });
  check('main thread not blocked during AI search (event-loop lag < 100ms)', resp.maxLag < 100, `lag ${Math.round(resp.maxLag)}ms, slowest frame ${Math.round(resp.maxFrame)}ms (software rendering)`);

  // Promotion + checkmate flow via a prepared position (player = black here).
  await page.evaluate(() => {
    const g = window.__chess.game;
    g.abandon();
  });
  await page.click('[data-act="menu"]');
  await page.click('.modal [data-v="1"]').catch(() => {});
  await page.waitForSelector('.screen-menu');
  await page.click('[data-act="play"]');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  // Prepared position: b7-b8=Q is checkmate (back rank).
  await page.evaluate(async () => {
    const g = window.__chess.game;
    g.engine.reset('6k1/1P3ppp/8/8/8/8/8/K7 w - - 0 1');
    // re-render via a reset event
    g.emit({ type: 'reset' });
    g.emit({ type: 'turn', turn: 'w', aiThinking: false });
  });
  await page.click('.piece[data-square="b7"] .token', { force: true });
  await page.click('.square[data-square="b8"]', { force: true });
  await page.waitForSelector('.promotion-option');
  check('promotion dialog offers 4 pieces', (await page.locator('.promotion-option').count()) === 4);
  await page.screenshot({ path: `${OUT}/05-promotion.png` });
  await page.click('.promotion-option[data-piece="q"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const resultText = await page.locator('.modal .result h2').textContent();
  check('promotion to queen delivers mate → Victory screen', resultText === 'Victory', resultText);
  check('result shows reason + move count', /Checkmate/.test(await page.locator('.result-reason').textContent()) && /Total moves/.test(await page.locator('.result-moves').textContent()));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/06-result.png` });
  await page.click('[data-act="again"]');
  await page.waitForFunction(() => document.querySelectorAll('.piece').length === 32 && !document.querySelector('.modal'));
  check('Play Again restarts with 32 pieces', true);

  // Mobile layout.
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await mobile.addInitScript(() => localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({})));
  await mobile.goto(URL);
  await mobile.click('[data-act="play"]');
  await mobile.click('[data-act="start"]');
  await mobile.waitForSelector('.screen-game .piece');
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile: no horizontal overflow', overflow <= 0, `${overflow}px`);
  check('English UI text', (await mobile.locator('[data-act="restart"]').textContent()).trim() === 'Restart');
  await mobile.waitForTimeout(900);
  await mobile.screenshot({ path: `${OUT}/07-mobile.png`, fullPage: true });

  // Civilization art: every portrait, banner and scene comes from the real files.
  const art = await page.evaluate(async () => {
    const pieces = [...document.querySelectorAll('.piece img')];
    const loaded = (img) => img.complete && img.naturalWidth > 0;
    return {
      pieces: pieces.length,
      realPieces: pieces.filter((i) => /\/civilizations\/(turkish|japanese|egyptian|roman)\/(king|queen|bishop|knight|rook|pawn)\.(png|webp)$/.test(i.getAttribute('src')) && loaded(i)).length,
      plates: [...document.querySelectorAll('.nameplate .plate-flag')].filter((i) => i.tagName === 'IMG' && loaded(i)).length,
    };
  });
  check('all board pieces use the real civilization portraits', art.pieces === 32 && art.realPieces === 32, JSON.stringify(art));
  check('nameplates show both civilization banners', art.plates === 2, JSON.stringify(art));
  await page.goto(URL);
  await page.waitForSelector('.screen-menu');
  await page.waitForTimeout(800);
  const crest = await page.evaluate(() =>
    [...document.querySelectorAll('.crest-item')].map((f) => {
      const b = f.querySelector('.crest-banner');
      return { civ: f.dataset.civ, ok: b.tagName === 'IMG' && b.naturalWidth > 0, w: b.offsetWidth, h: b.offsetHeight, med: f.querySelector('.medallion img').getAttribute('src') };
    }),
  );
  const sameSize = crest.every((c) => c.w === crest[0].w && c.h === crest[0].h);
  check('menu shows 4 real banners at identical size', crest.length === 4 && crest.every((c) => c.ok && /king\.(png|webp)$/.test(c.med)) && sameSize, JSON.stringify(crest.map((c) => `${c.civ}:${c.w}x${c.h}`)));
  // Future civilizations: with 4 the gallery fits without arrows; simulate 8 and the
  // same layout must switch to a scrollable gallery with working arrows, equal banners.
  const fits = await page.evaluate(() => !document.querySelector('.civ-gallery').classList.contains('has-overflow'));
  check('menu gallery: 4 civilizations fit without scrolling', fits);
  await page.evaluate(() => {
    const track = document.querySelector('.gallery-track');
    [...track.querySelectorAll('.crest-item')].forEach((c) => track.append(c.cloneNode(true)));
  });
  await page.waitForTimeout(300);
  const gal = await page.evaluate(async () => {
    const g = document.querySelector('.civ-gallery');
    const vp = g.querySelector('.gallery-viewport');
    const sizes = [...g.querySelectorAll('.banner-hang')].map((b) => `${b.offsetWidth}x${b.offsetHeight}`);
    const before = vp.scrollLeft;
    g.querySelector('.gallery-nav.next').click();
    await new Promise((r) => setTimeout(r, 900));
    return { overflow: g.classList.contains('has-overflow'), items: sizes.length, same: new Set(sizes).size === 1, moved: vp.scrollLeft > before, dots: g.querySelectorAll('.gallery-dots i').length };
  });
  check('menu gallery: 8 civilizations scroll with arrows, banners stay identical', gal.overflow && gal.items === 8 && gal.same && gal.moved && gal.dots >= 2, JSON.stringify(gal));
  await page.goto(URL);
  await page.waitForSelector('.screen-menu');

  // All 16 player/opponent civilization combinations start a game with 32 real-portrait pieces.
  let combos = 0;
  for (const pc of ['turkish', 'japanese', 'egyptian', 'roman']) {
    for (const ac of ['turkish', 'japanese', 'egyptian', 'roman']) {
      await page.click('[data-act="play"]');
      await page.click(`.civ-card[data-group="playerCiv"][data-civ="${pc}"]`);
      await page.click(`.civ-card[data-group="aiCiv"][data-civ="${ac}"]`);
      await page.click('[data-act="start"]');
      await page.waitForSelector('.screen-game .piece');
      const n = await page.evaluate(([p, a]) => {
        const imgs = [...document.querySelectorAll('.piece img')].map((i) => i.getAttribute('src'));
        return imgs.filter((s) => s.includes(`/${p}/`) || s.includes(`/${a}/`)).length;
      }, [pc, ac]);
      if (n === 32) combos++;
      await page.evaluate(() => window.__chess.game.abandon());
      await page.click('[data-act="menu"]');
      const confirmBtn = page.locator('.modal [data-v="1"]');
      if (await confirmBtn.count()) await confirmBtn.click();
      await page.waitForSelector('.screen-menu');
    }
  }
  check('all 16 civilization combinations render correctly', combos === 16, `${combos}/16`);

  check('no uncaught page errors', errors.length === 0, errors.join(' | '));
} catch (err) {
  check('e2e run', false, String(err));
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
