// Browser test for the main menu: one shared panoramic layout for all four civilizations. The hall (the
// profile's menu theme) spans the width; under the top bar two leaderboards (Ranked, Achievement) stand as
// Halls of Champions (a podium for the first three, places 4–10 on one even grid) on two worn cloth banners hanging from the cornice; the window tab tray holds
// the five modes as stone plates (the chosen one gold) and below it Profile · PLAY · Settings as window plates. The civilization selector sits top right under the player name. Every civilization name and flag
// in the selector and both boards is compared with the game's own catalog (src/civ + src/i18n), in English
// and Turkish. Play and Ranked share the dock (the main button never moves); Ranked shows rating + Wins /
// Losses / Win Rate (loading / no games / offline told apart); changing the civilization keeps the open tab.
// Checked on several screen shapes for clipping and overlap. Run `npm run build` first. Screenshots: test-results/menu-*.png
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { onboard, PROFILE_KEY } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4193;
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
const CIVS = ['turkish', 'japanese', 'roman', 'egyptian'];
const NAMES = { turkish: 'Turkish', japanese: 'Japan', roman: 'Rome', egyptian: 'Egypt' };
const SHAPES = [[1672, 941], [1280, 720], [1024, 768], [2560, 1080], [768, 1024], [844, 390], [390, 844]];
const RECORD = { mmr: 1042, peak: 1050, games: 7, record: { wins: 4, losses: 2, draws: 1 } };

const browser = await chromium.launch();
const errors = [];

async function fresh(viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.getItem('chess-civilizations.settings.v1') || localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: 'en' })));
  await page.goto(URL);
  await onboard(page, 'Gökalp');
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.screen-menu .mm-panel');
  return { ctx, page };
}
const setProfile = (page, patch) =>
  page.evaluate(({ key, patch }) => {
    const p = JSON.parse(localStorage.getItem(key));
    if (patch.civ) p.civ = patch.civ;
    if ('rating' in patch) p.progress.rating = patch.rating;
    if (patch.theme) p.menuThemeId = patch.theme;
    localStorage.setItem(key, JSON.stringify(p));
  }, { key: PROFILE_KEY, patch });
const openMenu = async (page) => {
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-panel');
  await page.waitForFunction(() => !!document.querySelector('.mm-scene-img')?.getAttribute('src'));
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.querySelectorAll('.screen-menu img')].map((i) => i.decode().catch(() => null))); });
};
const tab = async (page, id) => {
  await page.click(`.mm-tab[data-tab="${id}"]`);
  await page.waitForFunction((id) => document.querySelector('.screen-menu')?.dataset.tab === id && (id === 'play' || document.querySelector('.mm-rk')?.getAttribute('aria-busy') === 'false'), id, { timeout: 15000 });
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
};
/** Everything the checks need, measured in one go. */
const state = (page) =>
  page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const src = (s) => document.querySelector(s)?.getAttribute('src') ?? null;
    const clipped = [...document.querySelectorAll('.mm-civsel .civ-flag-name, .mm-rk-stats dt, .mm-rk-stats dd, .mm-tool > span, .mm-main-name > span, .mm-main-line, .mm-friends-name > span, .mm-tab, .mm-mode-name')]
      .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1)
      .map((e) => e.textContent.trim());
    return {
      tab: document.querySelector('.screen-menu').dataset.tab,
      civ: document.querySelector('.screen-menu').dataset.civ,
      scene: src('.mm-scene-img'), flag: src('.mm-flag'), pennant: src('.mm-pennant'), icon: src('.mm-civsel .civ-flag-img'),
      flags: document.querySelectorAll('.mm-flag').length, banners: [...document.querySelectorAll('.mm-boards .hc-hall')].map((h) => ({ cloth: getComputedStyle(h, '::before').backgroundImage, mask: getComputedStyle(h, '::before').maskImage || getComputedStyle(h, '::before').webkitMaskImage })),
      pennants: document.querySelectorAll('.mm-pennant-img').length,
      imgs: [...document.querySelectorAll('.screen-menu img')].filter((i) => !i.closest('.mm-boards, .mm-civmenu')).map((i) => i.getAttribute('src')),
      civName: document.querySelector('.mm-civsel .civ-flag-name')?.textContent, civSub: document.querySelector('.mm-civsel')?.dataset.civ, top: r('.mm-top'),
      panel: r('.mm-panel'), main: r('.mm-main'), sub: r('.mm-band'), civsel: r('.mm-civsel'), stats: r('.mm-rk-stats'), body: r('.mm-panel-body'),
      cols: [...document.querySelectorAll('.mm-rk-stats > div')].map((d) => Math.round(d.getBoundingClientRect().width)),
      act: document.querySelector('.mm-main')?.dataset.act, mainText: document.querySelector('.mm-main-name > span')?.textContent, mainLine: document.querySelector('.mm-main-line')?.textContent, tools: [...document.querySelectorAll('.mm-tool')].map((b) => b.textContent),
      rating: document.querySelector('.mm-rk-rating dd')?.textContent.trim(), labels: [...document.querySelectorAll('.mm-rk-stats dt')].map((d) => d.textContent),
      values: [...document.querySelectorAll('.mm-rk-stats dd')].map((d) => d.textContent), rk: document.querySelector('.mm-rk')?.dataset.state,
      panelText: document.querySelector('.mm-panel')?.textContent ?? '',
      clipped, docW: document.documentElement.scrollWidth, docH: document.documentElement.scrollHeight, vw: innerWidth, vh: innerHeight,
    };
  });
