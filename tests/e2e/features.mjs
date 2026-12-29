// Browser test for match features: take back, hint, drag & drop, keyboard play,
// PGN export, AI names, rematch with swapped sides, piece busts instead of portraits.
// Run `npm run build` first. Screenshots go to test-results/features-*.png.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { civLook, onboard, unlockLook } from './lib.mjs';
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
  await page.addInitScript(() => localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);
  await onboard(page, 'Tester');
  await unlockLook(page, civLook('turkish'), URL);
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  const busts = await page.evaluate(() => ({ list: [...document.querySelectorAll('.screen-setup .civ-portrait img')].map((i) => i.getAttribute('src')), kings: [...document.querySelectorAll('.faceoff img')].map((i) => i.getAttribute('src')) }));
  check('match setup: emblems in the lists, the two kings face off above (no old portraits)', busts.list.length === 8 && busts.list.every((s) => /civilizations\/\w+\/emblem\.webp$/.test(s)) && busts.kings.length === 2 && busts.kings.every((s) => /\/pieces\/\w+\/(white|black)\/king\.webp$/.test(s)), JSON.stringify(busts).slice(0, 160));
  await page.click('.civ-card[data-group="aiCiv"][data-civ="roman"]');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const strip = await page.evaluate(() => ({ name: document.querySelector('.strip-ai .strip-name').textContent, img: document.querySelector('.strip-ai .strip-avatar img').getAttribute('src') }));
  check('AI opponent has a civilization name and its civilization portrait', strip.name === 'Marcus the Legionary' && /civilizations\/roman\/portrait-man\.webp$/.test(strip.img), JSON.stringify(strip));
  check('take back disabled before the first move', await page.locator('[data-act="takeback"]').isDisabled());
  const settle = () => page.waitForFunction(() => !window.__chess.game.isAiThinking && window.__chess.game.engine.turn() === 'w', null, { timeout: 30000 });

  // quick phrases against the computer: it answers after a moment
  await page.click('[data-act="phrases"]');
  await page.click('.phrase-opt[data-phrase="thanks"]');
  const mineSaid = await page.locator('[data-role="bubble-player"]').textContent();
  await page.waitForSelector('[data-role="bubble-ai"]:not([hidden])', { timeout: 4000 });
  check('the computer answers a quick phrase', mineSaid === 'Thanks!' && /You're welcome!/.test(await page.locator('[data-role="bubble-ai"]').textContent()), mineSaid);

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
  check('Copy PGN puts the game with headers on the clipboard', /\[White "Tester"\]/.test(pgn) && /\[Black "Marcus the Legionary"\]/.test(pgn) && /1\. e4/.test(pgn), pgn.split('\n').slice(-1)[0]);

  // result + rematch with swapped sides
  await page.evaluate(() => { const g = window.__chess.game; g.engine.reset('6k1/5ppp/8/8/8/8/8/K3R3 w - - 0 1'); g.emit({ type: 'reset' }); g.emit({ type: 'turn', turn: 'w', aiThinking: false }); });
  await page.click('.square[data-square="e1"]');
  await page.click('.square[data-square="e8"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const fig = await page.evaluate(() => ({ img: document.querySelector('.result-seal img')?.getAttribute('src'), seals: document.querySelectorAll('.result-seal').length, badge: document.querySelectorAll('.modal .badge').length }));
  check('result shows one seal with the winning king (no portrait badge)', /turkish\/white\/king\.webp$/.test(fig.img) && fig.seals === 1 && fig.badge === 0, JSON.stringify(fig));
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/features-02-result.png` });
  // the window closes to look at the board, the game can be stepped through, and the window comes back
  const tools = () => page.evaluate(() => [...document.querySelectorAll('.mp-tools .tool-btn')].filter((b) => !b.hidden).map((b) => b.dataset.act + (b.disabled ? '-' : '')).join(' '));
  const windows = () => page.locator('.modal .result').count();
  const windowClosed = () => page.waitForSelector('.modal', { state: 'detached', timeout: 5000 }).then(() => true, () => false);
  await page.click('.modal [data-act="board"].plate');
  check('"See the board" closes the result window; the tools step through the game', (await windowClosed()) && (await tools()) === 'review-prev review-next- result flip', await tools());
  await page.click('[data-act="review-prev"]');
  const stepped = await page.evaluate(() => !!document.querySelector('.board .piece[data-square="e1"], .square[data-square="e1"] .piece') || document.querySelector('.screen-game')?.hasAttribute('data-review'));
  check('one step back shows the position before the mate', stepped && (await tools()) === 'review-prev- review-next result flip', await tools());
  await page.click('[data-act="review-next"]');
  await page.click('[data-act="result"]');
  const again = await windows();
  await page.click('.modal .result-close');
  const byCross = await windowClosed();
  await page.click('[data-act="result"]');
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  const byEsc = await windowClosed();
  await page.click('[data-act="result"]');
  await page.waitForTimeout(700);
  await page.mouse.click(5, 5);
  const beside = await windowClosed();
  check('the Result tool opens the window again; the cross, Escape and a tap beside it close it', again === 1 && byCross && byEsc && beside, JSON.stringify({ again, byCross, byEsc, beside }));
  await page.click('[data-act="result"]');
  await page.click('[data-act="swap"]');
  await page.waitForFunction(() => document.querySelectorAll('.board .piece').length === 32 && !document.querySelector('.modal'));
  const swapped = await page.evaluate(() => window.__chess.game.config.playerColor);
  check('rematch with swapped sides starts a new game as Black', swapped === 'b');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 1, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/features-03-as-black.png` });

  // ── sound packs: settings chooser, persistence, sounds per event ──
  await page.evaluate(() => window.__chess.game.abandon());
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
  const leave = page.locator('.modal [data-v="1"]');
  if (await leave.count()) await leave.click();
  await page.waitForSelector('.screen-menu');
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.pack-opt');
  const packs = await page.evaluate(() => [...document.querySelectorAll('.pack-opt[data-pack]')].map((b) => `${b.dataset.pack}:${b.getAttribute('aria-checked')}`));
  check('settings offer 3 sound packs (Classic Wood selected by default)', JSON.stringify(packs) === '["wood:true","marble:false","felt:false"]', packs.join(' '));
  await page.click('.pack-opt[data-pack="marble"]');
  await page.waitForTimeout(1500);
  const preview = await page.evaluate(() => window.__chess.audio.log.slice(-4).map((l) => `${l.name}/${l.pack}`));
  const ctxState = await page.evaluate(() => window.__chess.audio.ctx?.state ?? 'none');
  check('choosing a pack saves it and plays a preview with that pack', JSON.stringify(preview) === '["move/marble","moveOpponent/marble","capture/marble","check/marble"]' && (await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.settings.v1')).soundPack)) === 'marble', `${preview.join(' ')} ctx=${ctxState}`);
  await page.screenshot({ path: `${OUT}/features-04-sound-packs.png` });
  await page.reload();
  await page.waitForSelector('.screen-menu');
  await page.click('[data-act="settings"]');
  check('chosen pack persists after reload', (await page.locator('.pack-opt[data-pack].selected').getAttribute('data-pack')) === 'marble');
  // ── Android's Back key (the same handler the app registers): steps back, never drops out of a match ──
  await page.evaluate(() => window.__chess.back());
  await page.waitForSelector('.screen-menu');
  check('Back on Settings returns to the main menu', true);
  // ── a screen change is a straight cut: at its first moment nothing of the hall or of an empty page shows through ──
  const seeThrough = await page.evaluate(() => {
    const bad = [];
    const look = (what) => {
      const el = document.querySelector('.screen');
      const at = [el, ...el.querySelectorAll(':scope > .w-window, :scope > * > .w-window, .mm-scene, .match-backdrop')];
      for (const x of at) {
        const s = getComputedStyle(x);
        if (s.opacity !== '1' || s.filter !== 'none') bad.push(`${what}: ${x.className} opacity ${s.opacity} ${s.filter}`);
      }
      if (getComputedStyle(el).transform !== 'none') bad.push(`${what}: moved`);
      const hall = document.querySelector('.hall');
      if (getComputedStyle(hall.querySelector('.hall-cam')).visibility !== 'hidden') bad.push(`${what}: sharp hall`);
      if (getComputedStyle(hall.querySelector('.hall-soft')).opacity !== '1' || getComputedStyle(hall, '::after').opacity !== '1') bad.push(`${what}: hall not dimmed`);
    };
    for (const act of ['settings', 'profile', 'play']) {
      document.querySelector(`.screen-menu [data-act="${act}"]`).click();
      look(act);
      document.querySelector('.screen .w-home').click();
      look(`${act} → menu`);
    }
    return bad;
  });
  check('a screen change never shows the hall or an empty page through the new screen', seeThrough.length === 0, seeThrough.join(' | '));
  await page.evaluate(() => window.__chess.back());
  await page.waitForSelector('.modal .confirm, .modal [data-v="1"]');
  const askText = await page.locator('.modal').textContent();
  await page.evaluate(() => window.__chess.back());
  await page.waitForFunction(() => !document.querySelector('.modal-backdrop'));
  check('Back on the main menu asks before quitting, and Back again cancels', /Quit Chess Civilizations\?/.test(askText) && (await page.locator('.screen-menu').count()) === 1, askText.trim().slice(0, 60));
  await page.click('[data-act="play"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  await page.evaluate(() => window.__chess.back());
  const opened = await page.evaluate(() => !document.querySelector('.match-menu').hidden);
  await page.evaluate(() => window.__chess.back());
  const closed = await page.evaluate(() => document.querySelector('.match-menu').hidden);
  check('Back in a match opens the match menu (the game stays), and Back again closes it', opened && closed && (await page.locator('.screen-game').count()) === 1, `${opened}/${closed}`);
  await page.evaluate(() => window.__chess.game.abandon());
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
  if (await page.locator('.modal [data-v="1"]').count()) await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.screen-menu');
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.settings-screen .legal-links');

  // ── privacy policy and terms: linked from settings, served next to the game, in the player's language ──
  const legalLinks = await page.evaluate(() => [...document.querySelectorAll('.settings-screen .legal-link')].map((a) => ({ href: a.getAttribute('href'), target: a.target })));
  check('settings link the privacy policy, the support page, the terms and the refunds in a new tab', legalLinks.length === 4 && legalLinks.every((l) => l.target === '_blank') && /legal\/(privacy|gizlilik)\.html$/.test(legalLinks[0].href) && /legal\/(support|destek)\.html$/.test(legalLinks[1].href) && /legal\/(terms|kosullar)\.html$/.test(legalLinks[2].href) && /legal\/(refunds|fiyat-iade)\.html$/.test(legalLinks[3].href), JSON.stringify(legalLinks));
  for (const l of legalLinks) {
    const res = await page.request.get(URL + l.href.replace(/^\.\//, ''));
    const html = await res.text();
    const privacy = /privacy|gizlilik/.test(l.href), support = /support|destek/.test(l.href), refunds = /refunds|fiyat-iade/.test(l.href);
    check(`${l.href} is served (${privacy ? 'KVKK rights' : support ? 'contact address' : refunds ? 'price, 30 days' : 'fair play, MIT'}) and links back to the game`, res.ok() && /href="\.\.\/index\.html"/.test(html) && (privacy ? /KVKK/.test(html) && /Download my data|Verilerimi indir/.test(html) : support ? /chesscivilizations@gmail\.com/.test(html) : refunds ? /2[.,]99/.test(html) && /30 (days|gün)/.test(html) && /paddle\.net/.test(html) : /MIT/.test(html)), String(res.status()));
  }
  await page.click('[data-act="back"]');
  // play positions that trigger each event and read the sound log
  await page.click('[data-act="play"]');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const lastSound = () => page.evaluate(() => window.__chess.audio.log.at(-1));
  const setPos = (fen) => page.evaluate((f) => { const g = window.__chess.game; g.engine.reset(f); g.emit({ type: 'reset' }); g.emit({ type: 'turn', turn: 'w', aiThinking: false }); }, fen);
  const heard = {};
  heard.start = (await lastSound())?.name;
  const tryMove = async (fen, from, to, key, promo) => {
    await setPos(fen);
    await page.click(`.square[data-square="${from}"]`);
    await page.click(`.square[data-square="${to}"]`);
    if (promo) { await page.waitForSelector('.promotion-option'); await page.click(`.promotion-option[data-piece="${promo}"]`); }
    await page.waitForTimeout(80);
    const log = await page.evaluate(() => window.__chess.audio.log.slice(-3).map((l) => l.name));
    heard[key] = log.at(-1) === 'gameStart' ? log.at(-2) : log.at(-1);
    await page.waitForFunction(() => !window.__chess.game.isAiThinking, null, { timeout: 30000 });
  };
  await tryMove('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'a1', 'a2', 'move');
  await tryMove('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4', 'd5', 'capture');
  await tryMove('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1', 'g1', 'castle');
  await tryMove('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', 'a1', 'a8', 'check');
  await tryMove('8/P6k/8/8/8/8/8/4K3 w - - 0 1', 'a7', 'a8', 'promote', 'q');
  // ── battle cry on check: language of the player's civilization ──
  await page.evaluate(() => {
    // fake device voices so the choice can be checked headless (Latin has none, so Rome uses Italian)
    const fake = [['Tolga', 'tr-TR'], ['Haruka', 'ja-JP'], ['Elsa', 'it-IT'], ['Hoda', 'ar-EG'], ['Zira', 'en-US']].map(([name, lang]) => ({ name, lang, localService: true, default: false, voiceURI: name }));
    speechSynthesis.getVoices = () => fake;
    window.__spoken = [];
    speechSynthesis.speak = (u) => window.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name });
  });
  await tryMove('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', 'a1', 'a8', 'check2');
  await page.waitForSelector('.voice-callout', { state: 'attached', timeout: 3000 }).catch(() => {});
  const cry = await page.evaluate(() => ({ text: document.querySelector('.voice-callout .vc-text')?.textContent, en: document.querySelector('.voice-callout .vc-en')?.textContent, spoken: window.__spoken.at(-1), log: window.__chess.voice.log.at(-1) }));
  check('giving check: the Türk army says only "Şah!" (Turkish voice, caption with the English word, nothing else)', cry.text === 'Şah!' && cry.spoken?.lang === 'tr-TR' && cry.log?.voice === 'Tolga' && cry.spoken?.text === 'Şah!' && cry.en === 'Check' && cry.log?.via === 'speech', JSON.stringify(cry));
  const words = await page.evaluate(() => window.__chess.voice.log && Object.fromEntries(['turkish', 'japanese', 'roman', 'egyptian'].map((c) => [c, window.__chess.voice.check(c)?.line.text])));
  check('every army has one call, the word for check: Şah! / 王手！ / Scacco! / كش ملك!', JSON.stringify(words) === JSON.stringify({ turkish: 'Şah!', japanese: '王手！', roman: 'Scacco!', egyptian: 'كش ملك!' }), JSON.stringify(words));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/features-05-battle-cry.png` });
  const picks = await page.evaluate(() => Object.fromEntries(['turkish', 'japanese', 'roman', 'egyptian'].map((c) => [c, window.__chess.voice.speechVoice(c)?.lang ?? null])));
  check('each civilization uses a voice of its own language (Rome: Italian for Latin, Egypt: Arabic)', JSON.stringify(picks) === '{"turkish":"tr-TR","japanese":"ja-JP","roman":"it-IT","egyptian":"ar-EG"}', JSON.stringify(picks));
  const noVoice = await page.evaluate(() => { speechSynthesis.getVoices = () => [{ name: 'Zira', lang: 'en-US', localService: true }]; return window.__chess.voice.speechVoice('turkish'); });
  check('no wrong-language voice: without a Turkish voice only the caption is shown', noVoice === null);
  await setPos('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
  await page.click('.square[data-square="a1"]');
  await page.click('.square[data-square="b3"]');
  heard.illegal = (await lastSound())?.name;
  await page.evaluate(() => { const g = window.__chess.game; g.engine.reset('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); g.emit({ type: 'reset' }); g.emit({ type: 'turn', turn: 'w', aiThinking: false }); });
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 30000 });
  heard.opponent = (await lastSound())?.name;
  const want = { start: 'gameStart', move: 'move', capture: 'capture', castle: 'castle', check: 'check', promote: 'promote', illegal: 'illegal' };
  const opp = ['moveOpponent', 'capture', 'check', 'castle', 'promote'].includes(heard.opponent);
  check('each event has its own sound (start, move, capture, castle, check, promotion, illegal, opponent)', Object.entries(want).every(([k, v]) => heard[k] === v) && opp, JSON.stringify(heard));
  await page.waitForFunction(() => [...window.__chess.audio.samples.keys()].filter((k) => k.startsWith('marble/')).length === 12, null, { timeout: 20000 }).catch(() => {});
  const rendered = await page.evaluate(() => { const a = window.__chess.audio; return [...a.samples.keys()].filter((k) => k.startsWith('marble/')).map((k) => (a.buffers.get(k) ?? a.samples.get(k)).length); });
  check('the pack is rendered into variants (6 per piece sound)', rendered.length === 12 && rendered.filter((n) => n === 6).length === 8, rendered.join(','));
  // the computer gives check (mate in one: …Rb1#): its own army calls it
  await page.waitForTimeout(2300);
  await setPos('1r4k1/8/8/8/8/8/P5PP/7K w - - 0 1');
  await page.evaluate(() => { const fake = [['Tolga', 'tr-TR'], ['Haruka', 'ja-JP'], ['Elsa', 'it-IT'], ['Hoda', 'ar-EG']].map(([name, lang]) => ({ name, lang, localService: true, default: false, voiceURI: name })); speechSynthesis.getVoices = () => fake; window.__spoken = []; });
  await page.click('.square[data-square="a2"]');
  await page.click('.square[data-square="a3"]');
  await page.waitForFunction(() => window.__chess.game.engine.isCheck() && window.__spoken.length > 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForSelector('.voice-callout', { state: 'attached', timeout: 3000 }).catch(() => {});
  const aiCry = await page.evaluate(() => ({ check: window.__chess.game.engine.isCheck(), spoken: window.__spoken.at(-1), log: window.__chess.voice.log.at(-1), callout: document.querySelector('.voice-callout .vc-text')?.textContent }));
  const expect = { turkish: 'Şah!', japanese: '王手！', roman: 'Scacco!', egyptian: 'كش ملك!' }[aiCry.log?.civ];
  check("the computer's check is called by the computer's army in its own language", aiCry.check && aiCry.log?.civ !== 'turkish' && aiCry.spoken?.text === expect && aiCry.callout === expect, JSON.stringify(aiCry));
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
