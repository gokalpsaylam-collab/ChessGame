/**
 * Game Manager – owns one local match: against the computer (Single, Position), two people on
 * one device (VS hotseat, optional clocks) or a lesson (only the learner moves, every move is
 * checked against the lesson's goal). Whose turn it is, applying moves, asking the AI, draw
 * claims, clocks and the final result. It knows nothing about rendering; the UI subscribes.
 */
import { ChessEngine, type Color, type DrawClaim, type GameOverState, type MoveResult, type PromotionPiece, type Square } from '../core/ChessEngine';
import { AIController, AI_LOW_CLOCK_MS, AI_REPLY_MS, LOW_CLOCK_REPLY_MS, TIER_LEVEL, type AiLevel, type Difficulty } from '../ai/AIController';
import type { CivilizationId } from '../civ/CivilizationManager';
import type { MatchController } from './MatchController';
import { canStillMate } from '../core/rules';

/** How long a puzzle's scripted reply waits after the player's move (ms). */
export const SCRIPTED_REPLY_MS = 600;

export interface GameConfig {
  playerCiv: CivilizationId;
  aiCiv: CivilizationId;
  playerColor: Color;
  /** The computer's tier (rewards, its name and rank) … */
  difficulty: Difficulty;
  /** … and its exact strength, 1–8 (default: the tier's own level). */
  level?: AiLevel;
  /** Training: start from this position (FEN) … */
  startFen?: string;
  /** … after replaying these moves (UCI), e.g. from a loaded PGN. */
  startMoves?: string[];
  /**
   * Who plays the other side: the computer (default), another person on this device (both colours
   * are moved here; `playerColor` is the profile's side) or nobody (a lesson: only `playerColor` moves).
   */
  opponent?: 'ai' | 'human' | 'none';
  /** Chess clock: minutes per side and the increment in seconds. */
  clock?: { minutes: number; increment: number };
  /** Lessons: a legal move is played only when this accepts it (UCI); otherwise it is refused. */
  accept?: (uci: string) => boolean;
  /**
   * Puzzles: with no opponent, the other side's scripted reply after the player's move (UCI, given
   * every move played so far), or null when the line is over.
   */
  reply?: (moves: string[]) => string | null;
}

/** Where a saved, unfinished game stood (see snapshot / start's `resume`). */
export interface GameSnapshot {
  /** Every move played since the start position (UCI), after `startMoves`. */
  moves: string[];
  /** Remaining time per side (ms), when the game has a clock. */
  clocks?: Record<Color, number>;
}

