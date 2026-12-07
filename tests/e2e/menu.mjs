// Browser test for the main menu: one shared layout for all four civilizations. Each civ shows its own
// clean scene with the official wall flag (banner-cloth) and pennant (banner) and its emblem in the
// selector; Play and Ranked share the left panel (edge and main button never move); Ranked shows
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
    if (patch.civPoints) p.progress.civPoints = patch.civPoints;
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
      panel: r('.mm-panel'), main: r('.mm-main'), sub: r('.mm-sub'), civsel: r('.mm-civsel'), stats: r('.mm-rk-stats'), body: r('.mm-panel-body'),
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
      // the civilization's own menu theme (a reward opened at level 5 with that civilization)
      await setProfile(page, { civ, rating: RECORD, theme: `civ-${civ}`, civPoints: { [civ]: 500 } });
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
      check(`${tag}: own clean scene, official flag + pennant, emblem in the selector`,
        play.scene?.endsWith(`civilizations/${civ}/menu-scene.webp`) && play.flag?.endsWith(`civilizations/${civ}/banner-cloth.webp`) && play.pennant?.endsWith(`civilizations/${civ}/banner.webp`) && play.icon?.endsWith(`civilizations/${civ}/emblem.webp`) && play.flags === 1 && play.pennants === 1,
        JSON.stringify({ scene: play.scene, flag: play.flag, pennant: play.pennant, icon: play.icon }));
      check(`${tag}: nothing of another civilization on screen`, ![...play.imgs, ...ranked.imgs].some((s) => others.some((o) => s?.includes(`/${o}/`))), JSON.stringify(ranked.imgs));
      check(`${tag}: selector reads "${NAMES[civ]}" / "Change civilization"`, play.civName === NAMES[civ] && play.civSub === 'Change civilization', `${play.civName} / ${play.civSub}`);
      check(`${tag}: Play → Ranked → Play keeps the panel edge and the main button in place`, same(play.panel, ranked.panel) && same(play.main, ranked.main) && same(play.sub, ranked.sub) && same(play.panel, back.panel) && same(play.main, back.main),
        JSON.stringify({ p: play.panel, r: ranked.panel, pm: play.main, rm: ranked.main }));
      check(`${tag}: Play runs the modes (Play), Ranked the matchmaking (Find Match)`, play.act === 'play' && play.mainText === 'Play' && ranked.act === 'find-match' && ranked.mainText === 'Find Match');
      check(`${tag}: Ranked – rating, Wins / Losses / Win Rate (draws count), no Level or MMR`,
        ranked.rating === '1042' && same(ranked.labels, ['Wins', 'Losses', 'Win Rate']) && same(ranked.values, ['4', '2', '57.1%']) && ranked.name === 'Gökalp' && !/Level|MMR/i.test(ranked.panelText),
        JSON.stringify({ r: ranked.rating, l: ranked.labels, v: ranked.values, n: ranked.name }));
      check(`${tag}: three equal stat columns inside the panel`, ranked.cols.length === 3 && Math.max(...ranked.cols) - Math.min(...ranked.cols) <= 1 && inside(ranked.stats, ranked.panel), JSON.stringify(ranked.cols));
      check(`${tag}: no clipped text, no horizontal scroll, selector clear of the panel`,
        !play.clipped.length && !ranked.clipped.length && play.docW <= w && ranked.docW <= w && ranked.docH <= h && !overlap(ranked.civsel, ranked.panel) && ranked.civsel.r <= w && ranked.civsel.b <= h && inside(ranked.main, ranked.panel) && inside(ranked.sub, ranked.panel),
        JSON.stringify({ clipped: [...play.clipped, ...ranked.clipped], docW: ranked.docW, docH: ranked.docH, civsel: ranked.civsel, panel: ranked.panel }));
      frames.push({ panel: play.panel, main: play.main });
    }
    check(`${shape}: the panel and main button sit at the same place for every civilization`, frames.every((f) => same(f, frames[0])), JSON.stringify(frames));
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
    // the menu is built from the settings window: same window, head, plates, well and foot bar
    const look = (pairs) => page.evaluate((pairs) => pairs.map(([k, sel]) => { const e = document.querySelector(sel); if (!e) return [k, null]; const c = getComputedStyle(e); return [k, [c.fontFamily, c.fontWeight, (parseFloat(c.letterSpacing) / parseFloat(c.fontSize) || 0).toFixed(2), c.textTransform, c.color, c.borderImageSource, c.backgroundImage.replace(/url\([^)]*\/([^/)]+)\)/g, '$1')].join(' | ')]; }), pairs);
    const menuPairs = [['window', '.mm-panel.w-window'], ['kicker', '.mm-panel .w-kicker'], ['title', '.mm-panel .w-title'], ['gold', '.mm-main'], ['stone', '.mm-settings'], ['foot', '.mm-band.w-foot']];
    const menuLook = await look(menuPairs);
    const civsel = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.mm-civsel')); return { shadow: c.boxShadow, blur: c.backdropFilter || c.webkitBackdropFilter }; });
    check('civilization selector is set into the scene (inset shadow, blurred backdrop)', /inset/.test(civsel.shadow) && /blur/.test(civsel.blur), JSON.stringify(civsel));
    await page.click('.mm-settings');
    await page.waitForSelector('.st-window');
    const setLook = await look([['window', '.st-window'], ['kicker', '.st-window .w-head .w-kicker'], ['title', '.st-window .w-head .w-title'], ['gold', '.w-foot .plate.gold'], ['stone', '.pack-opt.plate:not(.gold)'], ['foot', '.st-window .w-foot']]);
    const diff = menuLook.filter(([k, v], i) => (k === 'stone' ? v?.split(' | ').slice(5).join() !== setLook[i][1]?.split(' | ').slice(5).join() : v !== setLook[i][1])).map(([k, v], i) => `${k}: ${v} ≠ ${setLook[i][1]}`);
    check('menu and settings: same window, kicker, title, gold + stone plates and foot bar', !diff.length, diff.join(' ; '));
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
