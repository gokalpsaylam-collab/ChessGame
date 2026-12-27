/**
 * Profile Store – the player's persistent identity, cosmetics, progress and statistics.
 *
 * Saved in localStorage (versioned, validated on load). Editing happens on a
 * draft: SAVE commits it, CANCEL discards it, RESET wipes the profile.
 * Game points, achievements and the rating mirror (`progress`) change only through
 * applyResult / syncRating, which are idempotent per result id.
 */
import { nameProblem } from '../moderation/nameFilter';
import type { CivilizationId } from '../civ/CivilizationManager';
import type { Color, GameOverReason } from '../core/ChessEngine';
import type { Difficulty } from '../ai/AIController';
import { AVATARS, BOARDS, FRAMES, PIECE_SETS, TITLES, findById, pieceSetsFor, tierOf } from './catalog';
import { RANK_TIERS, tierOpen, topTier } from '../core/balance';
import { levelFromXp, titleFor, type Outcome } from './progression';
import { applyResult, emptyProgress, normalizeProgress, syncRating, totalPoints, type Mode, type Progress, type RatingMirror, type Report, type ResultEvent } from '../progress/progress';
import type { CosmeticCategory } from '../core/balance';
import { CLASSIC_LOOK, validLook, type Look } from './looks';
import { DEFAULT_THEME, effectiveThemeId } from './menuThemes';

export interface MatchRecord {
  /** ISO timestamp of completion. */
  at: string;
  /** Single (vs computer) or VS (same device / ranked online). */
  mode: 'single' | 'vsLocal' | 'ranked';
  civ: CivilizationId;
  opponentCiv: CivilizationId;
  /** Computer level (Single only). */
  difficulty?: Difficulty;
  color: Color;
  outcome: Outcome;
  reason: GameOverReason | string;
  moves: number;
  /** Game points this match earned. */
  points: number;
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
  /** The player picked a rank below the highest open one; otherwise the rank rises with the level. */
  chosen?: true;
}

export interface Profile {
  version: 1;
  username: string;
  civ: CivilizationId;
  avatarId: string | null;
  pieceSetId: string;
  boardId: string;
  /** Main-menu theme (see menuThemes.ts); always one the player has opened. */
  menuThemeId: string;
  /** Frame and title of the active civilization (a view of `ranks[civ]`). */
  frameId: string;
  titleId: string;
  /** Total game points (read-only mirror of `progress`; the level comes from it). */
  xp: number;
  /** Board, hall and piece set used in matches (independent of the civilization). */
  look: Look;
  /** Game points per mode, achievements and the ranked rating mirror. */
  progress: Progress;
  /** Per-civilization title and frame choice (`xp` mirrors the shared game points). */
  ranks: Record<CivilizationId, CivRank>;
  /** Civilization the top-level frame/title belong to (detects a civilization switch). */
  rankCiv: CivilizationId;
  stats: ProfileStats;
  history: MatchRecord[];
  createdAt: string;
  onboarded: boolean;
  /** Taken from a cloud save on a device that does not know the account's rating yet. */
  ratingPending?: true;
}

/** A draft whose active civilization shows this rank: below the highest open one it stays when the level rises. */
export function withTitle(p: Profile, titleId: string): Profile {
  const { chosen: _, ...rank } = civRank(p);
  const chosen = titleId !== titleFor(levelFromXp(p.xp), p.progress.rating?.peak ?? 0).id;
  return { ...p, titleId, ranks: { ...p.ranks, [p.civ]: { ...rank, titleId, ...(chosen ? { chosen: true as const } : {}) } } };
}

export type MatchSummary = Report;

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
    menuThemeId: DEFAULT_THEME,
    frameId: FRAMES[0].id,
    titleId: TITLES[0].id,
    xp: 0,
    look: { ...CLASSIC_LOOK },
    progress: emptyProgress(),
    ranks: emptyRanks(),
    rankCiv: 'turkish',
    stats: { matches: 0, victories: 0, defeats: 0, draws: 0, checkmates: 0 },
    history: [],
    createdAt: new Date().toISOString(),
    onboarded: false,
  };
}

