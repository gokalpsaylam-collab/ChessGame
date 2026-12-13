/**
 * Extra FIDE rules the move generator does not decide on its own.
 *
 * `canStillMate` answers the question a flag fall asks (FIDE 6.9): when one side runs out of
 * time, the game is a draw instead of a loss if the opponent "cannot checkmate the player's
 * king by any possible series of legal moves". `isDeadPosition` asks it for both sides at once
 * (FIDE 5.2.2): when neither side can ever mate, the game ends in a draw at once.
 *
 * Two kinds of proof:
 *   - material: a bare king; king + one knight or bishop against a bare king; only bishops left,
 *     all on one square colour;
 *   - a locked pawn structure (every pawn has a pawn right in front of it): Kale walks every
 *     position the pieces can reach without a pawn move or a capture (`Kale.mateReach`). If no
 *     such move is ever possible, that walk is everything the game can still become, and a side
 *     that mates nowhere in it can never mate. This covers kings, bishops, knights, rooks or
 *     queens shut in behind a wall.
 * Both are sufficient tests, never a false draw: whatever they cannot prove plays on. The same
 * rules, in the same order and with the same limits, are in Unity's ChessBoard.cs.
 */
import { Kale } from '../ai/kale';
import type { Color } from './ChessEngine';

/** Positions the walk may visit: a move-by-move check (dead position) and a flag fall. */
export const DEAD_POSITION_CAP = 60_000;
export const FLAG_FALL_CAP = 200_000;

interface Placed { type: string; color: Color; file: number; rank: number }

function placement(fen: string): Placed[] {
  const out: Placed[] = [];
  const rows = fen.trim().split(/\s+/)[0].split('/');
  rows.forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { file += Number(ch); continue; }
      out.push({ type: ch.toLowerCase(), color: ch === ch.toLowerCase() ? 'b' : 'w', file, rank: 7 - i });
      file++;
    }
  });
  return out;
}

/** Every pawn has a pawn right in front of it (the precondition for the walk). */
function lockedPawns(pieces: Placed[]): boolean {
  const at = new Map(pieces.map((p) => [p.rank * 8 + p.file, p]));
  const pawns = pieces.filter((p) => p.type === 'p');
  if (!pawns.length) return false;
  return pawns.every((p) => at.get((p.rank + (p.color === 'w' ? 1 : -1)) * 8 + p.file)?.type === 'p');
}

/** No checkmate is possible for `side` on material alone. */
function materialCannotMate(pieces: Placed[], side: Color): boolean {
  const own = pieces.filter((p) => p.type !== 'k' && p.color === side);
  const other = pieces.filter((p) => p.type !== 'k' && p.color !== side);
  if (!own.length) return true;
  if (own.length === 1 && (own[0].type === 'n' || own[0].type === 'b') && !other.length) return true;
  const all = [...own, ...other];
  if (all.every((p) => p.type === 'b')) {
    const shade = (all[0].file + all[0].rank) % 2;
    if (all.every((p) => (p.file + p.rank) % 2 === shade)) return true;
  }
  return false;
}

let walker: Kale | null = null;
/** The walk's verdict for [white, black], or null when the pawns are not locked. */
function walk(fen: string, pieces: Placed[], cap: number): [boolean | null, boolean | null] | null {
  if (!lockedPawns(pieces)) return null;
  walker ??= new Kale(1);
  if (!walker.setFen(fen)) return null;
  return walker.mateReach(cap);
}

/** Can `side` still deliver checkmate by some series of legal moves? (a flag fall: win or draw) */
export function canStillMate(fen: string, side: Color): boolean {
  const pieces = placement(fen);
  if (materialCannotMate(pieces, side)) return false;
  const r = walk(fen, pieces, FLAG_FALL_CAP);
  return !(r && r[side === 'w' ? 0 : 1] === false);
}

/** True when neither side can ever give checkmate: the game is drawn at once. */
export function isDeadPosition(fen: string): boolean {
  // (pawnless material draws are chess.js's insufficient material; this is the locked wall)
  const r = walk(fen, placement(fen), DEAD_POSITION_CAP);
  return !!r && r[0] === false && r[1] === false;
}
