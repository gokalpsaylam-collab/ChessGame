/**
 * AI Controller – picks moves for the computer opponent and the player's hints.
 *
 * The engine is Kale, the game's own (src/ai/kale.ts), in a Web Worker so the page never freezes while it
 * searches. The same engine runs in the Unity build (Core/Kale.cs). Only moves from the legal move list are played.
 */
import { KALE_LEVELS } from './kale';
import { KaleClient } from './KaleClient';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** The computer's strength, 1 (gentlest) to 8 (full strength). */
export type AiLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const AI_LEVELS: readonly AiLevel[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** The tier a level belongs to (rewards, achievements, the AI's name and rank): 1–2 easy, 3–5 normal, 6–8 hard. */
export const tierOf = (level: AiLevel): Difficulty => (level <= 2 ? 'easy' : level <= 5 ? 'normal' : 'hard');
/** The level a tier starts on when it is picked (the three strengths the game had before levels). */
export const TIER_LEVEL: Record<Difficulty, AiLevel> = { easy: 2, normal: 5, hard: 8 };
export const isAiLevel = (v: unknown): v is AiLevel => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 8;

/** Every reply takes at least this long (the computer "thinks"), unless its own clock runs low. */
export const AI_REPLY_MS = 2000;
/** With a clock below this, the computer answers as soon as its search ends (at least LOW_CLOCK_REPLY_MS). */
export const AI_LOW_CLOCK_MS = 30_000;
export const LOW_CLOCK_REPLY_MS = 300;

export interface AIMove {
  uci: string;
  /** Evaluation in centipawns from the AI's point of view (mates near ±32000), if known. */
  scoreCp: number | null;
}

/** A hint searches this long at full strength. */
export const HINT_MS = 700;
/** With little time on its clock the computer thinks at most this long. */
const LOW_CLOCK_SEARCH_MS = 250;

export class AIController {
  private client: KaleClient | null = null;
  private level: AiLevel = 5;
  private requestId = 0;

  /** Starts the engine's worker (cheap; nothing to download). */
  init(): Promise<boolean> {
    this.client ??= new KaleClient();
    return Promise.resolve(true);
  }

  async newGame(level: AiLevel): Promise<void> {
    this.cancel();
    this.level = level;
    await this.init();
    await this.client!.newGame();
  }

  /** Abandons any search in progress; its result will be ignored. */
  cancel(): void {
    this.requestId++;
  }

  /**
   * Returns the AI move for the position, or null if the request was cancelled. `legalMoves` (UCI) guards
   * against anything unexpected. The reply comes no sooner than `minDelayMs` after the request (the computer
   * takes its time, like a person); a short delay (low clock) also means a short search.
   */
  async getMove(fen: string, legalMoves: string[], minDelayMs = AI_REPLY_MS): Promise<AIMove | null> {
    const id = ++this.requestId;
    const started = performance.now();
    await this.init();
    const timeMs = minDelayMs < AI_REPLY_MS ? Math.min(KALE_LEVELS[this.level].timeMs, LOW_CLOCK_SEARCH_MS) : undefined;
    const r = await this.client!.move(fen, this.level, (Math.random() * 0x7fffffff) | 0, timeMs);
    if (id !== this.requestId) return null;
    let result: AIMove | null = r?.move && legalMoves.includes(r.move) ? { uci: r.move, scoreCp: r.score } : null;
    // never stall the game
    if (!result && legalMoves.length) result = { uci: legalMoves[Math.floor(Math.random() * legalMoves.length)], scoreCp: null };

    const elapsed = performance.now() - started;
    if (elapsed < minDelayMs) await new Promise((res) => setTimeout(res, minDelayMs - elapsed));
    return id === this.requestId ? result : null;
  }

  /** The strongest move for the side to move (the player's hint), searched at full strength for a moment. */
  async hint(fen: string, legalMoves: string[]): Promise<string | null> {
    await this.init();
    const r = await this.client!.best(fen, { timeMs: HINT_MS });
    return r?.move && legalMoves.includes(r.move) ? r.move : null;
  }

  dispose(): void {
    this.cancel();
    this.client?.dispose();
    this.client = null;
  }
}
