/**
 * AI Controller – picks moves for the computer opponent.
 *
 * Primary engine: Stockfish 19 (lite, single-threaded WASM, GPL-3.0) running in
 * a Web Worker, so the UI never freezes while it searches. If the engine
 * cannot be loaded, a small built-in alpha-beta search (also in a Worker) is
 * used instead. Both only ever return moves from the legal move list.
 */
import { searchBestMove } from './simpleSearch';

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
  /** Evaluation in centipawns from the AI's point of view (mate ≈ ±100000), if known. */
  scoreCp: number | null;
}

interface StockfishProfile {
  skill: number; // 0..20
  depth?: number;
  movetime?: number;
}

/** Stockfish settings per level (skill 0–20 and a depth or a time), and the built-in search's depth as a fallback. */
export const LEVEL_PROFILES: Record<AiLevel, StockfishProfile & { fallbackDepth: number }> = {
  1: { skill: 0, depth: 1, fallbackDepth: 1 },
  2: { skill: 0, depth: 2, fallbackDepth: 1 },
  3: { skill: 3, depth: 5, fallbackDepth: 2 },
  4: { skill: 6, depth: 7, fallbackDepth: 2 },
  5: { skill: 8, depth: 8, fallbackDepth: 2 },
  6: { skill: 12, depth: 10, fallbackDepth: 3 },
  7: { skill: 16, movetime: 800, fallbackDepth: 3 },
  8: { skill: 20, movetime: 1200, fallbackDepth: 3 },
};

export const ENGINE_URL = `${import.meta.env?.BASE_URL ?? './'}engine/stockfish-19-lite-single.js`;
const ENGINE_TIMEOUT_MS = 20000;

export class StockfishClient {
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();

  constructor(url: string) {
    this.worker = new Worker(url);
    this.worker.onmessage = (e: MessageEvent) => {
      const line = String(e.data);
      this.listeners.forEach((l) => l(line));
    };
  }

  send(cmd: string): void {
    this.worker.postMessage(cmd);
  }

  /** Sends `cmd` and resolves with the first line matching `until`. */
  waitFor(cmd: string | null, until: (line: string) => boolean, onLine?: (line: string) => void, timeoutMs = ENGINE_TIMEOUT_MS): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error('engine timeout'));
      }, timeoutMs);
      const listener = (line: string) => {
        onLine?.(line);
        if (until(line)) {
          clearTimeout(timer);
          this.listeners.delete(listener);
          resolve(line);
        }
      };
      this.listeners.add(listener);
      this.worker.onerror = (ev) => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        reject(new Error(ev.message || 'engine worker error'));
      };
      if (cmd) this.send(cmd);
    });
  }

  terminate(): void {
    this.worker.terminate();
  }
}

export class AIController {
  private sf: StockfishClient | null = null;
  private sfReady: Promise<boolean> | null = null;
  private fallback: Worker | null = null;
  private level: AiLevel = 5;
  private requestId = 0;
  private usingFallback = false;
  /** Serializes engine access so a late `bestmove` never answers a newer request. */
  private chain: Promise<unknown> = Promise.resolve();
  private fallbackSeq = 0;
  private noWorkers = false;

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Starts loading the engine in the background. */
  init(): Promise<boolean> {
    if (!this.sfReady) {
      this.sfReady = (async () => {
        try {
          this.sf = new StockfishClient(ENGINE_URL);
          await this.sf.waitFor('uci', (l) => l === 'uciok');
          await this.sf.waitFor('isready', (l) => l === 'readyok');
          return true;
        } catch (err) {
          console.warn('[AI] Stockfish unavailable, using built-in engine:', err);
          this.sf?.terminate();
          this.sf = null;
          this.usingFallback = true;
          return false;
        }
      })();
    }
    return this.sfReady;
  }

  isUsingFallback(): boolean {
    return this.usingFallback;
  }

  async newGame(level: AiLevel): Promise<void> {
    this.cancel();
    this.level = level;
    if (await this.init()) {
      const p = LEVEL_PROFILES[level];
      await this.serial(async () => {
        if (!this.sf) return;
        this.sf.send('ucinewgame');
        this.sf.send(`setoption name Skill Level value ${p.skill}`);
        await this.sf.waitFor('isready', (l) => l === 'readyok').catch(() => undefined);
      });
    }
  }

  /** Abandons any search in progress; its result will be ignored. */
  cancel(): void {
    this.requestId++;
    this.sf?.send('stop');
  }

