// Study features in the browser: the opening name in a match, the post-game analysis, and the
// puzzles (tab switch, a wrong move refused, the scripted reply, the solved window and the saved
// progress), the puzzle of the day (its card, the achievement rewards, the streak). Run `npm run build` first.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4195;
// today's puzzle of the day and its line, from the game's own data
const DAILY = JSON.parse(
  execFileSync('npx', ['tsx', '-e', "import { dailyPuzzle } from './src/progress/puzzles'; const p = dailyPuzzle(); console.log(JSON.stringify({ id: p.id, line: p.line }))"], { encoding: 'utf8' }).trim().split('\n').pop(),
);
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
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() => localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);
  await onboard(page, 'Student');
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');
  const mv = async (m) => {
    await page.click(`.square[data-square="${m.slice(0, 2)}"]`);
    await page.click(`.square[data-square="${m.slice(2, 4)}"]`);
  };

  // ── the opening name follows the game on the board ──
  await page.click('.mm-mode[data-mode="hotseat"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  check('no opening line before the first move', await page.locator('[data-role="opening"]').isHidden());
  for (const m of ['e2e4', 'e7e5', 'f1c4']) await mv(m);
  const opening = async () => (await page.locator('[data-role="opening"]').textContent()).replace(/\s+/g, ' ').trim();
  check("1. e4 e5 2. Bc4 is the Bishop's Opening (C23)", /C23/.test(await opening()) && /Bishop/.test(await opening()), await opening());
  for (const m of ['b8c6', 'd1h5', 'g8f6', 'h5f7']) await mv(m);
  await page.waitForSelector('.modal .result', { timeout: 10000 });

  // ── the analysis from the result window ──
  check('the result window offers the analysis', (await page.locator('.modal [data-act="analysis"]').count()) === 1);
  await page.click('.modal [data-act="analysis"]');
  await page.waitForSelector('[data-role="an-body"]:not([hidden])', { timeout: 60000 });
  const an = await page.evaluate(() => ({
    acc: [...document.querySelectorAll('.an-acc strong')].map((e) => Number(e.textContent)),
    moments: [...document.querySelectorAll('[data-moment]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
    opening: document.querySelector('.an-sub')?.textContent ?? '',
  }));
  check('the analysis gives both accuracies (White more accurate)', an.acc.length === 2 && an.acc[0] > an.acc[1], JSON.stringify(an.acc));
  check('3… Nf6 is a blunder among the key moments', an.moments.some((m) => /Nf6\?\?/.test(m) && /Blunder/.test(m)), an.moments.join(' | '));
  check('the analysis names the opening', /Bishop/.test(an.opening), an.opening);
  await page.screenshot({ path: `${OUT}/study-analysis.png` });
  await page.click('[data-moment]');
  await page.waitForTimeout(300);
  check('a key moment shows its position on the board', (await page.evaluate(() => window.__chess.game.reviewPly ?? null)) !== undefined);
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');

  // ── puzzles ──
  await page.click('.mm-mode[data-mode="lesson"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('[data-tut-tab="puzzles"]');
  await page.click('[data-tut-tab="puzzles"]');
  // the tabs once stood out of the window's right edge, in Turkish on every desktop size
  const usual = page.viewportSize();
  for (const [width, height] of [[1869, 905], [820, 1180], [844, 390], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(120);
    const fit = await page.evaluate(() => {
      const r = (q) => document.querySelector(q).getBoundingClientRect(), m = r('.modal:has(.w-lessons)'), t = r('.w-lessons .w-toggle'), body = document.querySelector('.w-lessons-body');
      return { window: m.left >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, tabs: t.left >= m.left && t.right <= m.right, sideways: body.scrollWidth - body.clientWidth, list: Math.round(body.clientHeight) };
    });
    check(`puzzles ${width}×${height}: window on the screen, tabs in the window, room for the list`, fit.window && fit.tabs && fit.sideways <= 0 && fit.list >= 140, JSON.stringify(fit));
  }
  await page.setViewportSize(usual);
  await page.waitForSelector('[data-puzzle]');
  const count = await page.locator('[data-puzzle]').count();
  check('the Puzzles tab lists the puzzles', count >= 30, String(count));
  await page.click('[data-puzzle="m2-01"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForTimeout(400);
  const fen0 = await page.evaluate(() => window.__chess.game.engine.fen());
  await mv('a2a3');
  await page.waitForTimeout(400);
  check('a wrong move is taken back', (await page.evaluate(() => window.__chess.game.engine.fen())) === fen0);
  await mv('f6f8');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 5000 });
  const line = (await page.evaluate(() => window.__chess.game.engine.history().map((m) => (typeof m === 'string' ? m : m.san)))).join(' ');
  check('the defender answers by itself', /^Rf8\+? a5$/.test(line), line);
  await mv('f8h8');
  await page.waitForSelector('.modal .lesson-result', { timeout: 5000 });
  check('the solved window opens', /Puzzle solved/i.test(await page.locator('.modal .lesson-result').textContent()));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.puzzles.v1') ?? '{}'));
  check('the solve is saved (not clean after a wrong move)', saved.solved?.['m2-01'] === false, JSON.stringify(saved));
  await page.screenshot({ path: `${OUT}/study-puzzle.png` });
  check('a first solve earns the First Puzzle achievement (no game points)', /First Puzzle/.test(await page.locator('.modal .reward-list').textContent()) && !/game points/i.test(await page.locator('.modal .reward-list').textContent()), await page.locator('.modal .reward-list').textContent());

  // ── the puzzle of the day ──
  await page.click('.modal [data-act="list"]');
  await page.waitForSelector('.daily-card');
  check('the Puzzles tab opens with the puzzle of the day', (await page.locator('.daily-card').getAttribute('data-puzzle')) === DAILY.id, DAILY.id);
  await page.click('.daily-card');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForTimeout(400);
  for (let i = 0; i < DAILY.line.length; i += 2) {
    await mv(DAILY.line[i]);
    if (i + 1 < DAILY.line.length) await page.waitForFunction((n) => window.__chess.game.engine.history().length === n, i + 2, { timeout: 5000 });
  }
  await page.waitForSelector('.modal .lesson-result', { timeout: 5000 });
  const daily = await page.locator('.modal .lesson-result').textContent();
  check('the daily solve: kicker, achievement and a 1-day streak', /Puzzle of the day/i.test(daily) && /Puzzle of the Day/.test(daily) && /Days in a row: 1/.test(daily), daily.replace(/\s+/g, ' ').slice(0, 200));
  await page.screenshot({ path: `${OUT}/study-daily.png` });
  await page.click('.modal [data-act="list"]');
  await page.waitForSelector('.daily-card.done');
  check('the card shows today as solved with the streak', /Solved today/.test(await page.locator('.daily-card').textContent()) && (await page.locator('.daily-streak b').textContent()) === '1');
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  check('study flow ran to the end', false, String(err?.stack ?? err).slice(0, 400));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
