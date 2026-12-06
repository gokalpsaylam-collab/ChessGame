/**
 * Result events from finished matches. Rewards of a ranked game are built only from the server's
 * final match record: its status, result, move list and the rating it wrote. Nothing the client
 * claims is used, and the event id is the match id, so a refresh, reconnect or repeated server
 * message applies it once.
 */
import { ChessEngine, type Color, type MoveResult } from '../core/ChessEngine';
import { moveStats, type LookCivs, type Outcome, type ResultEvent } from './progress';

interface RankedView {
  id: string;
  status: string;
  you: Color | null;
  rated?: boolean;
  result: string | null;
  reason: string | null;
  startFen: string;
  moves: { uci: string }[];
  rating?: { w: { before: number; after: number }; b: { before: number; after: number } } | { aborted: true } | null;
  myRating?: { mmr: number; peak: number; games: number };
}

export function outcomeFor(result: string, you: Color): Outcome {
  if (result === '1/2-1/2') return 'draw';
  return (result === '1-0') === (you === 'w') ? 'victory' : 'defeat';
}

/** The moves of a game replayed from its start position (server order). */
export function replay(startFen: string, moves: { uci: string }[]): MoveResult[] {
  const eng = new ChessEngine(startFen);
  for (const m of moves) if (!eng.moveUci(m.uci)) break;
  return [...eng.history()];
}

/**
 * A ranked result for the viewer, or null when the match gives no rewards: not rated, not
 * finished, aborted before both sides moved, or without the server's rating.
 */
export function rankedEvent(v: RankedView, look: LookCivs): Extract<ResultEvent, { kind: 'ranked' }> | null {
  if (!v.rated || v.status !== 'finished' || !v.you || !v.result || !v.rating || 'aborted' in v.rating) return null;
  const outcome = outcomeFor(v.result, v.you);
  const history = replay(v.startFen, v.moves);
  const mated = v.reason === 'checkmate' && outcome === 'victory';
  return {
    kind: 'ranked',
    id: `ranked:${v.id}`,
    outcome,
    color: v.you,
    reason: v.reason ?? '',
    stats: moveStats(history, v.you, mated),
    look,
    rating: v.myRating,
    change: v.rating[v.you],
  };
}
