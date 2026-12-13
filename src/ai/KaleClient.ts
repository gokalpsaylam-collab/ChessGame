/**
 * Talks to Kale (the game's own engine) in a Web Worker. Where no worker can start, the same engine runs on the
 * main thread with a short time cap so the page stays responsive.
 */
import { Kale, type KaleLimits, type KaleResult } from './kale';
import type { KaleJob } from './kale.worker';

type Pending = (r: KaleResult | null) => void;
type JobBody = KaleJob extends infer J ? (J extends { seq: number } ? Omit<J, 'seq'> : never) : never;

/** Main-thread searches stop after this long (only when Web Workers are unavailable). */
const MAIN_THREAD_MS = 150;

export class KaleClient {
  private worker: Worker | null = null;
  private local: Kale | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();

  constructor() {
    try {
      this.worker = new Worker(new URL('./kale.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ seq: number; result: KaleResult | null }>) => {
        const done = this.pending.get(e.data.seq);
        this.pending.delete(e.data.seq);
        done?.(e.data.result);
      };
      this.worker.onerror = () => this.toMainThread();
    } catch {
      this.toMainThread();
    }
  }

  /** The worker failed: what is waiting gets no answer (its caller falls back), later jobs run here. */
  private toMainThread(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const done of this.pending.values()) done(null);
    this.pending.clear();
  }

  private run(job: JobBody): Promise<KaleResult | null> {
    const seq = ++this.seq;
    if (this.worker) {
      return new Promise((resolve) => {
        this.pending.set(seq, resolve);
        this.worker!.postMessage({ ...job, seq });
      });
    }
    return new Promise((resolve) =>
      setTimeout(() => {
        try {
          this.local ??= new Kale(16);
          if (job.kind === 'new') { this.local.newGame(); return resolve(null); }
          if (job.kind === 'move') return resolve(this.local.choose(job.fen, job.level, job.seed, Math.min(job.timeMs ?? MAIN_THREAD_MS, MAIN_THREAD_MS)));
          resolve(this.local.best(job.fen, { ...job.limits, timeMs: Math.min(job.limits.timeMs ?? MAIN_THREAD_MS, MAIN_THREAD_MS) }));
        } catch {
          resolve(null);
        }
      }, 0),
    );
  }

  newGame(): Promise<unknown> { return this.run({ kind: 'new' }); }

  /** The move a level 1–8 plays (seeded, so a test can repeat it); `timeMs` caps the search. */
  move(fen: string, level: number, seed: number, timeMs?: number): Promise<KaleResult | null> {
    return this.run({ kind: 'move', fen, level, seed, timeMs });
  }

  /** Full strength within the limits. */
  best(fen: string, limits: KaleLimits): Promise<KaleResult | null> {
    return this.run({ kind: 'best', fen, limits });
  }

  /** True when the engine runs on the main thread (no Web Worker). */
  get mainThread(): boolean { return this.worker === null; }

  dispose(): void {
    this.toMainThread();
    this.local = null;
  }
}
