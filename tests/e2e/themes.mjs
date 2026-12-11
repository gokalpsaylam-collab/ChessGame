// E2E: main-menu themes – the gallery (Profile → Collection → Menu Theme), the starter themes and their
// level locks (no civilization themes), the saved choice across restarts, moving an old saved background to its new theme, and animated wallpaper motion
// (pause button, setting, reduced motion). Needs `npm run build` first.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { onboard, PROFILE_KEY } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4194;
const URL = `http://localhost:${PORT}/`;
const SETTINGS_KEY = 'chess-civilizations.settings.v1';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && resolve());
  server.on('exit', () => reject(new Error('preview exited')));
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  – ${detail}` : ''}`);
};
const STARTERS = ['endless-observatory', 'heart-of-the-board', 'before-the-storm', 'echo-of-the-move', 'last-stand'];
const LEVEL5 = 500; // game points for level 5
const browser = await chromium.launch();
const errors = [];

async function fresh(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((k) => localStorage.getItem(k) || localStorage.setItem(k, JSON.stringify({ language: 'en' })), SETTINGS_KEY);
  await page.goto(URL);
  await onboard(page, 'Ada');
  await page.click('[data-act="menu"]');
  await page.waitForSelector('.screen-menu .mm-panel');
  return { ctx, page };
}
const patchProfile = (page, fn) => page.evaluate(({ key, fn }) => { const p = JSON.parse(localStorage.getItem(key)); new Function('p', fn)(p); localStorage.setItem(key, JSON.stringify(p)); }, { key: PROFILE_KEY, fn });
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), PROFILE_KEY);
const menu = async (page) => {
  await page.goto(URL);
  await page.waitForSelector('.screen-menu .mm-panel');
  await page.waitForFunction(() => !!document.querySelector('.mm-scene-img')?.getAttribute('src'));
  return page.evaluate(() => ({ theme: document.querySelector('.screen-menu').dataset.theme, src: document.querySelector('.mm-scene-img').getAttribute('src'), flags: document.querySelectorAll('.mm-flag').length, hall: document.querySelector('.hall')?.dataset.hallBg }));
};
const gallery = async (page) => {
  await page.click('.mm-avatar');
  await page.click('[data-mode="appearance"]');
  await page.waitForSelector('.screen-profile .col-tabs');
  await page.click('[data-col-cat="theme"]');
  await page.waitForSelector('.col-area[data-area="theme"]');
  return page.evaluate(() => [...document.querySelectorAll('.col-theme')].map((b) => ({ id: b.dataset.theme, group: b.closest('[data-group]').dataset.group, open: !b.classList.contains('locked'), sel: b.classList.contains('selected'), name: b.querySelector('.col-name').textContent, cond: b.querySelector('.col-card-cond')?.textContent.trim() ?? '', prog: b.querySelector('.col-card-prog')?.textContent.trim() ?? '', img: b.querySelector('img').getAttribute('src') })));
};

