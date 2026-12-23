import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ART = 'unity/ChessCivilizations/Assets/Resources';

/** The app loads these while its first screen stands, so that no screen has to wait for its pictures (Theme.Preload). */
describe('the app\'s list of pictures to load early', () => {
  const names = readFileSync(`${ART}/art-preload.txt`, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  it('names only pictures that exist, each once', () => {
    expect(names.length).toBeGreaterThan(50);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => !['png', 'jpg'].some((x) => existsSync(`${ART}/Art/${n}.${x}`)))).toEqual([]);
  });
});
