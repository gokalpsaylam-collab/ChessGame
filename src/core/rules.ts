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
 * `isDeadPosition` adds the dead positions that come up in real games: only kings and pawns
 * are left, every pawn is blocked by a pawn for good, no pawn can capture and no king can
 * ever reach an enemy pawn it could take. Then nothing on the board can change except the
 * kings' walks, and no side can ever give check: the game is a draw (FIDE 5.2.2). It is a
 * sufficient test, never a false draw: positions it cannot prove (bishops behind a pawn
 * wall, say) are left to play on.
 */
import type { BoardPiece, Color, Square } from './ChessEngine';

function squareShade(sq: Square): number {
  return ((sq.charCodeAt(0) - 97) + (Number(sq[1]) - 1)) % 2;
}

/** Can `side` still deliver checkmate in this position by some legal sequence (material test)? */
export function canStillMate(pieces: Map<Square, BoardPiece>, side: Color): boolean {
  if (isDeadPosition(pieces)) return false;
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

const FILES = 'abcdefgh';
function sqAt(file: number, rank: number): Square | null {
  return file < 0 || file > 7 || rank < 0 || rank > 7 ? null : (`${FILES[file]}${rank + 1}` as Square);
}
function coords(sq: Square): [number, number] {
  return [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
}
/** Squares a pawn of `color` on `sq` attacks. */
function pawnAttacks(sq: Square, color: Color): Square[] {
  const [f, r] = coords(sq);
  const dr = color === 'w' ? 1 : -1;
  return [sqAt(f - 1, r + dr), sqAt(f + 1, r + dr)].filter((x): x is Square => x !== null);
}

/**
 * True when no sequence of legal moves can ever end in checkmate (a locked pawn wall with
 * only kings behind it). See the file comment for exactly what is proven.
 */
export function isDeadPosition(pieces: Map<Square, BoardPiece>): boolean {
  const pawns: { sq: Square; color: Color }[] = [];
  const kings: { sq: Square; color: Color }[] = [];
  for (const [sq, p] of pieces) {
    if (p.type === 'p') pawns.push({ sq, color: p.color });
    else if (p.type === 'k') kings.push({ sq, color: p.color });
    else return false;
  }
  if (!pawns.length || kings.length !== 2) return false;
  const at = (sq: Square | null) => (sq ? pieces.get(sq) : undefined);
  const attackedBy = new Map<Color, Set<Square>>([['w', new Set()], ['b', new Set()]]);
  for (const { sq, color } of pawns) {
    const [f, r] = coords(sq);
    // blocked for good: a pawn stands right in front (and that pawn never moves either)
    if (at(sqAt(f, r + (color === 'w' ? 1 : -1)))?.type !== 'p') return false;
    for (const a of pawnAttacks(sq, color)) {
      const t = at(a);
      if (t?.type === 'p' && t.color !== color) return false;   // a capture is possible now
      attackedBy.get(color)!.add(a);
    }
  }
  // each king walks over empty squares the enemy pawns do not attack; it must never stand next
  // to an enemy pawn that no enemy pawn defends (it could take it and open the position)
  for (const k of kings) {
    const enemy: Color = k.color === 'w' ? 'b' : 'w';
    const seen = new Set<Square>([k.sq]);
    const queue: Square[] = [k.sq];
    while (queue.length) {
      const cur = queue.pop()!;
      const [f, r] = coords(cur);
      for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        const n = sqAt(f + df, r + dr);
        if (!n || seen.has(n)) continue;
        const p = at(n);
        if (p?.type === 'p') {
          if (p.color === enemy && !attackedBy.get(enemy)!.has(n)) return false;
          continue;
        }
        if (attackedBy.get(enemy)!.has(n)) continue;
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return true;
}
