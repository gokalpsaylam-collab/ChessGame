import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { OPENINGS, openingOf, openingName } from '../../src/core/openings';

describe('opening names', () => {
  it('every line is legal from the start position, with an ECO code and both names', () => {
    for (const o of OPENINGS) {
      const c = new Chess();
      for (const san of o.moves.split(' ')) expect(() => c.move(san), `${o.en}: ${san}`).not.toThrow();
      expect(o.eco).toMatch(/^[A-E]\d\d$/);
      expect(o.en.length).toBeGreaterThan(3);
      expect(o.tr.length).toBeGreaterThan(3);
    }
  });

  it('no two different names share one position', () => {
    const seen = new Map<string, string>();
    for (const o of OPENINGS) {
      const c = new Chess();
      for (const san of o.moves.split(' ')) c.move(san);
      const k = c.fen().split(' ').slice(0, 3).join(' ');
      const had = seen.get(k);
      if (had) expect(had, o.moves).toBe(o.en);
      seen.set(k, o.en);
    }
  });

  it('names a game by its latest known position, in both languages', () => {
    expect(openingOf(['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6'])?.en).toBe('Sicilian Defence: Najdorf Variation');
    expect(openingOf(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'h3'])?.eco).toBe('C68');
    const o = openingOf(['d2d4', 'd7d5', 'c2c4', 'e7e6'])!;
    expect(openingName(o, 'tr')).toBe('Reddedilmiş Vezir Gambiti');
    expect(openingName(o, 'en')).toBe("Queen's Gambit Declined");
  });

  it('finds a transposition (the same position by another move order)', () => {
    // 1.Nf3 Nf6 2.c4 e6 3.d4 b6 reaches the Queen's Indian
    expect(openingOf(['g1f3', 'g8f6', 'c2c4', 'e7e6', 'd2d4', 'b7b6'])?.en).toBe("Queen's Indian Defence");
  });

  it('no name before the first move or for an unknown first move', () => {
    expect(openingOf([])).toBeNull();
    expect(openingOf(['h2h4'])).toBeNull();
  });
});
