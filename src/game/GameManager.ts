/**
 * Game Manager – owns one Player-vs-AI match: whose turn it is, applying
 * moves, asking the AI, draw claims and the final result. It knows nothing
 * about rendering; the UI subscribes to its events.
 */
import { ChessEngine, type Color, type DrawClaim, type GameOverState, type MoveResult, type PromotionPiece, type Square } from '../core/ChessEngine';
import { AIController, type Difficulty } from '../ai/AIController';
import type { CivilizationId } from '../civ/CivilizationManager';
import type { MatchController } from './MatchController';

export interface GameConfig {
  playerCiv: CivilizationId;
  aiCiv: CivilizationId;
  playerColor: Color;
  difficulty: Difficulty;
  /** Training: start from this position (FEN) … */
  startFen?: string;
  /** … after replaying these moves (UCI), e.g. from a loaded PGN. */
  startMoves?: string[];
}

/** Why a game ended: the board rules, or (online) the clock, a resignation or an agreed draw. */
export type ResultReason = GameOverState['reason'] | 'timeout' | 'timeout_insufficient' | 'resignation' | 'agreement';

export interface GameResult extends Omit<GameOverState, 'reason'> {
  reason: ResultReason;
  outcome: 'victory' | 'defeat' | 'draw';
  /** Who claimed a claimable draw, if any. */
  claimedBy?: 'player' | 'ai';
  fullMoves: number;
}

export type GameEvent =
  | { type: 'move'; move: MoveResult; by: 'player' | 'ai' }
  | { type: 'turn'; turn: Color; aiThinking: boolean }
  | { type: 'reset' }
  /** The position changed without a move (take back): redraw from the engine. */
  | { type: 'sync' }
  | { type: 'over'; result: GameResult };

/** AI claims a claimable draw only when its own evaluation is worse than this. */
const AI_CLAIM_THRESHOLD_CP = -50;

export class GameManager implements MatchController {
  readonly engine = new ChessEngine();
  private ai: AIController;
  private cfg: GameConfig | null = null;
  private listeners = new Set<(e: GameEvent) => void>();
  private aiThinking = false;
  private result: GameResult | null = null;
  private session = 0;
  /** Moves removed by take-back, in play order (UCI): redo plays them back. */
  private redoLine: string[] = [];

  constructor(ai = new AIController()) {
    this.ai = ai;
  }

  get config(): GameConfig {
    if (!this.cfg) throw new Error('Game not started');
    return this.cfg;
  }

  get playerColor(): Color {
    return this.cfg?.playerColor ?? 'w';
  }

  get isAiThinking(): boolean {
    return this.aiThinking;
  }

  get gameResult(): GameResult | null {
    return this.result;
  }

  get aiUsesFallback(): boolean {
    return this.ai.isUsingFallback();
  }

