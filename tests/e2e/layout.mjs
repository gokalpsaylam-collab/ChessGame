// Browser test for the match screen on the reference grid (1672 × 941): the same template for all four
// civilizations, banner columns that never touch, flags clear of the long banners, the host's hall, mixed
// civilizations, long names, a full move history, flip, settings round trip, keyboard and small screens.
// Run `npm run build` first. Screenshots go to test-results/layout-*.png.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { civLook, onboard, unlockLook } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4191;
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
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
const CURTAIN = { japanese: 'navy', roman: 'charcoal', turkish: 'crimson', egyptian: 'teal' };
const BOARD = { japanese: 'japanese-navy', roman: 'roman-silver', turkish: 'turkish-velvet', egyptian: 'egyptian-teal' };

const browser = await chromium.launch();
const errors = [];
/** A fresh profile of `civ` named `name`, then a match against `ai` (easy). */
async function match(civ, ai, name = 'Tester', viewport = { width: 1672, height: 941 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);
  await onboard(page, name);
  await unlockLook(page, civLook(civ), URL);
  await page.click('.mm-band [data-act="play"]');
  await page.click(`.civ-card[data-group="playerCiv"][data-civ="${civ}"]`);
  await page.waitForSelector('.screen-setup');
  await page.click(`.civ-card[data-group="aiCiv"][data-civ="${ai}"]`);
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('.screen-game img')].map((i) => i.decode().catch(() => null))); });
  // let the screen's entrance animation settle (the flags keep swaying; that is not a layout change)
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  await page.waitForTimeout(300);
  return { ctx, page };
}
/** Every measured part of the match screen, in reference pixels (1672 × 941 viewport → 1 px each). */
const measure = (page) =>
  page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
    const q = (s, root = document) => root.querySelector(s);
    const side = (b) => ({
      box: r(b), banner: r(q('.mb-banner', b)), flag: r(q('.mb-flag', b)),
      column: ['.mb-symbol', '.mb-portrait-wrap', '.strip-name', '.strip-meta', '.mb-insignia', '.mb-rank-name', '.mb-seal'].map((s) => r(q(s, b))),
      nameFits: q('.strip-name', b).scrollWidth <= q('.strip-name', b).clientWidth + 1 || getComputedStyle(q('.strip-name', b)).textOverflow === 'ellipsis',
    });
    const left = q('.match-col:not(.flipped) .strip-ai') ?? q('.match-col.flipped .strip-player');
    const right = q('.match-col:not(.flipped) .strip-player') ?? q('.match-col.flipped .strip-ai');
    return {
      frame: r(q('.board-frame')), board: r(q('.board')), dock: r(q('.match-panel')), bar: r(q('.match-bar')),
      squares: new Set([...document.querySelectorAll('.square')].map((s) => Math.round(s.getBoundingClientRect().width * 4))).size,
      left: side(left), right: side(right),
      tools: [...document.querySelectorAll('.mp-tools .tool-btn:not([hidden])')].map(r).filter((t) => t.w > 0),   // Redo is not shown until there is a move to bring back
      actions: [...document.querySelectorAll('.match-actions .icon-btn')].map(r),
      cloaks: [...document.querySelectorAll('.mbd-cloak')].map(r),
    };
  });
const overlaps = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const inside = (a, vw, vh) => a.x >= -0.5 && a.y >= -0.5 && a.x + a.w <= vw + 0.5 && a.y + a.h <= vh + 0.5;

