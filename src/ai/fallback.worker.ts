/// <reference lib="webworker" />
import { searchBestMove } from './simpleSearch';

self.onmessage = (e: MessageEvent<{ seq: number; fen: string; depth: number }>) => {
  const { seq, fen, depth } = e.data;
  let move = null;
  try {
    move = searchBestMove(fen, depth);
  } catch {
    move = null;
  }
  (self as unknown as Worker).postMessage({ seq, move });
};
