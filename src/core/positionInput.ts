/**
 * Training start positions: a FEN, or a PGN (its moves are replayed so undo, repetition
 * and the move list all work from the loaded game).
 */
import { Chess, validateFen } from 'chess.js';
import { STARTING_FEN } from './ChessEngine';

export type PositionInput = { ok: true; fen: string; moves: string[] } | { ok: false; error: 'empty' | 'invalid_fen' | 'invalid_pgn' | 'game_over' };

export function parsePosition(text: string): PositionInput {
  const src = text.trim();
  if (!src) return { ok: false, error: 'empty' };
  // a FEN is a single line of six space-separated fields starting with the placement
  if (/^[pnbrqkPNBRQK1-8/]+\s+[wb]\s/.test(src) && !src.includes('\n')) {
    const v = validateFen(src);
    if (!v.ok) return { ok: false, error: 'invalid_fen' };
    const c = new Chess(src);
    if (c.isGameOver()) return { ok: false, error: 'game_over' };
    return { ok: true, fen: c.fen(), moves: [] };
  }
  const c = new Chess();
  try {
    c.loadPgn(src);
  } catch {
    return { ok: false, error: 'invalid_pgn' };
  }
  const start = c.getHeaders().FEN ?? STARTING_FEN;
  const moves = c.history({ verbose: true }).map((m) => m.lan);
  if (!moves.length && !c.getHeaders().FEN) return { ok: false, error: 'invalid_pgn' };
  if (c.isGameOver()) return { ok: false, error: 'game_over' };
  return { ok: true, fen: start, moves };
}
