// Training mode in the browser: mode choice on the main menu, start position from FEN / PGN
// (with clear errors), Stockfish loading in its worker while the page stays responsive,
// hint and undo, the engine licence and source notice. Run `npm run build` first.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4192;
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
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 860 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  const workers = [];
  page.on('worker', (w) => workers.push(w.url()));
  await page.goto(URL);
  await page.waitForSelector('.setup-flow');
  await page.click('[data-civ-pick="egyptian"]');
  await page.click('[data-act="next"]');
  await page.fill('#profile-username', 'Trainee');
  await page.click('[data-act="create"]');
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');
  const modes = await page.locator('.mm-mode b').allTextContents();
  check('main menu offers the four modes', modes.join('|') === 'Online Games|Play a Friend|Training Game|Local Match', modes.join('|'));
  check('Stockfish is not loaded on the main menu', !workers.some((u) => /stockfish/.test(u)), workers.join(' '));
  await page.click('.mm-mode[data-mode="training"]');
  check('the chosen mode is marked', (await page.locator('.mm-mode[data-mode="training"]').getAttribute('aria-checked')) === 'true');

  // UI responsiveness while the engine loads: measure the longest frame gap from the click on
  await page.evaluate(() => {
    window.__gaps = [];
    let last = performance.now();
    const loop = (t) => {
      window.__gaps.push(t - last);
      last = t;
      if (window.__gaps.length < 90) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.training-screen .training-pos');
  check('training opens the setup with a start-position field', (await page.locator('.training-screen .w-title').textContent()).trim() === 'Training Game');
  await page.waitForFunction(() => /ready|built-in/.test(document.querySelector('[data-role="engine-state"]')?.textContent ?? ''), null, { timeout: 20000 });
  check('Stockfish loads in a Web Worker when training opens', workers.some((u) => /stockfish/.test(u)), workers.join(' '));
  const maxGap = await page.evaluate(() => Math.max(...window.__gaps.slice(1)));
  check('the page keeps rendering while the engine loads (longest frame < 200 ms)', maxGap < 200, `${maxGap.toFixed(0)} ms`);

  // licence + source notice
  const lic = await page.request.get(new globalThis.URL('engine/COPYING.txt', URL).href);
  const src = await page.request.get(new globalThis.URL('engine/SOURCE.txt', URL).href);
  check('Stockfish licence (GPL-3.0) and the corresponding-source notice are served', lic.ok() && /GNU GENERAL PUBLIC LICENSE/.test(await lic.text()) && src.ok() && /github\.com\/nmrugg\/stockfish\.js/.test(await src.text()));
  check('licence and source links on the training setup', (await page.locator('.tr-license a[href$="engine/COPYING.txt"]').count()) === 1 && (await page.locator('.tr-license a[href$="engine/SOURCE.txt"]').count()) === 1);

  // bad input → clear error, nothing starts
  await page.fill('[data-role="position"]', 'not a position');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.tr-err:not(:empty)');
  check('unreadable input shows an error and stays on the setup', /could not be read|not a legal/.test(await page.locator('.tr-err').textContent()) && (await page.locator('.screen-game').count()) === 0);

  // a FEN: white to move, mate in one available (Qh7#? no: Qg7#)
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.fill('[data-role="position"]', '7k/8/5KQ1/8/8/8/8/8 w - - 0 1');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForTimeout(400);
  check('the game starts from the FEN', (await page.locator('.board .piece').count()) === 3);
  await page.click('[data-act="hint"]');
  await page.waitForFunction(() => /Suggested move/.test(document.querySelector('[data-role="status-sub"]')?.textContent ?? ''), null, { timeout: 20000 });
  check('hint answers from the engine', true, await page.locator('[data-role="status-sub"]').textContent());
  await page.click('.square[data-square="g6"]');
  await page.click('.square[data-square="g7"]');
  await page.waitForSelector('.modal .result', { timeout: 10000 });
  check('mate from the loaded position ends the game', /Victory/.test(await page.locator('.modal .result').textContent()));
  await page.click('.modal [data-act="menu"]');

  // a PGN: the moves appear in the history; undo takes back the last own move
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('[data-role="position"]');
  await page.fill('[data-role="position"]', '1. e4 e5 2. Nf3 Nc6 *');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForFunction(() => [...document.querySelectorAll('.move-list .mv')].filter((m) => m.textContent.trim()).length === 4, null, { timeout: 10000 });
  check('the PGN moves fill the history', (await page.locator('.move-list').textContent()).includes('Nc6'));
  await page.click('.square[data-square="f1"]');
  await page.click('.square[data-square="c4"]');
  await page.waitForFunction(() => !window.__chess.game.isAiThinking && window.__chess.game.engine.history().length === 6, null, { timeout: 30000 });
  await page.click('[data-act="takeback"]');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 4, null, { timeout: 5000 });
  check('undo takes back the move and the reply', true);
  await page.screenshot({ path: `${OUT}/training-game.png` });
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('training flow ran to the end', false, String(err?.stack ?? err).slice(0, 400));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
