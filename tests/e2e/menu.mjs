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
    const clipped = [...document.querySelectorAll('.mm-civsel .civ-flag-name, .mm-rk-stats dt, .mm-rk-stats dd, .mm-rk-rating b, .mm-btn > span:not(.sr-only), .mm-tab, .mm-mode-text b')]
      .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1)
      .map((e) => e.textContent.trim());
    return {
      tab: document.querySelector('.screen-menu').dataset.tab,
      civ: document.querySelector('.screen-menu').dataset.civ,
      scene: src('.mm-scene-img'), flag: src('.mm-flag'), pennant: src('.mm-pennant'), icon: src('.mm-civsel .civ-flag-img'),
      flags: document.querySelectorAll('.mm-flag').length, banners: [...document.querySelectorAll('.mm-boards .hc-hall')].map((h) => ({ cloth: getComputedStyle(h, '::before').backgroundImage, mask: getComputedStyle(h, '::before').maskImage || getComputedStyle(h, '::before').webkitMaskImage })),
      pennants: document.querySelectorAll('.mm-pennant-img').length,
      imgs: [...document.querySelectorAll('.screen-menu img')].filter((i) => !i.closest('.mm-boards, .mm-civmenu')).map((i) => i.getAttribute('src')),
      civName: document.querySelector('.mm-civsel .civ-flag-name')?.textContent, civSub: document.querySelector('.mm-civsel')?.getAttribute('title'), top: r('.mm-top'),
      panel: r('.mm-panel'), main: r('.mm-main'), sub: r('.mm-band'), civsel: r('.mm-civsel'), stats: r('.mm-rk-stats'), body: r('.mm-panel-body'),
      cols: [...document.querySelectorAll('.mm-rk-stats > div')].map((d) => Math.round(d.getBoundingClientRect().width)),
      act: document.querySelector('.mm-main')?.dataset.act, mainText: document.querySelector('.mm-main > span:not(.sr-only)')?.textContent,
      rating: document.querySelector('.mm-rk-rating b')?.textContent.trim(), labels: [...document.querySelectorAll('.mm-rk-stats dt')].map((d) => d.textContent),
      values: [...document.querySelectorAll('.mm-rk-stats dd')].map((d) => d.textContent), rk: document.querySelector('.mm-rk')?.dataset.state,
      panelText: document.querySelector('.mm-panel')?.textContent ?? '', name: document.querySelector('.mm-rk-name')?.textContent,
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
      check(`${tag}: selector reads "${NAMES[civ]}" / "Change civilization"`, play.civName === NAMES[civ] && play.civSub === 'Change civilization', `${play.civName} / ${play.civSub}`);
      // phones in portrait list the cards, so there the dock is taller on Play; the actions never move
      const list = w <= 900 && h > 620;
      check(`${tag}: Play → Ranked → Play keeps ${list ? '' : 'the dock edge and '}the main button in place`, (list || (same(play.panel, ranked.panel) && same(play.panel, back.panel))) && same(play.main, ranked.main) && same(play.sub, ranked.sub) && same(play.main, back.main),
        JSON.stringify({ p: play.panel, r: ranked.panel, pm: play.main, rm: ranked.main }));
      check(`${tag}: Play runs the modes (Play), Ranked the matchmaking (Find Match)`, play.act === 'play' && play.mainText === 'Play' && ranked.act === 'find-match' && ranked.mainText === 'Find Match');
      check(`${tag}: Ranked – rating, Wins / Losses / Win Rate (draws count), MMR label, no Level`,
        ranked.rating === '1042' && same(ranked.labels, ['Wins', 'Losses', 'Win Rate']) && same(ranked.values, ['4', '2', '57.1%']) && ranked.name === 'Gökalp' && !/Level/i.test(ranked.panelText) && /MMR/.test(ranked.panelText),
        JSON.stringify({ r: ranked.rating, l: ranked.labels, v: ranked.values, n: ranked.name }));
      check(`${tag}: three equal stat columns inside the panel`, ranked.cols.length === 3 && Math.max(...ranked.cols) - Math.min(...ranked.cols) <= 1 && inside(ranked.stats, ranked.panel), JSON.stringify(ranked.cols));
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
        icons: [...document.querySelectorAll('.mm-mode')].map((c) => { const i = c.querySelector('.mm-mode-icon')?.getBoundingClientRect(), n = c.querySelector('.mm-mode-name')?.getBoundingClientRect(); return !!c.querySelector('.mm-mode-icon .icon') && !c.querySelector('.mm-mode-desc') && i.right <= n.left && Math.abs((i.top + i.bottom) / 2 - (n.top + n.bottom) / 2) < 3; }),
        mark: { src: mark.getAttribute('src'), alt: mark.getAttribute('alt'), w: mark.getBoundingClientRect().width, bg: mc.backgroundColor, shadow: mc.boxShadow, border: mc.borderTopWidth, radius: mc.borderTopLeftRadius, fit: mc.objectFit, next: mark.nextElementSibling?.textContent },
        sel: [...document.querySelectorAll('.mm-mode')].map((c) => c.getAttribute('aria-checked')), plates: [...document.querySelectorAll('.mm-mode')].map((c) => (getComputedStyle(c).borderImageSource.match(/plate-(gold|dark)-ui/) || [])[1] || 'none'), band: ['.mm-profile', '.mm-main', '.mm-settings'].map((s) => (getComputedStyle(document.querySelector(s)).borderImageSource.match(/plate-(gold|dark)-ui/) || [])[1] || 'none'), selColor: getComputedStyle(document.querySelector('.mm-mode.selected .mm-mode-name')).color,
        otherColor: getComputedStyle(document.querySelector('.mm-mode:not(.selected) .mm-mode-name')).color, player: document.querySelector('.mm-player .uname')?.textContent, exit: !!document.querySelector('.mm-top .mm-exit') };
    });
    const mid = (b) => (b.l + b.r) / 2;
    check('16:9: dark top bar about 6% of the height', Math.abs(L.top.h / 941 - 0.06) < 0.012, String(L.top.h));
    check('16:9: the hall between the bar and the dock takes about three quarters of the height (thin mode strip)', Math.abs((L.dock.t - L.top.b) / 941 - 0.76) < 0.05, String(L.dock.t - L.top.b));
    check('16:9: the hall spans the full width, no left menu', L.scene.l <= 0 && L.scene.r >= 1672 && L.dock.l === 0 && L.dock.r === 1672);
    check('pawn mark: transparent PNG straight on the bar (no frame, ground or shadow), empty alt, the name next to it',
      L.mark.src.endsWith('assets/brand/piyon-mark.png') && L.mark.alt === '' && L.mark.bg === 'rgba(0, 0, 0, 0)' && L.mark.shadow === 'none' && L.mark.border === '0px' && L.mark.radius === '0px' && L.mark.fit === 'contain' && L.mark.next === 'Chess Civilizations', JSON.stringify(L.mark));
    check('top bar: the player name from the profile and an exit button', L.player === 'Gökalp' && L.exit);
    check('five cards in order: Computer, Local, Friend, Lessons, Custom position', L.modes.join() === 'local,hotseat,friend,lesson,training' && L.names.join() === 'Play vs Computer,Local Match,Play a Friend,Lessons,Custom Position', L.names.join());
    check('five modes: one row, equal widths, aligned, each only an icon left of its name on one line (no description)',
      L.cards.every((c) => Math.abs(c.t - L.cards[0].t) < 1 && Math.abs(c.w - L.cards[0].w) < 1 && Math.abs(c.h - L.cards[0].h) < 1) && L.cards.every((c, i) => !i || c.l >= L.cards[i - 1].l + L.cards[i - 1].w - 1) && L.icons.every(Boolean), JSON.stringify(L.cards));
    check('the cards fill the dock width evenly', Math.abs(L.cards[0].l - (1672 - (L.cards[4].l + L.cards[4].w))) < 2);
    check('window language: the chosen mode is the gold plate (like the active window tab), the others stone plates', L.sel.filter((x) => x === 'true').length === 1 && L.selColor !== L.otherColor && same(L.plates, L.sel.map((x) => (x === 'true' ? 'gold' : 'dark'))), JSON.stringify({ c: [L.selColor, L.otherColor], p: L.plates }));
    check('window language: Profile and Settings stone plates (like Cancel), Play the gold plate (like Save)', L.band.join() === 'dark,gold,dark', L.band.join());
    check('Play is centred on the screen, below the cards', Math.abs(mid(L.main) - 836) <= 1 && L.main.t > L.cards[0].t + L.cards[0].h, String(mid(L.main)));
    check('one sunken plate under the modes: Profile left of Play, Settings right; the civilization selector top right, under the player name',
      L.profile.r < L.main.l && L.settings.l > L.main.r && Math.abs((L.profile.t + L.profile.b) / 2 - (L.settings.t + L.settings.b) / 2) < 1 && L.main.t > L.cards[0].t + L.cards[0].h && L.civsel.t >= L.name.b - 2 && L.civsel.b <= L.top.b && L.civsel.l > 1672 / 2, JSON.stringify({ p: L.profile, s: L.settings, c: L.civsel, n: L.name }));
    // the king of the painting (21% down, centred) is in the visible part of the hall
    const king = { x: L.scene.l + 0.5 * L.scene.w, y: L.scene.t + 0.21 * L.scene.h };
    check('the floating king sits in the middle of the hall, in view', Math.abs(king.x - 836) < 30 && king.y > L.top.b + 40 && king.y < L.dock.t - 200, JSON.stringify(king));
    // clicking a card selects it; keyboard: arrows move the selection, the focus ring shows, Enter starts it
    await page.click('.mm-mode[data-mode="friend"]');
    await page.waitForTimeout(300);
    const glow = await page.evaluate(() => [...document.querySelectorAll('.mm-mode')].map((c) => (getComputedStyle(c).borderImageSource.includes('plate-gold') ? 1 : 0)).join());
    check('clicking a mode selects it and the gold plate follows', (await page.getAttribute('.mm-mode[data-mode="friend"]', 'aria-checked')) === 'true' && (await page.locator('.mm-mode.selected').count()) === 1 && glow === '0,0,1,0,0', glow);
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
    check('ranked: while the server has not answered, the tab says it is loading (no numbers)', loading.rk === 'loading' && /Loading/.test(loading.panelText) && loading.values.every((v) => v === '–'), JSON.stringify(loading.values));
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
    check('ranked: a player with no ranked games is told so (not a loading state)', none.rk === 'empty' && /No ranked games yet/.test(none.panelText) && none.rating === '1000' && same(none.values, ['0', '0', '–']), JSON.stringify({ rk: none.rk, v: none.values }));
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
    // the selector opens a short list right under it: four civilizations, yours ticked; Escape closes it again
    await page.click('.mm-civsel');
    await page.waitForSelector('.mm-civmenu:not([hidden])');
    const menu = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { n: document.querySelectorAll('.mm-civopt').length, sel: document.querySelector('.mm-civopt[aria-selected="true"]')?.dataset.civChoose, expanded: document.querySelector('.mm-civsel').getAttribute('aria-expanded'),
        under: r('.mm-civmenu').top >= r('.mm-civsel').bottom - 1, inView: r('.mm-civmenu').right <= innerWidth && r('.mm-civmenu').left >= 0, focus: document.activeElement?.classList.contains('mm-civopt') };
    });
    check('the selector opens a list of the four civilizations right under it, the current one ticked and focused', menu.n === 4 && menu.sel === 'turkish' && menu.expanded === 'true' && menu.under && menu.inView && menu.focus, JSON.stringify(menu));
    await page.keyboard.press('Escape');
    check('Escape closes the list', await page.locator('.mm-civmenu').isHidden());
    await page.click('.mm-civsel');
    await page.click('.mm-civopt[data-civ-choose="egyptian"]');
    await page.waitForSelector('.toast');
    await page.waitForSelector('.screen-menu .mm-panel');
    check('choosing from the list saves the civilization at once', await page.evaluate(() => JSON.parse(localStorage.getItem('chess-civilizations.profile.v1')).civ) === 'egyptian');
    await page.waitForFunction(() => document.querySelector('.mm-rk')?.getAttribute('aria-busy') === 'false', null, { timeout: 15000 });
    const after = await state(page);
    check('after the change: still on the Ranked tab', after.tab === 'ranked' && after.act === 'find-match');
    check('after the change: emblem and name are Egypt; the menu theme stays the player\'s choice',
      after.civ === 'egyptian' && after.icon.includes('/egyptian/') && after.civName === 'Egypt' && after.scene?.endsWith('wallpapers/main-menu-background-1.webp'));
    check('after the change: nothing Turkish left on screen', !after.imgs.some((s) => s.includes('/turkish/')), JSON.stringify(after.imgs));
    check('after the change: the ranked record is unchanged', after.rating === '1042' && same(after.values, ['4', '2', '57.1%']));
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
        rl: last('ranked'), al: last('achievement'), king: r('.mm-scene'), dock: r('.mm-dock'), strip: r('.mm-panel-body'), band: r('.mm-band'),
        portraits: ['1', '2'].map((n) => { const p = document.querySelector(`.mm-board-ranked .hc-champ[data-place="${n}"] .hc-portrait`); return [p.dataset.kind, p.querySelector('img').getAttribute('src')]; }),
        games: document.querySelector('.mm-board-ranked .hc-row[data-place="4"] .hc-games')?.textContent,
        order: ['.hc-rank', '.hc-avatar', '.hc-name', '.hc-civ .civ-flag-img', '.hc-num'].map((s) => document.querySelector(`.mm-board-ranked .hc-row[data-place="5"] ${s}`).getBoundingClientRect().left),
        avatarFits: [...document.querySelectorAll('.mm-boards .hc-row:not(.is-empty)')].every((row) => { const a = row.querySelector('.hc-avatar').getBoundingClientRect(), b = row.getBoundingClientRect(); return a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5 && Math.abs(a.width - a.height) < 1; }),
        main: r('.mm-main'), profile: r('.mm-profile'), settings: r('.mm-settings'), youR: you('ranked'), youA: you('achievement'),
        rows: places('ranked').filter((el) => el.getBoundingClientRect().height > 8).length,
        podium: ['1', '2', '3'].map((n) => r(`.mm-board-ranked .hc-champ[data-place="${n}"] .hc-medal`)),
        dice: document.querySelector('.mm-mode[data-mode="training"] .mm-mode-icon svg')?.querySelectorAll('circle').length, vw: innerWidth, vh: innerHeight };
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
    check(`${tag}: the strip and the base together take about the last 14 % of the height, on the bottom edge`, Math.abs(pc(G.vh - G.strip.t, G.vh) - 14) < 2.2 && G.vh - G.band.b <= 14, (100 - pc(G.strip.t, G.vh)).toFixed(1));
    check(`${tag}: Profile · Play · Settings on one axis, Play about 20 % wider`, Math.abs((G.main.t + G.main.b) - (G.profile.t + G.profile.b)) < 2 && Math.abs((G.main.t + G.main.b) - (G.settings.t + G.settings.b)) < 2 && Math.abs(G.main.w / G.profile.w - 1.2) < 0.08 && Math.abs(G.profile.w - G.settings.w) < 1, (G.main.w / G.profile.w).toFixed(2));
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

  // ── the bottom menu: one near-full-width strip of modes, right under it the base with Profile · Play · Settings ──
  for (const [w, h] of [[1672, 941], [390, 844]]) {
    const { ctx, page } = await fresh({ width: w, height: h });
    await page.route('**/api/session', (route) => route.abort());
    await openMenu(page);
    await tab(page, 'play');
    const B = await page.evaluate(() => {
      const r = (e) => { const b = (typeof e === 'string' ? document.querySelector(e) : e).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const modes = document.querySelector('.mm-modes');
      return { strip: r('.mm-panel-body'), band: r('.mm-band'), main: r('.mm-main'), profile: r('.mm-profile'), settings: r('.mm-settings'), vh: innerHeight, vw: innerWidth,
        scroll: modes.scrollWidth > modes.clientWidth + 1, overflow: getComputedStyle(modes).overflowX, names: [...document.querySelectorAll('.mm-mode-name')].map((n) => n.scrollWidth <= n.clientWidth + 1),
        icons: [...document.querySelectorAll('.mm-mode-icon .icon')].length, mainIcon: !!document.querySelector('.mm-main > .icon'), mainFont: getComputedStyle(document.querySelector('.mm-main')).fontFamily };
    });
    const tag = `${w}×${h} bottom menu`;
    check(`${tag}: the strip spans almost the full width, the base sits right under it on the bottom edge`, B.strip.w >= B.vw * 0.94 && B.band.t - B.strip.b >= 0 && B.band.t - B.strip.b <= 12 && B.vh - B.band.b <= 18, JSON.stringify({ s: B.strip, b: B.band }));
    check(`${tag}: Profile left, Play in the middle and wider, Settings right; Play has a play icon and the serif face`, B.profile.r <= B.main.l && B.main.r <= B.settings.l && B.main.w > B.profile.w && B.main.w > B.settings.w && B.mainIcon && /Spectral/.test(B.mainFont), JSON.stringify({ p: B.profile.w, m: B.main.w, s: B.settings.w }));
    check(`${tag}: five gold icons, no name cut; the strip scrolls sideways when the names need room`, B.icons === 5 && B.names.every(Boolean) && B.overflow === 'auto' && (w > 900 ? !B.scroll : B.scroll), JSON.stringify({ scroll: B.scroll, names: B.names }));
    if (w <= 900) {
      // keyboard: arrows move the selection to the last mode and it scrolls into view; touch: tapping selects
      await page.focus('.mm-mode.selected');
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(400);
      const k = await page.evaluate(() => { const m = document.querySelector('.mm-mode[data-mode="training"]'), box = document.querySelector('.mm-modes').getBoundingClientRect(), b = m.getBoundingClientRect(); return { sel: m.getAttribute('aria-checked'), focus: document.activeElement === m, visible: b.left >= box.left - 1 && b.right <= box.right + 1 }; });
      check(`${tag}: arrow keys reach the last mode and scroll it into view`, k.sel === 'true' && k.focus && k.visible, JSON.stringify(k));
      await page.tap?.('.mm-mode[data-mode="friend"]').catch(() => page.click('.mm-mode[data-mode="friend"]'));
      await page.click('.mm-mode[data-mode="friend"]');
      check(`${tag}: tapping a mode selects it`, (await page.getAttribute('.mm-mode[data-mode="friend"]', 'aria-checked')) === 'true');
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
          return { sel: flag(document.querySelector('.mm-civsel .civ-flag')), ranked: board('ranked'), achievement: board('achievement'), heads: [...document.querySelectorAll('.mm-board-title')].map((h) => h.textContent) };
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
      // pick another civilization from the top-right selector: the selector follows the catalog, the boards keep each player's own
      const pick = ids.find((id) => id !== ids[ids.length - 1]);
      await page.click('.mm-civsel');
      await page.click(`.mm-civopt[data-civ-choose="${pick}"]`);
      await page.waitForSelector('.toast');
      await page.waitForSelector('.mm-board-ranked[data-state="ready"]');
      const picked = await page.evaluate(() => {
        const f = (el) => ({ src: el?.querySelector('.civ-flag-img')?.getAttribute('src'), name: el?.querySelector('.civ-flag-name')?.textContent });
        return { sel: f(document.querySelector('.mm-civsel .civ-flag')), rows: [...document.querySelectorAll('.mm-board .hc-champ, .mm-board .hc-row')].map((el) => ({ player: el.querySelector('.hc-name').textContent, ...f(el.querySelector('.civ-flag')) })) };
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
