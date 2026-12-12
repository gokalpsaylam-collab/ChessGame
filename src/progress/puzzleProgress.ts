/**
 * Which puzzles this browser has solved (and which of those without a wrong move). Kept locally:
 * puzzles give no points, so nothing here needs the account or the server.
 */
export const PUZZLE_PROGRESS_KEY = 'chess-civilizations.puzzles.v1';

export interface PuzzleProgress {
  /** Puzzle id → true when solved with no wrong move, false when solved after a miss. */
  solved: Record<string, boolean>;
}

export function parsePuzzleProgress(raw: unknown): PuzzleProgress {
  const out: PuzzleProgress = { solved: {} };
  const s = raw && typeof raw === 'object' ? (raw as { solved?: unknown }).solved : null;
  if (s && typeof s === 'object') for (const [k, v] of Object.entries(s)) if (typeof v === 'boolean') out.solved[k] = v;
  return out;
}

export function loadPuzzleProgress(): PuzzleProgress {
  try {
    return parsePuzzleProgress(JSON.parse(localStorage.getItem(PUZZLE_PROGRESS_KEY) ?? 'null'));
  } catch {
    return { solved: {} };
  }
}

/** Replaces the solved list (the account's progress was loaded). */
export function storePuzzleProgress(p: PuzzleProgress): void {
  try {
    localStorage.setItem(PUZZLE_PROGRESS_KEY, JSON.stringify(parsePuzzleProgress(p)));
  } catch {
    /* private mode */
  }
}

/** Records a solve; a clean solve is never downgraded by a later one with misses. */
export function recordPuzzleSolve(id: string, clean: boolean): PuzzleProgress {
  const p = loadPuzzleProgress();
  p.solved[id] = p.solved[id] === true || clean;
  try {
    localStorage.setItem(PUZZLE_PROGRESS_KEY, JSON.stringify(p));
  } catch {
    /* private mode: progress lasts for this page only */
  }
  return p;
}
