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

  // ── First-time player: 1 Civilization → 2 Identity → ready ──
  await page.goto(URL);
  await page.waitForSelector('.setup-flow');
  check('first launch opens the two-step setup', (await page.locator('.sf-stepper li:not(.sf-sep)').count()) === 2);
  check('step 1 lists exactly 4 equal civilization cards', await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.civ-choice')];
    const sizes = new Set(cards.map((c) => `${c.offsetWidth}x${c.offsetHeight}`));
    const inside = cards.every((c) => c.getBoundingClientRect().right <= innerWidth && c.getBoundingClientRect().left >= 0);
    return cards.length === 4 && sizes.size === 1 && inside;
  }));
  await page.click('[data-civ-pick="japanese"]');
  const civStep = await page.evaluate(() => ({
    checked: document.querySelector('.civ-choice[aria-checked="true"]')?.dataset.civPick,
    row: [...document.querySelectorAll('.piece-row img')].map((i) => i.getAttribute('src')),
    board: [...document.querySelectorAll('.sf-detail .match-preview .piece img, .sf-detail .match-preview img')].map((i) => i.getAttribute('src')).filter((x) => /pieces\//.test(x)).length,
    portraits: document.querySelectorAll('.setup-flow .portrait').length,
  }));
  check('civ detail shows the real Japanese game pieces (both colours) and a mini board', civStep.checked === 'japanese' && civStep.row.length === 12 && civStep.row.every((x) => /pieces\/japanese\/(white|black)\//.test(x)) && civStep.board >= 20 && civStep.portraits === 0, JSON.stringify({ ...civStep, row: civStep.row.length }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/00-setup-civ.png` });
  await page.click('[data-act="next"]');
  await page.waitForSelector('#profile-username');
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
  const jp = await page.evaluate(() => [...document.querySelectorAll('.avatar-choice[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Japan offers its 4 profile photos (+ emblem)', JSON.stringify(jp) === '["japanese-1","japanese-2","japanese-3","japanese-4"]' && (await page.locator('.avatar-choice[data-avatar=""]').count()) === 1, JSON.stringify(jp));
  await page.click('.avatar-choice[data-avatar="japanese-4"]');
  check('chosen photo appears in the live preview', /avatars\/japanese\/avatar-4\.webp$/.test(await page.locator('.sf-preview .pframe img').getAttribute('src')));
  // Back keeps name and avatar; switching civ replaces an incompatible avatar and says so.
  await page.fill('#profile-username', 'Commander Ada');
  await page.click('[data-act="back"]');
  await page.click('[data-civ-pick="roman"]');
  await page.click('[data-act="next"]');
  const swapped = await page.evaluate(() => ({ name: document.querySelector('#profile-username').value, sel: document.querySelector('.avatar-choice.selected')?.dataset.avatar, notice: document.querySelector('.sf-notice')?.textContent ?? '' }));
  check('back keeps the name; civ change switches to a Roman avatar with a visible notice', swapped.name === 'Commander Ada' && swapped.sel === 'roman-1' && /Rome/.test(swapped.notice), JSON.stringify(swapped));
  check('nothing is stored before "Create profile"', await page.evaluate(() => !JSON.parse(localStorage.getItem('chess-civilizations.profile.v1') || '{}').onboarded));
  await page.click('.sf-stepper [data-goto="0"]');
  await page.click('[data-civ-pick="japanese"]');
  await page.click('[data-act="next"]');
  await page.click('.avatar-choice[data-avatar="japanese-4"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/00-setup-identity.png` });
  // Double click must save exactly once.
  let saves = 0;
  await page.exposeFunction('__countSave', () => saves++);
  await page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'chess-civilizations.profile.v1') window.__countSave(); return o.call(this, k, v); }; });
  await page.dblclick('[data-act="create"]');
  await page.waitForSelector('.sf-ready');
  await page.waitForTimeout(100);
  check('"Create profile" saves once even on double click', saves === 1, `saves=${saves}`);
  check('ready screen offers Start a match and Customize appearance', (await page.locator('.sf-ready [data-act="play"]').count()) === 1 && (await page.locator('.sf-ready [data-act="customize"]').count()) === 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/00-setup-ready.png` });
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.screen-menu');

  // ── Main menu ──
  const menu = await page.evaluate(() => ({
    nav: [...document.querySelectorAll('.menu-nav .btn')].map((b) => b.textContent.trim()),
    card: document.querySelector('.profile-card')?.textContent.replace(/\s+/g, ' ').trim(),
    civ: document.querySelector('.civ-panel-name')?.textContent,
    banners: document.querySelectorAll('.menu-layout .banner-hang').length,
    portraits: document.querySelectorAll('.screen-menu .portrait').length,
    carousel: document.querySelectorAll('.crest-item, .civ-gallery').length,
  }));
  check('menu profile card shows the Japanese photo', /avatar-4\.webp$/.test(await page.locator('.profile-card .pframe img').getAttribute('src')));
  check('main menu: PLAY, PROFILE, SETTINGS', JSON.stringify(menu.nav) === '["Play","Profile","Settings"]', JSON.stringify(menu.nav));
  check('profile card shows name, level and title', /Commander Ada/.test(menu.card) && /Level 1/.test(menu.card) && /Recruit/.test(menu.card), menu.card);
  check('active civilization panel shows only the chosen civ (one banner, no carousel/portraits)', menu.civ === 'Japan' && menu.banners === 1 && menu.carousel === 0 && menu.portraits === 0, JSON.stringify(menu));
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/01-menu.png` });

  // ── Profile: tabs, save, cancel, persistence ──
  await page.click('.profile-card');
  await page.waitForSelector('.screen-profile');
  const tabs = [];
  for (const tab of ['overview', 'civilizations', 'avatars', 'statistics']) {
    await page.click(`[data-tab="${tab}"]`);
    const len = (await page.locator('.profile-content').textContent()).trim().length;
    tabs.push(`${tab}:${len}`);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${OUT}/08-profile-${tab}.png` });
  }
  check('Save Profile is disabled while nothing changed', await page.locator('[data-role="save"]').isDisabled());
  const scrollers = await page.evaluate(() => { const c = document.querySelector('.profile-content'); return { h: c.scrollWidth - c.clientWidth, nested: [...document.querySelectorAll('.screen *')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length }; });
  check('profile: no horizontal scrollbar and no nested scroll areas', scrollers.h <= 0 && scrollers.nested === 0, JSON.stringify(scrollers));
  check('all 4 profile tabs render content', tabs.every((t) => +t.split(':')[1] > 40), tabs.join(' '));
  // Civilizations tab: the set is shown as a collector's showcase, not on a board.
  await page.click('[data-tab="civilizations"]');
  const show1 = await page.evaluate(() => ({ board: document.querySelectorAll('.profile-content .board, .profile-content .piece-row').length, slots: [...document.querySelectorAll('.ss-slot img')].map((i) => i.getAttribute('src').replace(/.*pieces\//, '')), feat: document.querySelector('.ss-piece')?.getAttribute('src').replace(/.*pieces\//, ''), name: document.querySelector('.ss-name')?.textContent }));
  await page.click('[data-show-color="b"]');
  await page.click('[data-show-role="n"]');
  const show2 = await page.evaluate(() => ({ feat: document.querySelector('.ss-piece').getAttribute('src').replace(/.*pieces\//, ''), name: document.querySelector('.ss-name').textContent, on: document.querySelector('.ss-slot.on').dataset.showRole, slots: [...document.querySelectorAll('.ss-slot img')].every((i) => /\/black\//.test(i.getAttribute('src'))) }));
  check('Civilizations tab shows the set on a shelf (no board) and features a piece', show1.board === 0 && show1.slots.length === 6 && show1.slots.every((x) => x.startsWith('japanese/white/')) && show1.feat === 'japanese/white/king.webp' && show1.name === 'Shogun', JSON.stringify(show1));
  check('showcase switches to the obsidian set and features the chosen piece', show2.feat === 'japanese/black/knight.webp' && show2.name === 'Samurai Cavalry' && show2.on === 'n' && show2.slots, JSON.stringify(show2));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08g-civ-showcase.png` });

  // ── civilization boards (Japan): own boards first, applied as a painted board ──
  await page.click('[data-act="appearance"]');
  await page.click('[data-cat="board"]');
  const jpBoards = await page.evaluate(() => [...document.querySelectorAll('.ap-card[data-board]')].map((b) => b.dataset.board));
  check('Japan is offered its own 2 boards and the shared one (no other civilization\'s boards)', JSON.stringify(jpBoards) === '["japanese-washi","japanese-indigo","marble-walnut"]', JSON.stringify(jpBoards));
  await page.click('.ap-card[data-board="japanese-indigo"]');
  const boardArt = await page.evaluate(() => { const f = document.querySelector('.ap-stage .board-frame'); return { art: f.classList.contains('has-art'), img: getComputedStyle(f, '::before').borderImageSource, sq: getComputedStyle(document.querySelector('.ap-stage .square.dark')).backgroundImage }; });
  check('choosing Indigo Sun draws the painted board (frame + squares from the image)', boardArt.art && /japanese-indigo\.webp/.test(boardArt.img) && boardArt.sq === 'none', JSON.stringify(boardArt));
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-profile');
  // ── Appearance editor: draft, save, cancel, locked rewards ──
  await page.click('[data-act="appearance"]');
  await page.waitForSelector('.appearance');
  check('appearance editor: 4 categories, Save disabled while clean', (await page.locator('.ap-tab').count()) === 4 && (await page.locator('[data-act="save"]').isDisabled()));
  check('pieces preview uses the real board with the collector pieces', await page.evaluate(() => [...document.querySelectorAll('.ap-stage img')].filter((i) => /pieces\/japanese\//.test(i.getAttribute('src'))).length >= 20));
  await page.click('[data-cat="hall"]');
  const backgrounds = await page.evaluate(() => [...document.querySelectorAll('.ap-card[data-bg]')].map((b) => b.dataset.bg));
  check('Japan is offered its own 2 halls first, then the 5 shared ones (no other civilization\'s halls)', JSON.stringify(backgrounds) === '["sakura-garden","castle-rain","celestial-hall","knights-gambit","window-of-dawn","clockwork-board","storm-of-kings"]', JSON.stringify(backgrounds));
  // own hall: preview, save, applied to the hall behind the menu
  check('a new Japanese profile starts in its own hall (Sakura Garden)', (await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).backgroundId)) === 'sakura-garden');
  await page.click('.ap-card[data-bg="castle-rain"]');
  check('choosing Castle in the Rain previews it', /castle-rain/.test(await page.evaluate(() => document.querySelector('.ap-stage .match-preview').style.backgroundImage)));
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08h-civ-halls.png` });
  // switching to Rome swaps the Japanese hall for a Roman one, with a notice
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-profile');
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="roman"]');
  const swapNote = await page.locator('.toast').last().textContent();
  await page.click('[data-act="save"]');
  await page.waitForTimeout(300);
  const romeHall = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).backgroundId);
  const romeBoard = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).boardId);
  check('changing civilization replaces its own hall and board with the new civilization\'s and says so', romeHall === 'forum-night' && romeBoard === 'roman-mosaic' && /Forum by Moonlight/.test(swapNote) && /Forum Mosaic/.test(swapNote), `${romeHall} ${romeBoard} "${swapNote}"`);
  await page.click('[data-act="appearance"]');
  await page.click('[data-cat="hall"]');
  const romeList = await page.evaluate(() => [...document.querySelectorAll('.ap-card[data-bg]')].map((b) => b.dataset.bg));
  check('Rome sees only Roman and shared halls', romeList.slice(0, 2).join() === 'forum-night,colosseum' && !romeList.some((x) => ['sakura-garden', 'castle-rain', 'steppe-dawn', 'khagan-court', 'nile-moon', 'giza-dusk'].includes(x)), romeList.join());
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-profile');
  // back to Japan for the rest of the run
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="japanese"]');
  await page.click('[data-act="save"]');
  await page.waitForTimeout(300);
  await page.click('[data-act="appearance"]');
  await page.click('[data-cat="hall"]');
  await page.click('.ap-card[data-bg="storm-of-kings"]');
  check('choosing a hall previews it behind the board', /storm-of-kings/.test(await page.evaluate(() => document.querySelector('.ap-stage .match-preview').style.backgroundImage)));
  await page.click('[data-act="cancel"]');
  const cm = page.locator('.modal [data-v="1"]');
  if (await cm.count()) await cm.click();
  await page.waitForSelector('.screen-profile');
  check('cancel keeps the last saved hall', await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).backgroundId !== 'storm-of-kings'));
  await page.click('[data-act="appearance"]');
  await page.click('[data-cat="hall"]');
  await page.click('.ap-card[data-bg="storm-of-kings"]');
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  check('Save disables again after saving', await page.locator('[data-act="save"]').isDisabled());
  await page.click('[data-cat="adornments"]');
  const ranks = await page.evaluate(() => { document.querySelector('.ap-rewards')?.setAttribute('open', ''); return [...document.querySelectorAll('.ap-card[data-title-pick] svg.rank-insignia')].map((svg) => svg.innerHTML.replace(/\s+/g, ' ')); });
  check('all 8 ranks have their own distinct insignia', ranks.length === 8 && new Set(ranks).size === 8, `${new Set(ranks).size}/${ranks.length} distinct`);
  const lockedFrame = page.locator('.ap-card.locked[data-frame]').first();
  await lockedFrame.click();
  const locked = await page.evaluate(() => ({ prev: document.querySelectorAll('.ap-card.previewing').length, badge: document.querySelector('.ap-stage .pcard-badge')?.textContent ?? '', cond: document.querySelector('.ap-card.locked .state-tag.locked')?.textContent ?? '' }));
  check('a locked frame can be previewed (with its unlock condition) but not saved', locked.prev === 1 && /Previewing/.test(locked.badge) && /Unlocks at level/.test(locked.cond) && (await page.locator('[data-act="save"]').isDisabled()), JSON.stringify(locked));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08f-appearance-adornments.png` });
  await page.click('[data-act="cancel"]');
  if (await cm.count()) await cm.click();
  await page.waitForSelector('.screen-profile');
  check('locked frame was not stored', await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).frameId === 'iron'));
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  const hall1 = await page.evaluate(() => ({ bg: document.querySelector('.hall').dataset.hallBg, img: document.querySelector('.hall-img').getAttribute('src'), fx: !!document.querySelector('.hall-fx') }));
  check('chosen background is applied to the hall (no celestial-only effects)', hall1.bg === 'storm-of-kings' && /storm-of-kings\.webp$/.test(hall1.img) && !hall1.fx, JSON.stringify(hall1));
  await page.reload();
  await page.waitForSelector('.screen-menu');
  check('appearance persists after reload', await page.evaluate(() => document.querySelector('.hall').dataset.hallBg === 'storm-of-kings'));
  // Background back to default for the remaining screenshots.
  await page.click('[data-act="profile"]');
  await page.click('[data-act="appearance"]');
  await page.click('[data-cat="hall"]');
  await page.click('.ap-card[data-bg="celestial-hall"]');
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-profile');
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="egyptian"]');
  check('unsaved changes are flagged', /Unsaved/.test(await page.locator('[data-role="dirty"]').textContent()));
  await page.click('[data-act="cancel"]');
  await page.waitForSelector('.modal .confirm');
  await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.screen-menu');
  check('cancel discards the change', (await page.locator('.civ-panel-name').textContent()) === 'Japan');
  await page.click('[data-act="profile"]');
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="egyptian"]');
  await page.click('[data-tab="overview"]');
  await page.fill('#profile-username', 'Ada of Thebes');
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.reload();
  await page.waitForSelector('.screen-menu');
  check('switching to Egypt replaces the Japanese photo with an Egyptian one', /avatars\/egyptian\/avatar-1\.webp$/.test(await page.locator('.profile-card .pframe img').getAttribute('src')));
  await page.click('[data-act="profile"]');
  await page.click('[data-tab="avatars"]');
  const eg = await page.evaluate(() => [...document.querySelectorAll('.avatar-choice[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Egypt offers its 4 profile photos (and no Japanese ones)', JSON.stringify(eg) === '["egyptian-1","egyptian-2","egyptian-3","egyptian-4"]', JSON.stringify(eg));
  await page.click('.avatar-choice[data-avatar="egyptian-3"]');
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08b-egypt-avatars.png` });
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  check('chosen Egyptian photo is saved and shown on the menu card', /avatars\/egyptian\/avatar-3\.webp$/.test(await page.locator('.profile-card .pframe img').getAttribute('src')));
  await page.click('[data-act="profile"]');
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="roman"]');
  await page.click('[data-tab="avatars"]');
  const ro = await page.evaluate(() => [...document.querySelectorAll('.avatar-choice[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Rome offers its 4 profile photos', JSON.stringify(ro) === '["roman-1","roman-2","roman-3","roman-4"]', JSON.stringify(ro));
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="turkish"]');
  await page.click('[data-tab="avatars"]');
  const tr = await page.evaluate(() => [...document.querySelectorAll('.avatar-choice[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Türks offer their 4 profile photos', JSON.stringify(tr) === '["turkish-1","turkish-2","turkish-3","turkish-4"]', JSON.stringify(tr));
  await page.click('.avatar-choice[data-avatar="turkish-4"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08d-turks-avatars.png` });
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="roman"]');
  await page.click('[data-tab="avatars"]');
  await page.click('.avatar-choice[data-avatar="roman-2"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08c-rome-avatars.png` });
  await page.click('[data-tab="civilizations"]');
  await page.click('[data-civ-pick="egyptian"]');
  await page.click('[data-act="save"]');
  await page.waitForSelector('.toast');
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  check('saved profile reloads automatically (no onboarding again)', (await page.locator('.civ-panel-name').textContent()) === 'Egypt' && /Ada of Thebes/.test(await page.locator('.profile-card').textContent()));

  // Settings round trip.
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.screen-settings');
  check('settings screen has 6 options (incl. sound pack and battle cries)', (await page.locator('.setting').count()) === 6);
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
  const setupLayout = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const firstPanel = [...document.querySelectorAll('.army')[0].querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const cols = new Set(firstPanel.map((r) => Math.round(r.left))).size;
    const rows = new Set(firstPanel.map((r) => Math.round(r.top))).size;
    const clipped = [...document.querySelectorAll('.civ-name, .civ-tag, .army-head h3, .seg-title')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
    return { minW: Math.round(Math.min(...cards.map((r) => r.width))), cols, rows, clipped };
  });
  check('setup: civilizations listed one under another (no collapse, no clipped text)', setupLayout.minW >= 200 && setupLayout.cols === 1 && setupLayout.rows === 4 && setupLayout.clipped === 0, JSON.stringify(setupLayout));
  check('setup: side and difficulty share one panel, separated by a divider', (await page.locator('.setup-options > .option-group').count()) === 2 && (await page.locator('.setup-options > .option-divider').count()) === 1);
  check('selected civ is highlighted', await page.locator('.civ-card.selected[data-group="playerCiv"][data-civ="egyptian"]').isVisible());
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
    const widths = [...document.querySelectorAll('.player-strip, .board-frame')].map((e) => Math.round(e.getBoundingClientRect().width));
    return { square: Math.abs(b.width - b.height) < 1, n: sq.length, equal: new Set(sq.map((r) => Math.round(r.width * 4))).size === 1, out, aligned: new Set(widths).size === 1, flat: getComputedStyle(document.querySelector('.board-frame')).transform === 'none' };
  });
  check('board is flat, square, 8×8 equal squares; pieces stay inside; strips align with the board', boardGeo.square && boardGeo.n === 64 && boardGeo.equal && boardGeo.out === 0 && boardGeo.aligned && boardGeo.flat, JSON.stringify(boardGeo));
  check('status says "Your move" and the player strip is marked to move', (await page.locator('[data-role="status"]').textContent()) === 'Your move' && (await page.locator('.strip-player.active .turn-flag').isVisible()));
  check('empty move list invites the first move', /Make your first move/.test(await page.locator('.move-list').textContent()));

  // Player (white) e2 → e4.
  await page.click('.square[data-square="e2"]');
  const targets = await page.locator('.square.target').evaluateAll((els) => els.map((e) => e.dataset.square).sort());
  check('legal targets shown for e2', JSON.stringify(targets) === '["e3","e4"]', targets.join(','));
  await page.click('.square[data-square="e5"]', { force: true }); // illegal – should not move
  check('illegal square rejected', (await page.evaluate(() => window.__chess.game.engine.history().length)) === 0);
  await page.click('.square[data-square="e2"]');
  await page.click('.square[data-square="e4"]');
  check('last move highlighted', await page.locator('.square.last-to[data-square="e4"]').isVisible());

  // AI reply.
  await page.waitForFunction(() => window.__chess.game.engine.history().length === 2, null, { timeout: 30000 });
  const aiMove = await page.evaluate(() => window.__chess.game.engine.history()[1].san);
  check('AI replied with a legal move', !!aiMove, aiMove);
  const fallback = await page.evaluate(() => window.__chess.game.aiUsesFallback);
  check('Stockfish engine in use (not fallback)', !fallback);
  const hist = await page.evaluate(() => ({ row: [...document.querySelectorAll('.move-list li:first-child > span')].map((e) => e.textContent).join(' '), latest: document.querySelectorAll('.move-list .mv.latest').length, latestText: document.querySelector('.move-list .mv.latest')?.textContent }));
  check('move history shows "1. e4 <reply>" with the latest move highlighted', hist.row?.startsWith('1. e4 ') && hist.latest === 1 && hist.latestText === aiMove, JSON.stringify(hist));
  await page.click('[data-act="flip"]');
  const flipped = await page.evaluate(() => ({ ranks: [...document.querySelectorAll('.coords-ranks span')].map((e) => e.textContent).join(''), files: [...document.querySelectorAll('.coords-files span')].map((e) => e.textContent).join(''), playerTop: document.querySelector('.strip-player').getBoundingClientRect().top < document.querySelector('.board').getBoundingClientRect().top, a1Top: document.querySelector('.square[data-square="a1"]').getBoundingClientRect().top < document.querySelector('.square[data-square="a8"]').getBoundingClientRect().top, pressed: document.querySelector('[data-act="flip"]').getAttribute('aria-pressed') }));
  check('Flip board turns coordinates, squares and strips', flipped.ranks === '12345678' && flipped.files === 'hgfedcba' && flipped.playerTop && flipped.a1Top && flipped.pressed === 'true', JSON.stringify(flipped));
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
  await page.click('.civ-card[data-group="playerCiv"][data-civ="roman"]');
  await page.click('.civ-card[data-group="aiCiv"][data-civ="roman"]');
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
  await page.screenshot({ path: `${OUT}/05-promotion.png` });
  await page.click('.promotion-option[data-piece="q"]');
  await page.waitForSelector('.modal .result', { timeout: 15000 });
  const resultText = await page.locator('.modal .result h2').textContent();
  check('promotion to queen delivers mate → Victory screen', resultText === 'Victory', resultText);
  check('result shows reason + move count', /Checkmate/.test(await page.locator('.result-reason').textContent()) && /Total moves/.test(await page.locator('.result-moves').textContent()));
  check('result shows the XP earned', /\+\d+ XP/.test(await page.locator('.result-xp').textContent()), await page.locator('.result-xp').textContent());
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
  check('English UI text', (await mobile.locator('[data-act="restart"]').textContent()).trim() === 'Restart');
  await mobile.waitForTimeout(900);
  await mobile.screenshot({ path: `${OUT}/07-mobile.png`, fullPage: true });

  // Civilization art: every portrait, banner and scene comes from the real files.
  const art = await page.evaluate(async () => {
    const pieces = [...document.querySelectorAll('.piece .piece-art')];
    const loaded = (img) => img.complete && img.naturalWidth > 0;
    return {
      pieces: pieces.length,
      classic: pieces.filter((i) => /\/pieces\/(turkish|japanese|egyptian|roman)\/(white|black)\/(king|queen|bishop|knight|rook|pawn)\.webp$/.test(i.getAttribute('src')) && loaded(i)).length,
      portraits: [...document.querySelectorAll('.strip-avatar img')].filter((i) => /\/(pieces\/\w+\/(white|black)\/bust|avatars)\//.test(i.getAttribute('src')) && loaded(i)).length,
    };
  });
  check('board uses the civilization character pieces (per civ & side); player strips show the avatar or a bust from the set', art.pieces === 32 && art.classic === 32 && art.portraits === 2, JSON.stringify(art));
  // Statistics come from the real result above (abandoned games are not counted).
  await page.evaluate(() => window.__chess.game.abandon());
  await page.click('[data-act="match-menu"]');
  await page.click('[data-act="menu"]');
  const leave = page.locator('.modal [data-v="1"]');
  if (await leave.count()) await leave.click();
  await page.waitForSelector('.screen-menu');
  await page.click('[data-act="profile"]');
  await page.click('[data-tab="statistics"]');
  const stats = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-stat]')].map((e) => [e.dataset.stat, e.querySelector('b').textContent])));
  const rows = await page.locator('.history-table tbody tr').count();
  check('statistics record exactly the completed match', stats['stats.matches'] === '1' && stats['stats.victories'] === '1' && stats['stats.checkmates'] === '1' && stats['stats.winRate'] === '100%' && +stats['stats.xp'] > 0 && rows === 1, JSON.stringify(stats) + ` rows=${rows}`);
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
      if (where === 'profile') { await page.click('[data-act="profile"]'); await page.click('[data-tab="civilizations"]'); }
      await page.waitForTimeout(250);
      const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (o > 0) overflowing.push(`${w}x${hgt} ${where} +${o}`);
      if (where === 'profile') { await page.click('[data-act="close"]'); await page.waitForSelector('.screen-menu'); }
    }
  }
  check('menu & profile fit 1920×1080 … 390×844 without overflow', overflowing.length === 0, overflowing.join(', '));
  await page.setViewportSize({ width: 1366, height: 860 });

  // Reset wipes the profile and restarts the first-time flow.
  await page.click('[data-act="profile"]');
  await page.click('[data-act="reset"]');
  await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.setup-flow');
  check('reset returns to profile creation', true);
  await page.click('[data-act="next"]');
  await page.fill('#profile-username', 'Tester');
  await page.click('[data-act="create"]');
  await page.click('[data-act="menu"]');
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
        const ws = [...document.querySelectorAll('.piece[data-piece^="w"]')].filter((e) => e.dataset.civ === p).length;
        const bs = [...document.querySelectorAll('.piece[data-piece^="b"]')].filter((e) => e.dataset.civ === a).length;
        return ws + bs;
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