/** Why a game ended: the board rules, or (online) the clock, a resignation or an agreed draw. */
export type ResultReason = GameOverState['reason'] | 'timeout' | 'timeout_insufficient' | 'resignation' | 'agreement' | 'abandoned' | 'abandoned_draw';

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
  /** Remaining time per side (ms) and when the running side's clock started. */
  private clocks: Record<Color, number> = { w: 0, b: 0 };
  private clockSince = 0;
  private clockTimer = 0;
  /** Plies that belong to the start position (a training position's moves), not to the game. */
  private startPly = 0;
  /** A legal move the lesson refused (reported to the UI). */
  onRejected: ((uci: string) => void) | null = null;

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

  /** Starts a game; with `resume`, carries on a saved one from where it stood (moves and clocks). */
  async start(cfg: GameConfig, resume?: GameSnapshot): Promise<void> {
    this.cfg = cfg;
    const session = ++this.session;
    this.ai.cancel();
    this.engine.reset(cfg.startFen);
    for (const uci of cfg.startMoves ?? []) if (!this.engine.moveUci(uci)) break;
    this.startPly = this.engine.history().length;
    for (const uci of resume?.moves ?? []) if (!this.engine.moveUci(uci)) break;
    this.result = null;
    this.aiThinking = false;
    this.redoLine = [];
    this.stopClock();
    if (cfg.clock) {
      const ms = cfg.clock.minutes * 60_000;
      this.clocks = resume?.clocks ? { ...resume.clocks } : { w: ms, b: ms };
      // a resumed game's clock runs again for the side to move (time away from the game is not charged)
      if (resume?.moves.length) {
        this.clockSince = Date.now();
        this.clockTimer = window.setInterval(() => this.checkFlag(), 200);
      }
    }
    this.emit({ type: 'reset' });
    if (this.opponent === 'ai') await this.ai.newGame(cfg.level ?? TIER_LEVEL[cfg.difficulty]);
    if (session !== this.session) return;
    this.afterMove();
  }

  /** Where the game stands, to be saved and resumed later (null when it is over or not started). */
  snapshot(): GameSnapshot | null {
    if (!this.cfg || this.result) return null;
    const moves = this.engine.history().slice(this.startPly).map((m) => m.lan);
    return this.cfg.clock ? { moves, clocks: { w: this.clockMs('w'), b: this.clockMs('b') } } : { moves };
  }

  /** Who plays the other side. */
  get opponent(): 'ai' | 'human' | 'none' {
    return this.cfg?.opponent ?? 'ai';
  }

  /** Same-device game: the side to move is always a person here. */
  get hotseat(): boolean {
    return this.opponent === 'human';
  }

  get hasClock(): boolean {
    return !!this.cfg?.clock;
  }

  /** Remaining time of a side (ms), counting the running clock. */
  clockMs(c: Color): number {
    const running = this.runningClock();
    return this.clocks[c] - (running === c ? Date.now() - this.clockSince : 0);
  }

  runningClock(): Color | null {
    // the clock starts with the first move (like over-the-board play) and stops at the end
    if (!this.cfg?.clock || this.result || !this.engine.history().length || !this.clockSince) return null;
    return this.engine.turn();
  }

  private stopClock(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = 0;
    this.clockSince = 0;
  }

  /** After a move: charge the mover, add the increment, start the other side. */
  private pressClock(mover: Color): void {
    if (!this.cfg?.clock) return;
    const now = Date.now();
    if (this.clockSince) this.clocks[mover] -= now - this.clockSince;
    if (this.engine.history().length > 1 || this.clockSince) this.clocks[mover] += this.cfg.clock.increment * 1000;
    this.clockSince = now;
    if (!this.clockTimer) this.clockTimer = window.setInterval(() => this.checkFlag(), 200);
  }

  private checkFlag(): void {
    const c = this.runningClock();
    if (!c || this.clockMs(c) > 0) return;
    this.clocks[c] = 0;
    this.stopClock();
    const winner: Color = c === 'w' ? 'b' : 'w';
    // flag fall: the other side wins unless it has no mating material left
    const insufficient = !canStillMate(this.engine.pieces(), winner);
    const outcome = insufficient ? 'draw' : winner === this.config.playerColor ? 'victory' : 'defeat';
    this.result = { winner: insufficient ? null : winner, reason: insufficient ? 'timeout_insufficient' : 'timeout', outcome, fullMoves: this.engine.fullMoveCount() } as GameResult;
    this.emit({ type: 'over', result: this.result });
  }

  restart(): Promise<void> {
    return this.start(this.config);
  }

  /** Stops the current game (e.g. returning to the main menu). */
  abandon(): void {
    this.session++;
    this.ai.cancel();
    this.aiThinking = false;
    this.stopClock();
  }

  /** The colour a person moves now: the side to move in a same-device game, else the player's. */
  private moverColor(): Color {
    return this.hotseat ? this.engine.turn() : this.cfg!.playerColor;
  }

  isPlayerTurn(): boolean {
    return !!this.cfg && !this.result && !this.aiThinking && this.engine.turn() === this.moverColor();
  }

  canPlayerMovePiece(square: Square): boolean {
    const p = this.engine.pieceAt(square);
    return this.isPlayerTurn() && !!p && p.color === this.moverColor();
  }

  /** Attempts a player move. Returns the move or null if not allowed. */
  playerMove(from: Square, to: Square, promotion?: PromotionPiece): MoveResult | null {
    if (!this.canPlayerMovePiece(from)) return null;
    if (this.cfg!.accept) {
      // a lesson: the move must be legal *and* the one the task asks for
      const legal = this.engine.legalMovesUci().find((u) => u.slice(0, 4) === from + to && (u.length === 4 || u[4] === (promotion ?? 'q')));
      if (!legal) return null;
      if (!this.cfg!.accept(legal)) {
        this.onRejected?.(legal);
        return null;
      }
    }
    const move = this.engine.move(from, to, promotion);
    if (!move) return null;
    this.followRedo(move.lan);
    this.pressClock(move.color);
    // in a same-device game the profile's side is "player", the guest's side "ai" (for sounds and calls)
    this.emit({ type: 'move', move, by: this.hotseat && move.color !== this.cfg!.playerColor ? 'ai' : 'player' });
    this.afterMove();
    return move;
  }

  /** A take-back is possible once the player has made a move in an unfinished game (not in lessons or clocked games). */
  canTakeBack(): boolean {
    if (!this.cfg || this.result || this.cfg.accept || this.cfg.clock) return false;
    const h = this.engine.history();
    return this.hotseat ? h.length > 0 : h.some((m) => m.color === this.cfg!.playerColor);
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
    // undo until the player's last move is gone (one move in a same-device game)
    while (this.engine.history().length) {
      const m = this.engine.undo();
      if (m) this.redoLine.unshift(m.lan);
      if (this.hotseat || m?.color === me) break;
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
    return this.isPlayerTurn() && this.redoLine.length > 0 && !this.cfg?.clock;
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
    } while (!this.hotseat && this.redoLine.length && this.engine.turn() !== me && !this.engine.isGameOver());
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
    const scripted = this.opponent === 'none' && turn !== this.config.playerColor ? (this.cfg?.reply?.(this.engine.history().map((m) => m.lan)) ?? null) : null;
    const aiTurn = (this.opponent === 'ai' && turn !== this.config.playerColor) || !!scripted;
    this.aiThinking = aiTurn;
    this.emit({ type: 'turn', turn, aiThinking: aiTurn });
    if (scripted) this.runScripted(scripted);
    else if (aiTurn) void this.runAi();
  }

  /** A puzzle's reply, played after a short pause so the player sees their own move land first. */
  private runScripted(uci: string): void {
    const session = this.session;
    const fen = this.engine.fen();
    setTimeout(() => {
      if (session !== this.session || this.engine.fen() !== fen) return;
      const move = this.engine.moveUci(uci);
      this.aiThinking = false;
      if (!move) return;
      this.emit({ type: 'move', move, by: 'ai' });
      this.afterMove();
    }, SCRIPTED_REPLY_MS);
  }

  private async runAi(): Promise<void> {
    const session = this.session;
    const fen = this.engine.fen();
    // the computer takes a moment before it answers – unless its clock is running low
    const low = this.cfg?.clock && this.clockMs(this.engine.turn()) < AI_LOW_CLOCK_MS;
    const res = await this.ai.getMove(fen, this.engine.legalMovesUci(), low ? LOW_CLOCK_REPLY_MS : AI_REPLY_MS);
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
    this.pressClock(move.color);
    this.emit({ type: 'move', move, by: 'ai' });
    this.afterMove();
  }

  private finish(claimedBy?: 'player' | 'ai'): void {
    const over = this.engine.gameOver();
    if (!over) return;
    this.aiThinking = false;
    this.stopClock();
    const outcome = over.winner === null ? 'draw' : over.winner === this.config.playerColor ? 'victory' : 'defeat';
    this.result = { ...over, outcome, claimedBy, fullMoves: this.engine.fullMoveCount() };
    this.emit({ type: 'over', result: this.result });
  }

  private emit(e: GameEvent): void {
    this.listeners.forEach((l) => l(e));
  }
}
