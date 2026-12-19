/**
 * Captured pieces and material balance of one position of a game: the live position, or the
 * position after `ply` moves while the game is being reviewed. Read from the engine's own move
 * record and position; nothing is changed.
 */
import type { ChessEngine, Color, PieceType } from './ChessEngine';

export const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export interface Material {
  /** Pieces each side has taken up to that position (in move order). */
  taken: Record<Color, PieceType[]>;
  /** Value of each side's pieces on the board. */
  onBoard: Record<Color, number>;
  /** White's material lead on the board (negative: black leads). Counts promotions and custom starts. */
  diff: number;
}

/** Material after `ply` moves (the live position when `ply` is null or past the end). */
export function materialAt(engine: ChessEngine, ply: number | null = null): Material {
  const history = engine.history();
  const n = ply === null ? history.length : Math.max(0, Math.min(ply, history.length));
  const taken: Record<Color, PieceType[]> = { w: [], b: [] };
  for (const m of history.slice(0, n)) if (m.captured) taken[m.color].push(m.captured);
  const pos = n === history.length ? engine : engine.positionAt(n);
  const onBoard: Record<Color, number> = { w: 0, b: 0 };
  for (const p of pos.pieces().values()) onBoard[p.color] += PIECE_VALUE[p.type];
  return { taken, onBoard, diff: onBoard.w - onBoard.b };
}
