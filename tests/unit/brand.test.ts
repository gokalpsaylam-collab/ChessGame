import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

/** PNG width/height from the IHDR chunk. */
const pngSize = (f: string) => { const b = readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

describe('brand icon', () => {
  it('the approved game icon and its sizes are in public/assets/brand', () => {
    const [w, h] = pngSize('public/assets/brand/piyon.png');
    expect(w).toBe(h);
    expect(pngSize('public/assets/brand/piyon-mark.png')).toEqual([168, 168]);
    // the menu mark is the pawn cut out of its ground: PNG colour type 6 (RGBA), transparent corners
    expect(readFileSync('public/assets/brand/piyon-mark.png')[25]).toBe(6);
    expect(pngSize('public/assets/brand/favicon-32.png')).toEqual([32, 32]);
  });

  it('the page favicon is the 32 px PNG', () => {
    const html = readFileSync('index.html', 'utf8');
    const icons = [...html.matchAll(/<link rel="icon"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(icons).toEqual(['/assets/brand/favicon-32.png']);
    expect(existsSync(`public${icons[0]}`)).toBe(true);
  });

  it('the main menu shows the pawn next to the game name, with an empty alt and no frame', () => {
    const ui = readFileSync('src/ui/UIManager.ts', 'utf8');
    expect(ui).toMatch(/assets\/brand\/piyon-mark\.png/);
    expect(ui).toMatch(/<h1 class="mm-logo w-brand" lang="en"><img class="mm-logo-mark" src="\$\{BRAND_MARK\}" width="44" height="44" alt=""[^>]*><span>Chess Civilizations<\/span><\/h1>/);
    const css = readFileSync('src/styles.css', 'utf8');
    const rule = css.match(/\.mm3 \.mm-logo-mark \{([^}]*)\}/)![1];
    expect(rule).toMatch(/object-fit: contain/);
    expect(rule).toMatch(/background: none; border: 0; border-radius: 0; box-shadow: none/);
  });
});
