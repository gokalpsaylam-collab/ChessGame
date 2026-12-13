/// <reference lib="webworker" />
/** Kale in a Web Worker: the page never freezes while the computer thinks. Jobs run in the order they arrive. */
import { Kale, type KaleLimits } from './kale';

export type KaleJob =
  | { seq: number; kind: 'new' }
  | { seq: number; kind: 'move'; fen: string; level: number; seed: number; timeMs?: number }
  | { seq: number; kind: 'best'; fen: string; limits: KaleLimits };

const engine = new Kale();

self.onmessage = (e: MessageEvent<KaleJob>) => {
  const job = e.data;
  let result = null;
  try {
    if (job.kind === 'new') engine.newGame();
    else if (job.kind === 'move') result = engine.choose(job.fen, job.level, job.seed, job.timeMs);
    else result = engine.best(job.fen, job.limits);
  } catch {
    result = null;
  }
  (self as unknown as Worker).postMessage({ seq: job.seq, result });
};
