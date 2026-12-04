/**
 * Extra FIDE rules the move generator does not decide on its own.
 *
 * `canStillMate` answers the question a flag fall asks (FIDE 6.9): when one side runs
 * out of time, the game is a draw instead of a loss if the opponent "cannot checkmate
 * the player's king by any possible series of legal moves".
 *
 * Covered here (the material-only cases, which are the ones that occur in practice):
 *   - the opponent has a bare king;
 *   - the opponent has king + one knight or bishop and the flagged side has a bare king;
 *   - every piece except the kings is a bishop and all bishops stand on one square colour
 *     (no checkmate is possible for either side).
 * NOT covered: general dead positions such as fully blocked pawn chains. Those still score
 * as a loss on time; this is listed as an open acceptance item in docs/online.md.
 */
import type { BoardPiece, Color, Square } from './ChessEngine';

function squareShade(sq: Square): number {
  return ((sq.charCodeAt(0) - 97) + (Number(sq[1]) - 1)) % 2;
}

/** Can `side` still deliver checkmate in this position by some legal sequence (material test)? */
export function canStillMate(pieces: Map<Square, BoardPiece>, side: Color): boolean {
  const own: { sq: Square; p: BoardPiece }[] = [];
  const other: { sq: Square; p: BoardPiece }[] = [];
  for (const [sq, p] of pieces) {
    if (p.type === 'k') continue;
    (p.color === side ? own : other).push({ sq, p });
  }
  if (!own.length) return false;
  if (own.length === 1 && (own[0].p.type === 'n' || own[0].p.type === 'b') && !other.length) return false;
  const all = [...own, ...other];
  if (all.every((x) => x.p.type === 'b')) {
    const shade = squareShade(all[0].sq);
    if (all.every((x) => squareShade(x.sq) === shade)) return false;
  }
  return true;
}
