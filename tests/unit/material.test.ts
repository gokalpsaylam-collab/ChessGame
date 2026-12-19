/**
 * Captured pieces and material balance follow the position being looked at (src/core/material.ts):
 * stepping back through a finished game must not show the final captures.
 */
import { describe, expect, it } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';
import { materialAt } from '../../src/core/material';

const play = (ucis: string[], fen?: string) => {
  const e = new ChessEngine(fen);
  for (const u of ucis) if (!e.moveUci(u)) throw new Error(u);
  return e;
};
// 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#
const SCHOLAR = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];

describe('material of the reviewed position', () => {
  const e = play(SCHOLAR);
  it('the finished game: white took a pawn, +1', () => {
    expect(e.gameOver()?.reason).toBe('checkmate');
    const m = materialAt(e);
    expect(m.taken).toEqual({ w: ['p'], b: [] });
    expect(m.diff).toBe(1);
  });
  it.each([
    [0, 'start'],
    [5, 'after 3. Qh5'],
    [6, 'after 3... Nf6'],
  ])('ply %i (%s): nothing taken, balance 0', (ply) => {
    const m = materialAt(e, ply);
    expect(m.taken).toEqual({ w: [], b: [] });
    expect(m.diff).toBe(0);
    expect(m.onBoard).toEqual({ w: 39, b: 39 });
  });
  it('ply 7 (4. Qxf7#): white +1; back 0, forward +1 again', () => {
    expect(materialAt(e, 7).diff).toBe(1);
    expect(materialAt(e, 6).diff).toBe(0);
    expect(materialAt(e, 7).diff).toBe(1);
  });
  it('looking does not change the record', () => {
    materialAt(e, 2);
    expect(e.history().map((m) => m.lan)).toEqual(SCHOLAR);
    expect(e.gameOver()?.reason).toBe('checkmate');
  });
});

describe('special moves', () => {
  it('en passant: the pawn taken is counted at that move only', () => {
    const e = play(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
    expect(materialAt(e, 4).taken.w).toEqual([]);
    expect(materialAt(e, 5).taken.w).toEqual(['p']);
    expect(materialAt(e, 5).diff).toBe(1);
  });
  it('promotion: the new queen counts on the board', () => {
    const e = play(['a7a8q'], '4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
    expect(materialAt(e, 0).diff).toBe(1);
    expect(materialAt(e, 1).diff).toBe(9);
    expect(materialAt(e, 1).taken).toEqual({ w: [], b: [] });
  });
  it('custom start: the balance is that of the position', () => {
    const e = play(['e1e2'], '4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
    expect(materialAt(e, 0).diff).toBe(5);
    expect(materialAt(e).diff).toBe(5);
  });
});
