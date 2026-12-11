import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { analyseGame, labelOf, moveAccuracy, reviewGame, terminalEval, toWhite, winChance, type RawEval } from '../../src/ai/analysis';
import { STARTING_FEN } from '../../src/core/ChessEngine';

/** A toy engine: material count from the side to move, best = the first capture if any. */
function material(fen: string): RawEval {
  const v: Record<string, number> = { p: 100, n: 300, b: 300, r: 500, q: 900, k: 0 };
  const c = new Chess(fen);
  let s = 0;
  for (const row of c.board()) for (const p of row) if (p) s += (p.color === c.turn() ? 1 : -1) * v[p.type];
  const cap = c.moves({ verbose: true }).find((m) => m.captured);
  return { cp: s, mate: null, best: cap ? cap.lan : c.moves({ verbose: true })[0]?.lan ?? null };
}

describe('post-game analysis', () => {
  it('turns side-to-move scores into White’s view, mates included', () => {
    expect(toWhite({ cp: 120, mate: null, best: null }, 'b').cp).toBe(-120);
    expect(toWhite({ cp: null, mate: 3, best: null }, 'b').mate).toBe(-3);
    expect(winChance(toWhite({ cp: null, mate: 0, best: null }, 'w'))).toBe(-1);   // White to move and mated
    expect(winChance({ cp: 0, mate: null, best: null })).toBe(0);
    expect(winChance({ cp: 300, mate: null, best: null })).toBeCloseTo(0.503, 2);
  });

  it('names moves by the winning chances they give away', () => {
    expect(labelOf(0.35, false)).toBe('blunder');
    expect(labelOf(0.25, false)).toBe('mistake');
    expect(labelOf(0.12, false)).toBe('inaccuracy');
    expect(labelOf(0.02, false)).toBe('good');
    expect(labelOf(0.5, true)).toBe('best');
    expect(moveAccuracy(60, 60)).toBeCloseTo(100, 0);
    expect(moveAccuracy(80, 20)).toBeLessThan(10);
  });

  it('knows a mated or drawn end position without an engine', () => {
    expect(terminalEval('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')).toEqual({ cp: null, mate: 0, best: null });
    expect(terminalEval('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toEqual({ cp: 0, mate: null, best: null });
    expect(terminalEval(STARTING_FEN)).toBeNull();
  });

  it('finds the hung queen as a blunder and the punishment as the best move', async () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? Nxe5 — scores as an engine would give them (side to move)
    const moves = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'h5e5', 'c6e5'];
    const byFen = new Map<string, RawEval>();
    const c = new Chess();
    const raw: RawEval[] = [
      { cp: 30, mate: null, best: 'e2e4' },
      { cp: -30, mate: null, best: 'e7e5' },
      { cp: 30, mate: null, best: 'g1f3' },
      { cp: 0, mate: null, best: 'b8c6' },
      { cp: 20, mate: null, best: 'f1c4' },
      { cp: 800, mate: null, best: 'c6e5' },   // Black to move: wins the queen
      { cp: -800, mate: null, best: 'g1f3' },
    ];
    byFen.set(c.fen(), raw[0]);
    moves.forEach((m, i) => { c.move({ from: m.slice(0, 2), to: m.slice(2, 4) }); byFen.set(c.fen(), raw[i + 1]); });
    const steps: number[] = [];
    const r = (await analyseGame(STARTING_FEN, moves, async (f) => byFen.get(f)!, (d) => steps.push(d)))!;
    expect(r.evals).toHaveLength(7);
    expect(steps.at(-1)).toBe(7);
    const qxe5 = r.moves[4];
    expect(qxe5).toMatchObject({ san: 'Qxe5+', label: 'blunder', bestSan: 'Bc4' });
    expect(r.moves[5].label).toBe('best');
    expect(r.counts.w.blunder).toBe(1);
    expect(r.accuracy.b).toBeGreaterThan(r.accuracy.w);
    expect(material(STARTING_FEN).cp).toBe(0);
  });

  it('names the engine’s better move in SAN', () => {
    const moves = ['e2e4', 'd7d5', 'g1f3'];
    const evals = [
      { cp: 30, mate: null, best: 'e2e4' },
      { cp: 30, mate: null, best: 'd7d5' },
      { cp: 120, mate: null, best: 'e4d5' },   // after 1...d5 White should take
      { cp: -200, mate: null, best: null },
    ];
    const r = reviewGame(STARTING_FEN, moves, evals);
    expect(r.moves[2]).toMatchObject({ san: 'Nf3', bestSan: 'exd5', label: 'blunder' });
    expect(r.moves[0].label).toBe('best');
  });

  it('a cancelled analysis gives no result', async () => {
    let n = 0;
    expect(await analyseGame(STARTING_FEN, ['e2e4', 'e7e5'], async (f) => material(f), () => {}, () => ++n > 1)).toBeNull();
  });
});
