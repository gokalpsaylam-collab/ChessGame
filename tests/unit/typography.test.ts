import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const css = readFileSync('src/styles.css', 'utf8');
const html = readFileSync('index.html', 'utf8');
const main = readFileSync('src/main.ts', 'utf8');

describe('typography', () => {
  it('the whole game uses one typeface: Spectral', () => {
    expect(css).toMatch(/--f-main:\s*'Spectral'/);
    for (const role of ['display', 'ui', 'body', 'name']) {
      const defs = [...css.matchAll(new RegExp(`--f-${role}:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim());
      expect(defs, role).toEqual(['var(--f-main)']);
    }
    // no other family is named anywhere in the stylesheet
    expect(css).not.toMatch(/Cinzel|Barlow|Cormorant/);
    for (const m of css.matchAll(/font-family:\s*([^;}]+)/g)) expect(m[1].trim(), m[0]).toMatch(/^var\(--f-/);
    // the game bundles Spectral only (no font requests to third parties: offline and in the iOS app too)
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
    const fonts = [...main.matchAll(/import '@fontsource\/([^/]+)\/([^']+)\.css';/g)];
    expect(new Set(fonts.map((m) => m[1]))).toEqual(new Set(['spectral']));
    // every weight the game uses, with Turkish letters (latin-ext), and the two italics
    const files = new Set(fonts.map((m) => m[2]));
    for (const w of ['400', '500', '600', '700', '800', '400-italic', '500-italic'])
      for (const sub of ['latin', 'latin-ext']) expect(files.has(`${sub}-${w}`), `${sub}-${w}`).toBe(true);
  });

  it('shortened labels never clip the marks above Turkish capitals (İ, Ö, Ü, Ç, Ş, Ğ)', () => {
    // text cut with "…" may clip sideways only; clipping vertically too cut the dot of İ and the dots of Ö
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /text-overflow:\s*ellipsis/.test(m[2]) && /overflow:\s*hidden/.test(m[2]));
    expect(rules.length).toBeGreaterThan(0);
    for (const [, sel, body] of rules) expect(body, sel.trim()).toMatch(/overflow:\s*clip visible/);
  });

  it('the Unity version uses the same typeface', () => {
    const fonts = readdirSync('unity/ChessCivilizations/Assets/Resources/Fonts').filter((f) => f.endsWith('.ttf'));
    expect(fonts.every((f) => f.startsWith('Spectral-'))).toBe(true);
    const ui = readFileSync('unity/ChessCivilizations/Assets/Scripts/App/Ui.cs', 'utf8');
    const loads = [...ui.matchAll(/Resources\.Load<Font>\("Fonts\/([^"]+)"\)/g)].map((m) => `${m[1]}.ttf`);
    expect(loads.length).toBe(4);
    for (const f of loads) expect(fonts).toContain(f);
  });
});
