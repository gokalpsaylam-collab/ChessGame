/**
 * Why a suggested move is good, and why a refused move is not allowed – read from the real
 * position, on copies only (the game is never changed). The wording lives in
 * src/i18n/explainText.ts; this file only decides what happened.
 *
 * Hint reasons (in this order): check, capture, a new attack on an enemy piece. Other moves: none.
 * Refusal reasons (in this order): the king's safety (a pinned piece, a check left unanswered, the
 * king stepping into check), castling, then a piece that cannot reach the square.
 */
import { ChessEngine, type BoardPiece, type Color, type PieceType, type PromotionPiece, type Square } from './ChessEngine';

export interface Target {
  type: PieceType;
  sq: Square;
}

export type HintWhy =
  | { kind: 'check'; piece: PieceType; to: Square; castle?: boolean; captured?: Target; promotion?: PieceType }
  | { kind: 'capture'; piece: PieceType; to: Square; captured: Target; promotion?: PieceType }
  | { kind: 'attack'; piece: PieceType; to: Square; targets: Target[]; promotion?: PieceType };

export type CastleReason = 'rights' | 'between' | 'check' | 'through' | 'into' | 'later';

export type IllegalWhy =
  | { kind: 'pinned'; piece: PieceType }
  | { kind: 'inCheck' }
  | { kind: 'kingIntoCheck'; to: Square }
  | { kind: 'castle'; wing: 'king' | 'queen'; reason: CastleReason; square?: Square }
  | { kind: 'castleHow'; to: Square }
  | { kind: 'ownPiece'; piece: PieceType }
  | { kind: 'unreachable'; piece: PieceType; to: Square };

const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const FILES = 'abcdefgh';

