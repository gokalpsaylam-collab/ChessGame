// Browser test for match review, redo, hint reasons, refused-move reasons and the language setting.
// Run `npm run build` first.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { onboard } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4192;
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
  await onboard(page, 'Review');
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


  const fen = () => page.evaluate(() => window.__chess.game.engine.fen());
  const caption = () => page.evaluate(() => { const c = document.querySelector('[data-role="caption"]'); return c && !c.hidden ? c.textContent.trim() : ''; });
  const shown = () => page.evaluate(() => {
    // which squares hold a piece, read from where each piece is drawn
    const out = {};
    for (const p of document.querySelectorAll('.board .piece')) {
      const r = p.getBoundingClientRect();
      const el = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).find((e) => e.classList?.contains('square'));
      if (el) out[el.dataset.square] = true;
    }
    return out;
  });
  const waitPlayer = () => page.waitForFunction(() => window.__chess.game.isPlayerTurn() && !window.__chess.game.isAiThinking, null, { timeout: 30000 });

  // ── hint with a reason ──
  await training('rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2');
  await page.evaluate(() => { window.__chess.game.ai.hint = async () => 'e4e5'; });
  const before = await fen();
  await page.click('[data-act="hint"]');
  await page.waitForFunction(() => !document.querySelector('[data-role="caption"]').hidden);
  check('hint shows the move and its reason', /e4.e5/.test(await caption()) && (await caption()).includes('The pawn advances to e5 and attacks the knight on f6.'), await caption());
  check('asking for a hint does not move the game', (await fen()) === before);
  await page.evaluate(() => { window.__chess.game.ai.hint = async () => 'b1c3'; });
  await page.click('[data-act="hint"]');
  await page.waitForFunction(() => /b1.c3/.test(document.querySelector('[data-role="caption"]').textContent));
  check('a quiet move is shown without a reason', /^b1.c3$/.test(await caption()), await caption());
  await drag('d2', 'd4');
  check('the hint text clears when the position changes', (await caption()) === '', await caption());

  // ── refused move with a reason ──
  await training('4k3/8/8/q7/8/8/3B4/4K3 w - - 0 1');
  const pinned = await fen();
  await drag('d2', 'e3');
  check('a pinned piece: the refusal says why', (await caption()) === 'If you move this bishop, your king is left exposed.', await caption());
  check('the refused move leaves the board unchanged', (await fen()) === pinned && (await hist()).length === 0);
  await clk('d2');
  await clk('c3');
  check('a legal move plays after the refusal', (await hist()).join(' ') === 'Bc3', (await hist()).join(' '));

  await training('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  await drag('e1', 'g1');
  check('castling through pieces: the refusal says why', (await caption()).includes('there are pieces between your king and the rook'), await caption());

  // ── review and redo ──
  await drag('e2', 'e4');
  await waitPlayer();
  await drag('d2', 'd4');
  await waitPlayer();
  const live = await fen();
  const moves = await hist();
  await page.click('button.mv[data-ply="1"]');
  await page.waitForTimeout(150);
  let sq = await shown();
  check('clicking a move shows the position after it', sq.e4 && sq.d2 && !sq.d4, JSON.stringify(Object.keys(sq).filter((k) => /[de][24]/.test(k))));
  check('review shows the review tools and hides undo', await page.isVisible('[data-role="review-live"]') && !(await page.isVisible('[data-role="takeback"]')));
  await clk('d2');
  await clk('d4');
  check('moves are blocked while reviewing; the record is unchanged', (await fen()) === live && (await hist()).join() === moves.join());
  await page.click('[data-role="review-next"]');
  await page.waitForTimeout(150);
  check('Next steps one move forward', (await page.textContent(".screen-game")).includes(`After 1... ${moves[1]}`), moves[1]);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  sq = await shown();
  check('Escape returns to the match position', sq.d4 && sq.e4 && (await page.isVisible('[data-role="takeback"]')));
  await page.click('[data-role="takeback"]');
  check('undo takes back the move pair', (await hist()).length === 2);
  check('redo is enabled after undo', await page.isEnabled('[data-role="redo"]'));
  await page.click('[data-role="redo"]');
  await page.waitForTimeout(200);
  check('redo restores the same moves without a new search', (await fen()) === live && (await hist()).join() === moves.join(), (await hist()).join(' '));
  check('redo is disabled again at the end of the line', !(await page.isEnabled('[data-role="redo"]')));

  // ── language ──
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');
  check('English by default', (await page.evaluate(() => document.documentElement.lang)) === 'en');
  await page.click('.mm-settings');
  await page.click('[data-lang="tr"]');
  await page.waitForSelector('[data-lang="tr"][aria-checked="true"]');
  check('choosing Türkçe switches the settings screen at once', (await page.textContent('.settings-screen')).includes('Dil') && (await page.evaluate(() => document.documentElement.lang)) === 'tr');
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-modes');
  check('the choice is kept after a reload', (await page.evaluate(() => document.documentElement.lang)) === 'tr' && (await page.textContent('.screen-menu')).includes('Oyna'));
  await training('4k3/8/8/q7/8/8/3B4/4K3 w - - 0 1');
  await drag('d2', 'e3');
  check('refusal reasons follow the language', (await caption()) === 'Bu fili oynatırsan şahın açıkta kalır.', await caption());
  const untranslated = await page.evaluate(() => {
    const en = /\b(Undo|Redo|Hint|Flip board|Opponent thinking|To move|No moves yet)\b/;
    return [...document.querySelectorAll('.screen-game *')].filter((e) => !e.children.length && en.test(e.textContent)).map((e) => e.textContent.trim());
  });
  check('match screen tools are in Turkish', untranslated.length === 0, untranslated.join(' | '));
  await page.click('[data-act="settings"]');
  await page.click('[data-lang="en"]');
  await page.waitForSelector('[data-lang="en"][aria-checked="true"]');
  check('switching back to English works', (await page.evaluate(() => document.documentElement.lang)) === 'en');
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
