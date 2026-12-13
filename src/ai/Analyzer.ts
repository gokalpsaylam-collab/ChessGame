/**
 * The engine behind the post-game analysis: its own Kale worker (full strength, a short search per position),
 * so it never waits behind the opponent's or the hint's searches.
 */
import { KaleClient } from './KaleClient';
import type { RawEval } from './analysis';

/** Depth and a time cap per position: a 40-move game takes about 20 seconds. */
export const ANALYSIS_DEPTH = 12;
export const ANALYSIS_MS = 250;

export class Analyzer {
  private client: KaleClient | null = null;

  /** The score of a position from the side to move, and the engine's best move. */
  async evaluate(fen: string): Promise<RawEval> {
    this.client ??= new KaleClient();
    const r = await this.client.best(fen, { depth: ANALYSIS_DEPTH, timeMs: ANALYSIS_MS });
    if (!r) return { cp: 0, mate: null, best: null };
    if (r.mate !== null) return { cp: null, mate: r.mate, best: r.move };
    return { cp: Math.max(-1500, Math.min(1500, r.score)), mate: null, best: r.move };
  }

  dispose(): void {
    this.client?.dispose();
    this.client = null;
  }
}
