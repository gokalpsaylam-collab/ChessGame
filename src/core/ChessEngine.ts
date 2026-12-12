/**
 * Chess Engine – the rules layer.
 *
 * Wraps chess.js (BSD-2-Clause) for move generation / legality and adds the
 * FIDE draw rules chess.js does not separate on its own:
 *   - threefold repetition and the 50-move rule are *claimable* draws,
 *   - fivefold repetition and the 75-move rule end the game automatically.
 *
 * This module has no DOM or rendering dependency; it is fully unit-tested.
 */
import { Chess, type Square, type Move as CjsMove } from 'chess.js';
import { isDeadPosition } from './rules';

export type Color = 'w' | 'b';
export type PieceType = 'k' | 'q' | 'b' | 'n' | 'r' | 'p';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type { Square };

export interface BoardPiece {
  type: PieceType;
  color: Color;
}

export interface MoveResult {
  from: Square;
  to: Square;
  san: string;
  lan: string;
  color: Color;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  /** Square of the captured piece (differs from `to` for en passant). */
  capturedSquare?: Square;
  /** Rook movement when castling. */
  rookMove?: { from: Square; to: Square };
  isCheck: boolean;
}

export type GameOverReason =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient_material'
  | 'dead_position'
  | 'fivefold_repetition'
  | 'seventy_five_moves'
  | 'threefold_repetition' // claimed
  | 'fifty_moves'; // claimed

export interface GameOverState {
  reason: GameOverReason;
  /** Winning color, or null for a draw. */
  winner: Color | null;
}

export type DrawClaim = 'threefold_repetition' | 'fifty_moves';