try {
  // ── a new profile: Endless Observatory, the five starters in order, only the first open ──
  {
    const { ctx, page } = await fresh();
    const m = await menu(page);
    check('new profile: the menu opens on Endless Observatory (main-menu-background-1)', m.theme === 'endless-observatory' && m.src.endsWith('wallpapers/main-menu-background-1.webp') && m.flags === 0 && m.hall === 'endless-observatory', JSON.stringify(m));
    const g = await gallery(page);
    const starters = g.filter((c) => c.group === 'starter');
    check('gallery: "Starter Themes" lists the five wallpapers in order', starters.map((c) => c.id).join() === STARTERS.join() && starters.map((c) => c.name).join('|') === 'Endless Observatory|Heart of the Board|Before the Storm|Echo of the Move|The Last Stand' && starters.every((c, i) => c.img.endsWith(`main-menu-background-${i + 1}.webp`)), JSON.stringify(starters.map((c) => c.name)));
    check('gallery: no scene twice (every picture once)', new Set(g.map((c) => c.img)).size === g.length);
    check('new profile: only Endless Observatory is open and selected', starters.filter((c) => c.open).map((c) => c.id).join() === 'endless-observatory' && starters[0].sel);
    check('locked starters name their level (5, 10, 15, 20) and the player\'s level', starters.slice(1).map((c) => c.cond).join('|') === 'Opens at level 5|Opens at level 10|Opens at level 15|Opens at level 20' && starters.slice(1).every((c) => c.prog === `Your level 1 / ${c.cond.match(/\d+/)[0]}`), JSON.stringify(starters.map((c) => [c.cond, c.prog])));
    check('the gallery has only the starter themes (no civilization themes)', g.length === 5 && g.every((c) => c.group === 'starter') && (await page.locator('.col-theme-grid').count()) === 1, JSON.stringify(g.map((c) => c.id)));
    // a locked card only previews; nothing is saved
    await page.click('.col-theme[data-theme="last-stand"]');
    const prev = await page.evaluate(() => ({ stage: document.querySelector('.pf-theme-stage')?.dataset.theme, dirty: !document.querySelector('[data-role="save"]').disabled }));
    check('a locked theme previews on the stage and cannot be saved', prev.stage === 'last-stand' && !prev.dirty, JSON.stringify(prev));
    await page.screenshot({ path: 'test-results/themes-gallery-new.png' });
    await ctx.close();
  }

  // ── a level reward: Heart of the Board opens at level 5 ──
  {
    const { ctx, page } = await fresh();
    await patchProfile(page, `p.progress.points.single = ${LEVEL5 - 1};`);
    await menu(page);
    let g = await gallery(page);
    const heart = () => g.find((c) => c.id === 'heart-of-the-board');
    check('Heart of the Board stays locked one point short of level 5, showing the player\'s level', !heart().open && heart().cond === 'Opens at level 5' && heart().prog === 'Your level 4 / 5', JSON.stringify(heart()));
    await patchProfile(page, `p.progress.points.single = ${LEVEL5};`);
    const m1 = await menu(page);
    check('reaching the threshold does not change the active theme', m1.theme === 'endless-observatory', m1.theme);
    g = await gallery(page);
    check('at level 5 Heart of the Board is open (Before the Storm still locked)', heart().open && !g.find((c) => c.id === 'before-the-storm').open);
    await page.click('.col-theme[data-theme="heart-of-the-board"]');
    await page.click('[data-act="save"]');
    await page.waitForSelector('.toast');
    check('the choice is saved', (await stored(page)).menuThemeId === 'heart-of-the-board');
    const m2 = await menu(page);
    check('the menu shows main-menu-background-2, without civilization flags', m2.theme === 'heart-of-the-board' && m2.src.endsWith('wallpapers/main-menu-background-2.webp') && m2.flags === 0, JSON.stringify(m2));
    await page.reload();
    const m3 = await menu(page);
    check('after a restart the chosen theme is kept', m3.theme === 'heart-of-the-board' && m3.hall === 'heart-of-the-board', JSON.stringify(m3));
    // the player falls below the condition (e.g. a reset elsewhere): back to Endless Observatory
    await patchProfile(page, `p.progress.points.single = 0;`);
    const m4 = await menu(page);
    check('a theme whose condition is not met falls back to Endless Observatory', m4.theme === 'endless-observatory', m4.theme);
    // a save from before (a civilization theme) falls back too
    await patchProfile(page, `p.menuThemeId = 'civ-japanese'; p.progress.points.single = 9000;`);
    const m5 = await menu(page);
    check('a saved civilization theme (removed) falls back to Endless Observatory', m5.theme === 'endless-observatory', m5.theme);
    await ctx.close();
  }

  // ── an older save: its menu background moves to the same scene's new theme ──
  {
    const { ctx, page } = await fresh();
    await patchProfile(page, `delete p.menuThemeId; p.backgroundId = 'knights-gambit'; p.progress.points.single = 9000;`);
    const m = await menu(page);
    check('old "knights-gambit" background → Echo of the Move (main-menu-background-4)', m.theme === 'echo-of-the-move' && m.src.endsWith('main-menu-background-4.webp'), JSON.stringify(m));
    await patchProfile(page, `delete p.menuThemeId; p.backgroundId = 'storm-of-kings'; p.progress.points.single = 0;`);
    check('old background whose level is not reached → Endless Observatory', (await menu(page)).theme === 'endless-observatory');
    await patchProfile(page, `p.menuThemeId = 'removed-theme';`);
    check('a removed theme → Endless Observatory', (await menu(page)).theme === 'endless-observatory');
    await ctx.close();
  }

  // ── animated wallpaper: plays, pauses from the menu, the setting persists, reduced motion holds still ──
  const anim = readFileSync('tests/e2e/fixtures/animated-wallpaper.webp');
  const serveAnimated = (ctx) => ctx.route('**/wallpapers/main-menu-background-1.webp', (r) => r.fulfill({ body: anim, contentType: 'image/webp' }));
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await serveAnimated(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript((k) => localStorage.getItem(k) || localStorage.setItem(k, JSON.stringify({ language: 'en' })), SETTINGS_KEY);
    await page.goto(URL);
    await onboard(page, 'Ada');
    await page.click('[data-act="menu"]');
    await menu(page);
    await page.waitForSelector('.mm-motion:not([hidden])');
    const playing = await page.evaluate(() => ({ src: document.querySelector('.mm-scene-img').getAttribute('src'), motion: document.querySelector('.mm-scene-img').dataset.motion, label: document.querySelector('.mm-motion').title }));
    check('an animated wallpaper plays, with a pause button', playing.motion === 'playing' && playing.src.endsWith('main-menu-background-1.webp') && playing.label === 'Pause background motion', JSON.stringify(playing));
    await page.click('.mm-motion');
    await page.waitForFunction(() => document.querySelector('.mm-scene-img').dataset.motion === 'paused');
    const paused = await page.evaluate((k) => ({ src: document.querySelector('.mm-scene-img').getAttribute('src'), pressed: document.querySelector('.mm-motion').getAttribute('aria-pressed'), setting: JSON.parse(localStorage.getItem(k)).backgroundMotion }), SETTINGS_KEY);
    check('pause shows a still first frame and is remembered', paused.src.startsWith('blob:') && paused.pressed === 'true' && paused.setting === false, JSON.stringify(paused));
    await page.reload();
    await page.waitForSelector('.screen-menu .mm-panel');
    await page.waitForFunction(() => document.querySelector('.mm-scene-img')?.dataset.motion === 'paused');
    check('after a restart the wallpaper stays paused', true);
    await page.click('.mm-motion');
    await page.waitForFunction(() => document.querySelector('.mm-scene-img').dataset.motion === 'playing');
    check('play resumes the animation', (await page.getAttribute('.mm-scene-img', 'src')).endsWith('main-menu-background-1.webp'));
    // the same switch in Settings
    await page.click('.mm-settings');
    await page.waitForSelector('.st-window');
    check('Settings has a "Background motion" switch', (await page.locator('input[data-key="backgroundMotion"]').count()) === 1 && (await page.locator('input[data-key="backgroundMotion"]').isChecked()));
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, reducedMotion: 'reduce' });
    await serveAnimated(ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript((k) => localStorage.getItem(k) || localStorage.setItem(k, JSON.stringify({ language: 'en' })), SETTINGS_KEY);
    await page.goto(URL);
    await onboard(page, 'Ada');
    await page.click('[data-act="menu"]');
    await page.waitForSelector('.screen-menu .mm-panel');
    await page.waitForFunction(() => document.querySelector('.mm-scene-img')?.dataset.motion === 'paused');
    check('reduced motion: the wallpaper holds its first frame and the button is hidden', (await page.getAttribute('.mm-scene-img', 'src')).startsWith('blob:') && (await page.locator('.mm-motion').isHidden()));
    await ctx.close();
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length ? `${results.length - failed.length}/${results.length} passed` : `${results.length}/${results.length} passed`}`);
process.exit(failed.length ? 1 : 0);
