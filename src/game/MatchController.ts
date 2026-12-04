/**
 * What the match screen needs from whoever runs a game: the local AI match / training
 * (GameManager) or an online match (OnlineMatch). The board, banners, move list, captured
 * pieces, promotion dialog and result screen only talk to this interface.
 */
import type { ChessEngine, Color, DrawClaim, MoveResult, PromotionPiece, Square } from '../core/ChessEngine';
import type { GameEvent, GameResult } from './GameManager';

export interface MatchController {
  readonly engine: ChessEngine;
  readonly gameResult: GameResult | null;
  readonly isAiThinking: boolean;
  readonly aiUsesFallback: boolean;
  on(l: (e: GameEvent) => void): () => void;
  isPlayerTurn(): boolean;
  canPlayerMovePiece(square: Square): boolean;
  playerMove(from: Square, to: Square, promotion?: PromotionPiece): MoveResult | null;
  canTakeBack(): boolean;
  takeBack(): boolean;
  /** Redo plays back what take-back removed (the player's move and the recorded reply). */
  canRedo(): boolean;
  redo(): boolean;
  hint(): Promise<{ from: Square; to: Square } | null>;
  playerDrawClaims(): DrawClaim[];
  playerClaimDraw(claim: DrawClaim): boolean;
  restart(): Promise<void>;
  abandon(): void;
  /** The human's colour in this match. */
  readonly playerColor: Color;
}
