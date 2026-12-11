/**
 * An unfinished local game, kept in this browser so a refresh or a closed tab does not lose it:
 * against the computer (Single and Custom position) or two people on one device. Lessons and
 * online games are not kept here (online games resume from the server).
 *
 * Saved after every move (and when the page is hidden, so the clocks are current); cleared when
 * the game ends, restarts or is left from the menu. Only the start setup and the moves are kept –
 * the position is rebuilt by replaying them – plus the clocks and the result id that makes the
 * game's rewards count once.
 */
import type { Color } from '../core/ChessEngine';
import type { GameConfig, GameSnapshot } from './GameManager';
import { isAiLevel } from '../ai/AIController';

export const SAVED_GAME_KEY = 'chess-civilizations.savedGame.v1';

export type SavedMode = 'local' | 'training' | 'hotseat';

export interface SavedGame {
  mode: SavedMode;
  cfg: Omit<GameConfig, 'accept'>;
  snap: GameSnapshot;
  /** The match id its rewards are recorded under (so a resumed game still pays out once). */
  resultId: string;
  savedAt: number;
}

const MODES: SavedMode[] = ['local', 'training', 'hotseat'];
const CIVS = ['turkish', 'japanese', 'egyptian', 'roman'];
const TIERS = ['easy', 'normal', 'hard'];
const isUci = (m: unknown): m is string => typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m);
const isColor = (c: unknown): c is Color => c === 'w' || c === 'b';

/** A stored value, checked field by field (anything malformed reads as "no saved game"). */
export function parseSavedGame(raw: unknown): SavedGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  const cfg = g.cfg as Record<string, unknown> | undefined;
  const snap = g.snap as Record<string, unknown> | undefined;
  if (!MODES.includes(g.mode as SavedMode) || !cfg || !snap || typeof g.resultId !== 'string' || typeof g.savedAt !== 'number') return null;
  if (!CIVS.includes(cfg.playerCiv as string) || !CIVS.includes(cfg.aiCiv as string) || !isColor(cfg.playerColor) || !TIERS.includes(cfg.difficulty as string)) return null;
  if (cfg.level !== undefined && !isAiLevel(cfg.level)) return null;
  if (cfg.opponent !== undefined && cfg.opponent !== 'ai' && cfg.opponent !== 'human') return null;
  if (cfg.startFen !== undefined && typeof cfg.startFen !== 'string') return null;
  if (cfg.startMoves !== undefined && !(Array.isArray(cfg.startMoves) && cfg.startMoves.every(isUci))) return null;
  const clock = cfg.clock as { minutes?: unknown; increment?: unknown } | undefined;
  if (clock !== undefined && !(typeof clock.minutes === 'number' && clock.minutes > 0 && typeof clock.increment === 'number' && clock.increment >= 0)) return null;
  if (!Array.isArray(snap.moves) || !snap.moves.length || !snap.moves.every(isUci)) return null;
  const clocks = snap.clocks as Record<string, unknown> | undefined;
  if (clocks !== undefined && !(typeof clocks.w === 'number' && typeof clocks.b === 'number')) return null;
  return {
    mode: g.mode as SavedMode,
    cfg: {
      playerCiv: cfg.playerCiv,
      aiCiv: cfg.aiCiv,
      playerColor: cfg.playerColor,
      difficulty: cfg.difficulty,
      ...(cfg.level !== undefined ? { level: cfg.level } : {}),
      ...(cfg.opponent !== undefined ? { opponent: cfg.opponent } : {}),
      ...(cfg.startFen !== undefined ? { startFen: cfg.startFen } : {}),
      ...(cfg.startMoves !== undefined ? { startMoves: cfg.startMoves } : {}),
      ...(clock !== undefined ? { clock: { minutes: clock.minutes as number, increment: clock.increment as number } } : {}),
    } as SavedGame['cfg'],
    snap: { moves: snap.moves as string[], ...(clocks ? { clocks: { w: Math.max(0, clocks.w as number), b: Math.max(0, clocks.b as number) } } : {}) },
    resultId: g.resultId,
    savedAt: g.savedAt,
  };
}

export function loadSavedGame(): SavedGame | null {
  try {
    const raw = localStorage.getItem(SAVED_GAME_KEY);
    return raw ? parseSavedGame(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeSavedGame(game: SavedGame): void {
  try {
    const { accept: _drop, ...cfg } = game.cfg as GameConfig;
    localStorage.setItem(SAVED_GAME_KEY, JSON.stringify({ ...game, cfg }));
  } catch {
    /* no storage (private mode, full): the game simply is not kept */
  }
}

export function clearSavedGame(): void {
  try {
    localStorage.removeItem(SAVED_GAME_KEY);
  } catch {
    /* nothing stored */
  }
}
