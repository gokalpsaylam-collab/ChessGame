// E2E: a choice on a menu screen leaves the screen where it is. Every choice of every screen is scrolled to the middle
// and used; it may not move under the finger. Runs without the browser's scroll anchoring, which Safari does not have.
// Needs `npm run build` first.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { onboard } from './lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4198;
const URL = `http://localhost:${PORT}/`;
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
const browser = await chromium.launch();
/** Buttons that leave the screen or ask first. */
const LEAVES = ['back', 'close', 'play', 'start', 'save', 'reset', 'account', 'shop', 'menu', 'cancel', 'install', 'export', 'import'];
/** Other texts below a changed choice may take a line more or less (another language, a longer description). */
const NEAR = 20;

async function run(w, h, phone) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>* { overflow-anchor: none !important; }</style>')));
  await page.goto(URL);
  await onboard(page, 'Gökalp');
  const profile = async (mode) => {
    await page.click('.mm-avatar');
    await page.click(`.pf-head [data-mode="${mode}"]`);
  };
  const play = async (mode) => {
    await page.click(`.mm-mode[data-mode="${mode}"]`);
    await page.click('.mm-main');
  };
  const screens = {
    'match setup': () => play('local'),
    'custom position': () => play('training'),
    settings: () => page.click('.mm-settings'),
    profile: () => profile('profile'),
    ...Object.fromEntries(['frame', 'title'].map((row) => [`profile, ${row} open`, async () => { await profile('profile'); await page.click(`[data-road-row="${row}"]`); }])),
    achievements: () => profile('achievements'),
    collection: () => profile('appearance'),
    ...Object.fromEntries(['board', 'hall', 'pieces', 'theme'].map((row) => [`collection, ${row} open`, async () => { await profile('appearance'); await page.click(`[data-col-row="${row}"]`); }])),
  };
  for (const [name, open] of Object.entries(screens)) {
    await page.goto(URL);
    await page.waitForSelector('.screen-menu');
    await open();
    await page.waitForTimeout(200);
    const choices = await page.evaluate(({ leaves, open }) => {
      const sel = (e) => e.tagName.toLowerCase() + Object.entries(e.dataset).filter(([k]) => !/scroll|watch|fade/.test(k)).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}=${JSON.stringify(v)}]`).join('');
      return [...new Set([...document.querySelectorAll('.w-window button, .w-window input[type="checkbox"]')]
        .filter((e) => !e.disabled && e.getClientRects().length && Object.keys(e.dataset).length && !e.closest('.w-foot, .pf-head') && !(open && (e.dataset.colRow || e.dataset.roadRow)) && !leaves.includes(e.dataset.act)).map(sel))];
    }, { leaves: LEAVES, open: name.includes('open') });
    const moved = [];
    let used = 0;
    for (const c of choices) {
      const y = () => page.evaluate((c) => document.querySelector(`.w-window ${c}`)?.getBoundingClientRect().top ?? null, c);
      await page.evaluate((c) => document.querySelector(`.w-window ${c}`)?.scrollIntoView({ block: 'center' }), c);
      const before = await y();
      if (before === null) continue;
      await page.evaluate((c) => document.querySelector(`.w-window ${c}`).click(), c);
      await page.waitForTimeout(60);
      const after = await y();
      if (after === null) continue;
      // a heading opens and closes in its place; the next one starts with all of them closed again
      if (/data-(col|road)-row/.test(c) && !name.includes('open')) await page.evaluate((c) => document.querySelector(`.w-window ${c}[aria-expanded="true"]`)?.click(), c);
      used++;
      if (Math.abs(after - before) > NEAR) moved.push(`${c} ${Math.round(after - before)}`);
    }
    check(`${w}×${h} ${name}: ${used} choices, the screen stays where it is`, used > 1 && !moved.length, moved.join(' · '));
  }
  // the achievement families, scrolled up to the top edge: the longest way down, and the contents differ in length
  await page.goto(URL);
  await page.waitForSelector('.screen-menu');
  await profile('achievements');
  const jumps = [];
  const cats = ['tutorial', 'vs', 'skill', 'collection'];
  for (const from of cats) for (const to of cats) if (from !== to) {
    const by = await page.evaluate(async ([from, to]) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const tab = (c) => document.querySelector(`[data-ach-family="${c}"]`);
      tab(from).click();
      await frame();
      tab(to).scrollIntoView({ block: 'start' });
      await frame();
      const before = tab(to).getBoundingClientRect().top;
      tab(to).click();
      await frame();
      return tab(to).getBoundingClientRect().top - before;
    }, [from, to]);
    if (Math.abs(by) > 2) jumps.push(`${from}>${to} ${Math.round(by)}`);
  }
  check(`${w}×${h} collection: another tab, chosen from far down, stays under the finger`, !jumps.length, jumps.join(' · '));
  await ctx.close();
}
try {
  await Promise.all([run(1366, 768, false), run(390, 844, true), run(844, 390, true)]);
} catch (e) {
  check('run completed', false, String(e).slice(0, 300));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
