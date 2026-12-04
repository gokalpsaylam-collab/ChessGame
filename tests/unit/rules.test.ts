import { describe, expect, it } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';
import { canStillMate } from '../../src/core/rules';

const can = (fen: string, side: 'w' | 'b') => canStillMate(new ChessEngine(fen).pieces(), side);

describe('canStillMate (flag fall: win or draw)', () => {
  it('a bare king cannot mate', () => {
    expect(can('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'b')).toBe(false);
    expect(can('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'w')).toBe(true);
  });
  it('king + one minor piece vs a bare king cannot mate', () => {
    expect(can('4k3/8/8/8/8/8/8/N3K3 w - - 0 1', 'w')).toBe(false);
    expect(can('4k3/8/8/8/8/8/8/B3K3 w - - 0 1', 'w')).toBe(false);
  });
  it('king + minor piece can mate when the other side still has material (helpmate exists)', () => {
    expect(can('4k3/4p3/8/8/8/8/8/N3K3 w - - 0 1', 'w')).toBe(true);
    expect(can('4kn2/8/8/8/8/8/8/N3K3 w - - 0 1', 'w')).toBe(true);
  });
  it('bishops all on one square colour cannot mate; on both colours they can', () => {
    expect(can('4k3/8/8/8/8/8/8/B1B1K3 w - - 0 1', 'w')).toBe(false); // a1, c1 both dark
    expect(can('1b2k3/8/8/8/8/8/8/B3K3 w - - 0 1', 'w')).toBe(false); // a1 and b8: both dark squares
    expect(can('2b1k3/8/8/8/8/8/8/B3K3 w - - 0 1', 'w')).toBe(true); // a1 dark, c8 light: a mate exists
  });
  it('two knights or a pawn keep mating chances', () => {
    expect(can('4k3/8/8/8/8/8/8/NN2K3 w - - 0 1', 'w')).toBe(true);
    expect(can('4k3/8/8/8/8/8/P7/4K3 w - - 0 1', 'w')).toBe(true);
  });
});
