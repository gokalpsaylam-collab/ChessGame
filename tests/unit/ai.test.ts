import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { ChessEngine } from '../../src/core/ChessEngine';
import { searchBestMove } from '../../src/ai/simpleSearch';
import { DIFFICULTY_PROFILES } from '../../src/ai/AIController';

const require = createRequire(import.meta.url);

/** Runs the same Stockfish WASM build the browser uses, as a Node child process (UCI over stdio). */
function stockfishBestMove(fen: string, opts: { skill: number; depth?: number; movetime?: number }): Promise<string> {
  const enginePath: string = require('stockfish').findEngine('lite-single');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [enginePath], { stdio: 'pipe' });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('stockfish timeout'));
    }, 20000);
    let buf = '';
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      const m = /bestmove (\S+)/.exec(buf);
      if (m) {
        clearTimeout(timer);
        child.kill();
        resolve(m[1]);
      }
    });
    const go = opts.movetime ? `go movetime ${opts.movetime}` : `go depth ${opts.depth}`;
    child.stdin.write(['uci', `setoption name Skill Level value ${opts.skill}`, 'isready', `position fen ${fen}`, go, ''].join('\n'));
  });
}

const POSITIONS = {
  opening: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  middlegame: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7',
  endgame: '8/5k2/8/3K4/8/8/4P3/8 w - - 0 1',
  mateIn1: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', // Rd8#
  hangingQueen: 'rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1', // Bxg5 wins the queen
  inCheck: '4k3/8/8/8/8/8/3q4/4K3 w - - 0 1',
};

describe('Built-in fallback AI', () => {
  it('always returns a legal move in all game phases', () => {
    for (const fen of Object.values(POSITIONS)) {
      const legal = new ChessEngine(fen).legalMovesUci();
      for (const depth of [1, 2, 3]) {
        const r = searchBestMove(fen, depth)!;
        expect(legal).toContain(r.uci);
      }
    }
  });

  it('finds mate in one', () => {
    expect(searchBestMove(POSITIONS.mateIn1, 2)!.uci).toBe('d1d8');
  });

  it('captures a hanging queen', () => {
    expect(searchBestMove(POSITIONS.hangingQueen, 2)!.uci).toBe('c1g5');
  });

  it('resolves check (protects its own king)', () => {
    const r = searchBestMove(POSITIONS.inCheck, 2)!;
    expect(r.uci).toBe('e1d2'); // only safe option: take the queen
  });

  it('returns null when there is no legal move', () => {
    expect(searchBestMove('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 2)).toBeNull();
  });
});

describe('Stockfish AI (all difficulty profiles)', () => {
  for (const [level, profile] of Object.entries(DIFFICULTY_PROFILES)) {
    it(`${level}: returns legal moves in opening, middlegame and endgame`, async () => {
      for (const key of ['opening', 'middlegame', 'endgame', 'inCheck'] as const) {
        const fen = POSITIONS[key];
        const move = await stockfishBestMove(fen, profile);
        expect(new ChessEngine(fen).legalMovesUci(), `${level}/${key}`).toContain(move);
      }
    });
  }

  it('hard: finds mate in one and wins the hanging queen', async () => {
    const hard = DIFFICULTY_PROFILES.hard;
    expect(await stockfishBestMove(POSITIONS.mateIn1, hard)).toBe('d1d8');
    expect(await stockfishBestMove(POSITIONS.hangingQueen, hard)).toBe('c1g5');
  });

  it('normal: finds mate in one', async () => {
    expect(await stockfishBestMove(POSITIONS.mateIn1, DIFFICULTY_PROFILES.normal)).toBe('d1d8');
  });
});
