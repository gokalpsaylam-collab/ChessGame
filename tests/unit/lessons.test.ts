import { describe, it, expect } from 'vitest';
import { ChessEngine } from '../../src/core/ChessEngine';
import { LESSONS } from '../../src/progress/lessons';
import { ACHIEVEMENTS } from '../../src/progress/achievements';

describe('lessons', () => {
  it('has at least three lessons with unique ids, the first is castling', () => {
    expect(LESSONS.length).toBeGreaterThanOrEqual(3);
    expect(LESSONS[0].id).toBe('castle');
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
  });

  for (const l of LESSONS) {
    it(`${l.id}: valid start, learner to move, every answer legal and doing what the task says`, () => {
      const e = new ChessEngine(l.fen);
      expect(e.turn()).toBe(l.side);
      expect(e.pieceAt(l.focus)?.color).toBe(l.side);
      for (const a of l.answers) {
        const eng = new ChessEngine(l.fen);
        expect(eng.legalMovesUci()).toContain(a);
        const m = eng.moveUci(a)!;
        if (l.id.startsWith('castle')) expect(m.rookMove).toBeTruthy();
        if (l.id === 'en-passant') expect(m.capturedSquare).not.toBe(m.to);
        if (l.id === 'promotion') expect(m.promotion).toBe('q');
        if (l.id === 'back-rank') expect(eng.gameOver()?.reason).toBe('checkmate');
        if (l.id === 'check-escape') expect(m.captured).toBe('r');
        if (l.id === 'stalemate' || l.id === 'smothered') expect(eng.gameOver()?.reason).toBe('checkmate');
        if (l.id === 'pin') expect(eng.legalMovesUci().some((u) => u.startsWith('c6'))).toBe(false);
        if (l.id === 'skewer') expect(m.isCheck).toBe(true);
        if (l.id === 'underpromotion') {
          expect(m.promotion).toBe('n');
          expect(m.isCheck).toBe(true);
        }
        if (l.id === 'fork') {
          expect(m.isCheck).toBe(true);
          expect(eng.legalMovesUci().length).toBeGreaterThan(0);
        }
      }
    });
  }

  it('the stalemate lesson really has a stalemating trap (Qc7) that is not an answer', () => {
    const l = LESSONS.find((x) => x.id === 'stalemate')!;
    const eng = new ChessEngine(l.fen);
    eng.moveUci('d7c7');
    expect(eng.gameOver()?.reason).toBe('stalemate');
    expect(l.answers).not.toContain('d7c7');
  });

  it('every lesson an achievement names exists', () => {
    const ids = new Set(LESSONS.map((l) => l.id));
    for (const a of ACHIEVEMENTS) if ('set' in a.condition && a.condition.set === 'lessons') expect(ids.has(a.condition.includes)).toBe(true);
  });
});
