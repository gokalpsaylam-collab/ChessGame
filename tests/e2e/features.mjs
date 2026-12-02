// Browser test for match features: take back, hint, drag & drop, keyboard play,
// PGN export, AI names, rematch with swapped sides, piece busts instead of portraits.
// Run `npm run build` first. Screenshots go to test-results/features-*.png.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4187;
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
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);
  await page.waitForSelector('.setup-flow');
  await page.click('[data-civ-pick="turkish"]');
  await page.click('[data-act="next"]');
  await page.fill('#profile-username', 'Tester');
  await page.click('[data-act="create"]');
  await page.click('[data-act="play"]');
  await page.waitForSelector('.screen-setup');
  const busts = await page.evaluate(() => [...document.querySelectorAll('.screen-setup .portrait img')].map((i) => i.getAttribute('src')));
  check('match setup medallions show busts of the new pieces (no old portraits)', busts.length === 8 && busts.every((s) => /\/pieces\/\w+\/(white|black)\/bust\/king\.webp$/.test(s)), busts.slice(0, 2).join(' '));
  await page.click('.civ-card[data-group="aiCiv"][data-civ="roman"]');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const strip = await page.evaluate(() => ({ name: document.querySelector('.strip-ai .strip-name').textContent, img: document.querySelector('.strip-ai img').getAttribute('src') }));
  check('AI opponent has a civilization name and a bust from its set', strip.name === 'Marcus the Recruit' && /roman\/black\/bust\/king\.webp$/.test(strip.img), JSON.stringify(strip));
  check('take back disabled before the first move', await page.locator('[data-act="takeback"]').isDisabled());
  const settle = () => page.waitForFunction(() => !window.__chess.game.isAiThinking && window.__chess.game.engine.turn() === 'w', null, { timeout: 30000 });

  // drag & drop e2 → e4
  const box = async (sq) => (await page.locator(`.square[data-square="${sq}"]`).boundingBox());
  const a = await box('e2'), b = await box('e4');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 20, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  const ghost = await page.locator('.drag-ghost').count();
  await page.mouse.up();
  const first = await page.evaluate(() => window.__chess.game.engine.history()[0]?.san);
  check('drag & drop plays e2–e4 (with a drag ghost)', first === 'e4' && ghost === 1, `${first} ghost=${ghost}`);
  await settle();
  await page.waitForTimeout(300);

  // keyboard: g1 → f3
  await page.focus('.board');
  await page.keyboard.press('ArrowUp'); // the first arrow shows the cursor (on e2) without moving it
  const goTo = async (from, to) => {
    // cursor starts at e2; move it with arrows to the target square
    const pos = await page.evaluate(() => document.querySelector('.square.kbd-cursor')?.dataset.square);
    const f = (s) => 'abcdefgh'.indexOf(s[0]), r = (s) => Number(s[1]);
    let cur = pos;
    for (let i = 0; i < Math.abs(f(from) - f(cur)); i++) await page.keyboard.press(f(from) > f(cur) ? 'ArrowRight' : 'ArrowLeft');
    for (let i = 0; i < Math.abs(r(from) - r(cur)); i++) await page.keyboard.press(r(from) > r(cur) ? 'ArrowUp' : 'ArrowDown');
    await page.keyboard.press('Enter');
    cur = from;
    for (let i = 0; i < Math.abs(f(to) - f(cur)); i++) await page.keyboard.press(f(to) > f(cur) ? 'ArrowRight' : 'ArrowLeft');
    for (let i = 0; i < Math.abs(r(to) - r(cur)); i++) await page.keyboard.press(r(to) > r(cur) ? 'ArrowUp' : 'ArrowDown');
    await page.keyboard.press('Enter');
  };
  await goTo('g1', 'f3');
  const second = await page.evaluate(() => window.__chess.game.engine.history()[2]?.san);
  const live = await page.evaluate(() => document.querySelector('.board-frame .sr-only').textContent);
  check('keyboard: arrows + Enter play g1–f3, square announced', second === 'Nf3' && /f3/.test(live), `${second} "${live}"`);
  await settle();
  await page.waitForTimeout(300);

  // take back: removes the player's move and the AI reply
  const before = await page.evaluate(() => ({ n: window.__chess.game.engine.history().length, fen: window.__chess.game.engine.fen() }));
  await page.click('[data-act="takeback"]');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const g = window.__chess.game;
    const pieces = [...document.querySelectorAll('.board .piece:not(.captured)')];
    const eng = g.engine.pieces();
    return { n: g.engine.history().length, turn: g.engine.turn(), dom: pieces.length, eng: eng.size, f3: !!document.querySelector('.piece[data-square="f3"]'), g1: !!document.querySelector('.piece[data-square="g1"]'), moves: document.querySelectorAll('.move-list li').length };
  });
  check('take back returns to the position before Nf3 (board, history and turn)', before.n === 4 && after.n === 2 && after.turn === 'w' && !after.f3 && after.g1 && after.dom === after.eng, JSON.stringify(after));

  // hint
  await page.click('[data-act="hint"]');
  await page.waitForSelector('.square.hint-from', { timeout: 15000, state: 'attached' });
  const hint = await page.evaluate(() => ({ from: document.querySelector('.square.hint-from').dataset.square, to: document.querySelector('.square.hint-to').dataset.square }));
  const legal = await page.evaluate(({ from, to }) => window.__chess.game.engine.legalMovesFrom(from).some((m) => m.to === to), hint);
  check('hint marks a legal move for the player', legal, JSON.stringify(hint));
  await page.screenshot({ path: `${OUT}/features-01-hint.png` });

  // PGN
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="pgn"]');
  await page.waitForTimeout(300);
  const pgn = await page.evaluate(() => navigator.clipboard.readText());
  check('Copy PGN puts the game with headers on the clipboard', /\[White "Tester"\]/.test(pgn) && /\[Black "Marcus the Recruit"\]/.test(pgn) && /1\. e4/.test(pgn), pgn.split('\n').slice(-1)[0]);

  // result + rematch with swapped sides
  await page.evaluate(() => { const g = window.__chess.game; g.engine.reset('6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1'); g.emit({ type: 'reset' }); g.emit({ type: 'turn', turn: 'w', aiThinking: false }); });
  await page.click('.square[data-square="e1"]');
  await page.click('.square[data-square="e8"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const fig = await page.evaluate(() => ({ img: document.querySelector('.result-figure img')?.getAttribute('src'), badge: document.querySelectorAll('.modal .badge').length }));
  check('result shows the winning king figure (no portrait badge)', /turkish\/white\/king\.webp$/.test(fig.img) && fig.badge === 0, JSON.stringify(fig));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/features-02-result.png` });
  await page.click('[data-act="swap"]');
  await page.waitForFunction(() => document.querySelectorAll('.board .piece').length === 32 && !document.querySelector('.modal'));
  const swapped = await page.evaluate(() => window.__chess.game.config.playerColor);
  check('rematch with swapped sides starts a new game as Black', swapped === 'b');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 1, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/features-03-as-black.png` });

  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