const inside = (a, b) => a && b && a.l >= b.l - 1 && a.r <= b.r + 1 && a.t >= b.t - 1 && a.b <= b.b + 1;
const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  // ── all four civilizations × Play / Ranked, on every screen shape ──
  for (const [w, h] of SHAPES) {
    const { ctx, page } = await fresh({ width: w, height: h });
    const shape = `${w}×${h}`;
    const frames = [];
    for (const civ of CIVS) {
      await setProfile(page, { civ, rating: RECORD });
      await openMenu(page);
      await tab(page, 'play');
      const play = await state(page);
      await tab(page, 'ranked');
      const ranked = await state(page);
      if (w === 1672 || w === 390) await page.screenshot({ path: `${OUT}/menu-${civ}-${w}.png` });
      await tab(page, 'play');
      const back = await state(page);
      const others = CIVS.filter((c) => c !== civ);
      const tag = `${shape} ${civ}`;
      check(`${tag}: the menu theme's wallpaper, the civilization's flag in the selector, the Ranked and Achievement boards on their own cloth banners, no pennants`,
        play.scene?.endsWith('wallpapers/main-menu-background-1.webp') && play.icon?.endsWith(`civilizations/${civ}/emblem.webp`) && play.flags === 0 &&
        play.pennants === 0 && play.banners.length === 2 && ['ranked', 'achievement'].every((k, i) => play.banners[i].cloth.includes(`ui/menu/banner-cloth-${k}.svg`) && play.banners[i].mask.includes(`ui/menu/banner-cloth-mask-${k}.svg`)),
        JSON.stringify({ scene: play.scene, icon: play.icon, banners: play.banners }));
      check(`${tag}: nothing of another civilization on screen`, ![...play.imgs, ...ranked.imgs].some((s) => others.some((o) => s?.includes(`/${o}/`))), JSON.stringify(ranked.imgs));
      check(`${tag}: name plate reads "${NAMES[civ]}"`, play.civName === NAMES[civ] && play.civSub === civ, `${play.civName} / ${play.civSub}`);
      check(`${tag}: Play → Ranked → Play keeps the dock edge and the main button in place`, same(play.panel, ranked.panel) && same(play.panel, back.panel) && same(play.main, ranked.main) && same(play.sub, ranked.sub) && same(play.main, back.main),
        JSON.stringify({ p: play.panel, r: ranked.panel, pm: play.main, rm: ranked.main }));
      check(`${tag}: Play runs the modes (Play), Ranked the matchmaking (Find Match)`, play.act === 'play' && play.mainText === 'Play' && play.mainLine === 'vs Computer' && ranked.act === 'find-match' && ranked.mainText === 'Find Match' && ranked.mainLine === 'Ranked game');
      check(`${tag}: Profile · Shop · Settings · Sound on both tabs`, [play, ranked].every((x) => x.tools.join() === 'Profile,Shop,Settings,Sound'), JSON.stringify(play.tools));
      check(`${tag}: Ranked – rating, Wins / Losses / Win Rate (draws count), MMR label, no Level`,
        ranked.rating === '1042' && same(ranked.labels, ['MMR', 'Wins', 'Losses', 'Win Rate']) && same(ranked.values, ['1042', '4', '2', '57.1%']) && !/Level/i.test(ranked.panelText) && /MMR/.test(ranked.panelText),
        JSON.stringify({ r: ranked.rating, l: ranked.labels, v: ranked.values }));
      check(`${tag}: four equal stat cells inside the panel`, ranked.cols.length === 4 && Math.max(...ranked.cols) - Math.min(...ranked.cols) <= 1 && inside(ranked.stats, ranked.panel), JSON.stringify(ranked.cols));
      check(`${tag}: no clipped text, no horizontal scroll, the selector under the player name in the top bar`,
        !play.clipped.length && !ranked.clipped.length && play.docW <= w && ranked.docW <= w && ranked.docH <= h && inside(ranked.civsel, ranked.top) && !overlap(ranked.civsel, ranked.panel) && ranked.civsel.r <= w && ranked.civsel.b <= h && inside(ranked.main, ranked.panel) && inside(ranked.sub, ranked.panel),
        JSON.stringify({ clipped: [...play.clipped, ...ranked.clipped], docW: ranked.docW, docH: ranked.docH, civsel: ranked.civsel, top: ranked.top }));
      frames.push({ panel: play.panel, main: play.main });
    }
    check(`${shape}: the panel and main button sit at the same place for every civilization`, frames.every((f) => same(f, frames[0])), JSON.stringify(frames));
    await ctx.close();
  }

  // ── the panoramic layout at 16:9 (the reference): bar, hall, dock, cards, Play in the middle ──
  {
    const { ctx, page } = await fresh({ width: 1672, height: 941 });
    await openMenu(page);
    await tab(page, 'play');
    const L = await page.evaluate(() => {
      const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const mark = document.querySelector('.mm-logo-mark'), mc = getComputedStyle(mark);
      return { top: r('.mm-top'), dock: r('.mm-dock'), main: r('.mm-main'), profile: r('.mm-profile'), settings: r('.mm-settings'), civsel: r('.mm-civsel'), name: r('.mm-player .uname'), scene: r('.mm-scene'),
        cards: [...document.querySelectorAll('.mm-mode')].map((c) => { const b = c.getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; }),
        modes: [...document.querySelectorAll('.mm-mode')].map((c) => c.dataset.mode), names: [...document.querySelectorAll('.mm-mode-name')].map((c) => c.textContent),
        icons: [...document.querySelectorAll('.mm-mode')].map((c) => { const i = c.querySelector('.icon')?.getBoundingClientRect(), n = c.querySelector('.mm-mode-name')?.getBoundingClientRect(); return i.bottom <= n.top && Math.abs((i.left + i.right) / 2 - (n.left + n.right) / 2) < 2; }),
        mark: { src: mark.getAttribute('src'), alt: mark.getAttribute('alt'), w: mark.getBoundingClientRect().width, bg: mc.backgroundColor, shadow: mc.boxShadow, border: mc.borderTopWidth, radius: mc.borderTopLeftRadius, fit: mc.objectFit, next: mark.nextElementSibling?.textContent },
        sel: [...document.querySelectorAll('.mm-mode')].map((c) => c.getAttribute('aria-checked')), line: [...document.querySelectorAll('.mm-mode')].map((c) => getComputedStyle(c, '::after').opacity), ground: ((c) => [c.backgroundColor, c.backgroundImage, c.borderTopWidth])(getComputedStyle(document.querySelector('.mm-panel-body'))).join(' '), shop: r('.mm-shop'), sound: r('.mm-sound'), social: r('.mm-social'), band: ['.mm-profile', '.mm-shop', '.mm-main', '.mm-settings', '.mm-sound', '.mm-friends'].map((s) => (getComputedStyle(document.querySelector(s)).borderImageSource.match(/plate-(gold|dark)-ui/) || [])[1] || 'none'), selColor: getComputedStyle(document.querySelector('.mm-mode.selected .mm-mode-name')).color,
        otherColor: getComputedStyle(document.querySelector('.mm-mode:not(.selected) .mm-mode-name')).color, player: document.querySelector('.mm-player .uname')?.textContent, exit: !!document.querySelector('.mm-top .mm-exit') };
    });
    const mid = (b) => (b.l + b.r) / 2;
    check('16:9: dark top bar about 6% of the height', Math.abs(L.top.h / 941 - 0.06) < 0.012, String(L.top.h));
    check('16:9: the hall between the bar and the dock takes about two thirds of the height', Math.abs((L.dock.t - L.top.b) / 941 - 0.67) < 0.05, String(L.dock.t - L.top.b));
    check('16:9: the hall spans the full width, no left menu', L.scene.l <= 0 && L.scene.r >= 1672 && L.dock.l === 0 && L.dock.r === 1672);
    check('pawn mark: transparent PNG straight on the bar (no frame, ground or shadow), empty alt, the name next to it',
      L.mark.src.endsWith('assets/brand/piyon-mark.png') && L.mark.alt === '' && L.mark.bg === 'rgba(0, 0, 0, 0)' && L.mark.shadow === 'none' && L.mark.border === '0px' && L.mark.radius === '0px' && L.mark.fit === 'contain' && L.mark.next === 'Chess Civilizations', JSON.stringify(L.mark));
    check('top bar: the player name from the profile and an exit button', L.player === 'Gökalp' && L.exit);
    check('five cards in order: Computer, Local, Friend, Lessons, Custom position', L.modes.join() === 'local,hotseat,friend,lesson,training' && L.names.join() === 'Computer,Local,Friend,Lessons,Custom', L.names.join());
    check('five modes: one row, equal widths, aligned, each an icon over its short name',
      L.cards.every((c) => Math.abs(c.t - L.cards[0].t) < 1 && Math.abs(c.w - L.cards[0].w) < 1 && Math.abs(c.h - L.cards[0].h) < 1) && L.cards.every((c, i) => !i || c.l >= L.cards[i - 1].l + L.cards[i - 1].w - 1) && L.icons.every(Boolean), JSON.stringify([L.cards, L.icons]));
    check('the strip stands in the middle of the screen', Math.abs(L.cards[0].l - (1672 - (L.cards[4].l + L.cards[4].w))) < 2);
    check('the modes stand on the painting without a ground or a frame: the chosen mode has gold ink and a line under it, the others neither', L.sel.filter((x) => x === 'true').length === 1 && L.selColor !== L.otherColor && same(L.line, L.sel.map((x) => (x === 'true' ? '1' : '0'))) && L.ground === 'rgba(0, 0, 0, 0) none 0px', JSON.stringify({ c: [L.selColor, L.otherColor], l: L.line, g: L.ground }));
    check('PLAY is the only gold plate; Profile, Shop, Settings, Sound and Friends are dark plates', L.band.join() === 'dark,dark,gold,dark,dark,dark', L.band.join());
    check('Play is centred on the screen, below the cards', Math.abs(mid(L.main) - 836) <= 1 && L.main.t > L.cards[0].t + L.cards[0].h, String(mid(L.main)));
    const axis = (b) => (b.t + b.b) / 2;
    check('on one row: Profile and Shop left of PLAY, Settings and Sound right, all four the same size; the friends plate under them from edge to edge, down to the end of the screen',
      L.profile.r <= L.shop.l && L.shop.r <= L.main.l && L.main.r <= L.settings.l && L.settings.r <= L.sound.l && [L.shop, L.settings, L.sound].every((b) => Math.abs(b.w - L.profile.w) < 1 && Math.abs(b.h - L.profile.h) < 1 && Math.abs(axis(b) - axis(L.main)) < 1) &&
      L.social.t >= L.main.b && Math.abs(L.social.l) < 1 && Math.abs(L.social.w - 1672) < 1 && Math.abs(L.social.b - 941) < 1, JSON.stringify({ p: L.profile, h: L.shop, m: L.main, s: L.settings, o: L.sound, f: L.social }));
    check('the civilization stands top right, under the player name', L.civsel.t >= L.name.b - 2 && L.civsel.b <= L.top.b && L.civsel.l > 1672 / 2, JSON.stringify({ c: L.civsel, n: L.name }));
    // the king of the painting (21% down, centred) is in the visible part of the hall
    const king = { x: L.scene.l + 0.5 * L.scene.w, y: L.scene.t + 0.21 * L.scene.h };
    check('the floating king sits in the middle of the hall, in view', Math.abs(king.x - 836) < 30 && king.y > L.top.b + 40 && king.y < L.dock.t - 200, JSON.stringify(king));
    // clicking a card selects it; keyboard: arrows move the selection, the focus ring shows, Enter starts it
    await page.click('.mm-mode[data-mode="friend"]');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.mm-mode[data-mode="friend"]'), '::after').opacity === '1').catch(() => {});
    const glow = await page.evaluate(() => [...document.querySelectorAll('.mm-mode')].map((c) => (getComputedStyle(c, '::after').opacity === '1' ? 1 : 0)).join() + document.querySelector('.mm-main-line').textContent);
    check('clicking a mode selects it; the gold line and the words under PLAY follow', (await page.getAttribute('.mm-mode[data-mode="friend"]', 'aria-checked')) === 'true' && (await page.locator('.mm-mode.selected').count()) === 1 && glow === '0,0,1,0,0With a friend', glow);
    await page.focus('.mm-mode[data-mode="friend"]');
    await page.keyboard.press('ArrowRight');
    const kb = await page.evaluate(() => ({ focus: document.activeElement?.dataset.mode, checked: document.querySelector('.mm-mode[aria-checked="true"]')?.dataset.mode, ring: getComputedStyle(document.activeElement).outlineStyle }));
    check('arrow keys move the selection and the focus ring is visible', kb.focus === 'lesson' && kb.checked === 'lesson' && kb.ring !== 'none', JSON.stringify(kb));
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.click('.mm-main');
    await page.waitForSelector('.screen-setup');
    check('Play opens the selected mode (Play vs Computer → match setup)', (await page.locator('.screen-setup').count()) === 1);
    await page.screenshot({ path: `${OUT}/menu-setup-from-play.png` });
    await ctx.close();
  }

  // ── ranked states: loading, offline, no games yet ──
  {
    const { ctx, page } = await fresh({ width: 1440, height: 900 });
    await setProfile(page, { civ: 'roman', rating: null });
    let release;
    const held = new Promise((r) => (release = r));
    await page.route('**/api/session', async (route) => { await held; await route.abort(); });
    await openMenu(page);
    await page.click('.mm-tab[data-tab="ranked"]');
    await page.waitForSelector('.mm-rk[data-state="loading"]');
    const loading = await state(page);
    check('ranked: while the server has not answered, the tab says it is loading (no numbers)', loading.rk === 'loading' && /Loading/.test(loading.panelText) && loading.values.slice(1).every((v) => v === '–'), JSON.stringify(loading.values));
    release();
    await page.waitForSelector('.mm-rk[data-state="offline"]', { timeout: 15000 });
    const offline = await state(page);
    check('ranked: no server and no stored record → "cannot be reached" + Retry', /cannot be reached/.test(offline.panelText) && (await page.locator('[data-act="ranked-retry"]').count()) === 1);
    await page.unroute('**/api/session');
    await setProfile(page, { rating: { mmr: 1000, peak: 1000, games: 0, record: { wins: 0, losses: 0, draws: 0 } } });
    await page.route('**/api/session', (route) => route.abort());
    await openMenu(page);
    await tab(page, 'ranked');
    const none = await state(page);
    check('ranked: a player with no ranked games is told so (not a loading state)', none.rk === 'empty' && /No ranked games yet/.test(none.panelText) && same(none.values, ['1000', '0', '0', '–']), JSON.stringify({ rk: none.rk, v: none.values }));
    await page.screenshot({ path: `${OUT}/menu-ranked-empty.png` });
    await ctx.close();
  }

  // ── changing the civilization from the selector: every civ layer changes, the open tab stays ──
  {
    const { ctx, page } = await fresh({ width: 1672, height: 941 });
    await setProfile(page, { civ: 'turkish', rating: RECORD });
    await page.route('**/api/session', (route) => route.abort());
    await openMenu(page);
    const first = await state(page);
    check('a new profile shows the first starter theme (Endless Observatory) with the two board banners', first.scene?.endsWith('wallpapers/main-menu-background-1.webp') && first.flags === 0 && first.banners.length === 2 && (await page.getAttribute('.screen-menu', 'data-theme')) === 'endless-observatory', JSON.stringify(first.scene));
    await tab(page, 'ranked');
    const civsel = await page.evaluate(() => { const i = document.querySelector('.mm-civsel .civ-flag-img'), c = getComputedStyle(i); return { fit: c.objectFit, radius: c.borderTopLeftRadius, clip: c.clipPath, ratio: i.naturalWidth / i.naturalHeight, box: i.getBoundingClientRect().width / i.getBoundingClientRect().height }; });
    check('the selector shows the catalog flag whole (no round crop, own proportions)', civsel.fit === 'contain' && !/%/.test(civsel.radius) && parseFloat(civsel.radius) < 4 && civsel.clip === 'none' && Math.abs(civsel.ratio - civsel.box) < 0.05, JSON.stringify(civsel));
    await page.click('.mm-settings');
    await page.waitForSelector('.st-window');
    const setBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.click('[data-act="back"]');
    await page.waitForSelector('.screen-menu .mm-panel');
    await page.click('.mm-avatar');
    await page.waitForSelector('.screen-profile .pf-window');
    const profBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('profile and settings: same page colour', setBg === profBg, `${setBg} / ${profBg}`);
    await page.click('[data-act="close"]');
    await page.waitForSelector('.screen-menu .mm-panel');
    // the civilization beside the name is the profile's: nothing to choose there
    check('the menu shows the civilization without a way to change it', (await page.locator('button.mm-civsel, .mm-civmenu, [data-act="change-civ"]').count()) === 0);
    await setProfile(page, { civ: 'egyptian' });
    await openMenu(page);
    await tab(page, 'ranked');
    await page.waitForFunction(() => document.querySelector('.mm-rk')?.getAttribute('aria-busy') === 'false', null, { timeout: 15000 });
    const after = await state(page);
    check('another civilization: the Ranked tab works the same', after.tab === 'ranked' && after.act === 'find-match');
    check('another civilization: emblem and name are Egypt; the menu theme stays the player\'s choice',
      after.civ === 'egyptian' && after.icon.includes('/egyptian/') && after.civName === 'Egypt' && after.scene?.endsWith('wallpapers/main-menu-background-1.webp'));
    check('another civilization: nothing Turkish left on screen', !after.imgs.some((s) => s.includes('/turkish/')), JSON.stringify(after.imgs));
    check('another civilization: the ranked record is unchanged', same(after.values, ['1042', '4', '2', '57.1%']));
    // keyboard: arrows move between the tabs
    await page.focus('.mm-tab[data-tab="ranked"]');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.screen-menu')?.dataset.tab === 'play');
    check('arrow keys switch the tabs and keep focus on them', await page.evaluate(() => document.activeElement?.dataset.tab === 'play'));
    // Find Match goes to matchmaking (the lobby starts its search as soon as the server answers)
    await tab(page, 'ranked');
    await page.click('.mm-main');
    await page.waitForSelector('.screen-lobby');
    check('Find Match opens ranked matchmaking', (await page.locator('.lobby-queue').count()) === 1);
    await ctx.close();
  }

  // ── one building after the reference: cornice, two symmetric cloth banners hanging from it, the bottom menu ≈ 14 % of the height ──
  for (const [w, h] of [[1350, 1166], [1672, 941], [1920, 1080]]) {
    const { ctx, page } = await fresh({ width: w, height: h });
    const people = ['Atlas', 'Vega', 'Gökalp', 'Lyra', 'Orion', 'Selin', 'Arda', 'Mira', 'Eren', 'Nova'];
    await page.route('**/api/leaderboard', (r) => r.fulfill({ json: { ranked: people.map((n, i) => ({ name: n, civ: 'roman', score: 2000 - i, games: 30 - i, ...(n === 'Atlas' ? { avatar: 'roman-2' } : {}), ...(n === 'Gökalp' ? { you: true } : {}) })), achievement: people.map((n, i) => ({ name: n, civ: 'roman', score: 900 - i, ...(n === 'Gökalp' ? { you: true } : {}) })) } }));
    await page.route('**/api/progress', (r) => r.fulfill({ status: 401, json: {} }));
    await openMenu(page);
    await page.waitForSelector('.mm-board-ranked[data-state="ready"]');
    // let the entrance animations finish before measuring
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
    const G = await page.evaluate(() => {
      const r = (e) => { const b = (typeof e === 'string' ? document.querySelector(e) : e).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const last = (k) => r(document.querySelector(`.mm-board-${k} .hc-row:last-child`));
      const places = (k) => [...document.querySelectorAll(`.mm-board-${k} .hc-champ, .mm-board-${k} .hc-row`)].sort((a, b) => a.dataset.place - b.dataset.place);
      const you = (k) => places(k).map((el) => el.classList.contains('is-you') && el.getAttribute('aria-current') === 'true' && !!el.querySelector('.hc-you-tag:not([hidden])'));
      return { top: r('.mm-top'), cornice: r('.mm-arcade'), rk: r('.mm-board-ranked'), ac: r('.mm-board-achievement'), rn: r('.mm-board-ranked .mm-niche'), an: r('.mm-board-achievement .mm-niche'),
        rl: last('ranked'), al: last('achievement'), king: r('.mm-scene'), dock: r('.mm-dock'), strip: r('.mm-panel-body'), band: r('.mm-band'), social: r('.mm-social'),
        portraits: ['1', '2'].map((n) => { const p = document.querySelector(`.mm-board-ranked .hc-champ[data-place="${n}"] .hc-portrait`); return [p.dataset.kind, p.querySelector('img').getAttribute('src')]; }),
        games: document.querySelector('.mm-board-ranked .hc-row[data-place="4"] .hc-games')?.textContent,
        order: ['.hc-rank', '.hc-avatar', '.hc-name', '.hc-civ .civ-flag-img', '.hc-num'].map((s) => document.querySelector(`.mm-board-ranked .hc-row[data-place="5"] ${s}`).getBoundingClientRect().left),
        avatarFits: [...document.querySelectorAll('.mm-boards .hc-row:not(.is-empty)')].every((row) => { const a = row.querySelector('.hc-avatar').getBoundingClientRect(), b = row.getBoundingClientRect(); return a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5 && Math.abs(a.width - a.height) < 1; }),
        main: r('.mm-main'), profile: r('.mm-profile'), settings: r('.mm-settings'), youR: you('ranked'), youA: you('achievement'),
        rows: places('ranked').filter((el) => el.getBoundingClientRect().height > 8).length,
        podium: ['1', '2', '3'].map((n) => r(`.mm-board-ranked .hc-champ[data-place="${n}"] .hc-medal`)),
        dice: document.querySelector('.mm-mode[data-mode="training"] svg')?.querySelectorAll('circle').length, vw: innerWidth, vh: innerHeight };
    });
    const pc = (v, of) => (v / of) * 100;
    const tag = `${w}×${h} building`;
    check(`${tag}: a cornice runs the full width right under the bar, both bays hang from it`, G.cornice.l <= 0 && G.cornice.r >= G.vw && Math.abs(G.cornice.t - G.top.b) <= 2 && Math.abs(G.rk.t - G.cornice.b) <= 1 && Math.abs(G.ac.t - G.cornice.b) <= 1, JSON.stringify({ c: G.cornice, rk: G.rk.t }));
    check(`${tag}: left banner 2.6–31.6 %, right 68.4–97.4 % of the width (mirror images), the point a little below 60 % of the height, same size`,
      Math.abs(pc(G.rk.l, G.vw) - 2.6) < 0.6 && Math.abs(pc(G.rk.r, G.vw) - 31.6) < 0.6 && Math.abs(pc(G.ac.l, G.vw) - 68.4) < 0.6 && Math.abs(pc(G.ac.r, G.vw) - 97.4) < 0.6 && Math.abs(G.rk.l - (G.vw - G.ac.r)) < 1 && pc(G.rk.b, G.vh) > 60 && pc(G.rk.b, G.vh) < 72 && Math.abs(G.rk.w - G.ac.w) < 1 && Math.abs(G.rk.h - G.ac.h) < 1,
      JSON.stringify([pc(G.rk.l, G.vw), pc(G.rk.r, G.vw), pc(G.ac.l, G.vw), pc(G.ac.r, G.vw), pc(G.rk.b, G.vh)].map((v) => v.toFixed(1))));
    check(`${tag}: a podium (the first in the middle, highest and largest) over seven places on one grid, all inside the cloth; rank · portrait · name · flag · score in that order`,
      G.podium[1].r <= G.podium[0].l && G.podium[0].r <= G.podium[2].l && G.podium[0].t < G.podium[1].t && G.podium[0].t < G.podium[2].t && G.podium[0].w > G.podium[1].w && G.rows === 10 && G.rl.b <= G.rn.b && G.al.b <= G.an.b && G.order.every((x, i, a) => i === 0 || a[i - 1] < x) && G.avatarFits, JSON.stringify({ rl: G.rl.b, rn: G.rn.b, order: G.order, fits: G.avatarFits }));
    check(`${tag}: the player's own place is lit with a "You" tag on both boards, no other`, G.youR.filter(Boolean).length === 1 && G.youR[2] && G.youA.filter(Boolean).length === 1 && G.youA[2], JSON.stringify({ r: G.youR, a: G.youA }));
    check(`${tag}: a player's chosen avatar on the podium, the civilization's symbol where none was sent; rated games on the plates`,
      G.portraits[0][0] === 'avatar' && /avatars\/roman\/avatar-2/.test(G.portraits[0][1]) && G.portraits[1][0] === 'symbol' && /civilizations\/roman\/symbol/.test(G.portraits[1][1]) && /27/.test(G.games ?? ''), JSON.stringify({ p: G.portraits, g: G.games }));
    if (w === 1672) {
      // Animations off: the hall stands still (no light, sheen or sparks running)
      await page.evaluate(() => document.body.classList.add('no-anim'));
      const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.target?.closest?.('.hc-board')).length);
      check(`${tag}: with Animations off nothing in the hall moves`, moving === 0, String(moving));
      await page.evaluate(() => document.body.classList.remove('no-anim'));
    }
    check(`${tag}: strip, PLAY row and friends bar take the last quarter of the height, down to the bottom edge, clear of the banners`, pc(G.vh - G.strip.t, G.vh) > 20 && pc(G.vh - G.strip.t, G.vh) < 28 && G.vh - G.social.b <= 17 && G.rk.b <= G.strip.t, (100 - pc(G.strip.t, G.vh)).toFixed(1));
    check(`${tag}: PLAY more than twice as wide as a plate beside it`, G.main.w / G.profile.w > 2 && Math.abs(G.profile.w - G.settings.w) < 1, (G.main.w / G.profile.w).toFixed(2));
    check(`${tag}: Custom Position has the dice icon`, G.dice === 5);
    if (w === 1350) await page.screenshot({ path: `${OUT}/menu-building-1350.png` });
    if (w === 1672) {
      // every mode: Play opens it (Computer / Local / Custom → match setup, Friend → friend lobby, Lessons → the lesson list)
      const opens = { local: '.screen-setup', hotseat: '.screen-setup', friend: '.screen-lobby', lesson: '.modal', training: '.screen-setup.training-screen' };
      const got = [];
      for (const [mode, sel] of Object.entries(opens)) {
        await openMenu(page);
        await page.click(`.mm-mode[data-mode="${mode}"]`);
        await page.click('.mm-main');
        got.push([mode, await page.waitForSelector(sel, { timeout: 8000 }).then(() => true, () => false)]);
      }
      check('Play starts each of the five modes', got.every(([, ok]) => ok), JSON.stringify(got));
      await openMenu(page);
      await page.click('.mm-profile');
      const prof = await page.waitForSelector('.screen-profile', { timeout: 8000 }).then(() => true, () => false);
      await openMenu(page);
      await page.click('.mm-settings');
      const sett = await page.waitForSelector('.st-window', { timeout: 8000 }).then(() => true, () => false);
      check('Profile and Settings open their screens', prof && sett, JSON.stringify({ prof, sett }));
    }
    await ctx.close();
  }

  // ── the player's own place under the ten: "Your place: 33 of 40" on Ranked, a hint on a board they are not on yet ──
  for (const [w, h] of [[1350, 1166], [1672, 941], [1920, 1080]]) {
    const { ctx, page } = await fresh({ width: w, height: h });
    const people = ['Atlas', 'Vega', 'Lyra', 'Orion', 'Selin', 'Arda', 'Mira', 'Eren', 'Nova', 'Kaan'];
    await page.route('**/api/leaderboard', (r) => r.fulfill({ json: { ranked: people.map((n, i) => ({ name: n, civ: 'roman', score: 2000 - i, games: 30 - i })), achievement: people.map((n, i) => ({ name: n, civ: 'roman', score: 900 - i })),
      me: { ranked: { rank: 33, of: 40, score: 1097, games: 2 }, achievement: null } } }));
    await page.route('**/api/progress', (r) => r.fulfill({ status: 401, json: {} }));
    await openMenu(page);
    await page.waitForSelector('.mm-board-ranked[data-state="ready"]');
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
    const M = await page.evaluate(() => {
      const one = (k) => { const el = document.querySelector(`.mm-board-${k} .hc-me`), niche = document.querySelector(`.mm-board-${k} .mm-niche`).getBoundingClientRect(), b = el.getBoundingClientRect(), last = document.querySelector(`.mm-board-${k} .hc-row:last-child`).getBoundingClientRect();
        return { text: el.textContent, hidden: el.hidden, hint: el.classList.contains('is-hint'), inside: b.bottom <= niche.bottom + 0.5 && b.top >= last.bottom - 0.5, oneLine: b.height < 2.2 * parseFloat(getComputedStyle(el).lineHeight || '16'), rowH: last.height }; };
      return { r: one('ranked'), a: one('achievement') };
    });
    const tag = `${w}×${h} own place`;
    check(`${tag}: Ranked shows "Your place: 33 of 40 · 1097 Elo" under the ten, inside the cloth, on one line`, !M.r.hidden && /33/.test(M.r.text) && /40/.test(M.r.text) && /1097/.test(M.r.text) && !M.r.hint && M.r.inside && M.r.oneLine && M.r.rowH > 14, JSON.stringify(M.r));
    check(`${tag}: Achievement, where the player has no place yet, shows how to get one`, !M.a.hidden && M.a.hint && /achievement/i.test(M.a.text) && M.a.inside, JSON.stringify(M.a));
    if (w === 1672) await page.screenshot({ path: `${OUT}/menu-own-place.png` });
    await ctx.close();
  }

  // ── the bottom menu on a phone: the strip, PLAY across, four equal plates in a row, the friends bar ──
  for (const [w, h] of [[390, 844], [360, 740]]) {
    const { ctx, page } = await fresh({ width: w, height: h });
    await page.route('**/api/session', (route) => route.abort());
    await openMenu(page);
    await tab(page, 'play');
    const B = await page.evaluate(() => {
      const r = (e) => { const b = (typeof e === 'string' ? document.querySelector(e) : e).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      return { strip: r('.mm-panel-body'), main: r('.mm-main'), tools: [...document.querySelectorAll('.mm-tool')].map((e) => r(e)), social: r('.mm-social'), modes: [...document.querySelectorAll('.mm-mode')].map((e) => r(e)), vh: innerHeight, vw: innerWidth,
        cut: [...document.querySelectorAll('.mm-mode-name, .mm-tool > span, .mm-main-name > span, .mm-main-line')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent),
        icons: document.querySelectorAll('.mm-mode .icon, .mm-tool .icon, .mm-main .icon').length };
    });
    const tag = `${w}×${h} bottom menu`;
    check(`${tag}: top to bottom: strip, PLAY, the four plates, friends, all across the screen`, B.strip.b <= B.main.t && B.main.b <= B.tools[0].t && B.tools[0].b <= B.social.t && B.vh - B.social.b <= 12 && [B.strip, B.main, B.social].every((b) => b.w >= B.vw * 0.93), JSON.stringify(B));
    check(`${tag}: five equal modes and four equal plates, each at least 44 high, no name cut`, B.modes.length === 5 && B.tools.length === 4 && [B.modes, B.tools].every((l) => l.every((b) => Math.abs(b.w - l[0].w) < 1 && b.h >= 44)) && !B.cut.length && B.icons === 10, JSON.stringify({ cut: B.cut, m: B.modes[0], t: B.tools[0] }));
    await page.focus('.mm-mode.selected');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    check(`${tag}: arrow keys reach the last mode`, (await page.getAttribute('.mm-mode[data-mode="training"]', 'aria-checked')) === 'true' && (await page.evaluate(() => document.activeElement?.dataset.mode)) === 'training');
    await page.click('.mm-mode[data-mode="friend"]');
    check(`${tag}: tapping a mode selects it`, (await page.getAttribute('.mm-mode[data-mode="friend"]', 'aria-checked')) === 'true');
    if (w === 390) {
      const sound = () => page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.settings.v1') ?? '{}'));
      await page.click('.mm-sound');
      const off = await sound();
      check(`${tag}: Sound off keeps the volumes and says so`, off.soundOn === false && off.sfxVolume > 0 && (await page.getAttribute('.mm-sound', 'aria-pressed')) === 'false' && /Sound off/.test(await page.textContent('.toast')), JSON.stringify(off));
      await page.click('.mm-settings');
      await page.locator('[data-key="sfxVolume"]').fill('50');
      check(`${tag}: moving the volume in the settings turns the sound on again`, (await sound()).soundOn === true);
      await openMenu(page);
      check(`${tag}: a guest has no status to choose`, (await page.locator('.mm-status:visible').count()) === 0);
      await page.screenshot({ path: `${OUT}/menu-bottom-${w}.png` });
    }
    await ctx.close();
  }

  // ── the two leaderboards and the top-right selector: names and flags straight from the game's own catalog ──
  {
    // the catalog, read from the source: civilization id → name key, then that key in each language table
    const catSrc = readFileSync('src/civ/CivilizationManager.ts', 'utf8');
    const keys = Object.fromEntries([...catSrc.matchAll(/id: '([a-z]+)',[\s\S]*?nameKey: '([^']+)'/g)].map((m) => [m[1], m[2]]));
    const table = (lang) => Object.fromEntries([...readFileSync(`src/i18n/${lang}.ts`, 'utf8').matchAll(/^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)'/gm)].map((m) => [m[1], m[2]]));
    const lang = { en: table('en'), tr: table('tr') };
    check('catalog read: four civilizations, each named in English and Turkish', Object.keys(keys).length === 4 && Object.values(keys).every((k) => lang.en[k] && lang.tr[k]), JSON.stringify(keys));
    const ids = Object.keys(keys);
    const people = ['Atlas', 'Vega', 'Gökalp', 'Lyra', 'Orion', 'Selin', 'Arda', 'Mira', 'Eren', 'Nova', 'Extra', 'Kaan'];
    // twelve players (two too many), shuffled, one with a civilization the game does not have
    const rows = (base, step) => people.map((n, i) => ({ name: n, civ: i === 3 ? 'greek' : ids[i % ids.length], score: base - i * step })).reverse();
    let data = { ranked: rows(2140, 15), achievement: rows(960, 20) };
    for (const lng of ['en', 'tr']) {
      const ctx = await browser.newContext({ viewport: { width: 1672, height: 941 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript((l) => localStorage.setItem('chess-civilizations.settings.v1', JSON.stringify({ language: l })), lng);
      await page.route('**/api/leaderboard', (r) => r.fulfill({ json: data }));
      await page.route('**/api/progress', (r) => r.fulfill({ status: 401, json: { error: 'no_session' } }));
      await page.goto(URL);
      await onboard(page, 'Gökalp');
      await page.click('[data-act="menu"]');
      await page.waitForSelector('.mm-board-ranked[data-state="ready"]');
      for (const civ of ids) {
        await setProfile(page, { civ });
        await openMenu(page);
        await page.waitForSelector('.mm-board-achievement[data-state="ready"]');
        const seen = await page.evaluate(() => {
          const flag = (el) => el && { src: el.querySelector('.civ-flag-img')?.getAttribute('src') ?? null, name: el.querySelector('.civ-flag-name')?.textContent ?? null, civ: el.dataset.civ ?? null, empty: el.classList.contains('is-empty') };
          const board = (k) => [...document.querySelectorAll(`.mm-board-${k} .hc-champ, .mm-board-${k} .hc-row`)].sort((a, b) => a.dataset.place - b.dataset.place)
            .map((el) => ({ rank: el.dataset.place, name: el.querySelector('.hc-name').textContent, score: Number(el.querySelector('.hc-num').textContent), flag: flag(el.querySelector('.civ-flag')) }));
          return { sel: flag(document.querySelector('.mm-civsel')), ranked: board('ranked'), achievement: board('achievement'), heads: [...document.querySelectorAll('.mm-board-title')].map((h) => h.textContent) };
        });
        const ok = (f, id) => f && f.src?.endsWith(`civilizations/${id}/emblem.webp`) && f.name === lang[lng][keys[id]];
        check(`${lng} ${civ}: the top-right selector shows the catalog name and flag`, ok(seen.sel, civ), JSON.stringify(seen.sel));
        if (civ !== ids[0]) continue;
        check(`${lng}: board titles are Ranked / Achievement in the interface language`, seen.heads.join() === [lang[lng]['board.ranked'], lang[lng]['board.achievement']].join(), seen.heads.join());
        for (const k of ['ranked', 'achievement']) {
          const want = [...data[k]].sort((a, b) => b.score - a.score).slice(0, 10);
          check(`${lng} ${k}: the top ten, highest score first, rank · name · score from the data`,
            seen[k].length === 10 && seen[k].every((r, i) => r.rank === String(i + 1) && r.name === want[i].name && r.score === want[i].score), JSON.stringify(seen[k].map((r) => [r.rank, r.name, r.score])));
          const bad = seen[k].filter((r, i) => (ids.includes(want[i].civ) ? !ok(r.flag, want[i].civ) : r.flag?.src || r.flag?.name));
          check(`${lng} ${k}: every civilization name and flag matches the catalog; an unknown one stays empty`, !bad.length && seen[k].some((r, i) => want[i].civ === 'greek' && r.flag?.empty), JSON.stringify(bad));
          const same = seen[k].filter((r, i) => want[i].civ === civ).every((r) => r.flag.src === seen.sel.src && r.flag.name === seen.sel.name);
          check(`${lng} ${k}: the same civilization reads the same in the table and the selector`, same);
        }
        if (lng === 'tr') await page.screenshot({ path: `${OUT}/menu-boards-tr.png` });
      }
      // another civilization: the name plate follows the catalog, the boards keep each player's own
      const pick = ids.find((id) => id !== ids[ids.length - 1]);
      await setProfile(page, { civ: pick });
      await openMenu(page);
      await page.waitForSelector('.mm-board-ranked[data-state="ready"]');
      const picked = await page.evaluate(() => {
        const f = (el) => ({ src: el?.querySelector('.civ-flag-img')?.getAttribute('src'), name: el?.querySelector('.civ-flag-name')?.textContent });
        return { sel: f(document.querySelector('.mm-civsel')), rows: [...document.querySelectorAll('.mm-board .hc-champ, .mm-board .hc-row')].map((el) => ({ player: el.querySelector('.hc-name').textContent, ...f(el.querySelector('.civ-flag')) })) };
      });
      const civOf = (n) => data.ranked.find((r) => r.name === n)?.civ;
      check(`${lng}: after choosing ${pick} in the selector it shows the catalog name "${lang[lng][keys[pick]]}" and flag`, picked.sel.src?.endsWith(`civilizations/${pick}/emblem.webp`) && picked.sel.name === lang[lng][keys[pick]], JSON.stringify(picked.sel));
      check(`${lng}: after the change every board row still shows its player's own civilization`, picked.rows.every((r) => (ids.includes(civOf(r.player)) ? r.src?.endsWith(`civilizations/${civOf(r.player)}/emblem.webp`) && r.name === lang[lng][keys[civOf(r.player)]] : !r.src && !r.name)), JSON.stringify(picked.rows.slice(0, 4)));
      // a score changes → the order follows on the next refresh
      data = { ranked: data.ranked.map((r) => (r.name === 'Kaan' ? { ...r, score: 3000 } : r)), achievement: data.achievement };
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForFunction(() => document.querySelector('.mm-board-ranked .hc-champ[data-place="1"] .hc-name')?.textContent === 'Kaan', null, { timeout: 5000 }).catch(() => null);
      const top = await page.evaluate(() => ['1', '2'].map((n) => document.querySelector(`.mm-board-ranked .hc-champ[data-place="${n}"] .hc-name`).textContent));
      check(`${lng}: a new score re-orders the ranked board`, top.join() === 'Kaan,Atlas', top.join());
      data = { ranked: rows(2140, 15), achievement: rows(960, 20) };
      await ctx.close();
    }
    // narrow or short screens: the boards step out so the king and the dock keep their room
    const { ctx, page } = await fresh({ width: 1024, height: 768 });
    await page.waitForTimeout(1200); // the banners have come down
    check('1024×768: both boards side by side at the top of the hall, inside the screen', await page.evaluate(() => {
      const [a, b] = [...document.querySelectorAll('.mm-board')].map((e) => e.getBoundingClientRect());
      return getComputedStyle(document.querySelector('.mm-boards')).display !== 'none' && a.width > 300 && Math.abs(a.top - b.top) < 1 && a.right <= b.left && b.right <= innerWidth && a.left >= 0;
    }));
    await ctx.close();
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
