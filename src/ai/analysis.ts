/**
 * Post-game analysis: every position of a game is scored by an engine, then each move is judged by how
 * much of the mover's winning chances it gave away (best · good · inaccuracy · mistake · blunder) and
 * each side gets an accuracy in percent. Winning chances and accuracy follow Lichess's published
 * formulas, so the numbers read like the ones players know. The engine is passed in, so this module
 * is plain logic (tests/unit/analysis.test.ts).
 */
import { Chess } from 'chess.js';
import type { Color } from '../core/ChessEngine';

/** An engine's verdict on one position, from the side to move: centipawns or mate in n (negative: being mated). */
export interface RawEval {
  cp: number | null;
  mate: number | null;
  /** The engine's best move (UCI), if it searched. */
  best: string | null;
}

/** A position's score from White's side. `mate` > 0: White mates in n; < 0: Black mates. */
export interface PositionEval {
  cp: number;
  mate: number | null;
  best: string | null;
}

export type MoveLabel = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
export const SLIPS = ['inaccuracy', 'mistake', 'blunder'] as const;
export type Slip = (typeof SLIPS)[number];

export interface MoveReview {
  /** Moves played before this one (the position it was played in is ply `ply`). */
  ply: number;
  color: Color;
  san: string;
  uci: string;
  label: MoveLabel;
  /** Winning chances given away, 0–2 (the mover's scale). */
  loss: number;
  /** The engine's choice in that position, when it differs from the move played. */
  bestSan: string | null;
  bestUci: string | null;
}

export interface GameReview {
  /** One per position: before the first move … after the last. */
  evals: PositionEval[];
  moves: MoveReview[];
  accuracy: Record<Color, number>;
  counts: Record<Color, Record<Slip, number>>;
}

const MATE_CP = 10000;

/** A side-to-move verdict turned to White's side. */
export function toWhite(raw: RawEval, turn: Color): PositionEval {
  const sign = turn === 'w' ? 1 : -1;
  if (raw.mate !== null) {
    const mate = raw.mate * sign;
    return { cp: mate > 0 ? MATE_CP : mate < 0 ? -MATE_CP : -MATE_CP * sign, mate, best: raw.best };
  }
  return { cp: Math.max(-MATE_CP, Math.min(MATE_CP, (raw.cp ?? 0) * sign)), mate: null, best: raw.best };
}

/** White's winning chances, −1 (Black wins) … +1 (White wins). */
export function winChance(e: PositionEval): number {
  if (e.mate !== null) return e.mate > 0 ? 1 : e.mate < 0 ? -1 : e.cp > 0 ? 1 : -1;
  const cp = Math.max(-1000, Math.min(1000, e.cp));
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
}

/** A move's accuracy (0–100) from the mover's win percentage before and after it. */
export function moveAccuracy(winPctBefore: number, winPctAfter: number): number {
  const drop = Math.max(0, winPctBefore - winPctAfter);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

/** How a move is named by the winning chances it gave away. */
export function labelOf(loss: number, isBest: boolean): MoveLabel {
  if (isBest) return 'best';
  if (loss >= 0.3) return 'blunder';
  if (loss >= 0.2) return 'mistake';
  if (loss >= 0.1) return 'inaccuracy';
  return 'good';
}

/** The verdict on a position the game ended in, without an engine (mate or a drawn end). */
export function terminalEval(fen: string): RawEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: null, mate: 0, best: null };   // the side to move is mated
  if (c.isDraw() || c.isStalemate()) return { cp: 0, mate: null, best: null };
  return null;
}

/**
 * Scores every position of the game (start position plus one per move) with `evaluate` and judges the moves.
 * `onProgress(done, total)` follows the search; a true `cancelled()` stops it (the result is then null).
 */
export async function analyseGame(
  startFen: string,
  moves: readonly string[],
  evaluate: (fen: string) => Promise<RawEval>,
  onProgress: (done: number, total: number) => void = () => {},
  cancelled: () => boolean = () => false,
): Promise<GameReview | null> {
  const c = new Chess(startFen);
  const fens = [c.fen()];
  for (const m of moves) {
    c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    fens.push(c.fen());
  }
  const evals: PositionEval[] = [];
  for (let i = 0; i < fens.length; i++) {
    if (cancelled()) return null;
    onProgress(i, fens.length);
    const raw = terminalEval(fens[i]) ?? (await evaluate(fens[i]));
    evals.push(toWhite(raw, fens[i].split(' ')[1] as Color));
  }
  if (cancelled()) return null;
  onProgress(fens.length, fens.length);
  return reviewGame(startFen, moves, evals);
}

/** Judges each move from the scores of the positions before and after it. */
export function reviewGame(startFen: string, moves: readonly string[], evals: readonly PositionEval[]): GameReview {
  const c = new Chess(startFen);
  const out: MoveReview[] = [];
  const accSum: Record<Color, number> = { w: 0, b: 0 };
  const accN: Record<Color, number> = { w: 0, b: 0 };
  const counts: Record<Color, Record<Slip, number>> = { w: { inaccuracy: 0, mistake: 0, blunder: 0 }, b: { inaccuracy: 0, mistake: 0, blunder: 0 } };
  moves.forEach((uci, i) => {
    const color = c.turn() as Color;
    const sign = color === 'w' ? 1 : -1;
    const before = evals[i], after = evals[i + 1];
    const bestUci = before?.best ?? null;
    let bestSan: string | null = null;
    if (bestUci && bestUci !== uci) {
      try {
        bestSan = new Chess(c.fen()).move({ from: bestUci.slice(0, 2), to: bestUci.slice(2, 4), promotion: bestUci[4] }).san;
      } catch {
        bestSan = null;
      }
    }
    const move = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (!before || !after) return;
    const wBefore = sign * winChance(before), wAfter = sign * winChance(after);
    const loss = Math.max(0, wBefore - wAfter);
    // a mate on the board is always the best move, whatever the engine named
    const label = labelOf(loss, bestUci === uci || c.isCheckmate());
    out.push({ ply: i, color, san: move.san, uci, label, loss, bestSan: label === 'best' ? null : bestSan, bestUci: label === 'best' ? null : bestUci });
    if (label === 'inaccuracy' || label === 'mistake' || label === 'blunder') counts[color][label]++;
    accSum[color] += moveAccuracy(50 + 50 * wBefore, 50 + 50 * wAfter);
    accN[color]++;
  });
  return {
    evals: [...evals],
    moves: out,
    accuracy: { w: accN.w ? Math.round(accSum.w / accN.w) : 0, b: accN.b ? Math.round(accSum.b / accN.b) : 0 },
    counts,
  };
}
