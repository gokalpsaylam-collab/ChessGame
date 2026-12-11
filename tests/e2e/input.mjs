// Browser test for board input: drag and two-click moves after a refused drop, and a second drag after the first.
// Regression: a drop on an unreachable square left the piece selected (the next two-click move failed), and
// the text selection left by a drag started a native drag on the next one (pointercancel, the move was lost).
// Run `npm run build` first.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4191;
const URL = `http://localhost:${PORT}/`;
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
  // these tests leave games half-played on purpose; the unfinished-game offer is covered by smoke.mjs
  await page.addInitScript(() => localStorage.removeItem('chess-civilizations.savedGame.v1'));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL);
  await onboard(page, 'Input');
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');

  const hist = () => page.evaluate(() => window.__chess.game.engine.history().map((m) => m.san));
  const selected = () => page.evaluate(() => [...document.querySelectorAll('.square.selected')].map((e) => e.dataset.square));
  const box = (sq) => page.locator(`.square[data-square="${sq}"]`).boundingBox();
  const drag = async (a, b) => {
    const A = await box(a), B = await box(b);
    await page.mouse.move(A.x + A.width / 2, A.y + A.height / 2);
    await page.mouse.down();
    await page.mouse.move(A.x + A.width / 2, A.y + A.height / 2 - 15, { steps: 3 });
    await page.mouse.move(B.x + B.width / 2, B.y + B.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const clk = (sq) => page.click(`.square[data-square="${sq}"]`);
  const training = async (fen) => {
    await page.goto(URL);
    await page.waitForSelector('.screen-menu .mm-modes');
    await page.click('.mm-mode[data-mode="training"]');
    await page.click('.mm-band [data-act="play"]');
    await page.waitForSelector('.training-screen .training-pos');
    await page.click('[data-seg="color"][data-value="w"]');
    await page.fill('[data-role="position"]', fen);
    await page.click('[data-act="start"]');
    await page.waitForSelector('.screen-game .piece');
    await page.waitForTimeout(300);
  };

  await training('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
  await drag('e1', 'h1');
  check('a drop on an unreachable square plays nothing and leaves nothing selected', (await hist()).length === 0 && (await selected()).length === 0, JSON.stringify(await selected()));
  await drag('e1', 'g1');
  check('a second drag of the same piece plays (O-O)', (await hist()).join(' ') === 'O-O', (await hist()).join(' '));

  await training('4k3/8/8/8/8/8/PPPP4/4K3 w - - 0 1');
  await drag('d2', 'd5');
  check('a refused drop leaves the board unchanged', (await hist()).length === 0);
  await clk('d2');
  await clk('d4');
  check('two clicks after a refused drop play the move', (await hist()).join(' ') === 'd4', (await hist()).join(' '));

  await training('4k3/8/8/8/8/8/PPPP4/4K3 w - - 0 1');
  await drag('a2', 'a4');
  check('drag records exactly one move', (await hist()).join(' ') === 'a4', (await hist()).join(' '));
  await page.waitForFunction(() => window.__chess.game.engine.turn() === 'w' && !window.__chess.game.isAiThinking, null, { timeout: 30000 });
  await clk('b2');
  await clk('b4');
  check('two clicks record exactly one move', (await hist()).filter((s) => s === 'b4').length === 1 && (await hist()).length === 3, (await hist()).join(' '));
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
