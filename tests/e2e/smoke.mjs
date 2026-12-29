// End-to-end smoke test: builds nothing itself – run `npm run build` first.
// Serves dist/ with `vite preview`, drives the game in Chromium via Playwright
// and saves screenshots to test-results/.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

import { enterAsGuest, playAs } from './lib.mjs';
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

  const prof = () => page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')));
  const mode = async (m) => { await page.click(`.w-toggle [data-mode="${m}"]`); await page.waitForSelector(`.pf-main[data-mode="${m}"]`); };
  const saveNow = async () => { await page.click('[data-act="save"]'); await page.waitForSelector('.toast'); };

  // ── First-time player: name, civilization and photo on one form → ready. The first match is classic ──
  await page.goto(URL);
  // the first launch opens on the sign-in screen: Apple, Google or guest (no game server here: only the guest works)
  await page.waitForSelector('.welcome .wl-problem');
  const wl = await page.evaluate(() => ({
    ways: [...document.querySelectorAll('.welcome .sso-btn')].map((b) => `${b.dataset.provider ?? b.dataset.act}:${b.disabled ? 'off' : 'on'}`).join(' '),
    legal: [...document.querySelectorAll('.wl-dock [data-legal]')].map((a) => a.dataset.legal).join(' '),
  }));
  check('first launch: Apple, Google and guest are offered; without a server only the guest can go on', wl.ways === 'apple:off google:off guest:on' && wl.legal === 'terms privacy', JSON.stringify(wl));
  await page.click('.welcome [data-lang="tr"]');
  const wlTr = await page.locator('.wl-guest').textContent();
  await page.click('.welcome [data-lang="en"]');
  check('the sign-in screen switches between Turkish and English', /Misafir/.test(wlTr) && /guest/.test(await page.locator('.wl-guest').textContent()), wlTr.trim());
  await enterAsGuest(page);
  check('a guest is told where the profile is kept and can go back', /stays on this device/.test(await page.locator('.setup-flow .w-foot-status').textContent()) && (await page.locator('[data-act="sign-in-screen"]').count()) === 1);
  const civForm = await page.evaluate(() => ({
    civs: [...document.querySelectorAll('.sf-civs [data-civ-pick]')].map((b) => b.dataset.civPick),
    on: [...document.querySelectorAll('.sf-civs [data-civ-pick][aria-checked="true"]')].map((b) => b.dataset.civPick),
    group: document.querySelector('.sf-civs [role="radiogroup"]') !== null,
  }));
  check('first launch: one form with the name and the four civilizations (Turkish preselected), no stepper', civForm.civs.join() === 'turkish,japanese,egyptian,roman' && civForm.on.join() === 'turkish' && civForm.group && (await page.locator('.sf-stepper li').count()) === 0 && (await page.locator('.setup-flow [data-act="next"]').count()) === 0, JSON.stringify(civForm));
  await page.fill('#profile-username', 'Deneme');
  await page.click('[data-civ-pick="japanese"]');
  const switched = await page.evaluate(() => ({
    on: document.querySelector('.sf-civs [aria-checked="true"]')?.dataset.civPick,
    name: document.querySelector('#profile-username').value,
    avatars: [...new Set([...document.querySelectorAll('.avatar-choice[data-avatar]')].map((b) => b.dataset.avatar.split('-')[0]).filter(Boolean))],
    card: document.querySelector('.sf-preview .pcard')?.textContent ?? '',
  }));
  check('choosing a civilization keeps the typed name and switches the avatars and the preview', switched.on === 'japanese' && switched.name === 'Deneme' && switched.avatars.join() === 'japanese' && /Japan/.test(switched.card), JSON.stringify(switched));
  await page.keyboard.press('ArrowRight');
  check('the civilizations are a radio group (arrow keys move the choice)', await page.evaluate(() => document.querySelector('.sf-civs [aria-checked="true"]')?.dataset.civPick === 'egyptian'));
  await page.click('[data-civ-pick="turkish"]');
  await page.fill('#profile-username', '');
  await page.click('[data-act="create"]');
  check('username is required', /2–18 characters/.test(await page.locator('#username-msg').textContent()) && (await page.locator('#username-msg.is-error').count()) === 1);
  // Turkish characters must survive typing, display and the stored profile exactly.
  const TR = 'Iğdır İzmirli Şükrü';
  await page.fill('#profile-username', TR);
  const shown = await page.evaluate(() => ({ input: document.querySelector('#profile-username').value, name: document.querySelector('.sf-preview .pcard-name').textContent, transform: getComputedStyle(document.querySelector('.sf-preview .pcard-name')).textTransform }));
  check('Turkish username typed and displayed exactly (no case mangling)', shown.input.startsWith('Iğdır İzmirli Şük') && shown.name === shown.input && shown.transform === 'none', JSON.stringify(shown));
  const glyphs = await page.evaluate(async () => {
    await document.fonts.ready;
    const fam = getComputedStyle(document.querySelector('.sf-preview .pcard-name')).fontFamily.split(',')[0].replace(/["']/g, '');
    return { fam, ok: document.fonts.check(`700 20px "${fam}"`, 'ÇçĞğİıÖöŞşÜü') };
  });
  check('player-name font covers all Turkish letters', glyphs.ok, JSON.stringify(glyphs));
  check('setup does not show level/XP/locked rewards', (await page.locator('.setup-flow .xpbar, .setup-flow .locked, .setup-flow .pcard-rank').count()) === 0);
  await page.click('.avatar-choice[data-avatar="turkish-4"]');
  check('an optional photo appears in the live preview', /avatars\/turkish\/avatar-4\.webp$/.test(await page.locator('.sf-preview .pframe img').getAttribute('src')));
  // the language filter: an offensive name (also spelled with look-alikes) and a staff name are refused
  for (const [bad, want] of [['0r0spu', /inappropriate word/], ['f.u.c.k', /inappropriate word/], ['Admin', /reserved/]]) {
    await page.fill('#profile-username', bad);
    await page.click('[data-act="create"]');
    const msg = await page.locator('#username-msg').textContent();
    check(`the name "${bad}" is refused with a clear message`, want.test(msg) && (await page.locator('#username-msg.is-error').count()) === 1 && (await page.locator('.setup-flow #profile-username').count()) === 1, msg);
  }
  await page.fill('#profile-username', 'Commander Ada');
  check('nothing is stored before "Create profile"', await page.evaluate(() => !JSON.parse(localStorage.getItem('chess-civilizations.profile.v1') || '{}').onboarded));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/00-setup-identity.png` });
  // Double click must save exactly once.
  let saves = 0;
  await page.exposeFunction('__countSave', () => saves++);
  await page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'chess-civilizations.profile.v1') window.__countSave(); return o.call(this, k, v); }; });
  await page.dblclick('[data-act="create"]');
  await page.waitForSelector('.sf-ready');
  await page.waitForTimeout(100);
  check('"Create profile" saves once even on double click', saves === 1, `saves=${saves}`);
  const fresh = await prof();
  check('a new profile starts with the classic board and hall, Ivory & Ebony pieces, no points and no MMR', JSON.stringify(fresh.look) === '{"board":"classic","hall":"classic","pieces":"ivory-ebony"}' && fresh.progress.rating === null && fresh.progress.points.tutorial + fresh.progress.points.single + fresh.progress.points.vs === 0, JSON.stringify({ look: fresh.look, rating: fresh.progress.rating }));
  check('ready screen offers the first lesson (castling), a Single game and Customize', (await page.locator('.sf-ready [data-act="lesson"]').count()) === 1 && (await page.locator('.sf-ready [data-act="play"]').count()) === 1 && (await page.locator('.sf-ready [data-act="customize"]').count()) === 1 && /castling/i.test(await page.locator('.sf-ready [data-act="lesson"]').textContent()));
  // starter piece sets: three free cards between the profile card and the buttons, Ivory & Ebony checked
  const picker = await page.evaluate(() => {
    const ready = document.querySelector('.sf-ready');
    const kids = [...ready.children].map((e) => e.className.split(' ')[0]);
    const cards = [...document.querySelectorAll('.sf-sets-grid [role="radio"]')];
    return {
      order: kids.indexOf('pcard') < kids.indexOf('sf-sets') && kids.indexOf('sf-sets') < kids.indexOf('sf-ready-actions'),
      group: document.querySelector('.sf-sets-grid')?.getAttribute('role'),
      label: document.querySelector('.sf-sets-grid')?.getAttribute('aria-labelledby'),
      ids: cards.map((c) => c.dataset.pieceSet),
      checked: cards.filter((c) => c.getAttribute('aria-checked') === 'true').map((c) => c.dataset.pieceSet),
      names: cards.map((c) => c.querySelector('.sf-set-name').textContent),
      tab: cards.map((c) => c.tabIndex),
      samples: cards.map((c) => [...c.querySelectorAll('.sf-set-row.side-white img')].map((i) => i.getAttribute('src').replace(/.*\/white\//, '')).join(',')),
      sizes: [...new Set([...document.querySelectorAll('.sf-set-row img')].map((i) => `${Math.round(i.getBoundingClientRect().width)}x${Math.round(i.getBoundingClientRect().height)}`))],
      loaded: [...document.querySelectorAll('.sf-set-row img')].every((i) => i.complete && i.naturalWidth > 0),
      widths: [...new Set(cards.map((c) => Math.round(c.getBoundingClientRect().width)))],
      tops: [...new Set(cards.map((c) => Math.round(c.getBoundingClientRect().top)))],
    };
  });
  check('ready screen: a set picker sits below the profile card and above the lesson/match buttons', picker.order, JSON.stringify(picker));
  check('set picker: three sets in level order, Ivory & Ebony checked by default (radiogroup, roving tab stop)', picker.group === 'radiogroup' && !!picker.label && picker.ids.join() === 'ivory-ebony,cut-stone,palace-seal' && picker.checked.join() === 'ivory-ebony' && picker.names.join('|') === 'Ivory & Ebony|Cut Stone|Palace Seal' && picker.tab.join() === '0,-1,-1', JSON.stringify(picker));
  const lockOf = (set) => page.evaluate((set) => { const c = document.querySelector(`[data-piece-set="${set}"]`); return { disabled: c.getAttribute('aria-disabled'), locked: c.classList.contains('locked'), text: c.querySelector('.sf-set-desc').textContent }; }, set);
  const sealLock = await lockOf('palace-seal');
  const stoneLock = await lockOf('cut-stone');
  check('a new player sees Cut Stone locked until level 3 and Palace Seal until level 5; Ivory & Ebony is open', stoneLock.disabled === 'true' && stoneLock.locked && /level 3/i.test(stoneLock.text) && sealLock.disabled === 'true' && sealLock.locked && /level 5/i.test(sealLock.text) && (await page.locator('.sf-set.locked').count()) === 2, JSON.stringify({ stoneLock, sealLock }));
  await page.click('[data-piece-set="palace-seal"]', { force: true }); // aria-disabled: Playwright would wait for it to be enabled
  const sealTry = { stored: (await prof()).look.pieces, checked: await page.locator('[data-piece-set][aria-checked="true"]').getAttribute('data-piece-set'), note: await page.locator('.sf-sets-note').textContent() };
  check('touching the locked Palace Seal does not select it and says why', sealTry.stored === 'ivory-ebony' && sealTry.checked === 'ivory-ebony' && /Palace Seal opens at player level 5/.test(sealTry.note), JSON.stringify(sealTry));
  check('set picker: each card shows king, knight and pawn in that order at one scale; desktop cards are equal width in one row', picker.samples.every((x) => x === 'king.webp,knight.webp,pawn.webp') && picker.sizes.length === 1 && picker.loaded && picker.widths.length === 1 && picker.tops.length === 1, JSON.stringify(picker));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/00-setup-ready.png` });
  // touching a locked card says why; arrows skip locked sets (none is open beside Ivory & Ebony yet)
  await page.click('[data-piece-set="cut-stone"]', { force: true });
  const stoneTry = { stored: (await prof()).look.pieces, checked: await page.locator('[data-piece-set][aria-checked="true"]').getAttribute('data-piece-set'), note: await page.locator('.sf-sets-note').textContent(), live: await page.locator('.sf-sets-note').getAttribute('aria-live') };
  check('touching the locked Cut Stone does not select it and says why (announced)', stoneTry.stored === 'ivory-ebony' && stoneTry.checked === 'ivory-ebony' && /Cut Stone opens at player level 3/.test(stoneTry.note) && stoneTry.live === 'polite', JSON.stringify(stoneTry));
  await page.focus('[data-piece-set="ivory-ebony"]');
  await page.keyboard.press('ArrowRight');
  const afterKey = { stored: (await prof()).look.pieces, focus: await page.evaluate(() => document.activeElement?.dataset.pieceSet), board: (await prof()).look.board, hall: (await prof()).look.hall };
  check('ArrowRight from Ivory & Ebony skips the two locked sets: the choice stays; board and hall untouched', afterKey.stored === 'ivory-ebony' && afterKey.focus === 'ivory-ebony' && afterKey.board === 'classic' && afterKey.hall === 'classic', JSON.stringify(afterKey));
  const SET = 'ivory-ebony';
  const pickerArt = await page.evaluate((set) => { const c = document.querySelector(`[data-piece-set="${set}"]`); const src = (row, n) => c.querySelectorAll(`.sf-set-row.side-${row} img`)[n].getAttribute('src'); return { wk: src('white', 0), wn: src('white', 1), bk: src('black', 0), bn: src('black', 1) }; }, SET);

  // ── Tutorial: the castling lesson, a refused move, completion reward once, replay without reward ──
  await page.click('.sf-ready [data-act="lesson"]');
  await page.waitForSelector('.screen-game .piece');
  const lessonLook = await page.evaluate(() => { const s = document.querySelector('.screen-game'); return { mode: s.dataset.mode, hall: s.dataset.hall, board: s.dataset.board, pieces: s.dataset.pieces, theme: s.dataset.mtheme, classic: document.querySelectorAll('.board .piece.classic').length, civImgs: [...document.querySelectorAll('.board .piece img')].filter((i) => /pieces\/(turkish|japanese|roman|egyptian)\//.test(i.getAttribute('src'))).length, status: document.querySelector('[data-role="status"]').textContent }; });
  check('the first lesson opens on the classic board and hall with the chosen set (Ivory & Ebony)', lessonLook.mode === 'lesson' && lessonLook.hall === 'classic' && lessonLook.board === 'classic' && lessonLook.pieces === SET && lessonLook.theme === 'classic' && lessonLook.civImgs === 0, JSON.stringify(lessonLook));
  const lessonKing = await page.evaluate(() => document.querySelector('.board .piece[data-square="e1"] img')?.getAttribute('src'));
  check('the lesson king is the same image as the picker preview king', lessonKing === pickerArt.wk, JSON.stringify({ lessonKing, preview: pickerArt.wk }));
  check('the lesson task is shown (castle short)', /castl/i.test(lessonLook.status), lessonLook.status);
  await page.click('.square[data-square="e1"]');
  await page.click('.square[data-square="f1"]');
  await page.waitForTimeout(250);
  const refused = await page.evaluate(() => ({ king: !!document.querySelector('.board .piece[data-square="e1"]'), moves: window.__chess.game.engine.history().length, caption: document.querySelector('.caption, [data-role="caption"]')?.textContent ?? '' }));
  check('a legal but wrong move is refused with a hint', refused.king && refused.moves === 0 && /Not this move/.test(refused.caption), JSON.stringify(refused));
  await page.click('.square[data-square="e1"]');
  await page.click('.square[data-square="g1"]');
  await page.waitForSelector('.modal .lesson-result', { timeout: 10000 });
  const lessonRw = await page.evaluate(() => [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
  check('lesson complete: "+20 game points" for the lesson and "+10 achievement points" for First Castle', lessonRw.some((l) => /Lesson complete.*\+20 game points/.test(l)) && lessonRw.some((l) => /First Castle achievement.*\+10 achievement points/.test(l)), JSON.stringify(lessonRw));
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/10-lesson-reward.png` });
  const afterLesson = (await prof()).progress;
  await page.click('.modal [data-act="replay"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForFunction(() => !document.querySelector('.modal'));
  await page.click('.square[data-square="e1"]');
  await page.click('.square[data-square="g1"]');
  await page.waitForSelector('.modal .lesson-result', { timeout: 10000 });
  const replayRw = await page.evaluate(() => [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.trim()));
  const afterReplay = (await prof()).progress;
  check('replaying the lesson gives no game points again', afterReplay.points.tutorial === 20 && afterLesson.points.tutorial === 20 && !replayRw.some((l) => /game points/.test(l) && /\+/.test(l)) && replayRw.some((l) => /Replay/.test(l)), JSON.stringify(replayRw));
  check('First Castle is awarded once only', afterReplay.awards.filter((a) => a.achievementId === 'tut.first-castle').length === 1 && afterReplay.achievementPoints === afterLesson.achievementPoints + afterReplay.awards.filter((a) => !afterLesson.awards.some((b) => b.achievementId === a.achievementId && b.tier === a.tier)).reduce((s, a) => s + a.points, 0), JSON.stringify(afterReplay.awards));
  await page.click('.modal [data-act="menu"]');
  await page.waitForSelector('.screen-menu');

  // ── Main menu ──
  const menu = await page.evaluate(() => ({
    nav: [...document.querySelectorAll('.mm-band button')].map((b) => (b.querySelector('.mm-main-name') ?? b).textContent.trim()),
    modes: [...document.querySelectorAll('.mm-mode')].map((b) => b.dataset.mode),
    card: document.querySelector('.mm-player')?.textContent.replace(/\s+/g, ' ').trim(),
    hall: document.querySelector('.hall')?.dataset.hallBg,
    portraits: document.querySelectorAll('.screen-menu .portrait').length,
  }));
  check('menu profile card shows the chosen photo', /avatar-4\.webp$/.test(await page.locator('.mm-avatar .pframe img').getAttribute('src')));
  check('main menu: Profile and Shop, PLAY, Settings and Sound; modes Computer, Local, Friend, Lessons, Custom position', JSON.stringify(menu.nav) === '["Profile","Shop","Play","Settings","Sound"]' && menu.modes.join() === 'local,hotseat,friend,lesson,training', JSON.stringify(menu));
  check('top bar shows the player name (no level or MMR on the menu)', /Commander Ada/.test(menu.card) && !/Level|MMR/.test(menu.card), menu.card);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/01-menu.png` });

  // ── Player Profile window: points, achievements, collection with locked previews ──
  await page.click('.mm-avatar');
  await page.waitForSelector('.screen-profile .pf-window');
  const win = await page.evaluate(() => ({
    title: document.querySelector('.w-appbar .w-section-title b')?.textContent,
    toggle: [...document.querySelectorAll('.w-toggle [data-mode]')].map((b) => `${b.dataset.mode}${b.classList.contains('gold') ? '*' : ''}`),
    name: document.querySelector('.pf-id #profile-username')?.value, rank: !!document.querySelector('.pf-rank .pf-xp'), foot: !!document.querySelector('.w-foot [data-act="save"]'),
  }));
  check('profile window: PROFILE / STATISTICS / COLLECTION / ACHIEVEMENTS tabs (no Your army), name under the avatar, rank card, foot bar', /Player Profile/i.test(win.title) && win.toggle.join() === 'profile*,stats,appearance,achievements' && win.name === 'Commander Ada' && win.rank && win.foot, JSON.stringify(win));
  check('Save Changes is disabled while nothing changed', await page.locator('[data-role="save"]').isDisabled());
  // frames and titles are two headings with what is worn, both closed; a press opens one and closes the other
  const heads = () => page.evaluate(() => [...document.querySelectorAll('[data-road-row]')].map((b) => `${b.querySelector('.cx-chosen').textContent}:${b.getAttribute('aria-expanded')}`).join());
  const cards = () => page.evaluate(() => ({ frames: document.querySelectorAll('.rr-card.rr-frame .mring').length, titles: document.querySelectorAll('.rr-card.rr-title img.rank-insignia').length, open: document.querySelectorAll('.rr-card:not(.locked)').length, needs: [...document.querySelectorAll('.rr-need')].map((b) => b.textContent.trim()).join() }));
  const bothShut = [await heads(), await cards()];
  await page.click('[data-road-row="title"]');
  const titlesOpen = [await heads(), await cards()];
  await page.click('[data-road-row="frame"]');
  const framesOpen = [await heads(), await cards()];
  const steps = 'Level 1,Level 10,1200 MMR,1400 MMR,1600 MMR,1800 MMR';
  check('frames and titles are closed headings that name what is worn; a press opens one and closes the other', bothShut[0] === 'Iron Ring:false,Recruit:false' && bothShut[1].frames + bothShut[1].titles === 0 && titlesOpen[0] === 'Iron Ring:false,Recruit:true' && titlesOpen[1].titles === 6 && titlesOpen[1].frames === 0 && titlesOpen[1].open === 1 && titlesOpen[1].needs === steps && framesOpen[0] === 'Iron Ring:true,Recruit:false' && framesOpen[1].frames === 6 && framesOpen[1].titles === 0 && framesOpen[1].open === 1 && framesOpen[1].needs === steps, JSON.stringify([bothShut, titlesOpen, framesOpen]));
  const profOnly = await page.evaluate(() => ({ road: [...document.querySelectorAll('.rr-road b')].map((b) => b.textContent).join(), stats: document.querySelectorAll('.pf-stats, .history-table, .pf-empty').length }));
  check('Profile tab holds the frame and title choices only (statistics moved out)', profOnly.stats === 0, JSON.stringify(profOnly));
  check('the road of ranks: level 1 and 10, then the highest MMR', profOnly.road === steps, JSON.stringify(profOnly));
  await page.click('[data-frame-try="crown"]');
  const tried = await page.evaluate(() => ({ worn: !!document.querySelector('.pf-idcard .mring.frame-crown'), says: document.querySelector('.pf-try')?.textContent ?? '', save: document.querySelector('[data-role="save"]').disabled }));
  check('a locked frame is tried on the own picture only: its condition is named, nothing to save', tried.worn && /1800 MMR/.test(tried.says) && tried.save, JSON.stringify(tried));
  await page.click('[data-frame-try="crown"]');
  check('clicking it again puts the own frame back', (await page.locator('.pf-idcard .mring.frame-iron').count()) === 1 && (await page.locator('.pf-try').count()) === 0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08-profile.png` });
  await mode('stats');
  const pts = await page.evaluate(() => [...document.querySelectorAll('[data-points]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  check('points panel: game points with mode shares (Lessons 20), achievement points, MMR and the next cosmetic with its MMR', /Game points ?20/.test(pts) && /Lessons ?20/.test(pts) && /Achievement points ?\d+/.test(pts) && /No ranked game yet/.test(pts) && /Civilization boards ?1060 MMR/.test(pts), pts);
  const tiles = await page.locator('.pf-stats [data-stat]').count();
  check('Statistics tab shows the record (win rate, games, wins, draws, losses, checkmates) and the history', tiles === 6 && (await page.locator('.pf-empty, .history-table').count()) === 1, `tiles=${tiles}`);
  const nextPts = await page.evaluate(() => { const b = document.querySelector('.pf-next b'); const s = getComputedStyle(b); return { text: b.parentElement.textContent.trim(), nums: s.fontVariantNumeric }; });
  check('"N points to Level NN" in lining, tabular figures', /^\d+ points to Level \d{2}$/.test(nextPts.text) && /lining-nums/.test(nextPts.nums) && /tabular-nums/.test(nextPts.nums), JSON.stringify(nextPts));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08s-statistics.png` });
  await mode('achievements');
  const fam = await page.evaluate(() => [...document.querySelectorAll('[data-ach-family]')].map((b) => ({ id: b.dataset.achFamily, all: +b.querySelector('small').textContent.split('/')[1] })));
  let shownAch = 0;
  for (const f of fam) {
    await page.click(`[data-ach-family="${f.id}"]`);
    const n = await page.locator(`.ax-list[data-family="${f.id}"] .ach`).count();
    if (n === f.all) shownAch += n;
  }
  await page.click('[data-ach-family="tutorial"]');
  const ach = await page.evaluate(() => ({ n: document.querySelectorAll('.ach').length, done: [...document.querySelectorAll('.ach.complete')].map((e) => e.dataset.ach), castle: document.querySelector('.ach[data-ach="tut.first-castle"]')?.textContent.replace(/\s+/g, ' ').trim() }));
  check('achievements: six families hold all 54, First Castle is a gold medal with its points', fam.length === 6 && shownAch === 54 && ach.n === fam[0].all && (await page.locator('.ach[data-ach="tut.first-castle"][data-medal="gold"]').count()) === 1 && ach.done.includes('tut.first-castle') && /10/.test(ach.castle), JSON.stringify(ach));
  await page.screenshot({ path: `${OUT}/08a-achievements.png` });
  // Collection: four headings (board, hall, pieces, menu theme), each opening its own choices; free items plus the player's
  // civilization's own; other civilizations' items are not shown; locked items preview only
  await mode('appearance');
  const openRow = async (cat) => { const head = page.locator(`[data-col-row="${cat}"]`); if ((await head.getAttribute('aria-expanded')) === 'false') await head.click(); };
  const colItems = async (cat) => (await openRow(cat), page.evaluate((cat) => [...document.querySelectorAll(`.col-item[data-cat="${cat}"]`)].map((e) => `${e.dataset.choice}${e.classList.contains('selected') ? '*' : ''}${e.classList.contains('locked') ? '!' : ''}`), cat));
  const rowsNow = await page.evaluate(() => [...document.querySelectorAll('.col-area')].map((b) => b.dataset.area));
  const shut = await page.evaluate(() => ({ tiles: document.querySelectorAll('.cx-tile').length, heads: [...document.querySelectorAll('[data-col-row]')].map((b) => `${b.querySelector('b').textContent}: ${b.querySelector('.cx-chosen').textContent}`), art: [...document.querySelectorAll('.cx-thumb')].every((e) => e.firstElementChild) }));
  check('collection: board, hall, pieces and menu theme are four closed headings that name what is chosen', rowsNow.join() === 'board,hall,pieces,theme' && shut.tiles === 0 && shut.art && shut.heads.join('|') === 'Board: Classic Board|Hall: Classic Hall|Pieces: Ivory & Ebony|Menu Theme: Endless Observatory', JSON.stringify({ rowsNow, shut }));
  const opened = [];
  for (const cat of rowsNow) {
    await page.click(`[data-col-row="${cat}"]`);
    opened.push(await page.evaluate(() => { const m = document.querySelector('.pf-main').getBoundingClientRect(); return { open: [...document.querySelectorAll('.cx-row.is-open')].map((r) => r.dataset.area).join(), fits: [...document.querySelectorAll('.cx-row')].every((e) => e.getBoundingClientRect().bottom <= m.bottom + 1), theme: !!document.querySelector('.pf-theme-stage') }; }));
  }
  check('a press opens one heading and closes the last; all four stay in view and the stage follows', opened.every((o, i) => o.open === rowsNow[i] && o.fits && o.theme === (rowsNow[i] === 'theme')), JSON.stringify(opened));
  await page.click('[data-col-row="theme"]');
  check('a second press closes it again', (await page.locator('.cx-tile').count()) === 0);
  const col = { board: await colItems('board') };
  col.hall = await colItems('hall');
  col.pieces = await colItems('pieces');
  col.cond = await page.evaluate(() => document.querySelector('.col-area[data-area="pieces"] .cx-cond')?.textContent.trim());
  check('a Turkish player sees the free items and only the Turkish collection (locked below the MMR tier)', col.board.join() === 'classic*,marble-walnut,turkish-velvet!' && col.hall.join() === 'classic*,steppe-dawn!,khagan-court!' && col.pieces.join() === 'ivory-ebony*,cut-stone!,palace-seal!,turkish!', JSON.stringify(col));
  const sealCard = await page.evaluate(() => document.querySelector('.col-item[data-choice="palace-seal"]')?.textContent.replace(/\s+/g, ' ').trim());
  check('Collection: Palace Seal shows its level condition and previews instead of selecting', /Level 5/.test(sealCard) && (await page.locator('.col-item[data-choice="palace-seal"][data-act="preview"]').count()) === 1, sealCard);
  check('a row with closed civilization items names their condition', /1200 MMR/.test(col.cond), col.cond);
  check('locked cards preview instead of selecting', (await page.locator('.col-item.locked[data-act="select"]').count()) === 0);
  await page.click('.col-card[data-cat="pieces"][data-choice="turkish"]');
  await page.waitForTimeout(250);
  const prev = await page.evaluate(() => ({ note: !!document.querySelector('.col-preview-note'), stage: document.querySelector('.pf-stage')?.classList.contains('is-preview'), imgs: [...document.querySelectorAll('.pf-stage img')].filter((i) => /pieces\/turkish\//.test(i.getAttribute('src'))).length, dirty: document.querySelector('[data-role="dirty"]')?.textContent }));
  check('previewing a locked piece set shows it on the stage, not as a change', prev.note && prev.stage && prev.imgs >= 20 && !/Unsaved/i.test(prev.dirty) && (await page.locator('[data-role="save"]').isDisabled()), JSON.stringify(prev));
  check('the foot bar names what is only previewed', /^Preview: /.test(prev.dirty), prev.dirty);
  const board = await page.evaluate(() => { const s = document.querySelector('.pf-stage').getBoundingClientRect(), b = document.querySelector('.pf-stage .board-frame').getBoundingClientRect(); return { inside: b.top >= s.top && b.bottom <= s.bottom && b.left >= s.left && b.right <= s.right, part: +(b.width / s.width).toFixed(2) }; });
  check('the previewed board fits the stage, uncut', board.inside && board.part > 0.6, JSON.stringify(board));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/08h-collection-preview.png` });
  await page.click('[data-act="end-preview"]');
  check('the stored look stays unchanged after previewing', JSON.stringify((await prof()).look) === `{"board":"classic","hall":"classic","pieces":"${SET}"}`);
  // the free shared board is selectable with one click; Save stores it
  await openRow('board');
  await page.click('.col-item[data-cat="board"][data-choice="marble-walnut"]');
  check('one click selects an open board and flags unsaved changes', (await page.locator('.col-item.selected[data-choice="marble-walnut"]').count()) === 1 && /Unsaved/i.test(await page.locator('[data-role="dirty"]').textContent()) && !(await page.locator('[data-role="save"]').isDisabled()));
  await saveNow();
  check('Save stores only the board (hall and pieces unchanged)', JSON.stringify((await prof()).look) === `{"board":"marble-walnut","hall":"classic","pieces":"${SET}"}`, JSON.stringify((await prof()).look));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/08g-collection.png` });
  // the civilization was chosen with the profile: it is only named here, another one is the shop's matter
  const civNote = await page.evaluate(() => document.querySelector('.cx-civ')?.textContent.replace(/\s+/g, ' ').trim());
  check('the collection names the own civilization and leads to the shop', /Turkish/.test(civNote) && (await page.locator('.cx-civ [data-act="shop"]').count()) === 1 && (await page.locator('[data-civ-pick]').count()) === 0, civNote);
  // a Japanese profile sees Japan's collection; free items stay
  await playAs(page, 'japanese', URL);
  await page.click('.mm-avatar');
  await mode('appearance');
  const jp = await colItems('board');
  check("a Japanese profile shows Japan's board, not Turkey's or any other civilization's", jp.join() === 'classic,marble-walnut*,japanese-navy!', JSON.stringify(jp));
  const idp = await prof();
  check('another civilization keeps the free board, hall and pieces', idp.civ === 'japanese' && JSON.stringify(idp.look) === `{"board":"marble-walnut","hall":"classic","pieces":"${SET}"}`, JSON.stringify({ civ: idp.civ, look: idp.look }));
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');

  // ── MMR unlocks: below the tier the board stays locked; at the tier it opens with a notice ──
  const setRating = (mmr) => page.evaluate((m) => { const p = JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')); p.progress.rating = { mmr: m, peak: m, games: 3 }; localStorage.setItem('chess-civilizations.profile.v1', JSON.stringify(p)); }, mmr);
  await setRating(1059);
  await page.reload();
  await page.waitForSelector('.screen-menu');
  await page.waitForTimeout(600);
  check('1059 MMR: no unlock notice', (await page.locator('.unlock-notice').count()) === 0);
  await page.click('.mm-avatar');
  await mode('appearance');
  await openRow('board');
  check('1059 MMR: the Japanese board still locked (1 MMR to go)', (await page.locator('.col-item.locked[data-cat="board"]').count()) === 1);
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  await setRating(1060);
  await page.reload();
  await page.waitForSelector('.unlock-notice', { timeout: 5000 }).catch(() => {});
  const notice = await page.evaluate(() => document.querySelector('.unlock-notice')?.textContent.replace(/\s+/g, ' ').trim() ?? '');
  check('1060 MMR: the unlock notice names the civilization boards and the next tier', /Civilization boards/.test(notice) && /1120/.test(notice), notice);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/11-unlock.png` });
  await page.click('.modal [data-act="collection"]');
  await page.waitForSelector('.pf-main[data-mode="appearance"]');
  const board1060 = await colItems('board');
  const hall1060 = await colItems('hall');
  const pieces1060 = await colItems('pieces');
  check('1060 MMR: the Japanese board is open, halls and pieces still locked; no other civilization shown', board1060.join() === 'classic,marble-walnut*,japanese-navy' && hall1060.join() === 'classic*,sakura-garden!,castle-rain!' && pieces1060.filter((x) => x.endsWith('!')).join() === 'cut-stone!,palace-seal!,japanese!', JSON.stringify({ board1060, hall1060, pieces1060 }));
  await openRow('board');
  await page.click('.col-item[data-cat="board"][data-choice="japanese-navy"]');
  await saveNow();
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  await page.reload();
  await page.waitForSelector('.screen-menu');
  await page.waitForTimeout(400);
  check('the notice is shown once (not again after reload)', (await page.locator('.unlock-notice').count()) === 0);
  // a later loss below the tier keeps it open (highest MMR counts)
  await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')); p.progress.rating = { mmr: 1030, peak: 1060, games: 5 }; localStorage.setItem('chess-civilizations.profile.v1', JSON.stringify(p)); });
  await page.reload();
  await page.waitForSelector('.screen-menu');
  check('selection persists after reload and stays open after the MMR falls below the tier', (await prof()).look.board === 'japanese-navy');

  // ── Single: a real win gives game points (by difficulty) and achievement points, once ──
  const W = ['a2a3', 'b2b3', 'h2h3', 'b1c3', 'a1b1', 'e2e4', 'f1c4', 'd1h5', 'b1a1'];
  const B = ['a7a6', 'h7h6', 'a6a5', 'a8a7', 'a7a8', 'e7e5', 'b8c6', 'g8f6', 'a8a7'];
  const scripted = () => page.evaluate(({ W, B }) => {
    const g = window.__chess.game;
    for (let i = 0; i < W.length; i++) { g.engine.moveUci(W[i]); g.engine.moveUci(B[i]); }
    g.emit({ type: 'reset' });
    g.emit({ type: 'turn', turn: 'w', aiThinking: false });
  }, { W, B });
  await page.click('.mm-mode[data-mode="local"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const matchLook = await page.evaluate(() => { const s = document.querySelector('.screen-game'); return { board: s.dataset.board, hall: s.dataset.hall, pieces: s.dataset.pieces, frame: getComputedStyle(document.querySelector('.board-frame')).borderImageSource + getComputedStyle(document.querySelector('.board-frame'), '::before').borderImageSource }; });
  check('the next match uses the saved board (Navy & Ivory) with the classic hall and the chosen pieces', matchLook.board === 'japanese-navy' && matchLook.hall === 'classic' && matchLook.pieces === SET && /japanese-navy/.test(matchLook.frame), JSON.stringify(matchLook));
  const before = (await prof()).progress;
  await scripted();
  await page.click('.square[data-square="h5"]');
  await page.click('.square[data-square="f7"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const singleRw = await page.evaluate(() => [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
  const afterWin = (await prof()).progress;
  check('Single win on Easy: "+10 game points" and the checkmate bonus, named as game points', singleRw.some((l) => /Vs computer victory.*\+10 game points/.test(l)) && singleRw.some((l) => /Checkmate bonus.*\+5 game points/.test(l)) && afterWin.points.single === before.points.single + 15, JSON.stringify(singleRw));
  check('the first Single win completes First Victory (+10 achievement points)', singleRw.some((l) => /(First Victory achievement|more achievements).*achievement points/.test(l)) && afterWin.awards.some((a) => a.achievementId === 'single.first-win'), JSON.stringify(singleRw));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/12-single-reward.png` });
  await page.reload();
  await page.waitForSelector('.screen-menu');
  const reloaded = (await prof()).progress;
  check('a reload does not give the reward again (points and stats unchanged)', reloaded.points.single === afterWin.points.single && reloaded.achievementPoints === afterWin.achievementPoints && (await prof()).stats.matches === 1);

  // ── VS on one device: profile side and guest side, rewards for the profile only, no MMR ──
  await page.click('.mm-mode[data-mode="hotseat"]');
  await page.click('.mm-band [data-act="play"]');
  await page.waitForSelector('.screen-setup');
  check('same-device setup offers a clock instead of a difficulty', (await page.locator('[data-seg="clock"]').count()) === 3 && (await page.locator('[data-seg="difficulty"]').count()) === 0);
  await page.click('[data-seg="color"][data-value="w"]');
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  const hs = await page.evaluate(() => ({ mode: document.querySelector('.screen-game').dataset.mode, ai: document.querySelector('.strip-ai')?.textContent.replace(/\s+/g, ' '), me: document.querySelector('.strip-player')?.textContent.replace(/\s+/g, ' '), hint: !!document.querySelector('[data-act="hint"]:not([hidden])') }));
  check('same-device match shows the Profile side and the Guest side', hs.mode === 'hotseat' && /Guest/.test(hs.ai) && /Commander Ada/.test(hs.me) && /Profile/.test(hs.me), JSON.stringify(hs));
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  await page.click('.square[data-square="e7"]');
  await page.click('.square[data-square="e5"]');
  check('both sides move on the same device', (await page.evaluate(() => window.__chess.game.engine.history().length)) === 2);
  await page.evaluate(() => { const g = window.__chess.game; g.engine.reset(); });
  await scripted();
  const beforeVs = (await prof()).progress;
  await page.click('.square[data-square="h5"]');
  await page.click('.square[data-square="f7"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const vsRw = await page.evaluate(() => ({ lines: [...document.querySelectorAll('.modal .reward-list li')].map((l) => l.textContent.replace(/\s+/g, ' ').trim()), note: document.querySelector('.modal .reward-note')?.textContent ?? '' }));
  const afterVs = (await prof()).progress;
  check('VS win for the profile side: "+6 game points" in VS, no MMR', vsRw.lines.some((l) => /Vs players victory.*\+6 game points/.test(l)) && afterVs.points.vs === beforeVs.points.vs + 6 && !vsRw.lines.some((l) => /MMR/.test(l)) && JSON.stringify(afterVs.rating) === JSON.stringify(beforeVs.rating) && /profile's side/.test(vsRw.note), JSON.stringify(vsRw));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/13-vs-reward.png` });
  await page.click('.modal [data-act="menu"]').catch(async () => { await page.keyboard.press('Escape'); });
  await page.waitForSelector('.screen-menu');
  await page.click('.mm-mode[data-mode="local"]');

  // Settings round trip.
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.screen-settings');
  check('settings screen has 12 options (incl. music volume and track, sound pack, battle cries, background motion, opening film, opponent messages, language and the app row)', (await page.locator('.setting').count()) === 12 && (await page.locator('input[data-key="introVideo"]:checked').count()) === 1 && (await page.locator('input[data-key="backgroundMotion"]').count()) === 1 && (await page.locator('input[data-key="opponentPhrases"]:checked').count()) === 1 && (await page.locator('input[data-key="musicVolume"]').count()) === 1 && (await page.locator('.track-name b').textContent()) === 'Amber');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/01b-settings.png` });
  await page.click('[data-act="back"]');

  // Setup.
  await page.click('[data-act="play"]');
  await page.waitForSelector('.screen-setup');
  check('setup shows 4+4 civilization cards', (await page.locator('.civ-card').count()) === 8);
  const own = await page.evaluate(() => { const c = [...document.querySelectorAll('.civ-card[data-group="playerCiv"]')]; return { open: c.filter((b) => !b.disabled).map((b) => b.dataset.civ).join(), sel: c.find((b) => b.classList.contains('selected'))?.dataset.civ, opp: document.querySelectorAll('.civ-card[data-group="aiCiv"]:disabled').length }; });
  check("setup: the player leads the profile's civilization, the opponent's stays free", own.open === own.sel && own.sel === (await prof()).civ && own.opp === 0, JSON.stringify(own));
  await page.click('.civ-card[data-group="aiCiv"][data-civ="japanese"]');
  await page.click('[data-seg="difficulty"][data-value="easy"]');
  const setupLayout = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const firstPanel = [...document.querySelectorAll('.army')[0].querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const cols = new Set(firstPanel.map((r) => Math.round(r.left))).size;
    const rows = new Set(firstPanel.map((r) => Math.round(r.top))).size;
    const clipped = [...document.querySelectorAll('.civ-name, .civ-tag, .army-head h3, .seg-title')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
    const secondPanel = [...document.querySelectorAll('.army')[1].querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const aligned = firstPanel.every((r, i) => Math.abs(r.top - secondPanel[i].top) < 1 && Math.abs(r.height - secondPanel[i].height) < 1);
    const order = [...document.querySelectorAll('.army')].map((a) => [...a.querySelectorAll('.civ-card')].map((c) => c.dataset.civ).join(','));
    return { minW: Math.round(Math.min(...cards.map((r) => r.width))), cols, rows, clipped, aligned, h: Math.round(firstPanel[0].height), order };
  });
  check('setup: one column of four civilizations per army, both sides aligned (no clipped text)', setupLayout.minW >= 180 && setupLayout.cols === 1 && setupLayout.rows === 4 && setupLayout.clipped === 0 && setupLayout.aligned && setupLayout.order.every((o) => o === 'turkish,japanese,egyptian,roman'), JSON.stringify(setupLayout));
  check('setup: side, difficulty and clock share one panel, separated by dividers', (await page.locator('.setup-options > .option-group').count()) === 3 && (await page.locator('.setup-options > .option-divider').count()) === 2 && (await page.locator('[data-seg="ai-clock"]').count()) === 3);
  const lv = await page.evaluate(() => ({ chips: [...document.querySelectorAll('[data-seg="level"]')].map((b) => b.dataset.value).join(''), sel: document.querySelector('[data-seg="level"].selected')?.dataset.value, now: document.querySelector('.lvl-now')?.textContent }));
  check('difficulty: levels 1–8 under the three tiers, Easy picks level 2', lv.chips === '12345678' && lv.sel === '2' && /Level 2/.test(lv.now), JSON.stringify(lv));
  await page.click('[data-seg="level"][data-value="1"]');
  check('a level chip keeps its tier selected (level 1 → Easy)', (await page.locator('[data-seg="difficulty"][data-value="easy"].selected').count()) === 1 && (await page.locator('[data-seg="level"][data-value="1"].selected').count()) === 1);
  check('selected civ is highlighted', await page.locator('.civ-card.selected[data-group="aiCiv"][data-civ="japanese"]').isVisible());
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/02-setup.png` });
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  check('32 pieces on board', (await page.locator('.piece').count()) === 32);
  check('coordinates a–h and 1–8', (await page.locator('.coords-files span').allTextContents()).join('') === 'abcdefgh' && (await page.locator('.coords-ranks span').allTextContents()).join('') === '87654321');
  const boardGeo = await page.evaluate(() => {
    const b = document.querySelector('.board').getBoundingClientRect();
    const sq = [...document.querySelectorAll('.square')].map((s) => s.getBoundingClientRect());
    const out = [...document.querySelectorAll('.piece-art')].filter((img) => {
      const r = img.getBoundingClientRect();
      const s = document.querySelector(`.square[data-square="${img.parentElement.dataset.square}"]`).getBoundingClientRect();
      return r.left < s.left - 0.5 || r.right > s.right + 0.5 || r.top < s.top - 0.5 || r.bottom > s.bottom + 0.5;
    }).length;
    // commander banners hang on both sides of the board, as tall as its frame
    const fr = document.querySelector('.board-frame').getBoundingClientRect();
    const sides = [...document.querySelectorAll('.player-strip')].map((e) => e.getBoundingClientRect());
    const aligned = sides.length === 2 && sides.every((r) => Math.abs(r.bottom - fr.bottom) < 2 && r.top <= fr.top && fr.top - r.top < 8) && sides[0].right <= fr.left && sides[1].left >= fr.right;   // the rods hang a little above the frame, the fringe ends with it
    return { square: Math.abs(b.width - b.height) < 1, n: sq.length, equal: new Set(sq.map((r) => Math.round(r.width * 4))).size === 1, out, aligned, flat: getComputedStyle(document.querySelector('.board-frame')).transform === 'none' };
  });
  check('board is flat, square, 8×8 equal squares; pieces stay inside; banners hang left and right of the board, from just above its frame to its foot', boardGeo.square && boardGeo.n === 64 && boardGeo.equal && boardGeo.out === 0 && boardGeo.aligned && boardGeo.flat, JSON.stringify(boardGeo));
  check('status says "Your move" and the player strip is marked to move', (await page.locator('[data-role="status"]').textContent()) === 'Your move' && (await page.locator('.strip-player.active .turn-flag').isVisible()));
  check('empty move list says "No moves yet"', /No moves yet/.test(await page.locator('.move-list').textContent()));
  const banner = await page.evaluate(async () => {
    const ai = document.querySelector('.strip-ai'), me = document.querySelector('.strip-player');
    await Promise.all([...document.querySelectorAll('.mb-insignia, .mb-symbol, .mb-laurel')].map((i) => i.decode().catch(() => null)));
    const loaded = (i) => !!i && i.complete && i.naturalWidth > 0;
    const dock = document.querySelector('.match-panel').getBoundingClientRect(), frame = document.querySelector('.board-frame').getBoundingClientRect();
    return {
      // no small repeated flags or seals next to the long banners any more
      flags: [ai, me].every((b) => !b.querySelector('.mb-flag, .mb-seal')),
      emblems: [ai, me].every((b) => loaded(b.querySelector('.mb-symbol')) && /civilizations\/\w+\/symbol\.webp$/.test(b.querySelector('.mb-symbol').getAttribute('src')) && loaded(b.querySelector('.mring img'))),
      // both banners mirror each other: same size, same heights for every part
      mirror: (() => {
        const fr = document.querySelector('.board-frame').getBoundingClientRect();
        const parts = ['.mb-cloth', '.mb-symbol', '.mb-portrait-wrap', '.strip-text', '.mb-insignia'];
        const ra = parts.map((q) => ai.querySelector(q).getBoundingClientRect()), rb = parts.map((q) => me.querySelector(q).getBoundingClientRect());
        const same = ra.every((r, i) => Math.abs(r.top - rb[i].top) < 1.5 && Math.abs(r.height - rb[i].height) < 1.5);
        const sym = ra.every((r, i) => Math.abs((fr.left - (r.left + r.right) / 2) - ((rb[i].left + rb[i].right) / 2 - fr.right)) < 3);
        const onRod = [ai, me].every((b) => { return /banner-plain\.webp/.test(b.style.getPropertyValue('--banner-art')) && getComputedStyle(b.querySelector('.mb-banner')).borderImageSource !== 'none'; });
        return same && sym && onRod ? true : { same, sym, onRod };
      })(),
      ranks: [ai.querySelector('.mb-rank-name').textContent, me.querySelector('.mb-rank-name').textContent],
      insignia: [ai, me].every((b) => loaded(b.querySelector('.mb-insignia'))),
      dockBelow: dock.top >= frame.bottom - 1,
      theme: (() => { const sc = document.querySelector('.screen-game'), bg = getComputedStyle(document.querySelector('.mbd-cloak-l')).backgroundImage; return sc.dataset.mtheme === 'classic' && sc.dataset.hall === 'classic' && !/cloak-left/.test(bg) ? true : { m: sc.dataset.mtheme, hall: sc.dataset.hall, bg }; })(),
      tools: [...document.querySelectorAll('.mp-tools .tool-btn:not([hidden]) .tool-label')].map((e) => e.textContent.trim()).join('|'),
      titles: [...document.querySelectorAll('.match-panel .mp-title')].map((e) => e.firstChild.textContent.trim()).join('|'),
    };
  });
  check('match banners: own civilization banner and symbol in the match colours, laurel-framed portrait, rank insignia (AI by difficulty, player = Recruit), mirrored, no small flags', banner.flags && banner.emblems && banner.insignia && banner.mirror === true && ['Tactician', 'Regent', 'Sovereign'].includes(banner.ranks[0]) && banner.ranks[1] === 'Recruit', JSON.stringify(banner));
  check('the classic hall around the match: classic theme, no civilization cloaks', banner.theme === true, JSON.stringify(banner.theme));
  check('dock under the board: Move history | Captured | Undo, Redo, Hint, Flip', banner.dockBelow && banner.tools === 'Undo|Redo|Hint|Flip' && /^Move history/.test(banner.titles) && /Captured/.test(banner.titles), JSON.stringify(banner));

  // Player (white) e2 → e4.
  await page.click('.square[data-square="e2"]');
  const targets = await page.locator('.square.target').evaluateAll((els) => els.map((e) => e.dataset.square).sort());
  check('legal targets shown for e2', JSON.stringify(targets) === '["e3","e4"]', targets.join(','));
  await page.click('.square[data-square="e5"]', { force: true }); // illegal – should not move
  check('illegal square rejected', (await page.evaluate(() => window.__chess.game.engine.history().length)) === 0);
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  const movedAt = Date.now();
  check('last move highlighted', await page.locator('.square.last-to[data-square="e4"]').isVisible());

  // AI reply: never before two seconds.
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 30000, polling: 50 });
  const replyMs = Date.now() - movedAt;
  const aiMove = await page.evaluate(() => window.__chess.game.engine.history()[1].san);
  check('AI replied with a legal move after about two seconds', !!aiMove && replyMs >= 1900 && replyMs < 6000, `${aiMove} in ${replyMs} ms`);

  // An unfinished game against the computer survives a reload.
  const savedMoves = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.savedGame.v1') || 'null')?.snap.moves.join(' '));
  await page.reload();
  await page.waitForSelector('.modal .resume-offer');
  const offer = (await page.locator('.modal .resume-offer').textContent()).replace(/\s+/g, ' ');
  check('after a reload the unfinished game is offered (who, level, move)', /Unfinished game/.test(offer) && /level 1/.test(offer) && /move 1/.test(offer), offer);
  await page.click('.resume-offer [data-act="resume"]');
  await page.waitForSelector('.screen-game .piece');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2);
  check('Continue restores the same moves', savedMoves?.split(' ').length === 2 && (await page.evaluate(() => window.__chess.game.engine.history().map((m) => m.lan).join(' '))) === savedMoves, savedMoves);
  const inWorker = await page.evaluate(() => !!window.__chess.game.ai.client && !window.__chess.game.ai.client.mainThread);
  check("the game's own engine (Kale) plays from its Web Worker", inWorker);
  const hist = await page.evaluate(() => ({ row: [...document.querySelectorAll('.move-list li:first-child > span, .move-list li:first-child > button')].map((e) => e.textContent).join(' '), latest: document.querySelectorAll('.move-list .mv.latest').length, latestText: document.querySelector('.move-list .mv.latest')?.textContent }));
  check('move history shows "1. e4 <reply>" with the latest move highlighted', hist.row?.startsWith('1. e4 ') && hist.latest === 1 && hist.latestText === aiMove, JSON.stringify(hist));
  await page.click('[data-act="flip"]');
  const flipped = await page.evaluate(() => ({ ranks: [...document.querySelectorAll('.coords-ranks span')].map((e) => e.textContent).join(''), files: [...document.querySelectorAll('.coords-files span')].map((e) => e.textContent).join(''), playerTop: document.querySelector('.strip-player').getBoundingClientRect().right <= document.querySelector('.board').getBoundingClientRect().left, a1Top: document.querySelector('.square[data-square="a1"]').getBoundingClientRect().top < document.querySelector('.square[data-square="a8"]').getBoundingClientRect().top, pressed: document.querySelector('[data-act="flip"]').getAttribute('aria-pressed') }));
  check('Flip board turns coordinates, squares and swaps the banners', flipped.ranks === '12345678' && flipped.files === 'hgfedcba' && flipped.playerTop && flipped.a1Top && flipped.pressed === 'true', JSON.stringify(flipped));
  await page.click('.square[data-square="d2"]');
  const flippedTargets = await page.locator('.square.target').evaluateAll((els) => els.map((e) => e.dataset.square).sort());
  check('moves still work on the flipped board', JSON.stringify(flippedTargets) === '["d3","d4"]', flippedTargets.join(','));
  await page.click('.square[data-square="d2"]');
  await page.click('[data-act="flip"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/03-game.png` });

  // Back to the main menu (game in progress → confirmation dialog).
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.modal .confirm');
  check('leaving a game asks for confirmation', true);
  await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.screen-menu');

  // Fresh game as black vs Hard: board must be flipped and AI moves first.
  await page.click('[data-act="play"]');
  await page.click('[data-seg="color"][data-value="b"]');
  await page.click('[data-seg="difficulty"][data-value="hard"]');
  await page.click(`.civ-card[data-group="aiCiv"][data-civ="${(await prof()).civ}"]`);
  await page.click('[data-act="start"]');
  await page.waitForSelector('.screen-game .piece');
  check('board flipped for black (ranks 1→8 top-down)', (await page.locator('.coords-ranks span').allTextContents()).join('') === '12345678');
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 1, null, { timeout: 30000 });
  check('AI (white) opened the game', true, await page.evaluate(() => window.__chess.game.engine.history()[0].san));
  const frames = await page.evaluate(() => ({
    white: document.querySelectorAll('.piece[data-piece^="w"] .piece-art').length,
    black: document.querySelectorAll('.piece[data-piece^="b"] .piece-art').length,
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
  await page.click('[data-act="match-menu"]');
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
  await page.click('.square[data-square="b7"]');
  await page.click('.square[data-square="b8"]');
  await page.waitForSelector('.promotion-option');
  check('promotion dialog offers 4 pieces', (await page.locator('.promotion-option').count()) === 4);
  const promo = await page.evaluate(() => [...document.querySelectorAll('.promotion-option img')].map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
  check('promotion window draws the chosen set (white queen/rook/bishop/knight, loaded)', promo.length === 4 && promo.every((x) => x.ok && x.src.includes(`/pieces/${SET}/white/`)) && promo[3].src === pickerArt.wn, JSON.stringify(promo));
  await page.screenshot({ path: `${OUT}/05-promotion.png` });
  await page.click('.promotion-option[data-piece="q"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const resultText = await page.locator('.modal .result h2').textContent();
  check('promotion to queen delivers mate → the result names the winner', resultText === (await page.locator('.strip-player .strip-name').textContent()), resultText);
  check('result shows reason + move count', /Checkmate/.test(await page.locator('.result-reason').textContent()) && /Total moves/.test(await page.locator('.result-moves').textContent()));
  const shortRw = await page.locator('.modal .reward-list').textContent();
  check('a one-move win gives no game points (too short), and says so', /Too short for game points/.test(shortRw), shortRw);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/06-result.png` });
  await page.click('[data-act="again"]');
  await page.waitForFunction(() => document.querySelectorAll('.piece').length === 32 && !document.querySelector('.modal'));
  check('Play Again restarts with 32 pieces', true);

  // Mobile layout.
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await mobile.addInitScript(() => localStorage.setItem('chess-civilizations.profile.v1', JSON.stringify({ version: 1, username: 'Mobile', civ: 'turkish', onboarded: true, xp: 0, stats: {}, history: [] })));
  await mobile.goto(URL);
  await mobile.click('[data-act="play"]');
  await mobile.click('[data-act="start"]');
  await mobile.waitForSelector('.screen-game .piece');
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('mobile: no horizontal overflow', overflow <= 0, `${overflow}px`);
  const mob = await mobile.evaluate(() => { const a = document.querySelector('.strip-ai').getBoundingClientRect(), b = document.querySelector('.board-frame').getBoundingClientRect(), p = document.querySelector('.strip-player').getBoundingClientRect(); return { above: a.bottom <= b.top + 1, below: p.top >= b.bottom - 1 }; });
  check('mobile: banners become strips above and below the board', mob.above && mob.below, JSON.stringify(mob));
  check('English UI text', (await mobile.locator('[data-act="restart"]').textContent()).trim() === 'Restart');
  await mobile.waitForTimeout(900);
  await mobile.screenshot({ path: `${OUT}/07-mobile.png`, fullPage: true });
  const legacySet = await mobile.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).look?.pieces, imgs: [...document.querySelectorAll('.board .piece img')].filter((i) => i.getAttribute('src').includes('/pieces/ivory-ebony/')).length }));
  check('an older profile without a piece set plays with Ivory & Ebony', legacySet.imgs === 32, JSON.stringify(legacySet));
  // mobile ready screen: the three set cards stack (full width) instead of shrinking
  const mready = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1 });
  await mready.goto(URL);
  await enterAsGuest(mready);
  await mready.fill('#profile-username', 'Phone');
  await mready.click('[data-act="create"]');
  await mready.waitForSelector('.sf-sets-grid');
  const stack = await mready.evaluate(() => { const r = [...document.querySelectorAll('.sf-set')].map((c) => c.getBoundingClientRect()); const g = document.querySelector('.sf-sets-grid').getBoundingClientRect(); return { tops: r.map((x) => Math.round(x.top)), widths: r.map((x) => Math.round(x.width)), grid: Math.round(g.width), overflow: document.documentElement.scrollWidth - window.innerWidth }; });
  check('mobile ready screen: set cards stack full width, no horizontal overflow', stack.tops[0] < stack.tops[1] && stack.tops[1] < stack.tops[2] && stack.widths.every((w) => w === stack.grid) && stack.overflow <= 0, JSON.stringify(stack));
  await mready.screenshot({ path: `${OUT}/00-setup-ready-mobile.png`, fullPage: true });
  await mready.close();

  // Civilization art: every portrait, banner and scene comes from the real files.
  const art = await page.evaluate(async (SET) => {
    const pieces = [...document.querySelectorAll('.piece .piece-art')];
    const loaded = (img) => img.complete && img.naturalWidth > 0;
    return {
      pieces: pieces.length,
      starter: pieces.filter((i) => i.closest('.piece').classList.contains('starter') && i.getAttribute('src').includes(`/pieces/${SET}/`) && loaded(i)).length,
      kings: [...document.querySelectorAll('.board .piece')].filter((e) => /king/.test(e.querySelector('img').getAttribute('src'))).map((e) => e.querySelector('img').getAttribute('src')),
      knights: [...new Set([...document.querySelectorAll('.board .piece img')].map((i) => i.getAttribute('src')).filter((s) => /knight/.test(s)))],
      portraits: [...document.querySelectorAll('.strip-avatar .mring img')].filter((i) => /\/(civilizations\/\w+\/(portrait-(man|woman)|emblem)|avatars\/[\w-]+)\.webp$/.test(i.getAttribute('src')) && loaded(i)).length,
      ring: [...document.querySelectorAll('.strip-avatar .mring')].filter((r) => /frame-ring/.test(getComputedStyle(r, '::after').backgroundImage)).length,
    };
  }, SET);
  check('board uses the chosen starter set on all 32 pieces; both banners show a portrait in the engraved ring', art.pieces === 32 && art.starter === 32 && art.portraits === 2 && art.ring === 2, JSON.stringify(art));
  check('match king and knight are the same images as the picker preview (both colours)', art.kings.includes(pickerArt.wk) && art.kings.includes(pickerArt.bk) && art.knights.includes(pickerArt.wn) && art.knights.includes(pickerArt.bn), JSON.stringify({ art, pickerArt }));
  // Statistics come from the real result above (abandoned games are not counted).
  await page.evaluate(() => window.__chess.game.abandon());
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
  const leave = page.locator('.modal [data-v="1"]');
  if (await leave.count()) await leave.click();
  await page.waitForSelector('.screen-menu');
  await page.click('.mm-avatar');
  await mode('stats');
  await page.waitForSelector('.pf-stats');
  const stats = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-stat]')].map((e) => [e.dataset.stat, e.querySelector('b').textContent])));
  const rows = await page.locator('.history-table tbody tr').count();
  const pNow = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')));
  check('statistics record the completed matches (Single win, VS win, one-move win); abandoned games are not counted', stats['stats.matches'] === '3' && stats['stats.victories'] === '3' && stats['stats.checkmates'] === '3' && stats['stats.winRate'] === '100%' && rows === 3, JSON.stringify(stats) + ` rows=${rows}`);
  const modesCol = await page.evaluate(() => [...document.querySelectorAll('.history-table tbody tr')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  check('history names the mode and the game points of each match', modesCol.some((r) => /Vs computer/.test(r) && /\+15/.test(r)) && modesCol.some((r) => /Local Match/.test(r) && /\+6/.test(r)), JSON.stringify(modesCol));
  const total = pNow.progress.points.tutorial + pNow.progress.points.single + pNow.progress.points.vs;
  check('game points are kept per mode; the level comes from their total', pNow.progress.points.tutorial === 20 && pNow.progress.points.single === 15 && pNow.progress.points.vs === 6 && pNow.xp === total, JSON.stringify(pNow.progress.points));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/09-statistics.png` });
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');

  // Layout at several resolutions: nothing overflows horizontally.
  const sizes = [[1920, 1080], [1280, 720], [1024, 768], [768, 1024], [390, 844]];
  const overflowing = [];
  for (const [w, hgt] of sizes) {
    await page.setViewportSize({ width: w, height: hgt });
    for (const where of ['menu', 'profile']) {
      if (where === 'profile') { await page.click('.mm-avatar'); await page.click('.w-toggle [data-mode="appearance"]'); }
      await page.waitForTimeout(250);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (o > 0) overflowing.push(`${w}x${hgt} ${where} +${o}`);
      if (where === 'profile') { await page.click('[data-act="close"]'); await page.waitForSelector('.screen-menu'); }
    }
  }
  check('menu & profile fit 1920×1080 … 390×844 without overflow', overflowing.length === 0, overflowing.join(', '));
  await page.setViewportSize({ width: 1366, height: 860 });

  // Reset wipes the profile and restarts the first-time flow.
  await page.click('.mm-avatar');
  await page.click('[data-act="reset"]');
  await page.click('.modal [data-v="1"]');
  await enterAsGuest(page);
  check('reset returns to profile creation', true);
  await page.fill('#profile-username', 'Tester');
  await page.click('[data-act="create"]');
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.screen-menu');

  // All 16 player/opponent civilization combinations start a game with 32 real-portrait pieces.
  let combos = 0;
  for (const pc of ['turkish', 'japanese', 'egyptian', 'roman']) {
    await playAs(page, pc, URL);
    for (const ac of ['turkish', 'japanese', 'egyptian', 'roman']) {
      await page.click('[data-act="play"]');
      await page.click(`.civ-card[data-group="aiCiv"][data-civ="${ac}"]`);
      await page.click('[data-act="start"]');
      await page.waitForSelector('.screen-game .piece');
      const n = await page.evaluate(([p, a]) => {
        const pieces = document.querySelectorAll('.board .piece').length;
        return pieces === 32 && document.querySelector('.strip-player').dataset.civ === p && document.querySelector('.strip-ai').dataset.civ === a ? 32 : pieces;
      }, [pc, ac]);
      if (n === 32) combos++;
      await page.evaluate(() => window.__chess.game.abandon());
      await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
      const confirmBtn = page.locator('.modal [data-v="1"]');
      if (await confirmBtn.count()) await confirmBtn.click();
      await page.waitForSelector('.screen-menu');
    }
  }
  check('all 16 army combinations start with 32 pieces and the right banners', combos === 16, `${combos}/16`);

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
