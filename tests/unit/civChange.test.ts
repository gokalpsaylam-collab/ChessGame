/** What legal/pricing.html and the shop say about a Civilization Change: the progress stays, and it alone decides what is open. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { COSMETIC_TIERS, tierFor } from '../../src/core/balance';
import { isChoiceOpen, visibleChoices } from '../../src/profile/looks';
import { emptyProgress, levelFromPoints, normalizeProgress, totalPoints } from '../../src/progress/progress';
import { normalize } from '../../src/profile/ProfileStore';

const CATS = ['board', 'hall', 'pieces'] as const;
const player = (peak: number) => normalize({ username: 'Ada', civ: 'roman', progress: normalizeProgress({ ...emptyProgress(), points: { tutorial: 40, single: 500, vs: 90 }, rating: { mmr: peak - 20, peak, games: 60 } }) } as never);
const own = (p: ReturnType<typeof player>) => CATS.map((c) => visibleChoices(c, p.civ).filter((x) => x.civ).map((x) => [x.civ, isChoiceOpen(x, p.progress)]));

describe('Civilization Change', () => {
  it('Rome at 1600 MMR to Japan: the same progress, everything of Japan open, nothing of Rome left', () => {
    const before = player(1600);
    const after = normalize({ ...before, civ: 'japanese' });
    expect(after.progress).toEqual(before.progress);
    expect(levelFromPoints(totalPoints(after.progress))).toBe(levelFromPoints(totalPoints(before.progress)));
    for (const items of own(after)) {
      expect(items.length).toBeGreaterThan(0);
      expect(items.every(([civ, open]) => civ === 'japanese' && open)).toBe(true);
    }
  });
  it('below the first tier the change opens no board, hall or pieces', () => {
    const after = normalize({ ...player(tierFor('board') - 1), civ: 'japanese' });
    expect(own(after).flat().some(([, open]) => open)).toBe(false);
  });
  it('the product pages name the MMR of every tier', () => {
    for (const f of ['pricing.html', 'fiyat.html']) {
      const html = readFileSync(`public/legal/${f}`, 'utf8');
      expect([...html.matchAll(/<td data-label="[^"]*">(\d+)<\/td>/g)].map((m) => +m[1])).toEqual(COSMETIC_TIERS.map((t) => t.mmr));
    }
  });
});
