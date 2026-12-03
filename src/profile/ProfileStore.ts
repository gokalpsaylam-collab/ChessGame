/**
 * Profile Store – the player's persistent identity, cosmetics and statistics.
 *
 * Saved in localStorage (versioned, validated on load). Editing happens on a
 * draft: SAVE commits it, CANCEL discards it, RESET wipes the profile.
 * Statistics and XP come only from completed matches (recordMatch).
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import type { Color, GameOverReason } from '../core/ChessEngine';
import type { Difficulty } from '../ai/AIController';
import { AVATARS, BACKGROUNDS, BOARDS, FRAMES, LEGACY_TITLES, PIECE_SETS, TITLES, backgroundForCiv, boardForCiv, findById, pieceSetsFor } from './catalog';
import { levelFromXp, matchXp, type Outcome } from './progression';

export interface MatchRecord {
  /** ISO timestamp of completion. */
  at: string;
  civ: CivilizationId;
  opponentCiv: CivilizationId;
  difficulty: Difficulty;
  color: Color;
  outcome: Outcome;
  reason: GameOverReason;
  moves: number;
  xp: number;
}

export interface ProfileStats {
  matches: number;
  victories: number;
  defeats: number;
  draws: number;
  /** Victories won by checkmate. */
  checkmates: number;
}

export interface Profile {
  version: 1;
  username: string;
  civ: CivilizationId;
  avatarId: string | null;
  pieceSetId: string;
  boardId: string;
  backgroundId: string;
  frameId: string;
  titleId: string;
  xp: number;
  stats: ProfileStats;
  history: MatchRecord[];
  createdAt: string;
  onboarded: boolean;
}

export interface MatchSummary {
  xp: number;
  levelBefore: number;
  levelAfter: number;
}

const KEY = 'chess-civilizations.profile.v1';
const HISTORY_LIMIT = 50;
const CIVS: CivilizationId[] = ['turkish', 'japanese', 'egyptian', 'roman'];
export const USERNAME_MAX = 18;

export function defaultProfile(): Profile {
  return {
    version: 1,
    username: '',
    civ: 'turkish',
    avatarId: null,
    pieceSetId: 'turkish-classic',
    boardId: BOARDS[0].id,
    backgroundId: BACKGROUNDS[0].id,
    frameId: FRAMES[0].id,
    titleId: TITLES[0].id,
    xp: 0,
    stats: { matches: 0, victories: 0, defeats: 0, draws: 0, checkmates: 0 },
    history: [],
    createdAt: new Date().toISOString(),
    onboarded: false,
  };
}

export function cleanUsername(name: string): string {
  return name.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, USERNAME_MAX);
}

/** Brings any stored/edited profile back to a consistent state. */
export function normalize(p: Profile): Profile {
  const out: Profile = { ...defaultProfile(), ...p, stats: { ...defaultProfile().stats, ...p.stats } };
  if (!CIVS.includes(out.civ)) out.civ = 'turkish';
  out.username = cleanUsername(out.username ?? '');
  // Avatar must belong to the chosen civilization.
  const avatar = findById(AVATARS, out.avatarId);
  if (!avatar || avatar.civ !== out.civ) out.avatarId = null;
  // Piece set must belong to the chosen civilization.
  const set = findById(PIECE_SETS, out.pieceSetId);
  if (!set || set.civ !== out.civ) out.pieceSetId = pieceSetsFor(out.civ)[0].id;
  if (!findById(BOARDS, out.boardId)) out.boardId = BOARDS[0].id;
  else out.boardId = boardForCiv(out.civ, out.boardId).boardId;
  // A civilization's own hall is only available while playing that civilization.
  if (!findById(BACKGROUNDS, out.backgroundId)) out.backgroundId = BACKGROUNDS[0].id;
  else out.backgroundId = backgroundForCiv(out.civ, out.backgroundId).backgroundId;
  out.xp = Math.max(0, Math.floor(Number(out.xp) || 0));
  const level = levelFromXp(out.xp);
  const frame = findById(FRAMES, out.frameId);
  if (!frame || frame.unlockLevel > level) out.frameId = FRAMES[0].id;
  if (out.titleId in LEGACY_TITLES) out.titleId = LEGACY_TITLES[out.titleId];
  const title = findById(TITLES, out.titleId);
  if (!title || title.unlockLevel > level) out.titleId = TITLES[0].id;
  out.history = Array.isArray(out.history) ? out.history.slice(0, HISTORY_LIMIT) : [];
  return out;
}

type Listener = (p: Profile) => void;

export class ProfileStore {
  private saved: Profile;
  private listeners = new Set<Listener>();

  constructor(private storage: Storage | null = safeStorage()) {
    this.saved = this.load();
  }

  /** The committed profile. */
  get(): Readonly<Profile> {
    return this.saved;
  }

  /** True once the first-time flow has been completed. */
  isOnboarded(): boolean {
    return this.saved.onboarded && this.saved.username.length > 0;
  }

  /** A fresh editable copy (for SAVE / CANCEL editing). */
  draft(): Profile {
    return structuredClone(this.saved) as Profile;
  }

  /** Commits a draft. Returns the normalized, saved profile. */
  save(draft: Profile): Profile {
    // Stats/XP/history are owned by recordMatch – a draft can't rewrite them.
    const merged = normalize({ ...draft, xp: this.saved.xp, stats: this.saved.stats, history: this.saved.history, createdAt: this.saved.createdAt });
    this.saved = merged;
    this.persist();
    return merged;
  }

  /** Erases the profile (name, cosmetics, progress, statistics). */
  reset(): Profile {
    this.saved = defaultProfile();
    try {
      this.storage?.removeItem(KEY);
    } catch {
      /* ignore */
    }
    this.emit();
    return this.saved;
  }

  /** Records one completed match and awards XP. */
  recordMatch(m: Omit<MatchRecord, 'xp' | 'at'>): MatchSummary {
    const levelBefore = levelFromXp(this.saved.xp);
    const xp = matchXp(m.outcome, m.difficulty, m.reason === 'checkmate');
    const s = this.saved.stats;
    const stats: ProfileStats = {
      matches: s.matches + 1,
      victories: s.victories + (m.outcome === 'victory' ? 1 : 0),
      defeats: s.defeats + (m.outcome === 'defeat' ? 1 : 0),
      draws: s.draws + (m.outcome === 'draw' ? 1 : 0),
      checkmates: s.checkmates + (m.outcome === 'victory' && m.reason === 'checkmate' ? 1 : 0),
    };
    const record: MatchRecord = { ...m, xp, at: new Date().toISOString() };
    this.saved = { ...this.saved, xp: this.saved.xp + xp, stats, history: [record, ...this.saved.history].slice(0, HISTORY_LIMIT) };
    this.persist();
    return { xp, levelBefore, levelAfter: levelFromXp(this.saved.xp) };
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private load(): Profile {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return defaultProfile();
      const parsed = JSON.parse(raw) as Profile;
      if (!parsed || parsed.version !== 1) return defaultProfile();
      return normalize(parsed);
    } catch {
      return defaultProfile();
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      /* storage full / unavailable – keep in memory */
    }
    this.emit();
  }

  private emit(): void {
    this.listeners.forEach((l) => l(this.saved));
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Derived numbers for display. */
export function winRate(s: ProfileStats): number {
  return s.matches ? Math.round((s.victories / s.matches) * 1000) / 10 : 0;
}

export const profiles = new ProfileStore();
