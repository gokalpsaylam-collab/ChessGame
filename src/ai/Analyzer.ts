/**
 * The engine behind the post-game analysis: its own Stockfish worker (full strength, a short search per
 * position), so it never waits behind the opponent's or the hint's searches. Where Stockfish cannot run
 * the built-in search scores the positions instead (shallower, so the review is rougher).
 */
import { ENGINE_URL, StockfishClient } from './AIController';
import type { RawEval } from './analysis';
import { searchBestMove } from './simpleSearch';

/** Depth (and a time cap) per position: a 40-move game takes about half a minute. */
const DEPTH = 12;
const MOVETIME_CAP_MS = 500;

export class Analyzer {
  private sf: StockfishClient | null = null;
  private ready: Promise<boolean> | null = null;
  /** The built-in search scored the game (Stockfish could not start). */
  usingFallback = false;

  private init(): Promise<boolean> {
    if (!this.ready) {
      this.ready = (async () => {
        try {
          this.sf = new StockfishClient(ENGINE_URL);
          await this.sf.waitFor('uci', (l) => l === 'uciok');
          this.sf.send('setoption name Skill Level value 20');
          await this.sf.waitFor('isready', (l) => l === 'readyok');
          return true;
        } catch {
          this.sf?.terminate();
          this.sf = null;
          this.usingFallback = true;
          return false;
        }
      })();
    }
    return this.ready;
  }

  /** The score of a position from the side to move, and the engine's best move. */
  async evaluate(fen: string): Promise<RawEval> {
    if (await this.init()) {
      try {
        return await this.stockfish(fen);
      } catch {
        this.sf?.terminate();
        this.sf = null;
        this.ready = Promise.resolve(false);
        this.usingFallback = true;
      }
    }
    return this.builtIn(fen);
  }

  private async stockfish(fen: string): Promise<RawEval> {
    const sf = this.sf!;
    let cp: number | null = null, mate: number | null = null;
    sf.send(`position fen ${fen}`);
    const line = await sf.waitFor(`go depth ${DEPTH} movetime ${MOVETIME_CAP_MS}`, (l) => l.startsWith('bestmove'), (l) => {
      const m = /score (cp|mate) (-?\d+)/.exec(l);
      if (!m || l.includes('lowerbound') || l.includes('upperbound') || /multipv [2-9]/.test(l)) return;
      if (m[1] === 'cp') { cp = Number(m[2]); mate = null; } else { mate = Number(m[2]); cp = null; }
    });
    const best = line.split(/\s+/)[1];
    return { cp, mate, best: best && best !== '(none)' ? best : null };
  }

  /** The built-in search, on the main thread in small steps so the page stays responsive. */
  private builtIn(fen: string): Promise<RawEval> {
    return new Promise((resolve) =>
      setTimeout(() => {
        try {
          const r = searchBestMove(fen, 2);
          if (!r) return resolve({ cp: 0, mate: null, best: null });
          // the built-in search scores a mate far beyond any material
          if (Math.abs(r.scoreCp) > 50000) return resolve({ cp: null, mate: r.scoreCp > 0 ? 1 : -1, best: r.uci });
          resolve({ cp: Math.max(-1500, Math.min(1500, r.scoreCp)), mate: null, best: r.uci });
        } catch {
          resolve({ cp: 0, mate: null, best: null });
        }
      }, 0),
    );
  }

  dispose(): void {
    this.sf?.terminate();
    this.sf = null;
    this.ready = null;
  }
}
