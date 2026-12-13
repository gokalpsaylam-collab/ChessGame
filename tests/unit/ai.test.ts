import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ChessEngine } from '../../src/core/ChessEngine';
import { KALE_LEVELS, Kale, KaleRandom, MATE } from '../../src/ai/kale';

const POSITIONS = {
  opening: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  middlegame: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7',
  endgame: '8/5k2/8/3K4/8/8/4P3/8 w - - 0 1',
  mateIn1: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', // Rd8#
  hangingQueen: 'rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1', // Bxg5 wins the queen
  inCheck: '4k3/8/8/8/8/8/3q4/4K3 w - - 0 1',
};

interface Bench {
  perft: { fen: string; depth: number; nodes: number }[];
  keys: { fen: string; key: string }[];
  evals: { fen: string; eval: number }[];
  search: { fen: string; depth: number; move: string | null; score: number; mate: number | null; nodes: number }[];
  levels: { fen: string; level: number; seed: number; move: string | null; score: number }[];
  reach: { fen: string; cap: number; result: [boolean | null, boolean | null] }[];
}
const bench: Bench = JSON.parse(readFileSync(new URL('../fixtures/kale-bench.json', import.meta.url), 'utf8'));

describe('Kale: move generator', () => {
  it('perft matches the known counts (castling, en passant, promotions, pins)', () => {
    const k = new Kale(10);
    for (const p of bench.perft) {
      k.setFen(p.fen);
      expect(k.perft(p.depth), p.fen).toBe(p.nodes);
    }
  });

  it('gives the same legal moves as the game rules', () => {
    const k = new Kale(10);
    for (const fen of [...Object.values(POSITIONS), ...bench.keys.map((x) => x.fen)]) {
      k.setFen(fen);
      expect([...k.legalMoves()].sort(), fen).toEqual([...new ChessEngine(fen).legalMovesUci()].sort());
    }
  });

  it('refuses a FEN it cannot read', () => {
    const k = new Kale(10);
    expect(k.setFen('not a position')).toBe(false);
    expect(k.setFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBe(false); // no kings
  });
});

describe('Kale: search', () => {
  it('finds mate in one, at every level', () => {
    const k = new Kale(14);
    for (let level = 1; level <= 8; level++) expect(k.choose(POSITIONS.mateIn1, level, level).move, `level ${level}`).toBe('d1d8');
  });

  it('wins a hanging queen from level 4 up', () => {
    const k = new Kale(14);
    for (let level = 4; level <= 8; level++) expect(k.choose(POSITIONS.hangingQueen, level, 7).move, `level ${level}`).toBe('c1g5');
  });

  it('finds a mate in three and reports it in moves', () => {
    const k = new Kale(16);
    const r = k.best('r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1', { depth: 8 });
    expect(r.mate).toBe(3);
    expect(r.score).toBe(MATE - 5);
  });

  it('answers check and plays only legal moves, at every level and in every phase', () => {
    const k = new Kale(14);
    for (let level = 1; level <= 8; level++) {
      for (const [name, fen] of Object.entries(POSITIONS)) {
        const legal = new ChessEngine(fen).legalMovesUci();
        const r = k.choose(fen, level, 99);
        expect(legal, `${level}/${name}`).toContain(r.move);
      }
    }
    expect(k.choose(POSITIONS.inCheck, 8, 1).move).toBe('e1d2'); // the only safe reply takes the queen
  });

  it('has no move when the game is over', () => {
    const k = new Kale(10);
    const mated = k.best('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', { depth: 3 }); // stalemate
    expect(mated.move).toBeNull();
    expect(mated.score).toBe(0);
    const r = k.best('3R2k1/5ppp/8/8/8/8/8/6K1 b - - 1 1', { depth: 3 }); // checkmate (back rank)
    expect(r.move).toBeNull();
    expect(r.mate).toBe(0);
  });

  it('a level with a seed always plays the same move; the noise stays in its range', () => {
    const a = new Kale(14), b = new Kale(14);
    for (const fen of Object.values(POSITIONS)) expect(a.choose(fen, 2, 5).move).toBe(b.choose(fen, 2, 5).move);
    const rng = new KaleRandom(1);
    for (let i = 0; i < 1000; i++) { const v = rng.spread(30); expect(v).toBeGreaterThanOrEqual(-30); expect(v).toBeLessThanOrEqual(30); }
  });

  it('the levels grow stronger: deeper, less noise', () => {
    for (let l = 2; l <= 8; l++) {
      expect(KALE_LEVELS[l].depth).toBeGreaterThanOrEqual(KALE_LEVELS[l - 1].depth);
      expect(KALE_LEVELS[l].noise).toBeLessThanOrEqual(KALE_LEVELS[l - 1].noise);
    }
  });

  it('stops on time', () => {
    const k = new Kale(16);
    const t = Date.now();
    const r = k.best(POSITIONS.middlegame, { timeMs: 150 });
    expect(Date.now() - t).toBeLessThan(600);
    expect(r.move).not.toBeNull();
  });
});

describe('Kale: the shared benchmark (tests/fixtures/kale-bench.json, also checked by the Unity tests)', () => {
  it('position keys', () => {
    const k = new Kale(10);
    for (const x of bench.keys) { k.setFen(x.fen); expect(k.key(), x.fen).toBe(x.key); }
  });

  it('static evaluation', () => {
    const k = new Kale(10);
    for (const x of bench.evals) { k.setFen(x.fen); expect(k.evaluate(), x.fen).toBe(x.eval); }
  });

  it('fixed-depth searches: move, score and node count', () => {
    const k = new Kale();
    for (const x of bench.search) {
      k.newGame();
      const r = k.best(x.fen, { depth: x.depth });
      expect({ move: r.move, score: r.score, mate: r.mate, nodes: r.nodes }, `${x.fen} d${x.depth}`).toEqual({ move: x.move, score: x.score, mate: x.mate, nodes: x.nodes });
    }
  });

  it('levels with a seed', () => {
    const k = new Kale();
    for (const x of bench.levels) {
      k.newGame();
      const r = k.choose(x.fen, x.level, x.seed);
      expect({ move: r.move, score: r.score }, `${x.fen} level ${x.level}`).toEqual({ move: x.move, score: x.score });
    }
  });
  it('the dead-position walk', () => {
    const k = new Kale(1);
    for (const x of bench.reach) {
      k.setFen(x.fen);
      const key = k.key(), moves = k.perft(2);
      expect(k.mateReach(x.cap), `${x.fen} cap ${x.cap}`).toEqual(x.result);
      expect([k.key(), k.perft(2)], 'the position is put back').toEqual([key, moves]);
    }
  });
});