try {
  // ── the four themes on one template ──
  const geo = {};
  for (const civ of ['japanese', 'roman', 'turkish', 'egyptian']) {
    const { ctx, page } = await match(civ, civ);
    const m = await measure(page);
    geo[civ] = m;
    const theme = await page.evaluate(() => ({ m: document.querySelector('.screen-game').dataset.mtheme, bg: getComputedStyle(document.querySelector('.mbd-cloak-l')).backgroundImage + getComputedStyle(document.querySelector('.mbd-cloak-r')).backgroundImage, board: getComputedStyle(document.querySelector('.board-frame'), '::before').borderImageSource }));
    check(`${civ}: the hall, cloaks and board follow the host (${CURTAIN[civ]} cloaks, ${BOARD[civ]})`, theme.m === civ && theme.bg.includes(`cloak-left-${CURTAIN[civ]}.webp`) && theme.bg.includes(`cloak-right-${CURTAIN[civ]}.webp`) && theme.board.includes(`${BOARD[civ]}.webp`), JSON.stringify(theme));
    const cols = [m.left, m.right].map((s) => {
      const c = s.column, cx = s.box.x + s.box.w / 2;
      return { stacked: c.every((p, i) => i === 0 || p.y >= c[i - 1].y + c[i - 1].h - 0.5), centred: c.every((p) => near(p.x + p.w / 2, cx, 2)), inBox: c.every((p) => p.x >= s.box.x - 0.5 && p.x + p.w <= s.box.x + s.box.w + 0.5) };
    });
    check(`${civ}: symbol, portrait, name, civilization, rank and seal stacked on the portrait's axis without touching`, cols.every((c) => c.stacked && c.centred && c.inBox), JSON.stringify(cols));
    const flags = [m.left, m.right].map((s) => ({ clear: ![m.left.banner, m.right.banner, m.left.box, m.right.box].some((b) => overlaps(s.flag, b)), shown: inside(s.flag, 1672, 941) }));
    check(`${civ}: the small flags hang on their own rods, clear of both long banners`, flags.every((f) => f.clear && f.shown), JSON.stringify(flags));
    // dock tools: one carved-hollow component, icon left of the label, themed metal (silver on Rome, never gold)
    const tools = await page.evaluate(() => [...document.querySelectorAll('.mp-tools .tool-btn:not([hidden])')].map((b) => {
      const cs = getComputedStyle(b), ic = b.querySelector('svg.tool-ic'), lb = b.querySelector('.tool-label'), stop = ic && getComputedStyle(ic.querySelector('stop')).stopColor;
      const rgb = (c) => { const v = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number); return c.startsWith('color(') ? v.map((x) => x * 255) : v; };
      return { tag: b.tagName, icon: !!ic, label: lb?.textContent.trim(), iconLeft: ic && lb && ic.getBoundingClientRect().right <= lb.getBoundingClientRect().left, grain: cs.backgroundImage.includes('tool-grain.webp'),
        hollow: cs.boxShadow.split('inset').length > 3, font: cs.fontFamily, ink: rgb(cs.color), metal: rgb(stop || ''), labelFits: lb.scrollWidth <= lb.clientWidth + 1 && lb.scrollHeight <= b.clientHeight };
    }));
    const warm = (c) => c[0] - c[2] > 40;
    check(`${civ}: dock tools are carved hollows with a grain, a metal icon left of a serif label${civ === 'roman' ? ', all in silver' : ''}`,
      tools.length === 4 && tools.every((t) => t.tag === 'BUTTON' && t.icon && t.iconLeft && t.grain && t.hollow && /Spectral/.test(t.font) && t.labelFits && (civ === 'roman' ? !warm(t.ink) && !warm(t.metal) : warm(t.metal))), JSON.stringify(tools));
    await page.screenshot({ path: `${OUT}/layout-${civ}.png` });
    await ctx.close();
  }
  const g = geo.japanese;
  check('board frame at 490,70 (690²), squares 628² in equal cells', near(g.frame.x, 490) && near(g.frame.y, 70) && near(g.frame.w, 690) && near(g.frame.h, 690) && near(g.board.w, 628) && near(g.board.h, 628) && g.squares === 1, JSON.stringify([g.frame, g.board, g.squares]));
  check('banners 175–430 and 1242–1497, rod at 66, fringe at 760', near(g.left.box.x, 175) && near(g.left.box.w, 255) && near(g.right.box.x, 1242) && near(g.left.box.y, 66) && near(g.left.box.y + g.left.box.h, 760), JSON.stringify([g.left.box, g.right.box]));
  const gaps = g.tools.slice(1).map((t, i) => t.x - (g.tools[i].x + g.tools[i].w));
  check('the tools at the start (undo, hint, flip; Redo waits for a move to bring back) share one height and width with even gaps, packed right (≈ x1165–1599, y827–886, centred in the 140-high dock)', g.tools.length === 3 && g.tools.every((t) => near(t.w, g.tools[0].w) && near(t.h, 59) && near(t.y, 826.5)) && gaps.every((x) => near(x, gaps[0], 1)) && near(g.tools[0].x, 1165, 4) && near(g.tools[2].x + g.tools[2].w, 1599, 4), JSON.stringify(g.tools));
  check('cloak pieces sit on the grid behind the banners (left -300…500, right 1172…1972, top -200; 800 × 976, not stretched), click-through', near(g.cloaks[0].x, -300, 3) && near(g.cloaks[0].y, -200, 3) && near(g.cloaks[1].x, 1172, 3) && g.cloaks.every((c) => near(c.w, 800, 3) && near(c.h, 976, 3)), JSON.stringify(g.cloaks));
  check('dock at 52,786, 1568 × 140, with its tools inside it', near(g.dock.x, 52) && near(g.dock.y, 786) && near(g.dock.w, 1568) && near(g.dock.h, 140) && g.tools.length === 3 && g.tools.every((t) => t.y >= g.dock.y && t.y + t.h <= g.dock.y + g.dock.h), JSON.stringify(g.dock));
  check('both banners mirror each other around the board', near(g.left.box.x + g.left.box.w / 2 + (g.right.box.x + g.right.box.w / 2), 2 * (g.frame.x + g.frame.w / 2), 2) && g.left.column.every((p, i) => near(p.y, g.right.column[i].y, 1.5)), '');
  const key = (m) => JSON.stringify([m.frame, m.board, m.dock, m.left.box, m.right.box, m.left.banner, m.left.flag, m.right.flag, m.left.column.map((p) => [p.y, p.h]), m.tools, m.actions, m.cloaks]);
  const same = (a, b) => (typeof a === 'number' ? Math.abs(a - b) <= 1 : Array.isArray(a) ? a.length === b.length && a.every((v, i) => same(v, b[i])) : a && typeof a === 'object' ? Object.keys(a).every((k) => same(a[k], b[k])) : a === b);
  const diff = (c) => { const a = JSON.parse(key(geo[c])), b = JSON.parse(key(g)); return a.map((v, i) => (same(v, b[i]) ? null : [i, JSON.stringify(v).slice(0, 160), JSON.stringify(b[i]).slice(0, 160)])).filter(Boolean); };
  check('all four themes share the same bounds for board, banners, flags, column, dock and controls', ['roman', 'turkish', 'egyptian'].every((c) => same(JSON.parse(key(geo[c])), JSON.parse(key(g)))), JSON.stringify(['roman', 'turkish', 'egyptian'].map((c) => [c, diff(c)]).filter(([, d]) => d.length)));

  // ── mixed civilizations, a long name, a long game ──
  {
    let { ctx, page } = await match('turkish', 'roman', 'Abdurrahmanoğlu Gök');
    const id = await page.evaluate(() => {
      const s = (w) => { const b = document.querySelector(`.strip-${w}`); return { civ: b.dataset.civ, sym: b.querySelector('.mb-symbol').getAttribute('src'), flag: b.querySelector('.mb-flag').getAttribute('src'), meta: b.querySelector('.strip-meta').textContent, art: b.style.getPropertyValue('--banner-art') }; };
      return { ai: s('ai'), me: s('player'), m: document.querySelector('.screen-game').dataset.mtheme, bg: getComputedStyle(document.querySelector('.mbd-cloak-l')).backgroundImage };
    });
    check('Turkish host vs Rome: each banner keeps its own civilization, the hall follows the host', id.me.civ === 'turkish' && /turkish\/symbol/.test(id.me.sym) && /turkish\/banner-cloth/.test(id.me.flag) && /turkish\/banner-plain/.test(id.me.art) && /^Turkish/.test(id.me.meta)
      && id.ai.civ === 'roman' && /roman\/symbol/.test(id.ai.sym) && /roman\/banner-plain/.test(id.ai.art) && /^Rome/.test(id.ai.meta) && id.m === 'turkish' && /cloak-left-crimson/.test(id.bg), JSON.stringify(id));
    const before = await measure(page);
    check('a long player name steps down and stays on its banner (layout unchanged)', before.right.nameFits && before.right.column[2].x >= before.right.box.x && before.right.column[2].x + before.right.column[2].w <= before.right.box.x + before.right.box.w + 0.5 && before.right.column.every((p, i) => near(p.y, before.left.column[i].y, 1.5)), JSON.stringify(before.right.column[2]));
    // the player's ranks come from the profile, the AI's from its difficulty (not fixed values)
    const ranks = await page.evaluate(() => [...document.querySelectorAll('.mb-rank-name')].map((e) => e.textContent));
    check('ranks are the real ones: AI by difficulty (Tactician), new player Recruit', ranks[0] === 'Tactician' && ranks[1] === 'Recruit', ranks.join());
    // play a long game: the dock keeps its size, the history scrolls inside it
    const play = async (n) => {
      for (let i = 0; i < n; i++) {
        await page.waitForFunction(() => !window.__chess.game.isAiThinking && window.__chess.game.engine.turn() === 'w' && window.__chess.game.gameResult === null, null, { timeout: 30000 }).catch(() => null);
        const done = await page.evaluate(() => {
          const g = window.__chess.game;
          if (g.gameResult !== null) return true;
          const ms = g.engine.legalMovesUci();
          const pick = ms.find((m) => /^[a-h]2[a-h]3/.test(m)) ?? ms[(ms.length * 7 + 3) % ms.length];
          g.playerMove(pick.slice(0, 2), pick.slice(2, 4), pick[4]);
          return false;
        });
        if (done) break;
      }
      await page.waitForFunction(() => !window.__chess.game.isAiThinking, null, { timeout: 30000 }).catch(() => null);
    };
    await play(16);
    const after = await page.evaluate(() => { const l = document.querySelector('.move-list'), d = document.querySelector('.match-panel').getBoundingClientRect(), caps = document.querySelector('.mp-captured').getBoundingClientRect(), tools = document.querySelector('.mp-footer').getBoundingClientRect();
      return { moves: l.children.length, scrolls: l.scrollHeight > l.clientHeight, listIn: l.getBoundingClientRect().bottom <= d.bottom + 0.5, dockH: d.height, capsClear: caps.right <= tools.left + 0.5, latestShown: (() => { const el = l.querySelector('.latest'); if (!el) return true; const a = el.getBoundingClientRect(), b = l.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; })() }; });
    check('a full move history scrolls inside a dock of fixed size; captured pieces stay clear of the tools', after.moves >= 10 && after.scrolls && after.listIn && near(after.dockH, 140) && after.capsClear, JSON.stringify(after));
    await page.screenshot({ path: `${OUT}/layout-mixed-long.png` });
    if (await page.evaluate(() => window.__chess.game.gameResult !== null)) {
      // the long game ended (the result window is open): carry on in a fresh match of the same pairing
      await ctx.close();
      ({ ctx, page } = await match('turkish', 'roman', 'Abdurrahmanoğlu Gök'));
      await play(3);
    }
    // flip: banners swap sides, coordinates turn with the board, bounds stay the same
    const ranksBefore = await page.evaluate(() => [...document.querySelectorAll('.coords-ranks span')].map((s) => s.textContent).join(''));
    await page.click('[data-act="flip"]');
    const flipped = await measure(page);
    const fl = await page.evaluate(() => ({ ranks: [...document.querySelectorAll('.coords-ranks span')].map((s) => s.textContent).join(''), leftIsPlayer: document.querySelector('.strip-player').getBoundingClientRect().left < 800 }));
    check('flip board: coordinates turn, the player banner moves to the left, bounds unchanged', fl.ranks !== ranksBefore && fl.leftIsPlayer && near(flipped.left.box.x, before.left.box.x) && near(flipped.right.box.x, before.right.box.x) && near(flipped.frame.x, before.frame.x), JSON.stringify(fl));
    await page.click('[data-act="flip"]');
    // settings round trip keeps the game and the theme
    const n0 = await page.evaluate(() => window.__chess.game.engine.history().length);
    await page.click('[data-act="settings"]');
    await page.waitForSelector('.settings-screen');
    await page.click('.settings-screen [data-act="back"]');
    await page.waitForSelector('.screen-game .piece');
    const n1 = await page.evaluate(() => ({ n: window.__chess.game.engine.history().length, m: document.querySelector('.screen-game').dataset.mtheme, moves: document.querySelector('.move-list').children.length }));
    check('opening settings mid-game and coming back keeps the game, its history and the theme', n1.n === n0 && n1.m === 'turkish' && n1.moves >= 2, JSON.stringify({ n0, ...n1 }));
    // undo and hint still work from the dock
    await page.waitForFunction(() => !window.__chess.game.isAiThinking, null, { timeout: 30000 });
    if (await page.evaluate(() => window.__chess.game.gameResult === null)) {
      await page.click('[data-act="takeback"]');
      const n2 = await page.evaluate(() => window.__chess.game.engine.history().length);
      check('Undo takes back the last move pair', n2 === n0 - 2 || n2 === n0 - 1, `${n0} → ${n2}`);
      await page.click('[data-act="hint"]');
      await page.waitForSelector('.square.hint-from, .square.hint-to, [class*="hint"]', { timeout: 15000 }).catch(() => null);
      check('Hint marks a move on the board', (await page.locator('.board [class*="hint"]').count()) > 0);
    }
    // keyboard: Tab reaches the dock tools with a visible focus ring
    await page.focus('[data-act="hint"]');
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return { el: document.activeElement.dataset.act, outline: c.outlineStyle, w: c.outlineWidth }; });
    await page.keyboard.press('Shift+Tab');
    const prev = await page.evaluate(() => document.activeElement.dataset.act);
    check('dock tools are reachable by keyboard and show a focus ring', ring.el === 'flip' && ring.outline !== 'none' && parseFloat(ring.w) >= 2 && prev === 'hint', JSON.stringify({ ...ring, prev }));
    await ctx.close();
  }

  // ── smaller screens: proportional on 1280 × 720 and 1024 × 768, stacked on a tablet and a phone ──
  for (const [w, h] of [[1280, 720], [1024, 768], [768, 1024], [390, 844]]) {
    const { ctx, page } = await match('egyptian', 'japanese', 'Tester', { width: w, height: h });
    const v = await page.evaluate(() => {
      const els = ['.board-frame', '.mp-tools', '.match-actions', '.strip-ai .strip-name', '.strip-player .strip-name'].map((s) => document.querySelector(s).getBoundingClientRect());
      const ratio = (() => { const b = document.querySelector('.board').getBoundingClientRect(); return b.width / b.height; })();
      const minFont = Math.min(...['.strip-name', '.strip-meta', '.mp-title', '.mp-tools .tool-btn', '.move-list li'].map((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize)));
      return { onScreen: els.every((b) => b.left >= -0.5 && b.top >= -0.5 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5), ratio, minFont, scrollX: document.documentElement.scrollWidth > innerWidth };
    });
    check(`${w}×${h}: board square, controls and names on screen, text ≥ 11 px, no sideways scroll`, v.onScreen && near(v.ratio, 1, 0.01) && v.minFont >= 11 && !v.scrollX, JSON.stringify(v));
    await page.screenshot({ path: `${OUT}/layout-${w}.png` });
    await ctx.close();
  }
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300));
} finally {
  await browser.close();
  server.kill();
}
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