  /**
   * Returns the AI move for the position, or null if the request was
   * cancelled. `legalMoves` (UCI) guards against any invalid engine output. The reply comes no
   * sooner than `minDelayMs` after the request (the computer takes its time, like a person).
   */
  async getMove(fen: string, legalMoves: string[], minDelayMs = AI_REPLY_MS): Promise<AIMove | null> {
    const id = ++this.requestId;
    const profile = LEVEL_PROFILES[this.level];
    const started = performance.now();

    let result: AIMove | null = null;
    if (await this.init()) {
      try {
        result = await this.serial(() => (id === this.requestId && this.sf ? this.stockfishMove(fen, profile) : Promise.resolve(null)));
      } catch (err) {
        console.warn('[AI] Stockfish failed, switching to built-in engine:', err);
        this.sf?.terminate();
        this.sf = null;
        this.sfReady = Promise.resolve(false);
        this.usingFallback = true;
      }
    }
    if (id !== this.requestId) return null;
    if (!result || !legalMoves.includes(result.uci)) {
      result = await this.fallbackMove(fen, profile.fallbackDepth);
    }
    if (id !== this.requestId) return null;
    if (!result || !legalMoves.includes(result.uci)) {
      // Last resort – should never happen, but never stall the game.
      result = { uci: legalMoves[Math.floor(Math.random() * legalMoves.length)], scoreCp: null };
    }

    // the computer answers after a moment, not the instant the player lets go of the piece
    const elapsed = performance.now() - started;
    if (elapsed < minDelayMs) await new Promise((r) => setTimeout(r, minDelayMs - elapsed));
    return id === this.requestId ? result : null;
  }

  /**
   * The strongest move for the side to move (for the player's hint), searched at full
   * strength for a short time; the opponent's own skill level is restored afterwards.
   */
  async hint(fen: string, legalMoves: string[]): Promise<string | null> {
    let uci: string | null = null;
    if (await this.init()) {
      const skill = LEVEL_PROFILES[this.level].skill;
      uci = await this.serial(async () => {
        const sf = this.sf;
        if (!sf) return null;
        sf.send('setoption name Skill Level value 20');
        sf.send(`position fen ${fen}`);
        try {
          const line = await sf.waitFor('go movetime 700', (l) => l.startsWith('bestmove'));
          return line.split(/\s+/)[1] ?? null;
        } finally {
          sf.send(`setoption name Skill Level value ${skill}`);
        }
      }).catch(() => null);
    }
    if (!uci || !legalMoves.includes(uci)) uci = (await this.fallbackMove(fen, 3))?.uci ?? null;
    return uci && legalMoves.includes(uci) ? uci : null;
  }

  private async stockfishMove(fen: string, p: StockfishProfile): Promise<AIMove> {
    const sf = this.sf!;
    let score: number | null = null;
    sf.send(`position fen ${fen}`);
    const go = p.movetime ? `go movetime ${p.movetime}` : `go depth ${p.depth}`;
    const line = await sf.waitFor(
      go,
      (l) => l.startsWith('bestmove'),
      (l) => {
        const m = /score (cp|mate) (-?\d+)/.exec(l);
        if (m && !l.includes('lowerbound') && !l.includes('upperbound')) {
          const v = Number(m[2]);
          score = m[1] === 'cp' ? v : v > 0 ? 100000 - v : -100000 - v;
        }
      },
    );
    const uci = line.split(/\s+/)[1];
    return { uci, scoreCp: score };
  }

  private fallbackMove(fen: string, depth: number): Promise<AIMove | null> {
    if (!this.fallback && !this.noWorkers) {
      try {
        this.fallback = new Worker(new URL('./fallback.worker.ts', import.meta.url), { type: 'module' });
      } catch (err) {
        console.warn('[AI] Workers unavailable, searching on the main thread:', err);
        this.noWorkers = true;
      }
    }
    if (!this.fallback) return this.mainThreadMove(fen, depth);
    const worker = this.fallback;
    const seq = ++this.fallbackSeq;
    return new Promise((resolve) => {
      worker.onmessage = (e: MessageEvent<{ seq: number; move: AIMove | null }>) => {
        if (e.data.seq === seq) resolve(e.data.move);
      };
      worker.onerror = () => {
        worker.terminate();
        this.fallback = null;
        this.noWorkers = true;
        resolve(this.mainThreadMove(fen, depth));
      };
      worker.postMessage({ seq, fen, depth });
    });
  }

  /** Last-resort search when no Web Worker can be created (kept shallow so the UI stays responsive). */
  private mainThreadMove(fen: string, depth: number): Promise<AIMove | null> {
    return new Promise((resolve) =>
      setTimeout(() => {
        try {
          resolve(searchBestMove(fen, Math.min(depth, 2)));
        } catch {
          resolve(null);
        }
      }, 30),
    );
  }

  dispose(): void {
    this.cancel();
    this.sf?.terminate();
    this.fallback?.terminate();
    this.sf = null;
    this.fallback = null;
    this.sfReady = null;
  }
}
