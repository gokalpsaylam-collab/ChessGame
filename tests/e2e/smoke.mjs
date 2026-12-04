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
    nav: [...document.querySelectorAll('.mm-band .mm-btn')].map((b) => b.querySelector('span').textContent.trim()),
    card: document.querySelector('.mm-player')?.textContent.replace(/\s+/g, ' ').trim(),
    civ: document.querySelector('.mm-civ-name')?.textContent,
    banners: document.querySelectorAll('.mm-civ .mm-emblem img.mm-banner[src*="japanese/banner"]').length,
    portraits: document.querySelectorAll('.screen-menu .portrait').length,
    carousel: document.querySelectorAll('.crest-item, .civ-gallery').length,
  }));
  check('menu profile card shows the Japanese photo', /avatar-4\.webp$/.test(await page.locator('.mm-player .pframe img').getAttribute('src')));
  check('main menu: PLAY, PROFILE, SETTINGS', JSON.stringify(menu.nav) === '["Play","Profile","Settings"]', JSON.stringify(menu.nav));
  check('profile card shows name, level and title', /Commander Ada/.test(menu.card) && /Level 1/.test(menu.card) && /Recruit/.test(menu.card), menu.card);
  check('active civilization panel shows only the chosen civ (its banner, no carousel/portraits)', menu.civ === 'Japan' && menu.banners === 1 && menu.carousel === 0 && menu.portraits === 0, JSON.stringify(menu));
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/01-menu.png` });

  // ── Player Profile window: PROFILE / APPEARANCE toggle, save, cancel, persistence ──
  const prof = () => page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')));
  const mode = async (m) => { await page.click(`.w-toggle [data-mode="${m}"]`); await page.waitForSelector(`.pf-main[data-mode="${m}"]`); };
  const saveNow = async () => { await page.click('[data-act="save"]'); await page.waitForSelector('.toast'); };
  const leaveProfile = async () => { await page.click('[data-act="cancel"]'); const c = page.locator('.modal [data-v="1"]'); if (await c.count()) await c.click(); await page.waitForSelector('.screen-menu'); };
  await page.click('.mm-player');
  await page.waitForSelector('.screen-profile .pf-window');
  const win = await page.evaluate(() => ({
    bar: !!document.querySelector('.w-appbar'), title: document.querySelector('.w-appbar .w-section-title b')?.textContent, kicker: document.querySelector('.w-appbar .w-section-title small')?.textContent,
    headCiv: document.querySelector('.pf-head .w-title')?.textContent, headTag: document.querySelector('.pf-head .pf-head-tag')?.textContent, headBanner: !!document.querySelector('.pf-head .pf-banner img'), toggle: [...document.querySelectorAll('.w-toggle [data-mode]')].map((b) => `${b.dataset.mode}${b.classList.contains('gold') ? '*' : ''}`),
    name: document.querySelector('.pf-id #profile-username')?.value, rank: !!document.querySelector('.pf-rank .pf-xp'), foot: !!document.querySelector('.w-foot [data-act="save"]'),
    tagline: document.querySelector('.w-tagline')?.textContent,
  }));
  check('profile window: title in the app bar, civilization + banner in the head, PROFILE/APPEARANCE/YOUR ARMY tabs, name field under the avatar, rank card, foot bar', win.bar && /Player Profile/i.test(win.title) && /Your identity/i.test(win.kicker) && win.headCiv === 'Japan' && win.headTag === 'Way of the Blade' && win.headBanner && win.toggle.join() === 'profile*,appearance,army' && win.name === 'Commander Ada' && win.rank && win.foot && /One identity/.test(win.tagline), JSON.stringify(win));
  check('Save Changes is disabled while nothing changed', await page.locator('[data-role="save"]').isDisabled());
  const tiles = await page.locator('.pf-stat').count();
  check('profile mode shows username, titles, frames, 8 stat tiles and the history', tiles === 8 && (await page.locator('#profile-username').count()) === 1 && (await page.locator('[data-title-pick] img.rank-insignia').count()) === 6 && (await page.locator('[data-frame-pick] .pframe').count()) === 4 && (await page.locator('[data-frame-pick]').count()) >= 4 && (await page.locator('.pf-empty, .history-table').count()) === 1, `tiles=${tiles}`);
  const lockedChips = await page.evaluate(() => [...document.querySelectorAll('.pf-opt:disabled')].every((b) => /Lv \d+/.test(b.textContent) && b.querySelector('.icon')) && document.querySelectorAll('.pf-opt:disabled').length > 0);
  check('locked titles and frames are disabled and say the level that unlocks them', lockedChips);
  const aligned = await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('.pf-grid .pf-card > .w-label')].map((e) => e.getBoundingClientRect().top); return Math.abs(a - b) < 1; });
  check('"Profile frame" and "Title" labels sit on the same line', aligned);
  const nextXp = await page.evaluate(() => { const b = document.querySelector('.pf-next b'); const s = getComputedStyle(b); return { text: b.parentElement.textContent.trim(), nums: s.fontVariantNumeric }; });
  check('"N XP to next level": the number is set in lining, tabular figures', /^\d+ XP to next level$/.test(nextXp.text) && /lining-nums/.test(nextXp.nums) && /tabular-nums/.test(nextXp.nums), JSON.stringify(nextXp));
  // the player's army as a collector's showcase (no board) – its own tab
  await mode('army');
  const show1 = await page.evaluate(() => ({ board: document.querySelectorAll('.pf-main .board').length, slots: [...document.querySelectorAll('.ss-slot img')].map((i) => i.getAttribute('src').replace(/.*pieces\//, '')), feat: document.querySelector('.ss-piece')?.getAttribute('src').replace(/.*pieces\//, ''), name: document.querySelector('.ss-name')?.textContent }));
  await page.click('[data-show-color="b"]');
  await page.click('[data-show-role="n"]');
  const show2 = await page.evaluate(() => ({ feat: document.querySelector('.ss-piece').getAttribute('src').replace(/.*pieces\//, ''), name: document.querySelector('.ss-name').textContent, on: document.querySelector('.ss-slot.on').dataset.showRole, slots: [...document.querySelectorAll('.ss-slot img')].every((i) => /\/black\//.test(i.getAttribute('src'))) }));
  check('"Your army" shows the set on a shelf (no board) and features a piece', show1.board === 0 && show1.slots.length === 6 && show1.slots.every((x) => x.startsWith('japanese/white/')) && show1.feat === 'japanese/white/king.webp' && show1.name === 'Shogun', JSON.stringify(show1));
  check('showcase switches to the obsidian set and features the chosen piece', show2.feat === 'japanese/black/knight.webp' && show2.name === 'Samurai Cavalry' && show2.on === 'n' && show2.slots, JSON.stringify(show2));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08-profile.png` });

  // ── Appearance studio: civ plates, live preview, avatar / board / hall organised per civilization ──
  await mode('appearance');
  const openAv = async () => { if (!(await page.locator('.pf-avpop').count())) await page.click('.pf-avatar-btn'); await page.waitForSelector('.pf-avpop .pf-av'); };
  const editUi = await page.evaluate(() => ({
    avatarEdit: !!document.querySelector('.pf-avatar .pf-edit-avatar .icon'),
    nameEdit: !!document.querySelector('.pf-name-row .pf-edit-name .icon'),
    noAvatarList: !document.querySelector('.pf-main .pf-av') && !document.querySelector('.pf-avpop'),
    firstPick: document.querySelector('.pf-pickers .pf-pick-title')?.textContent.trim(),
  }));
  await page.click('.pf-edit-name');
  const nameFocus = await page.evaluate(() => document.activeElement?.id);
  check('profile photo and name carry small edit buttons; the avatar list left the studio and Board took its place', editUi.avatarEdit && editUi.nameEdit && editUi.noAvatarList && editUi.firstPick === 'Board' && nameFocus === 'profile-username', JSON.stringify({ ...editUi, nameFocus }));
  await openAv();
  check('clicking the profile photo opens the avatar picker under it', (await page.locator('.pf-id .pf-avpop .pf-av').count()) === 5);
  await page.keyboard.press('Escape');
  check('Escape closes the avatar picker and stays on the profile', (await page.locator('.pf-avpop').count()) === 0 && (await page.locator('.profile-screen').count()) === 1);
  await openAv();
  const studio = await page.evaluate(() => ({
    civs: [...document.querySelectorAll('.pf-civ')].map((b) => `${b.dataset.civPick}${b.classList.contains('gold') ? '*' : ''}`),
    stage: !!document.querySelector('.pf-stage [data-role="preview-board"] .board'),
    pieces: [...document.querySelectorAll('.pf-stage img')].filter((i) => /pieces\/japanese\//.test(i.getAttribute('src'))).length,
    avatars: [...document.querySelectorAll('.pf-av[data-avatar]')].map((b) => b.dataset.avatar),
    boards: [...document.querySelectorAll('.pf-board[data-board]')].map((b) => b.dataset.board),
    halls: [...document.querySelectorAll('.pf-hall[data-bg]')].map((b) => b.dataset.bg),
  }));
  check('studio: 4 civilization plates (Japan gold) and a live preview with the Japanese pieces', studio.civs.join() === 'turkish,japanese*,egyptian,roman' && studio.stage && studio.pieces >= 20, JSON.stringify({ ...studio, avatars: 0, boards: 0, halls: 0 }));
  check('Japan is offered its 4 photos + emblem, its own board (cut from its match art) and the shared one', JSON.stringify(studio.avatars) === '["japanese-1","japanese-2","japanese-3","japanese-4",""]' && JSON.stringify(studio.boards) === '["japanese-navy","marble-walnut"]', JSON.stringify([studio.avatars, studio.boards]));
  check('Japan is offered its own 2 halls first, then the 5 shared ones (no other civilization\'s halls)', JSON.stringify(studio.halls) === '["sakura-garden","castle-rain","celestial-hall","knights-gambit","window-of-dawn","clockwork-board","storm-of-kings"]', JSON.stringify(studio.halls));
  const studioLayout = await page.evaluate(() => {
    const stage = document.querySelector('.pf-stage').getBoundingClientRect();
    const boards = document.querySelector('.pf-pickers > .pf-pick:last-child .pf-boards').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.pf-hall-row')].map((r) => ({ label: r.querySelector('.pf-hall-label').textContent, tops: new Set([...r.querySelectorAll('.pf-hall')].map((h) => Math.round(h.getBoundingClientRect().top))).size, below: r.getBoundingClientRect().top >= stage.bottom }));
    const titles = [...document.querySelectorAll('.pf-studio .pf-pick-title')].map((t) => t.getBoundingClientRect());
    return { endGap: Math.round(Math.abs(boards.bottom - stage.bottom)), topGap: Math.round(Math.abs(boards.top - stage.top)), titleGap: Math.round(Math.abs(titles[0].top - titles[1].top)), rows };
  });
  check('studio: the live preview shares its title line, top and bottom edges with the board list', studioLayout.topGap <= 1 && studioLayout.titleGap <= 1, JSON.stringify(studioLayout));
  check('studio: the board list ends with the preview; halls sit under it in two single rows (Hall, Shared)', studioLayout.endGap <= 1 && studioLayout.rows.map((r) => r.label).join() === 'Hall,Shared' && studioLayout.rows.every((r) => r.tops === 1 && r.below), JSON.stringify(studioLayout));
  check('a new Japanese profile starts in its own hall (Sakura Garden)', (await prof()).backgroundId === 'sakura-garden');
  check('a new Japanese profile starts on its own board (Navy & Ivory)', (await prof()).boardId === 'japanese-navy', (await prof()).boardId);
  await page.click('.pf-board[data-board="marble-walnut"]');
  check('picking another board flags unsaved changes', /Unsaved/i.test(await page.locator('[data-role="dirty"]').textContent()));
  await page.click('.pf-board[data-board="japanese-navy"]');
  const boardArt = await page.evaluate(() => { const f = document.querySelector('.pf-stage .board-frame'); return { art: f.classList.contains('has-art'), img: getComputedStyle(f, '::before').borderImageSource, sq: getComputedStyle(document.querySelector('.pf-stage .square.dark')).backgroundImage }; });
  check('choosing Navy & Ivory draws the painted board (frame + squares from the image)', boardArt.art && /japanese-navy\.webp/.test(boardArt.img) && boardArt.sq === 'none', JSON.stringify(boardArt));
  await page.click('.pf-hall[data-bg="castle-rain"]');
  check('choosing a hall flags unsaved changes and Save Changes enables', /Unsaved/i.test(await page.locator('[data-role="dirty"]').textContent()) && !(await page.locator('[data-role="save"]').isDisabled()));
  check('choosing Castle in the Rain previews it behind the board', /castle-rain/.test(await page.evaluate(() => document.querySelector('.pf-stage').style.getPropertyValue('--hall'))));
  await saveNow();
  check('Save Changes stores hall (board kept), then disables again', (await prof()).boardId === 'japanese-navy' && (await prof()).backgroundId === 'castle-rain' && (await page.locator('[data-role="save"]').isDisabled()));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08h-appearance.png` });
  // switching to Rome swaps the Japanese hall/board/photo for Roman ones, with a notice
  await page.click('.pf-civ[data-civ-pick="roman"]');
  const swapNote = await page.locator('.toast').last().textContent();
  const toastType = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.toast')); return { tt: c.textTransform, font: c.fontFamily, bg: c.backgroundImage }; });
  check('notices use the game\'s own type (no grey bar, no capitals)', toastType.tt === 'none' && !/#3d434b|61, 67, 75/.test(toastType.bg) && /Cormorant/.test(toastType.font.split(',')[0]), JSON.stringify(toastType));
  const romeList = await page.evaluate(() => [...document.querySelectorAll('.pf-hall[data-bg]')].map((b) => b.dataset.bg));
  await openAv();
  const romeAv = await page.evaluate(() => [...document.querySelectorAll('.pf-av[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  await saveNow();
  const rp = await prof();
  check('changing civilization replaces its own hall and board with the new civilization\'s and says so', rp.backgroundId === 'forum-night' && rp.boardId === 'roman-silver' && /Forum by Moonlight/.test(swapNote) && /Marble & Silver/.test(swapNote), `${rp.backgroundId} ${rp.boardId} "${swapNote}"`);
  check('Rome sees only Roman and shared halls, and its 4 photos', romeList.slice(0, 2).join() === 'forum-night,colosseum' && !romeList.some((x) => ['sakura-garden', 'castle-rain', 'steppe-dawn', 'khagan-court', 'nile-moon', 'giza-dusk'].includes(x)) && JSON.stringify(romeAv) === '["roman-1","roman-2","roman-3","roman-4"]', romeList.join() + ' ' + romeAv);
  await page.click('.pf-civ[data-civ-pick="turkish"]');
  await openAv();
  const trAv = await page.evaluate(() => [...document.querySelectorAll('.pf-av[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Türks offer their 4 profile photos', JSON.stringify(trAv) === '["turkish-1","turkish-2","turkish-3","turkish-4"]', JSON.stringify(trAv));
  await page.click('.pf-av[data-avatar="turkish-4"]');
  check('choosing a photo closes the picker and shows it on the portrait', (await page.locator('.pf-avpop').count()) === 0 && /turkish\/avatar-4\.webp$/.test(await page.locator('.pf-avatar .pframe img').getAttribute('src')));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08d-turks-appearance.png` });
  // back to Japan, then cancel keeps the last saved hall
  await page.click('.pf-civ[data-civ-pick="japanese"]');
  await saveNow();
  await page.click('.pf-hall[data-bg="storm-of-kings"]');
  await leaveProfile();
  check('cancel keeps the last saved hall', (await prof()).backgroundId !== 'storm-of-kings');
  await page.click('[data-act="change-civ"]');
  await page.waitForSelector('.pf-main[data-mode="appearance"]');
  check('"Change" on the menu opens the window on APPEARANCE', true);
  await page.click('.pf-hall[data-bg="storm-of-kings"]');
  await saveNow();
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  const hall1 = await page.evaluate(() => ({ bg: document.querySelector('.hall').dataset.hallBg, img: document.querySelector('.hall-img').getAttribute('src'), fx: !!document.querySelector('.hall-fx') }));
  check('chosen background is applied to the hall (no celestial-only effects)', hall1.bg === 'storm-of-kings' && /storm-of-kings\.webp$/.test(hall1.img) && !hall1.fx, JSON.stringify(hall1));
  await page.reload();
  await page.waitForSelector('.screen-menu');
  check('appearance persists after reload', await page.evaluate(() => document.querySelector('.hall').dataset.hallBg === 'storm-of-kings'));
  // Background back to default; civ change discarded by cancel
  await page.click('[data-act="profile"]');
  await mode('appearance');
  await page.click('.pf-hall[data-bg="celestial-hall"]');
  await saveNow();
  await page.click('.pf-civ[data-civ-pick="egyptian"]');
  await page.click('[data-act="cancel"]');
  await page.waitForSelector('.modal .confirm');
  await page.click('.modal [data-v="1"]');
  await page.waitForSelector('.screen-menu');
  check('cancel discards the change', (await page.locator('.mm-civ-name').textContent()) === 'Japan');
  // Egypt + new name, saved together
  await page.click('[data-act="profile"]');
  await mode('appearance');
  await page.click('.pf-civ[data-civ-pick="egyptian"]');
  await openAv();
  const eg = await page.evaluate(() => [...document.querySelectorAll('.pf-av[data-avatar]')].map((b) => b.dataset.avatar).filter(Boolean));
  check('Egypt offers its 4 profile photos (and no Japanese ones)', JSON.stringify(eg) === '["egyptian-1","egyptian-2","egyptian-3","egyptian-4"]', JSON.stringify(eg));
  await mode('profile');
  await page.fill('#profile-username', 'Ada of Thebes');
  check('the name is edited right under the avatar', (await page.locator('.pf-id #profile-username').inputValue()) === 'Ada of Thebes' && (await page.locator('.pf-main #profile-username').count()) === 0);
  await saveNow();
  await page.reload();
  await page.waitForSelector('.screen-menu');
  check('switching to Egypt replaces the Japanese photo with an Egyptian one', /avatars\/egyptian\/avatar-1\.webp$/.test(await page.locator('.mm-player .pframe img').getAttribute('src')));
  await page.click('[data-act="profile"]');
  await mode('appearance');
  await openAv();
  await page.click('.pf-av[data-avatar="egyptian-3"]');
  await saveNow();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/08b-egypt-appearance.png` });
  await page.click('[data-act="close"]');
  await page.waitForSelector('.screen-menu');
  check('chosen Egyptian photo is saved and shown on the menu card', /avatars\/egyptian\/avatar-3\.webp$/.test(await page.locator('.mm-player .pframe img').getAttribute('src')));
  check('saved profile reloads automatically (no onboarding again)', (await page.locator('.mm-civ-name').textContent()) === 'Egypt' && /Ada of Thebes/.test(await page.locator('.mm-player').textContent()));

  // Settings round trip.
  await page.click('[data-act="settings"]');
  await page.waitForSelector('.screen-settings');
  check('settings screen has 7 options (incl. sound pack, battle cries and language)', (await page.locator('.setting').count()) === 7);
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
    const secondPanel = [...document.querySelectorAll('.army')[1].querySelectorAll('.civ-card')].map((c) => c.getBoundingClientRect());
    const aligned = firstPanel.every((r, i) => Math.abs(r.top - secondPanel[i].top) < 1 && Math.abs(r.height - secondPanel[i].height) < 1);
    const order = [...document.querySelectorAll('.army')].map((a) => [...a.querySelectorAll('.civ-card')].map((c) => c.dataset.civ).join(','));
    return { minW: Math.round(Math.min(...cards.map((r) => r.width))), cols, rows, clipped, aligned, h: Math.round(firstPanel[0].height), order };
  });
  check('setup: one column of four civilizations per army, both sides aligned (no clipped text)', setupLayout.minW >= 180 && setupLayout.cols === 1 && setupLayout.rows === 4 && setupLayout.clipped === 0 && setupLayout.aligned && setupLayout.order.every((o) => o === 'turkish,japanese,egyptian,roman'), JSON.stringify(setupLayout));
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
    await Promise.all([...document.querySelectorAll('.mb-flag, .mb-insignia, .mb-symbol, .mb-laurel')].map((i) => i.decode().catch(() => null)));
    const loaded = (i) => !!i && i.complete && i.naturalWidth > 0;
    const dock = document.querySelector('.match-panel').getBoundingClientRect(), frame = document.querySelector('.board-frame').getBoundingClientRect();
    return {
      flags: [ai, me].every((b) => loaded(b.querySelector('.mb-flag')) && /civilizations\/\w+\/banner-cloth\.webp$/.test(b.querySelector('.mb-flag').getAttribute('src'))),
      emblems: [ai, me].every((b) => loaded(b.querySelector('.mb-symbol')) && /civilizations\/\w+\/symbol\.webp$/.test(b.querySelector('.mb-symbol').getAttribute('src')) && loaded(b.querySelector('.mb-laurel'))),
      // both banners mirror each other: same size, same heights for every part, flags on the outer side under one rod
      mirror: (() => {
        const fr = document.querySelector('.board-frame').getBoundingClientRect();
        const parts = ['.mb-cloth', '.mb-flag', '.mb-symbol', '.mb-portrait-wrap', '.strip-name', '.mb-insignia', '.mb-seal'];
        const ra = parts.map((q) => ai.querySelector(q).getBoundingClientRect()), rb = parts.map((q) => me.querySelector(q).getBoundingClientRect());
        const same = ra.every((r, i) => Math.abs(r.top - rb[i].top) < 1.5 && Math.abs(r.height - rb[i].height) < 1.5);
        const sym = ra.every((r, i) => Math.abs((fr.left - (r.left + r.right) / 2) - ((rb[i].left + rb[i].right) / 2 - fr.right)) < 3);
        const flagOut = ra[1].right <= ra[0].left && rb[1].left >= rb[0].right;
        const onRod = [ai, me].every((b) => { const f = b.querySelector('.mb-flag').getBoundingClientRect(), c = b.querySelector('.mb-cloth').getBoundingClientRect(); return f.top >= c.top && f.bottom < c.bottom && /banner-plain\.webp/.test(b.style.getPropertyValue('--banner-art')) && getComputedStyle(b.querySelector('.mb-banner')).borderImageSource !== 'none'; });
        return same && sym && flagOut && onRod ? true : { same, sym, flagOut, onRod };
      })(),
      ranks: [ai.querySelector('.mb-rank-name').textContent, me.querySelector('.mb-rank-name').textContent],
      insignia: [ai, me].every((b) => loaded(b.querySelector('.mb-insignia'))),
      dockBelow: dock.top >= frame.bottom - 1,
      theme: (() => { const sc = document.querySelector('.screen-game'), civ = me.dataset.civ, bg = getComputedStyle(document.querySelector('.mbd-cloak-l')).backgroundImage; return sc.dataset.mtheme === civ && new RegExp(`cloak-left-${{ japanese: 'navy', roman: 'charcoal', turkish: 'crimson', egyptian: 'teal' }[civ]}\\.webp`).test(bg) ? true : { m: sc.dataset.mtheme, civ, bg }; })(),
      tools: [...document.querySelectorAll('.mp-tools .tool-btn:not([hidden]) .tool-label')].map((e) => e.textContent.trim()).join('|'),
      titles: [...document.querySelectorAll('.match-panel .mp-title')].map((e) => e.firstChild.textContent.trim()).join('|'),
    };
  });
  check('match banners: own civilization banner and symbol in the match colours, laurel portrait, rank insignia (AI by difficulty, player = Recruit), mirrored, flags on the same rod', banner.flags && banner.emblems && banner.insignia && banner.mirror === true && ['Tactician', 'Regent', 'Sovereign'].includes(banner.ranks[0]) && banner.ranks[1] === 'Recruit', JSON.stringify(banner));
  check('the hall around the match follows the player\'s civilization (cloaks, dock and metal theme)', banner.theme === true, JSON.stringify(banner.theme));
  check('dock under the board: Move history | Captured | Undo, Redo, Hint, Flip board', banner.dockBelow && banner.tools === 'Undo|Redo|Hint|Flip board' && /^Move history/.test(banner.titles) && /Captured/.test(banner.titles), JSON.stringify(banner));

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
  const mob = await mobile.evaluate(() => { const a = document.querySelector('.strip-ai').getBoundingClientRect(), b = document.querySelector('.board-frame').getBoundingClientRect(), p = document.querySelector('.strip-player').getBoundingClientRect(); return { above: a.bottom <= b.top + 1, below: p.top >= b.bottom - 1 }; });
  check('mobile: banners become strips above and below the board', mob.above && mob.below, JSON.stringify(mob));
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
  await page.waitForSelector('.pf-stats');
  const stats = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-stat]')].map((e) => [e.dataset.stat, e.querySelector('b').textContent])));
  const rows = await page.locator('.history-table tbody tr').count();
  const ranksNow = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')); return { played: p.history[0].civ, active: p.civ, ranks: Object.fromEntries(Object.entries(p.ranks).map(([c, r]) => [c, r.xp])) }; });
  const others = Object.entries(ranksNow.ranks).filter(([c]) => c !== ranksNow.played).every(([, x]) => x === 0);
  check('statistics record exactly the completed match', stats['stats.matches'] === '1' && stats['stats.victories'] === '1' && stats['stats.checkmates'] === '1' && stats['stats.winRate'] === '100%' && rows === 1, JSON.stringify(stats) + ` rows=${rows}`);
  check('XP goes only to the civilization that was played (each civilization ranks up on its own)', ranksNow.ranks[ranksNow.played] > 0 && others && (ranksNow.played === ranksNow.active ? +stats['stats.xp'] > 0 : stats['stats.xp'] === '0'), JSON.stringify({ ...ranksNow, shown: stats['stats.xp'] }));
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
      if (where === 'profile') { await page.click('[data-act="profile"]'); await page.click('.w-toggle [data-mode="appearance"]'); }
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