  on(l: (e: GameEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Warm up the engine early (e.g. while the player is in menus). */
  preloadAI(): void {
    void this.ai.init();
  }

  /** Resolves once the engine has loaded in its worker (or the built-in fallback took over). */
  async whenAiReady(): Promise<void> {
    await this.ai.init().catch(() => undefined);
  }

  async start(cfg: GameConfig): Promise<void> {
    this.cfg = cfg;
    const session = ++this.session;
    this.ai.cancel();
    this.engine.reset(cfg.startFen);
    for (const uci of cfg.startMoves ?? []) if (!this.engine.moveUci(uci)) break;
    this.result = null;
    this.aiThinking = false;
    this.redoLine = [];
    this.emit({ type: 'reset' });
    await this.ai.newGame(cfg.difficulty);
    if (session !== this.session) return;
    this.afterMove();
  }

  restart(): Promise<void> {
    return this.start(this.config);
  }

  /** Stops the current game (e.g. returning to the main menu). */
  abandon(): void {
    this.session++;
    this.ai.cancel();
    this.aiThinking = false;
  }

  isPlayerTurn(): boolean {
    return !!this.cfg && !this.result && !this.aiThinking && this.engine.turn() === this.cfg.playerColor;
  }

  canPlayerMovePiece(square: Square): boolean {
    const p = this.engine.pieceAt(square);
    return this.isPlayerTurn() && !!p && p.color === this.cfg!.playerColor;
  }

  /** Attempts a player move. Returns the move or null if not allowed. */
  playerMove(from: Square, to: Square, promotion?: PromotionPiece): MoveResult | null {
    if (!this.canPlayerMovePiece(from)) return null;
    const move = this.engine.move(from, to, promotion);
    if (!move) return null;
    this.followRedo(move.lan);
    this.emit({ type: 'move', move, by: 'player' });
    this.afterMove();
    return move;
  }

  /** A take-back is possible once the player has made a move in an unfinished game. */
  canTakeBack(): boolean {
    if (!this.cfg || this.result) return false;
    const h = this.engine.history();
    return h.some((m) => m.color === this.cfg!.playerColor);
  }

  /**
   * Takes back the player's last move (and the AI's reply, if it already came), so it
   * is the player's turn again. Match statistics only count finished games, so a
   * take-back changes nothing there.
   */
  takeBack(): boolean {
    if (!this.canTakeBack()) return false;
    this.session++;
    this.ai.cancel();
    this.aiThinking = false;
    const me = this.cfg!.playerColor;
    // undo until the player's last move is gone
    while (this.engine.history().length) {
      const m = this.engine.undo();
      if (m) this.redoLine.unshift(m.lan);
      if (m?.color === me) break;
    }
    this.emit({ type: 'sync' });
    this.afterMove();
    return true;
  }

  /** A move matching the next undone move keeps the rest of the line; any other move drops it. */
  private followRedo(lan: string): void {
    if (!this.redoLine.length) return;
    if (this.redoLine[0] === lan) this.redoLine.shift();
    else this.redoLine = [];
  }

  canRedo(): boolean {
    return this.isPlayerTurn() && this.redoLine.length > 0;
  }

  /** The undone moves, in play order (UCI). */
  get redoMoves(): readonly string[] {
    return this.redoLine;
  }

  /**
   * Plays back the next undone player move and the AI's recorded reply (no new search), so it is
   * the player's turn again. If only the player's move was undone, the AI answers as usual.
   */
  redo(): boolean {
    if (!this.canRedo()) return false;
    const me = this.cfg!.playerColor;
    do {
      const move = this.engine.moveUci(this.redoLine.shift()!);
      if (!move) {
        this.redoLine = [];
        break;
      }
      this.emit({ type: 'move', move, by: move.color === me ? 'player' : 'ai' });
    } while (this.redoLine.length && this.engine.turn() !== me && !this.engine.isGameOver());
    this.afterMove();
    return true;
  }

  /** Best move for the player in the current position (null when it is not their turn). */
  async hint(): Promise<{ from: Square; to: Square } | null> {
    if (!this.isPlayerTurn()) return null;
    const fen = this.engine.fen();
    const session = this.session;
    const uci = await this.ai.hint(fen, this.engine.legalMovesUci());
    // a reply for an older position (new game, undo, mode change) is dropped
    if (!uci || session !== this.session || this.engine.fen() !== fen) return null;
    return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square };
  }

  playerDrawClaims(): DrawClaim[] {
    return this.isPlayerTurn() ? this.engine.availableDrawClaims() : [];
  }

  playerClaimDraw(claim: DrawClaim): boolean {
    if (!this.isPlayerTurn() || !this.engine.claimDraw(claim)) return false;
    this.finish('player');
    return true;
  }

  private afterMove(): void {
    if (this.engine.isGameOver()) {
      this.finish();
      return;
    }
    const turn = this.engine.turn();
    const aiTurn = turn !== this.config.playerColor;
    this.aiThinking = aiTurn;
    this.emit({ type: 'turn', turn, aiThinking: aiTurn });
    if (aiTurn) void this.runAi();
  }

  private async runAi(): Promise<void> {
    const session = this.session;
    const fen = this.engine.fen();
    const res = await this.ai.getMove(fen, this.engine.legalMovesUci());
    if (session !== this.session || !res || this.engine.fen() !== fen) return;

    // The AI claims a draw it is entitled to only when it judges itself worse.
    const claims = this.engine.availableDrawClaims();
    if (claims.length && res.scoreCp !== null && res.scoreCp < AI_CLAIM_THRESHOLD_CP) {
      this.engine.claimDraw(claims[0]);
      this.aiThinking = false;
      this.finish('ai');
      return;
    }

    const move = this.engine.moveUci(res.uci);
    this.aiThinking = false;
    if (!move) {
      console.error('[Game] AI produced an illegal move', res.uci);
      return;
    }
    this.followRedo(move.lan);
    this.emit({ type: 'move', move, by: 'ai' });
    this.afterMove();
  }

  private finish(claimedBy?: 'player' | 'ai'): void {
    const over = this.engine.gameOver();
    if (!over) return;
    this.aiThinking = false;
    const outcome = over.winner === null ? 'draw' : over.winner === this.config.playerColor ? 'victory' : 'defeat';
    this.result = { ...over, outcome, claimedBy, fullMoves: this.engine.fullMoveCount() };
    this.emit({ type: 'over', result: this.result });
  }

  private emit(e: GameEvent): void {
    this.listeners.forEach((l) => l(e));
  }
}
