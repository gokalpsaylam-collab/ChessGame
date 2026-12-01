#!/usr/bin/env node
/**
 * Renders the piece set (scripts/pieces/design.mjs) to transparent PNGs with
 * headless Chromium (Playwright):
 *   public/assets/pieces/<civ>/<white|black>-<king|queen|...>.png       512×512
 *   public/assets/pieces/<civ>/mini/<white|black>-<...>.png               96×96 (simplified, for captured pieces)
 * then converts them to WebP with scripts/pieces/to-webp.py (the game loads .webp).
 * Usage: node scripts/pieces/render.mjs [civ ...] && python3 -I scripts/pieces/to-webp.py
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pieceSvg, CIVS, TYPES, TYPE_NAME } from './design.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'public', 'assets', 'pieces');
const civs = process.argv.slice(2).length ? process.argv.slice(2) : CIVS;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
for (const civ of civs) {
  mkdirSync(join(OUT, civ, 'mini'), { recursive: true });
  for (const side of ['w', 'b']) {
    for (const type of TYPES) {
      const name = `${side === 'w' ? 'white' : 'black'}-${TYPE_NAME[type]}.png`;
      for (const [size, simple, dir] of [[512, false, ''], [96, true, 'mini']]) {
        await page.setViewportSize({ width: size, height: size });
        const svg = pieceSvg(civ, side, type, { simple }).replace('width="512" height="512"', `width="${size}" height="${size}"`);
        await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
        await page.screenshot({ path: join(OUT, civ, dir, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
      }
    }
  }
  console.log('rendered', civ);
}
await browser.close();