/** What is wrong with a username (the i18n key of the message), or null: length first, then the language filter. */
export function usernameError(name: string): 'profile.usernameError' | 'profile.nameOffensive' | 'profile.nameReserved' | null {
  const n = cleanUsername(name);
  if (n.length < 2) return 'profile.usernameError';
  const p = nameProblem(n);
  return p === 'offensive' ? 'profile.nameOffensive' : p === 'reserved' ? 'profile.nameReserved' : null;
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
  // Progress. Saves from before game points carried XP per civilization: it becomes Single game points
  // at half its value, which keeps every level exactly (levels cost half as many points as they cost XP).
  const legacyXp = !p.progress ? Object.values((p.ranks ?? {}) as Record<string, Partial<CivRank>>).reduce((s, r) => s + Math.max(0, Math.floor(Number(r?.xp) || 0)), 0) || Math.max(0, Math.floor(Number(p.xp) || 0)) : 0;
  out.progress = normalizeProgress(p.progress);
  if (legacyXp) {
    out.progress.points.single = Math.floor(legacyXp / 2);
    out.progress.processed = ['legacy-xp'];
  }
  // Looks: anything unknown, not (yet) open, or belonging to another civilization falls back to
  // classic (pieces: Ivory & Ebony). Old saves start classic.
  out.look = validLook(p.look, out.progress, out.civ);
  // Menu theme: the saved one (an older save's menu background moves to the same scene's new theme);
  // a theme that no longer exists or whose condition is not met falls back to the first starter theme.
  const legacy = p as Profile & { backgroundId?: string };
  out.menuThemeId = effectiveThemeId(legacy.menuThemeId ?? legacy.backgroundId, out.progress);
  delete (out as { backgroundId?: string }).backgroundId;
  const points = totalPoints(out.progress);
  // Per-civilization title/frame choices.
  const hadRanks = !!p.ranks && typeof p.ranks === 'object';
  const ranks = emptyRanks();
  for (const c of CIVS) {
    const r = (hadRanks ? (p.ranks as Partial<Record<CivilizationId, Partial<CivRank>>>)[c] : undefined) ?? {};
    ranks[c] = { xp: points, titleId: r.titleId ?? TITLES[0].id, frameId: r.frameId ?? FRAMES[0].id, ...(r.chosen ? { chosen: true as const } : {}) };
  }
  if (!hadRanks) {
    ranks[out.civ] = { xp: points, titleId: out.titleId, frameId: out.frameId };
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
  // steps asking for MMR are judged once the rating is known: a save opened on a new device comes before it
  const peak = out.progress.rating?.peak ?? 0;
  if (out.progress.rating) delete out.ratingPending;
  const held = (tier: number) => !!out.ratingPending && RANK_TIERS[tier]?.mmr !== undefined;
  for (const c of CIVS) {
    const r = ranks[c];
    const lvl = levelFromXp(r.xp);
    const choose = c === out.civ;
    let titleId = choose ? out.titleId : r.titleId;
    let frameId = choose ? out.frameId : r.frameId;
    const title = tierOf(TITLES, titleId);
    // the rank rises with the level and the rating; only a lower open one the player picked themselves stays
    const top = topTier(lvl, peak);
    const chosen = !!r.chosen && title >= 0 && (held(title) || (title < top && tierOpen(title, lvl, peak)));
    if (!chosen && !held(title)) titleId = TITLES[top].id;
    const frame = tierOf(FRAMES, frameId);
    if (!held(frame) && !tierOpen(frame, lvl, peak)) frameId = FRAMES[0].id;
    ranks[c] = { xp: r.xp, titleId, frameId, ...(chosen ? { chosen: true as const } : {}) };
  }
  out.ranks = ranks;
  out.xp = ranks[out.civ].xp;
  out.titleId = ranks[out.civ].titleId;
  out.frameId = ranks[out.civ].frameId;
  out.history = Array.isArray(out.history)
    ? out.history.slice(0, HISTORY_LIMIT).map((h) => {
        const old = h as MatchRecord & { xp?: number };
        return { ...old, mode: old.mode ?? 'single', points: Math.max(0, Math.floor(Number(old.points ?? 0) || 0)) };
      })
    : [];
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
    // Stats, progress and history are owned by the store – a draft can't rewrite them.
    // The civilization is chosen once, with the profile: later drafts keep it.
    const civ = this.isOnboarded() ? this.saved.civ : draft.civ;
    const merged = normalize({ ...draft, civ, progress: this.saved.progress, stats: this.saved.stats, history: this.saved.history, createdAt: this.saved.createdAt });
    this.saved = merged;
    this.persist();
    return merged;
  }

  /** Puts another whole profile in place (the account's progress was loaded, or the guest's came back). */
  replace(p: Profile): Profile {
    this.saved = normalize(structuredClone(p) as Profile);
    this.persist();
    return this.saved;
  }

  /** Erases the profile (name, cosmetics, progress, statistics); an account's reset keeps its civilization. */
  reset(keep?: { civ: CivilizationId; username: string }): Profile {
    this.saved = keep ? normalize({ ...defaultProfile(), ...keep }) : defaultProfile();
    try {
      this.storage?.removeItem(KEY);
    } catch {
      /* ignore */
    }
    this.emit();
    return this.saved;
  }

  /**
   * Applies one finished lesson or match to the progress (game points, achievements, rating mirror).
   * The same result id twice changes nothing (report.duplicate). A match record goes into the
   * statistics and history once, together with its result.
   */
  applyResult(ev: ResultEvent, record?: Omit<MatchRecord, 'at' | 'points'>): Report {
    const { progress, report } = applyResult(this.saved.progress, ev);
    if (report.duplicate) return report;
    let { stats, history } = this.saved;
    if (record) {
      const s = stats;
      stats = {
        matches: s.matches + 1,
        victories: s.victories + (record.outcome === 'victory' ? 1 : 0),
        defeats: s.defeats + (record.outcome === 'defeat' ? 1 : 0),
        draws: s.draws + (record.outcome === 'draw' ? 1 : 0),
        checkmates: s.checkmates + (record.outcome === 'victory' && record.reason === 'checkmate' ? 1 : 0),
      };
      const points = report.points.reduce((sum, l) => sum + l.amount, 0);
      history = [{ ...record, points, at: new Date().toISOString() }, ...history].slice(0, HISTORY_LIMIT);
    }
    this.saved = normalize({ ...this.saved, progress, stats, history });
    this.persist();
    return report;
  }

  /** The server's rating for this player (connect / after a ranked game). */
  syncRating(r: RatingMirror): { unlocked: CosmeticCategory[]; awards: Report['awards'] } {
    const cur = this.saved.progress.rating;
    if (cur && cur.mmr === r.mmr && cur.peak >= r.peak && cur.games === r.games) return { unlocked: [], awards: [] };
    const res = syncRating(this.saved.progress, r);
    this.saved = normalize({ ...this.saved, progress: res.progress });
    this.persist();
    return { unlocked: res.unlocked, awards: res.awards };
  }

  /** Remembers that the unlock notice of these categories was shown. */
  markUnlocksSeen(cats: CosmeticCategory[]): void {
    const seen = new Set([...this.saved.progress.unlocksSeen, ...cats]);
    this.saved = normalize({ ...this.saved, progress: { ...this.saved.progress, unlocksSeen: [...seen] } });
    this.persist();
  }

  /** Game points of one mode. */
  modePoints(mode: Mode): number {
    return this.saved.progress.points[mode];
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
  return winRatio(s.victories, s.matches);
}

/** The game's win-rate rule: wins over ALL games played (draws count as games), one decimal. */
export function winRatio(victories: number, matches: number): number {
  return matches ? Math.round((victories / matches) * 1000) / 10 : 0;
}

/** What the ranked menu shows: the server's rating and rated record (or, from an older server, the local counters). */
export interface RankedSummary {
  rating: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}

export function rankedSummary(p: Progress): RankedSummary | null {
  const r = p.rating;
  if (!r) return null;
  const c = p.counters;
  const rec = r.record ?? (() => {
    const wins = c['ranked.wins'] ?? 0;
    const draws = c['ranked.draws'] ?? 0;
    return { wins, draws, losses: Math.max(0, r.games - wins - draws) };
  })();
  const games = Math.max(r.games, rec.wins + rec.losses + rec.draws);
  return { rating: r.mmr, games, wins: rec.wins, losses: rec.losses, draws: rec.draws, winRate: winRatio(rec.wins, games) };
}

export const profiles = new ProfileStore();