export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Position identity for repetition: placement, side to move, castling, en passant. */
function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export class ChessEngine {
  private chess: Chess;
  private positionCounts = new Map<string, number>();
  private claimedDraw: DrawClaim | null = null;
  private moveLog: MoveResult[] = [];
  private start: string;

  constructor(fen: string = STARTING_FEN) {
    this.chess = new Chess(fen);
    this.start = this.chess.fen();
    this.recordPosition();
  }

  /** Restart from a FEN (defaults to the standard starting position). */
  reset(fen: string = STARTING_FEN): void {
    this.chess = new Chess(fen);
    this.start = this.chess.fen();
    this.positionCounts.clear();
    this.claimedDraw = null;
    this.moveLog = [];
    this.recordPosition();
  }

  fen(): string {
    return this.chess.fen();
  }

  turn(): Color {
    return this.chess.turn();
  }

  pieceAt(square: Square): BoardPiece | null {
    const p = this.chess.get(square);
    return p ? { type: p.type as PieceType, color: p.color } : null;
  }

  /** All pieces keyed by square. */
  pieces(): Map<Square, BoardPiece> {
    const out = new Map<Square, BoardPiece>();
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (cell) out.set(cell.square, { type: cell.type as PieceType, color: cell.color });
      }
    }
    return out;
  }

  /** Legal destination squares for the piece on `from` (empty when game over). */
  legalMovesFrom(from: Square): { to: Square; isCapture: boolean; isPromotion: boolean }[] {
    if (this.isGameOver()) return [];
    const seen = new Map<Square, { to: Square; isCapture: boolean; isPromotion: boolean }>();
    for (const m of this.chess.moves({ square: from, verbose: true })) {
      // Promotions appear four times (one per piece) – collapse them.
      if (!seen.has(m.to)) seen.set(m.to, { to: m.to, isCapture: m.isCapture() || m.isEnPassant(), isPromotion: m.isPromotion() });
    }
    return [...seen.values()];
  }

  /** All legal moves in UCI notation (e2e4, e7e8q). */
  legalMovesUci(): string[] {
    if (this.isGameOver()) return [];
    return this.chess.moves({ verbose: true }).map((m) => m.lan);
  }

  isLegal(from: Square, to: Square, promotion?: PromotionPiece): boolean {
    if (this.isGameOver()) return false;
    return this.chess
      .moves({ square: from, verbose: true })
      .some((m) => m.to === to && (!m.isPromotion() || m.promotion === (promotion ?? m.promotion)));
  }

  needsPromotion(from: Square, to: Square): boolean {
    return this.chess.moves({ square: from, verbose: true }).some((m) => m.to === to && m.isPromotion());
  }

  /** Plays a move. Returns null (and changes nothing) when illegal. */
  move(from: Square, to: Square, promotion?: PromotionPiece): MoveResult | null {
    if (!this.isLegal(from, to, promotion)) return null;
    if (this.needsPromotion(from, to) && !promotion) return null;
    let m: CjsMove;
    try {
      m = this.chess.move({ from, to, promotion });
    } catch {
      return null;
    }
    const result = this.toResult(m);
    this.moveLog.push(result);
    this.recordPosition();
    return result;
  }

  /** Plays a move given in UCI notation, e.g. "e7e8q". */
  moveUci(uci: string): MoveResult | null {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null;
    return this.move(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, (uci[4] as PromotionPiece) || undefined);
  }

  /** The position the game started from (before the first move of the history). */
  startFen(): string {
    return this.start;
  }

  /** A separate engine after the first `ply` moves of this game (for reviewing; this game is untouched). */
  positionAt(ply: number): ChessEngine {
    const e = new ChessEngine(this.start);
    for (const m of this.moveLog.slice(0, Math.max(0, ply))) e.moveUci(m.lan);
    return e;
  }

  /** Takes back the last move (restores position, repetition counts and history). */
  undo(): MoveResult | null {
    if (!this.moveLog.length) return null;
    const key = positionKey(this.fen());
    const n = (this.positionCounts.get(key) ?? 1) - 1;
    if (n > 0) this.positionCounts.set(key, n);
    else this.positionCounts.delete(key);
    this.chess.undo();
    this.claimedDraw = null;
    return this.moveLog.pop() ?? null;
  }

  /** The game so far in PGN, with the given header tags. */
  pgn(headers: Record<string, string> = {}): string {
    for (const [k, v] of Object.entries(headers)) this.chess.setHeader(k, v);
    return this.chess.pgn();
  }

  history(): readonly MoveResult[] {
    return this.moveLog;
  }

  /** Number of full moves played (a move = white + black ply). */
  fullMoveCount(): number {
    return Math.ceil(this.moveLog.length / 2);
  }

  isCheck(): boolean {
    return this.chess.inCheck();
  }

  /** Square of the king of `color`. */
  kingSquare(color: Color): Square | null {
    for (const [sq, p] of this.pieces()) if (p.type === 'k' && p.color === color) return sq;
    return null;
  }

  halfmoveClock(): number {
    return Number(this.fen().split(' ')[4]) || 0;
  }

  repetitionCount(): number {
    return this.positionCounts.get(positionKey(this.fen())) ?? 0;
  }

  /** Draws the side to move may claim right now (not automatic). */
  availableDrawClaims(): DrawClaim[] {
    if (this.isGameOver()) return [];
    const claims: DrawClaim[] = [];
    if (this.repetitionCount() >= 3) claims.push('threefold_repetition');
    if (this.halfmoveClock() >= 100) claims.push('fifty_moves');
    return claims;
  }

  claimDraw(claim: DrawClaim): boolean {
    if (!this.availableDrawClaims().includes(claim)) return false;
    this.claimedDraw = claim;
    return true;
  }

  private overCache: { key: string; value: GameOverState | null } | null = null;

  gameOver(): GameOverState | null {
    const key = `${this.fen()}|${this.claimedDraw ?? ''}|${this.moveLog.length}`;
    if (this.overCache?.key !== key) this.overCache = { key, value: this.computeGameOver() };
    return this.overCache.value;
  }

  private computeGameOver(): GameOverState | null {
    if (this.chess.isCheckmate()) return { reason: 'checkmate', winner: this.turn() === 'w' ? 'b' : 'w' };
    if (this.chess.isStalemate()) return { reason: 'stalemate', winner: null };
    if (this.chess.isInsufficientMaterial()) return { reason: 'insufficient_material', winner: null };
    if (isDeadPosition(this.pieces())) return { reason: 'dead_position', winner: null };
    if (this.repetitionCount() >= 5) return { reason: 'fivefold_repetition', winner: null };
    if (this.halfmoveClock() >= 150) return { reason: 'seventy_five_moves', winner: null };
    if (this.claimedDraw) return { reason: this.claimedDraw, winner: null };
    return null;
  }

  isGameOver(): boolean {
    return this.gameOver() !== null;
  }

  private recordPosition(): void {
    const key = positionKey(this.fen());
    this.positionCounts.set(key, (this.positionCounts.get(key) ?? 0) + 1);
  }

  private toResult(m: CjsMove): MoveResult {
    const res: MoveResult = {
      from: m.from,
      to: m.to,
      san: m.san,
      lan: m.lan,
      color: m.color,
      piece: m.piece as PieceType,
      isCheck: this.chess.inCheck(),
    };
    if (m.captured) {
      res.captured = m.captured as PieceType;
      res.capturedSquare = m.isEnPassant() ? ((m.to[0] + m.from[1]) as Square) : m.to;
    }
    if (m.promotion) res.promotion = m.promotion as PieceType;
    const rank = m.color === 'w' ? '1' : '8';
    if (m.isKingsideCastle()) res.rookMove = { from: `h${rank}` as Square, to: `f${rank}` as Square };
    if (m.isQueensideCastle()) res.rookMove = { from: `a${rank}` as Square, to: `d${rank}` as Square };
    return res;
  }
}