const at = (f: number, r: number): Square | null => (f < 0 || f > 7 || r < 0 || r > 7 ? null : (`${FILES[f]}${r + 1}` as Square));
const fr = (sq: Square) => ({ f: FILES.indexOf(sq[0]), r: Number(sq[1]) - 1 });

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 1], [1, 0], [1, -1], [0, 1], [0, -1], [-1, 1], [-1, 0], [-1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Squares the piece on `sq` attacks (empty or occupied, as far as the first piece on each line). */
function attacked(board: Map<Square, BoardPiece>, sq: Square): Square[] {
  const p = board.get(sq);
  if (!p) return [];
  const { f, r } = fr(sq);
  const out: Square[] = [];
  const step = (dirs: number[][]) => dirs.forEach(([df, dr]) => { const t = at(f + df, r + dr); if (t) out.push(t); });
  const slide = (dirs: number[][]) =>
    dirs.forEach(([df, dr]) => {
      for (let i = 1; ; i++) {
        const t = at(f + df * i, r + dr * i);
        if (!t) break;
        out.push(t);
        if (board.has(t)) break;
      }
    });
  if (p.type === 'p') step([[-1, p.color === 'w' ? 1 : -1], [1, p.color === 'w' ? 1 : -1]]);
  if (p.type === 'n') step(KNIGHT);
  if (p.type === 'k') step(KING);
  if (p.type === 'b' || p.type === 'q') slide(DIAG);
  if (p.type === 'r' || p.type === 'q') slide(LINE);
  return out;
}

function isAttacked(board: Map<Square, BoardPiece>, sq: Square, by: Color): boolean {
  for (const [s, p] of board) if (p.color === by && attacked(board, s).includes(sq)) return true;
  return false;
}

/** Enemy pieces (not the king: that is a check) the piece on `sq` attacks. */
function targets(board: Map<Square, BoardPiece>, sq: Square): Target[] {
  const me = board.get(sq);
  if (!me) return [];
  return attacked(board, sq)
    .map((t) => ({ sq: t, p: board.get(t) }))
    .filter((x) => x.p && x.p.color !== me.color && x.p.type !== 'k')
    .map((x) => ({ sq: x.sq, type: x.p!.type }));
}

/** Could the piece go there by its own way of moving, ignoring its king (no castling)? */
function reaches(board: Map<Square, BoardPiece>, from: Square, to: Square, epSquare: string): boolean {
  const p = board.get(from);
  if (!p) return false;
  const q = board.get(to);
  if (q && q.color === p.color) return false;
  if (p.type !== 'p') return attacked(board, from).includes(to);
  const a = fr(from), b = fr(to);
  const dir = p.color === 'w' ? 1 : -1;
  if (a.f === b.f) {
    if (q) return false;
    if (b.r - a.r === dir) return true;
    const home = p.color === 'w' ? 1 : 6;
    return a.r === home && b.r - a.r === 2 * dir && !board.has(at(a.f, a.r + dir)!);
  }
  return Math.abs(a.f - b.f) === 1 && b.r - a.r === dir && (!!q || to === epSquare);
}

/** What the suggested move achieves, or null when it is not legal or does none of the three. */
export function explainHint(engine: ChessEngine, from: Square, to: Square, promotion?: PromotionPiece): HintWhy | null {
  const promo = engine.needsPromotion(from, to) ? promotion ?? 'q' : undefined;
  if (!engine.isLegal(from, to, promo)) return null;
  const before = engine.pieces();
  const mover = before.get(from)!;
  const copy = new ChessEngine(engine.fen());
  const m = copy.move(from, to, promo);
  if (!m) return null;
  const after = copy.pieces();
  const captured = m.captured ? { type: m.captured, sq: m.capturedSquare ?? to } : undefined;
  const promotionType = m.promotion;
  if (m.isCheck) return { kind: 'check', piece: mover.type, to, castle: !!m.rookMove, captured, promotion: promotionType };
  if (captured) return { kind: 'capture', piece: mover.type, to, captured, promotion: promotionType };
  if (m.rookMove) return null;
  const old = new Set(targets(before, from).map((t) => t.sq));
  const fresh = targets(after, to).filter((t) => !old.has(t.sq));
  if (!fresh.length) return null;
  fresh.sort((x, y) => VALUE[y.type] - VALUE[x.type]);
  return { kind: 'attack', piece: mover.type, to, targets: fresh.slice(0, 2), promotion: promotionType };
}

/** Why the side to move may not play from → to, or null when the move is legal (or not theirs). */
export function explainIllegal(engine: ChessEngine, from: Square, to: Square): IllegalWhy | null {
  if (from === to) return null;
  const board = engine.pieces();
  const p = board.get(from);
  const side = engine.turn();
  if (!p || p.color !== side) return null;
  if (engine.legalMovesFrom(from).some((m) => m.to === to)) return null;
  const [, , rights, ep] = engine.fen().split(' ');
  const them: Color = side === 'w' ? 'b' : 'w';
  const q = board.get(to);

  // castling: the king from its home square two files sideways, or onto its own rook
  const home = (side === 'w' ? 'e1' : 'e8') as Square;
  const ontoOwnRook = !!q && q.color === side && q.type === 'r';
  if (p.type === 'k' && from === home && to[1] === from[1] && (Math.abs(fr(to).f - fr(from).f) === 2 || ontoOwnRook)) {
    const kingside = fr(to).f > fr(from).f;
    const legalCastle = engine.legalMovesFrom(from).find((m) => Math.abs(fr(m.to).f - fr(from).f) === 2 && fr(m.to).f > fr(from).f === kingside);
    if (ontoOwnRook && legalCastle) return { kind: 'castleHow', to: legalCastle.to };
    const wing = kingside ? 'king' : 'queen';
    const flag = side === 'w' ? (kingside ? 'K' : 'Q') : kingside ? 'k' : 'q';
    if (!rights.includes(flag)) return { kind: 'castle', wing, reason: 'rights' };
    const dir = kingside ? 1 : -1;
    const rank = fr(from).r;
    for (let f = fr(from).f + dir; f !== (kingside ? 7 : 0); f += dir) if (board.has(at(f, rank)!)) return { kind: 'castle', wing, reason: 'between' };
    if (engine.isCheck()) return { kind: 'castle', wing, reason: 'check' };
    const pass = at(fr(from).f + dir, rank)!;
    if (isAttacked(board, pass, them)) return { kind: 'castle', wing, reason: 'through', square: pass };
    const land = at(fr(from).f + 2 * dir, rank)!;
    if (isAttacked(board, land, them)) return { kind: 'castle', wing, reason: 'into', square: land };
    return { kind: 'castle', wing, reason: 'later' };
  }

  if (reaches(board, from, to, ep)) {
    if (p.type === 'k') return { kind: 'kingIntoCheck', to };
    if (engine.isCheck()) return { kind: 'inCheck' };
    return { kind: 'pinned', piece: p.type };
  }
  if (q && q.color === side) return { kind: 'ownPiece', piece: p.type };
  return { kind: 'unreachable', piece: p.type, to };
}
