// Browser test for the civilization character pieces. Run `npm run build` first.
// Serves dist/ with `vite preview`, plays real positions in Chromium and checks that
// every piece on the board is the image of its civilization + colour + role, taken
// from the engine's position, through captures, castling, en passant and promotion.
// Screenshots go to test-results/pieces-*.png.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { civLook, onboard, PROFILE_KEY, unlockLook } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4183;
const URL = `http://localhost:${PORT}/`;
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });
const CIVS = ['turkish', 'japanese', 'roman', 'egyptian'];
const ROLES = ['king', 'queen', 'bishop', 'knight', 'rook', 'pawn'];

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

/** Compares every piece element with the engine position (square, civ, colour, role, loaded). */
const BOARD_MATCHES = () => {
  const g = window.__chess.game;
  const ROLE = { k: 'king', q: 'queen', b: 'bishop', n: 'knight', r: 'rook', p: 'pawn' };
  // The profile's selected piece set dresses both sides (white and black images of that set).
  const set = JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).look.pieces;
  const civFor = () => set;
  const eng = g.engine.pieces();
  const els = [...document.querySelectorAll('.board .piece:not(.captured)')];
  const problems = [];
  if (els.length !== eng.size) problems.push(`count dom=${els.length} engine=${eng.size}`);
  for (const el of els) {
    const p = eng.get(el.dataset.square);
    const img = el.querySelector('img');
    if (!p) { problems.push(`extra piece on ${el.dataset.square}`); continue; }
    const want = `/pieces/${civFor(p.color)}/${p.color === 'w' ? 'white' : 'black'}/${ROLE[p.type]}.webp`;
    if (!img.getAttribute('src').endsWith(want)) problems.push(`${el.dataset.square}: ${img.getAttribute('src')} ≠ ${want}`);
    if (!(img.complete && img.naturalWidth > 0)) problems.push(`${el.dataset.square}: not loaded`);
  }
  return problems;
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the menu asks the game server for its leaderboards; this test runs without one, so those calls may fail
  page.on('console', (m) => (m.type() === 'error' || /missing piece image/.test(m.text())) && !/\/api\//.test(m.location()?.url ?? '') && errors.push(m.text()));
  page.on('requestfailed', (r) => failedRequests.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && /pieces\//.test(r.url()) && failedRequests.push(`${r.status()} ${r.url()}`));
  await page.addInitScript(() => localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);

  // ── all 48 files exist, decode, and really are transparent around the character ──
  const files = await page.evaluate(async ({ CIVS, ROLES }) => {
    const out = [];
    for (const civ of CIVS) for (const side of ['white', 'black']) for (const role of ROLES) {
      const url = `./assets/pieces/${civ}/${side}/${role}.webp`;
      const img = new Image();
      img.src = url;
      try { await img.decode(); } catch { out.push({ url, ok: false }); continue; }
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const at = (px, py) => d[(py * c.width + px) * 4 + 3];
      const corners = [at(2, 2), at(c.width - 3, 2), at(2, c.height - 3), at(c.width - 3, c.height - 3)];
      let opaque = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 200) opaque++;
      out.push({ url, ok: true, w: c.width, h: c.height, corners: Math.max(...corners), cover: opaque / (c.width * c.height) });
    }
    return out;
  }, { CIVS, ROLES });
  const bad = files.filter((f) => !f.ok || f.corners > 0 || f.cover < 0.08 || f.cover > 0.7 || f.w !== f.h);
  check('48 piece images (4 civs × 2 colours × 6 roles) load, square canvas, transparent background', files.length === 48 && bad.length === 0, bad.map((f) => f.url).join(', '));

  // ── first launch: the default starter set (Ivory & Ebony); then a profile whose peak MMR opens the Roman pieces ──
  await onboard(page, 'Gökalp');
  await page.click('[data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const classic = await page.evaluate(() => ({ pieces: [...document.querySelectorAll('.board .piece.starter img')].filter((i) => i.getAttribute('src').includes('/pieces/ivory-ebony/')).length, imgs: [...document.querySelectorAll('.board .piece img')].filter((i) => /pieces\/(turkish|japanese|roman|egyptian)\//.test(i.getAttribute('src'))).length, board: document.querySelector('.screen-game')?.dataset.board ?? document.querySelector('[data-board]')?.dataset.board }));
  check('a new profile plays with Ivory & Ebony on the classic board', classic.pieces === 32 && classic.imgs === 0 && classic.board === 'classic', JSON.stringify(classic));
  await page.evaluate(() => window.__chess.game.abandon());
  await unlockLook(page, { pieces: 'roman' }, URL);
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('.civ-card[data-group="playerCiv"][data-civ="roman"]');
  await page.click('.civ-card[data-group="aiCiv"][data-civ="turkish"]');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForFunction(() => [...document.querySelectorAll('.board .piece img')].every((i) => i.complete && i.naturalWidth > 0));
  let p = await page.evaluate(BOARD_MATCHES);
  check('start: 32 pieces, each the image of its civ + colour + role on the engine square', p.length === 0 && (await page.locator('.board .piece').count()) === 32, p.join('; '));
  const srcs = await page.evaluate(() => [...new Set([...document.querySelectorAll('.board .piece img')].map((i) => i.getAttribute('src').replace(/.*pieces\//, '')))].sort());
  check('the selected Roman set: white below, black above', srcs.length === 12 && srcs.filter((s) => s.startsWith('roman/white/')).length === 6 && srcs.filter((s) => s.startsWith('roman/black/')).length === 6, srcs.join(' '));
  const tip = await page.evaluate(() => ({ b1: document.querySelector('.square[data-square="b1"]').title, g8: document.querySelector('.square[data-square="g8"]').getAttribute('aria-label'), e4: document.querySelector('.square[data-square="e4"]').getAttribute('aria-label') }));
  check('hover title and square label name role and character', tip.b1 === 'Knight · Roman Cavalry' && tip.g8 === 'g8, Black Knight · Roman Cavalry' && tip.e4 === 'e4', JSON.stringify(tip));
  const fit = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.board .piece')) {
      const sq = document.querySelector(`.square[data-square="${el.dataset.square}"]`).getBoundingClientRect();
      const im = el.querySelector('img');
      const r = im.getBoundingClientRect();
      // rendered art box of an object-fit: contain image
      const s = Math.min(r.width / im.naturalWidth, r.height / im.naturalHeight);
      const w = im.naturalWidth * s, h = im.naturalHeight * s;
      if (r.left + (r.width - w) / 2 < sq.left - 0.5 || r.left + (r.width + w) / 2 > sq.right + 0.5 || r.bottom - h < sq.top - 0.5 || r.bottom > sq.bottom + 0.5) out.push(el.dataset.square);
      if (getComputedStyle(im).objectFit !== 'contain') out.push(el.dataset.square + ':fit');
    }
    return out;
  });
  check('every character stays inside its own square (no stretching or cropping)', fit.length === 0, fit.join(','));
  const pe = await page.evaluate(() => getComputedStyle(document.querySelector('.board .piece')).pointerEvents);
  check('piece images never take the pointer (clicks land on the squares)', pe === 'none');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/pieces-01-rome-vs-turks.png` });

  // helpers for prepared positions
  const setPosition = (fen) =>
    page.evaluate((f) => {
      const g = window.__chess.game;
      g.engine.reset(f);
      g.emit({ type: 'reset' });
      g.emit({ type: 'turn', turn: 'w', aiThinking: false });
    }, fen);
  const play = async (from, to) => {
    await page.click(`.square[data-square="${from}"]`);
    await page.click(`.square[data-square="${to}"]`);
  };
  const settle = async () => {
    await page.waitForFunction(() => !window.__chess.game.isAiThinking && window.__chess.game.engine.turn() === 'w', null, { timeout: 30000 });
    await page.waitForTimeout(350);
  };
  const srcAt = (sq) => page.evaluate((s) => document.querySelector(`.board .piece[data-square="${s}"]:not(.captured) img`)?.getAttribute('src').replace(/.*pieces\//, '') ?? null, sq);

  // ── selection + legal targets stay visible over the art ──
  await play('e2', 'e2');
  await page.click('.square[data-square="g1"]');
  const marks = await page.evaluate(() => ({ sel: !!document.querySelector('.square.selected[data-square="g1"]'), targets: document.querySelectorAll('.square.target').length }));
  check('selection and legal-move markers work on character pieces', marks.sel && marks.targets === 2, JSON.stringify(marks));
  await page.screenshot({ path: `${OUT}/pieces-02-selection.png` });
  await page.click('.square[data-square="g1"]');

  // ── normal move + capture ──
  await setPosition('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
  await play('e4', 'd5');
  const afterCapture = { d5: await srcAt('d5'), e4: await srcAt('e4') };
  await settle();
  p = await page.evaluate(BOARD_MATCHES);
  check('capture: the taken black pawn is removed, the Roman pawn stands on d5', afterCapture.d5 === 'roman/white/pawn.webp' && afterCapture.e4 === null && p.length === 0, JSON.stringify(afterCapture) + ' ' + p.join('; '));
  const cap = await page.evaluate(() => [...document.querySelectorAll('[data-role="captured"] img')].map((i) => i.getAttribute('src').replace(/.*pieces\//, '')));
  check('captured panel shows the taken piece with its civilization image', cap.includes('roman/black/mini/pawn.webp'), cap.join(' '));

  // ── castling ──
  await setPosition('r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 0 1');
  await play('e1', 'g1');
  const castle = { g1: await srcAt('g1'), f1: await srcAt('f1'), e1: await srcAt('e1'), h1: await srcAt('h1') };
  await settle();
  p = await page.evaluate(BOARD_MATCHES);
  check('castling: king and rook images move together', castle.g1 === 'roman/white/king.webp' && castle.f1 === 'roman/white/rook.webp' && !castle.e1 && !castle.h1 && p.length === 0, JSON.stringify(castle) + ' ' + p.join('; '));
  await page.screenshot({ path: `${OUT}/pieces-03-castled.png` });

  // ── en passant ──
  await setPosition('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
  await play('e5', 'd6');
  const ep = { d6: await srcAt('d6'), d5: await srcAt('d5'), e5: await srcAt('e5') };
  await settle();
  p = await page.evaluate(BOARD_MATCHES);
  check('en passant: the passed pawn (d5) is removed, not the target square', ep.d6 === 'roman/white/pawn.webp' && ep.d5 === null && ep.e5 === null && p.length === 0, JSON.stringify(ep) + ' ' + p.join('; '));

  // ── promotion (choose a knight) ──
  await setPosition('7k/P7/8/8/8/8/6PP/7K w - - 0 1');
  await play('a7', 'a8');
  await page.waitForSelector('.promotion-option');
  const promo = await page.evaluate(() => [...document.querySelectorAll('.promotion-option')].map((b) => ({ p: b.dataset.piece, src: b.querySelector('img').getAttribute('src').replace(/.*pieces\//, ''), title: b.title })));
  check('promotion menu shows the Roman white queen, rook, bishop and knight', JSON.stringify(promo.map((x) => x.src)) === '["roman/white/queen.webp","roman/white/rook.webp","roman/white/bishop.webp","roman/white/knight.webp"]', JSON.stringify(promo));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/pieces-04-promotion.png` });
  await page.click('.promotion-option[data-piece="n"]');
  await page.waitForTimeout(100);
  const promoted = await srcAt('a8');
  await settle();
  p = await page.evaluate(BOARD_MATCHES);
  check('after promotion the pawn becomes the chosen Roman cavalry', promoted === 'roman/white/knight.webp' && p.length === 0, promoted + ' ' + p.join('; '));

  // ── flip board: characters keep standing upright ──
  await setPosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  await page.click('[data-act="flip"]');
  await page.waitForTimeout(300);
  const flip = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('.board .piece img')];
    const rotated = imgs.filter((i) => { const m = getComputedStyle(i).transform; return m !== 'none' && !/^matrix\(1, 0, 0, 1,/.test(m); }).length;
    const board = getComputedStyle(document.querySelector('.board')).transform;
    const a1 = document.querySelector('.square[data-square="a1"]').getBoundingClientRect().top < document.querySelector('.square[data-square="a8"]').getBoundingClientRect().top;
    return { rotated, board, a1 };
  });
  p = await page.evaluate(BOARD_MATCHES);
  check('flipped board: positions follow the engine, no character turned upside down', flip.a1 && flip.rotated === 0 && flip.board === 'none' && p.length === 0, JSON.stringify(flip));
  await page.screenshot({ path: `${OUT}/pieces-05-flipped.png` });
  await page.click('[data-act="flip"]');

  // ── every selectable set, as white and as black (selection persists through a reload) ──
  for (const set of ['japanese', 'egyptian', 'turkish', 'palace-seal', 'cut-stone', 'ivory-ebony']) {
    await page.evaluate(() => window.__chess.game.abandon());
    await page.evaluate(({ key, set }) => { const p = JSON.parse(localStorage.getItem(key)); p.look.pieces = set; if (!set.includes('-')) p.civ = set; if (set === 'palace-seal') p.progress.points.single = Math.max(p.progress.points.single, 500); /* Palace Seal: level 5 */ localStorage.setItem(key, JSON.stringify(p)); }, { key: PROFILE_KEY, set });
    await page.goto(URL);
    await page.waitForSelector('.screen-menu .mm-modes');
    await page.click('.mm-band [data-act="play"]');
    await page.click('[data-seg="color"][data-value="w"]');
    await page.click('[data-act="start"]');
    await page.waitForSelector('.screen-game .piece');
    await page.waitForFunction(() => [...document.querySelectorAll('.board .piece img')].every((i) => i.complete && i.naturalWidth > 0));
    p = await page.evaluate(BOARD_MATCHES);
    const sides = await page.evaluate(() => ({ w: [...new Set([...document.querySelectorAll('.piece[data-piece^="w"] img')].map((i) => i.getAttribute('src').split('/').slice(-3, -1).join('/')))], b: [...new Set([...document.querySelectorAll('.piece[data-piece^="b"] img')].map((i) => i.getAttribute('src').split('/').slice(-3, -1).join('/')))] }));
    check(`${set} set: white and black images of the set, sides distinct`, p.length === 0 && sides.w.length === 1 && sides.b.length === 1 && sides.w[0] === `${set}/white` && sides.b[0] === `${set}/black`, `${sides.w} | ${sides.b} ${p.join('; ')}`);
  }

  // ── narrow screen: pieces shrink with the squares ──
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const narrow = await page.evaluate(() => {
    const sq = document.querySelector('.square').getBoundingClientRect();
    const im = document.querySelector('.board .piece img').getBoundingClientRect();
    return { sq: Math.round(sq.width), img: Math.round(im.width), overflow: document.documentElement.scrollWidth - innerWidth };
  });
  check('390 px: pieces scale with the squares, no horizontal overflow', narrow.img <= narrow.sq + 1 && narrow.sq < 50 && narrow.overflow <= 0, JSON.stringify(narrow));
  await page.screenshot({ path: `${OUT}/pieces-07-mobile.png` });

  check('no image load failures or page errors', failedRequests.length === 0 && errors.length === 0, [...failedRequests, ...errors].join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
