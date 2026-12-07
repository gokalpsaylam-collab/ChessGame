// Browser test for the main menu: one shared panoramic layout for all four civilizations. The hall (the
// profile's menu theme) spans the width; a stone dock along the bottom holds five mode cards (or the ranked
// record), Profile · Play · civilization over Settings; each civ shows its emblem in the selector; Play and
// Ranked share the dock (the main button never moves); Ranked shows
// rating + Wins / Losses / Win Rate from the profile's ranked record (loading / no games / offline told
// apart); changing the civilization swaps every civ layer at once and keeps the open tab. Checked on
// several screen shapes for clipping and overlap. Run `npm run build` first. Screenshots: test-results/menu-*.png
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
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
    const clipped = [...document.querySelectorAll('.mm-civsel-text b, .mm-civsel-text small, .mm-rk-stats dt, .mm-rk-stats dd, .mm-rk-rating b, .mm-btn > span:not(.sr-only), .mm-tab, .mm-mode-text b')]
      .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1)
      .map((e) => e.textContent.trim());
    return {
      tab: document.querySelector('.screen-menu').dataset.tab,
      civ: document.querySelector('.screen-menu').dataset.civ,
      scene: src('.mm-scene-img'), flag: src('.mm-flag'), pennant: src('.mm-pennant'), icon: src('.mm-civsel-icon img'),
      flags: document.querySelectorAll('.mm-flag').length, pennants: document.querySelectorAll('.mm-pennant').length,
      imgs: [...document.querySelectorAll('.screen-menu img')].map((i) => i.getAttribute('src')),
      civName: document.querySelector('.mm-civsel-text b')?.textContent, civSub: document.querySelector('.mm-civsel-text small')?.textContent,
      panel: r('.mm-panel'), main: r('.mm-main'), sub: r('.mm-band'), civsel: r('.mm-civsel'), stats: r('.mm-rk-stats'), body: r('.mm-panel-body'),
      cols: [...document.querySelectorAll('.mm-rk-stats > div')].map((d) => Math.round(d.getBoundingClientRect().width)),
      act: document.querySelector('.mm-main')?.dataset.act, mainText: document.querySelector('.mm-main span')?.textContent,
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
      check(`${tag}: the menu theme's wallpaper (no flags), the civilization's emblem in the selector`,
        play.scene?.endsWith('wallpapers/main-menu-background-1.png') && play.icon?.endsWith(`civilizations/${civ}/emblem.webp`) && play.flags === 0 && play.pennants === 0,
        JSON.stringify({ scene: play.scene, icon: play.icon, flags: play.flags }));
      check(`${tag}: nothing of another civilization on screen`, ![...play.imgs, ...ranked.imgs].some((s) => others.some((o) => s?.includes(`/${o}/`))), JSON.stringify(ranked.imgs));
      check(`${tag}: selector reads "${NAMES[civ]}" / "Change civilization"`, play.civName === NAMES[civ] && play.civSub === 'Change civilization', `${play.civName} / ${play.civSub}`);
      // phones in portrait list the cards, so there the dock is taller on Play; the actions never move
      const list = w <= 900 && h > 620;
      check(`${tag}: Play → Ranked → Play keeps ${list ? '' : 'the dock edge and '}the main button in place`, (list || (same(play.panel, ranked.panel) && same(play.panel, back.panel))) && same(play.main, ranked.main) && same(play.sub, ranked.sub) && same(play.main, back.main),
        JSON.stringify({ p: play.panel, r: ranked.panel, pm: play.main, rm: ranked.main }));
      check(`${tag}: Play runs the modes (Play), Ranked the matchmaking (Find Match)`, play.act === 'play' && play.mainText === 'Play' && ranked.act === 'find-match' && ranked.mainText === 'Find Match');
      check(`${tag}: Ranked – rating, Wins / Losses / Win Rate (draws count), no Level or MMR`,
        ranked.rating === '1042' && same(ranked.labels, ['Wins', 'Losses', 'Win Rate']) && same(ranked.values, ['4', '2', '57.1%']) && ranked.name === 'Gökalp' && !/Level|MMR/i.test(ranked.panelText),
        JSON.stringify({ r: ranked.rating, l: ranked.labels, v: ranked.values, n: ranked.name }));
      check(`${tag}: three equal stat columns inside the panel`, ranked.cols.length === 3 && Math.max(...ranked.cols) - Math.min(...ranked.cols) <= 1 && inside(ranked.stats, ranked.panel), JSON.stringify(ranked.cols));
      check(`${tag}: no clipped text, no horizontal scroll, selector in the dock clear of the main button`,
        !play.clipped.length && !ranked.clipped.length && play.docW <= w && ranked.docW <= w && ranked.docH <= h && inside(ranked.civsel, ranked.panel) && !overlap(ranked.civsel, ranked.main) && !overlap(ranked.civsel, ranked.stats) && ranked.civsel.r <= w && ranked.civsel.b <= h && inside(ranked.main, ranked.panel) && inside(ranked.sub, ranked.panel),
        JSON.stringify({ clipped: [...play.clipped, ...ranked.clipped], docW: ranked.docW, docH: ranked.docH, civsel: ranked.civsel, panel: ranked.panel }));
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
      return { top: r('.mm-top'), dock: r('.mm-dock'), main: r('.mm-main'), profile: r('.mm-profile'), settings: r('.mm-settings'), civsel: r('.mm-civsel'), crest: r('.mm-crest'), scene: r('.mm-scene'),
        cards: [...document.querySelectorAll('.mm-mode')].map((c) => { const b = c.getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; }),
        modes: [...document.querySelectorAll('.mm-mode')].map((c) => c.dataset.mode), names: [...document.querySelectorAll('.mm-mode-name')].map((c) => c.textContent),
        icons: [...document.querySelectorAll('.mm-mode')].map((c) => !!c.querySelector('.mm-mode-icon .icon') && !!c.querySelector('.mm-mode-desc')?.textContent),
        mark: { src: mark.getAttribute('src'), alt: mark.getAttribute('alt'), w: mark.getBoundingClientRect().width, bg: mc.backgroundColor, shadow: mc.boxShadow, border: mc.borderTopWidth, radius: mc.borderTopLeftRadius, fit: mc.objectFit, next: mark.nextElementSibling?.textContent },
        sel: [...document.querySelectorAll('.mm-mode')].map((c) => c.getAttribute('aria-checked')), selColor: getComputedStyle(document.querySelector('.mm-mode.selected .mm-mode-name')).color,
        otherColor: getComputedStyle(document.querySelector('.mm-mode:not(.selected) .mm-mode-name')).color, player: document.querySelector('.mm-player .uname')?.textContent, exit: !!document.querySelector('.mm-top .mm-exit') };
    });
    const mid = (b) => (b.l + b.r) / 2;
    check('16:9: dark top bar about 6% of the height', Math.abs(L.top.h / 941 - 0.06) < 0.012, String(L.top.h));
    check('16:9: the hall between the bar and the dock takes about two thirds of the height', Math.abs((L.dock.t - L.top.b) / 941 - 2 / 3) < 0.05, String(L.dock.t - L.top.b));
    check('16:9: the hall spans the full width, no left menu', L.scene.l <= 0 && L.scene.r >= 1672 && L.dock.l === 0 && L.dock.r === 1672);
    check('pawn mark: transparent PNG straight on the bar (no frame, ground or shadow), empty alt, the name next to it',
      L.mark.src.endsWith('assets/brand/piyon-mark.png') && L.mark.alt === '' && L.mark.bg === 'rgba(0, 0, 0, 0)' && L.mark.shadow === 'none' && L.mark.border === '0px' && L.mark.radius === '0px' && L.mark.fit === 'contain' && L.mark.next === 'Chess Civilizations', JSON.stringify(L.mark));
    check('top bar: the player name from the profile and an exit button', L.player === 'Gökalp' && L.exit);
    check('five cards in order: Computer, Local, Friend, Lessons, Custom position', L.modes.join() === 'local,hotseat,friend,lesson,training' && L.names.join() === 'Play vs Computer,Local Match,Play a Friend,Lessons,Custom Position', L.names.join());
    check('five cards: one row, equal widths, aligned, each with an icon, name and description',
      L.cards.every((c) => Math.abs(c.t - L.cards[0].t) < 1 && Math.abs(c.w - L.cards[0].w) < 1 && Math.abs(c.h - L.cards[0].h) < 1) && L.cards.every((c, i) => !i || c.l > L.cards[i - 1].l + L.cards[i - 1].w) && L.icons.every(Boolean), JSON.stringify(L.cards));
    check('the cards fill the dock width evenly', Math.abs(L.cards[0].l - (1672 - (L.cards[4].l + L.cards[4].w))) < 2);
    check('the selected card: dark text on gold; the others ivory', L.sel.filter((x) => x === 'true').length === 1 && L.selColor !== L.otherColor, `${L.selColor} / ${L.otherColor}`);
    check('Play is centred on the screen, below the cards', Math.abs(mid(L.main) - 836) <= 1 && L.main.t > L.cards[0].t + L.cards[0].h, String(mid(L.main)));
    check('crown cap centred on the dock edge', Math.abs(mid(L.crest) - 836) <= 1 && L.crest.t < L.dock.t && L.crest.b > L.dock.t);
    check('Profile bottom left; Settings bottom right with the civilization selector right above it',
      L.profile.l < 80 && L.profile.b > L.main.t && L.settings.r > 1672 - 80 && L.civsel.b <= L.settings.t + 1 && L.civsel.r > 1672 - 80 && L.civsel.l > L.main.r, JSON.stringify({ p: L.profile, s: L.settings, c: L.civsel }));
    // the king of the painting (21% down, centred) is in the visible part of the hall
    const king = { x: L.scene.l + 0.5 * L.scene.w, y: L.scene.t + 0.21 * L.scene.h };
    check('the floating king sits in the middle of the hall, in view', Math.abs(king.x - 836) < 30 && king.y > L.top.b + 40 && king.y < L.dock.t - 200, JSON.stringify(king));
    // clicking a card selects it; keyboard: arrows move the selection, the focus ring shows, Enter starts it
    await page.click('.mm-mode[data-mode="friend"]');
    check('clicking a card selects it', (await page.getAttribute('.mm-mode[data-mode="friend"]', 'aria-checked')) === 'true' && (await page.locator('.mm-mode.selected').count()) === 1);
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
    check('a new profile shows the first starter theme (Endless Observatory), without civilization flags', first.scene?.endsWith('wallpapers/main-menu-background-1.png') && first.flags === 0 && first.pennants === 0 && (await page.getAttribute('.screen-menu', 'data-theme')) === 'endless-observatory', JSON.stringify(first.scene));
    await tab(page, 'ranked');
    const civsel = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.mm-civsel')); return { shadow: c.boxShadow, blur: c.backdropFilter || c.webkitBackdropFilter }; });
    check('civilization selector is set into the scene (inset shadow, blurred backdrop)', /inset/.test(civsel.shadow) && /blur/.test(civsel.blur), JSON.stringify(civsel));
    await page.click('.mm-settings');
    await page.waitForSelector('.st-window');
    const setBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.click('[data-act="back"]');
    await page.waitForSelector('.screen-menu .mm-panel');
    await page.click('.mm-civsel');
    await page.waitForSelector('.screen-profile .pf-civ[data-civ-pick]');
    const profBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('profile and settings: same page colour', setBg === profBg, `${setBg} / ${profBg}`);
    check('the selector opens the civilization choice', (await page.locator('.pf-civ[data-civ-pick]').count()) === 4);
    await page.click('.pf-civ[data-civ-pick="egyptian"]');
    await page.click('[data-act="save"]');
    await page.waitForSelector('.toast');
    await page.click('[data-act="close"]');
    await page.waitForSelector('.screen-menu .mm-panel');
    await page.waitForFunction(() => document.querySelector('.mm-rk')?.getAttribute('aria-busy') === 'false', null, { timeout: 15000 });
    const after = await state(page);
    check('after the change: still on the Ranked tab', after.tab === 'ranked' && after.act === 'find-match');
    check('after the change: emblem and name are Egypt; the menu theme stays the player\'s choice',
      after.civ === 'egyptian' && after.icon.includes('/egyptian/') && after.civName === 'Egypt' && after.scene?.endsWith('wallpapers/main-menu-background-1.png'));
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
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
