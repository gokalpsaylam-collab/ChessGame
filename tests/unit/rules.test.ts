import { describe, expect, it } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';
import { canStillMate, isDeadPosition } from '../../src/core/rules';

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

describe('isDeadPosition (locked pawn walls)', () => {
  const dead = (fen: string) => isDeadPosition(new ChessEngine(fen).pieces());
  const wall = '8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1';
  it('a full wall with only kings behind it is dead, and the engine ends the game', () => {
    expect(dead(wall)).toBe(true);
    expect(new ChessEngine(wall).gameOver()).toEqual({ reason: 'dead_position', winner: null });
    expect(can(wall, 'w')).toBe(false);
    expect(can(wall, 'b')).toBe(false);
  });
  it('a gap the king can walk through is not dead', () => {
    expect(dead('8/8/1k6/p1p1p3/P1P1P3/8/3K4/8 w - - 0 1')).toBe(false);
  });
  it('a capture that is possible now is not dead', () => {
    expect(dead('8/8/1k6/ppp1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1')).toBe(false);
  });
  it('a king that can reach an undefended enemy pawn is not dead', () => {
    expect(dead('8/8/8/p1p1p1p1/P1P1P1P1/8/3K4/1k6 w - - 0 1')).toBe(false);
  });
  it('an unblocked pawn or any other piece is not proven dead', () => {
    expect(dead('8/7p/1k6/p1p1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1')).toBe(false);
    expect(dead('8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/5B2 w - - 0 1')).toBe(false);
    expect(dead('8/8/4k3/8/8/4K3/8/8 w - - 0 1')).toBe(false);
  });
  it('the start position is not dead', () => {
    expect(dead('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(false);
  });
});
