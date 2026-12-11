import { describe, it, expect } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';
import { PUZZLES, puzzleAccepts, puzzleDone, puzzleReply, puzzleSide, solverMoves } from '../../src/progress/puzzles';
import { parsePuzzleProgress } from '../../src/progress/puzzleProgress';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const material = (e: ChessEngine, c: 'w' | 'b') => e.fen().split(' ')[0].split('').reduce((s, ch) => {
  const v = VALUE[ch.toLowerCase()];
  if (v === undefined) return s;
  return s + ((ch === ch.toUpperCase()) === (c === 'w') ? v : 0);
}, 0);

describe('puzzles', () => {
  it('has puzzles of every kind with unique ids and positions', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(20);
    for (const k of ['mate1', 'mate2', 'mate3', 'material']) expect(PUZZLES.some((p) => p.kind === k)).toBe(true);
    expect(new Set(PUZZLES.map((p) => p.id)).size).toBe(PUZZLES.length);
    expect(new Set(PUZZLES.map((p) => p.fen.split(' ').slice(0, 2).join(' '))).size).toBe(PUZZLES.length);
  });

  for (const p of PUZZLES) {
    it(`${p.id}: the line is legal and does what the kind says`, () => {
      const e = new ChessEngine(p.fen);
      const side = puzzleSide(p);
      expect(e.turn()).toBe(side);
      expect(e.gameOver()).toBeNull();
      expect(p.line.length % 2).toBe(1);
      if (p.kind !== 'material') expect(solverMoves(p)).toBe(Number(p.kind.slice(4)));
      const before = material(e, side) - material(e, side === 'w' ? 'b' : 'w');
      const played: string[] = [];
      for (let i = 0; i < p.line.length; i++) {
        if (i % 2 === 0) expect(puzzleAccepts(p, played, p.line[i])).toBe(true);
        else expect(puzzleReply(p, played)).toBe(p.line[i]);
        expect(e.moveUci(p.line[i])).toBeTruthy();
        played.push(p.line[i]);
        if (i < p.line.length - 1) expect(e.gameOver()).toBeNull();
      }
      expect(puzzleDone(p, played)).toBe(true);
      expect(puzzleReply(p, played)).toBeNull();
      if (p.kind === 'material') {
        const after = material(e, side) - material(e, side === 'w' ? 'b' : 'w');
        expect(after).toBeGreaterThan(before);
      } else expect(e.gameOver()?.reason).toBe('checkmate');
    });
  }

  it('a wrong first move is refused; on the last move of a mate any mate counts', () => {
    const p = PUZZLES.find((x) => x.kind === 'mate1')!;
    const e = new ChessEngine(p.fen);
    const wrong = e.legalMovesUci().find((u) => u !== p.line[0] && !(() => { const f = new ChessEngine(p.fen); f.moveUci(u); return f.gameOver()?.reason === 'checkmate'; })())!;
    expect(puzzleAccepts(p, [], wrong)).toBe(false);
    // a material puzzle accepts only its line
    const m = PUZZLES.find((x) => x.kind === 'material')!;
    const other = new ChessEngine(m.fen).legalMovesUci().find((u) => u !== m.line[0])!;
    expect(puzzleAccepts(m, [], other)).toBe(false);
    // the defender's turn is never the solver's
    expect(puzzleAccepts(m, [m.line[0]], m.line[1] ?? 'a1a2')).toBe(false);
  });

  it('solved progress reads only well-formed entries', () => {
    expect(parsePuzzleProgress(null)).toEqual({ solved: {} });
    expect(parsePuzzleProgress({ solved: { a: true, b: false, c: 1 } })).toEqual({ solved: { a: true, b: false } });
  });
});
