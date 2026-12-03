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

/** Rank progress of one civilization: every civilization levels up on its own. */
export interface CivRank {
  xp: number;
  titleId: string;
  frameId: string;
}

export interface Profile {
  version: 1;
  username: string;
  civ: CivilizationId;
  avatarId: string | null;
  pieceSetId: string;
  boardId: string;
  backgroundId: string;
  /** Frame, title and XP of the active civilization (a view of `ranks[civ]`; XP is read-only). */
  frameId: string;
  titleId: string;
  xp: number;
  /** Per-civilization rank progress – the source of truth for XP. */
  ranks: Record<CivilizationId, CivRank>;
  /** Civilization the top-level frame/title belong to (detects a civilization switch). */
  rankCiv: CivilizationId;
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

const freshRank = (): CivRank => ({ xp: 0, titleId: TITLES[0].id, frameId: FRAMES[0].id });
function emptyRanks(): Record<CivilizationId, CivRank> {
  return { turkish: freshRank(), japanese: freshRank(), egyptian: freshRank(), roman: freshRank() };
}

/** Rank progress of a civilization (defaults to the profile's active one). */
export function civRank(p: Pick<Profile, 'ranks' | 'civ'>, civ: CivilizationId = p.civ): CivRank {
  return p.ranks?.[civ] ?? freshRank();
}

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
    ranks: emptyRanks(),
    rankCiv: 'turkish',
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
  // A removed or other civilization's board falls back to the civilization's own board.
  out.boardId = boardForCiv(out.civ, out.boardId).boardId;
  // A civilization's own hall is only available while playing that civilization.
  if (!findById(BACKGROUNDS, out.backgroundId)) out.backgroundId = BACKGROUNDS[0].id;
  else out.backgroundId = backgroundForCiv(out.civ, out.backgroundId).backgroundId;
  // Per-civilization ranks. Older saves had one XP pool: it goes to the civilization played then.
  const hadRanks = !!p.ranks && typeof p.ranks === 'object';
  const ranks = emptyRanks();
  for (const c of CIVS) {
    const r = (hadRanks ? (p.ranks as Partial<Record<CivilizationId, Partial<CivRank>>>)[c] : undefined) ?? {};
    ranks[c] = { xp: Math.max(0, Math.floor(Number(r.xp) || 0)), titleId: r.titleId ?? TITLES[0].id, frameId: r.frameId ?? FRAMES[0].id };
  }
  if (!hadRanks) {
    ranks[out.civ] = { xp: Math.max(0, Math.floor(Number(p.xp) || 0)), titleId: out.titleId, frameId: out.frameId };
    out.rankCiv = out.civ;
  }
  if (!CIVS.includes(out.rankCiv)) out.rankCiv = out.civ;
  if (out.rankCiv !== out.civ) {
    // civilization switched: keep the old one's choices, load the new one's
    ranks[out.rankCiv] = { ...ranks[out.rankCiv], titleId: out.titleId, frameId: out.frameId };
    out.titleId = ranks[out.civ].titleId;
    out.frameId = ranks[out.civ].frameId;
    out.rankCiv = out.civ;
  }
  for (const c of CIVS) {
    const r = ranks[c];
    const lvl = levelFromXp(r.xp);
    const choose = c === out.civ;
    let titleId = choose ? out.titleId : r.titleId;
    let frameId = choose ? out.frameId : r.frameId;
    if (titleId in LEGACY_TITLES) titleId = LEGACY_TITLES[titleId];
    const title = findById(TITLES, titleId);
    if (!title || title.unlockLevel > lvl) titleId = TITLES[0].id;
    const frame = findById(FRAMES, frameId);
    if (!frame || frame.unlockLevel > lvl) frameId = FRAMES[0].id;
    ranks[c] = { xp: r.xp, titleId, frameId };
  }
  out.ranks = ranks;
  out.xp = ranks[out.civ].xp;
  out.titleId = ranks[out.civ].titleId;
  out.frameId = ranks[out.civ].frameId;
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
    const ranks = structuredClone(draft.ranks ?? this.saved.ranks);
    for (const c of CIVS) if (ranks[c]) ranks[c].xp = this.saved.ranks[c].xp;
    const merged = normalize({ ...draft, ranks, stats: this.saved.stats, history: this.saved.history, createdAt: this.saved.createdAt });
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
    // XP goes to the civilization that was played; each civilization ranks up on its own
    const before = civRank(this.saved, m.civ).xp;
    const levelBefore = levelFromXp(before);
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
    const ranks = structuredClone(this.saved.ranks);
    ranks[m.civ] = { ...civRank(this.saved, m.civ), xp: before + xp };
    this.saved = normalize({ ...this.saved, ranks, stats, history: [record, ...this.saved.history].slice(0, HISTORY_LIMIT) });
    this.persist();
    return { xp, levelBefore, levelAfter: levelFromXp(before + xp) };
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
