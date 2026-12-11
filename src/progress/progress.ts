/**
 * Progress engine – game points per mode, achievement progress and awards, and the player's
 * rating as last confirmed by the server. Pure functions over a plain object (stored inside the
 * profile), so every rule is testable without a browser.
 *
 * Every finished lesson or match is one ResultEvent with a unique id. applyResult() records the id;
 * the same id a second time (refresh, reconnect, double click, a repeated server message) changes
 * nothing, so points and awards are written once.
 */
import type { Color, MoveResult } from '../core/ChessEngine';
import { COSMETIC_TIERS, GAME_POINTS, LEVEL_STEP, type CosmeticCategory } from '../core/balance';
import { ACHIEVEMENTS, type Achievement, type Condition, type MetricId, type SetId } from './achievements';

export type Mode = 'tutorial' | 'single' | 'vs';
export type Outcome = 'victory' | 'defeat' | 'draw';
export type Difficulty = 'easy' | 'normal' | 'hard';
type Civ = string;

export interface Award {
  achievementId: string;
  /** Tier index (0-based). */
  tier: number;
  points: number;
  at: string;
}

export interface RatingMirror {
  mmr: number;
  peak: number;
  games: number;
  /** The server's rated record (wins + losses + draws = games); absent until the server sent it. */
  record?: { wins: number; losses: number; draws: number };
}

/** The record part of a server rating message, when it carries one. */
export function recordOf(r: { wins?: unknown; losses?: unknown; draws?: unknown } | null | undefined): RatingMirror['record'] {
  if (!r || r.wins === undefined || r.losses === undefined || r.draws === undefined) return undefined;
  return { wins: nat(r.wins), losses: nat(r.losses), draws: nat(r.draws) };
}

export interface Progress {
  version: 1;
  /** Game points earned in each mode. */
  points: Record<Mode, number>;
  achievementPoints: number;
  awards: Award[];
  counters: Partial<Record<MetricId, number>>;
  sets: Partial<Record<SetId, string[]>>;
  /** Lesson id → times completed. */
  lessons: Record<string, number>;
  /** Ids of results already applied (newest last). */
  processed: string[];
  /** Ranked rating as last reported by the server (null until the first ranked contact). */
  rating: RatingMirror | null;
  /** Cosmetic categories whose unlock notice was shown. */
  unlocksSeen: CosmeticCategory[];
}

/** What a finished match did, counted for one player (the profile's side). */
export interface MoveStats {
  playerMoves: number;
  castleKing: number;
  castleQueen: number;
  enPassant: number;
  promotions: number;
  underPromotions: number;
  captures: number;
  queenCaptures: number;
  checks: number;
  /** The player delivered checkmate. */
  mated: boolean;
}

/** Civilizations of the cosmetics equipped during the match (null = classic or shared). */
export interface LookCivs {
  board: Civ | null;
  hall: Civ | null;
  pieces: Civ | null;
}

interface MatchBase {
  id: string;
  outcome: Outcome;
  color: Color;
  reason: string;
  stats: MoveStats;
  look: LookCivs;
}

export type ResultEvent =
  | { kind: 'lesson'; id: string; lessonId: string; mistakes: number }
  | {
      kind: 'puzzle';
      id: string;
      puzzleId: string;
      /** mate1 | mate2 | mate3 | material */
      puzzleKind: string;
      /** Solved without a wrong move. */
      clean: boolean;
      /** The local day number (see dayNumber) when this was that day's puzzle of the day. */
      daily?: number;
    }
  | (MatchBase & { kind: 'single'; difficulty: Difficulty })
  | (MatchBase & { kind: 'vsLocal' })
  | (MatchBase & {
      kind: 'ranked';
      /** The player's rating after the game, as the server reports it. */
      rating?: RatingMirror;
      /** The change the server wrote for this match (its own before/after, independent of local sync order). */
      change?: { before: number; after: number };
    });

export interface PointsLine {
  mode: Mode;
  amount: number;
  /** What earned it: 'lesson' | 'win' | 'draw' | 'loss' | 'checkmate' | 'repeat' | 'short'. */
  source: string;
}

export interface Report {
  duplicate: boolean;
  points: PointsLine[];
  awards: { achievement: Achievement; tier: number; points: number }[];
  /** Achievements that moved closer to their next tier (not yet reached). */
  advanced: { achievement: Achievement; value: number; target: number }[];
  levelBefore: number;
  levelAfter: number;
  unlocked: CosmeticCategory[];
  rating?: { before: RatingMirror | null; after: RatingMirror };
}

const PROCESSED_LIMIT = 1000;
const MODES: Mode[] = ['tutorial', 'single', 'vs'];

export function emptyProgress(): Progress {
  return { version: 1, points: { tutorial: 0, single: 0, vs: 0 }, achievementPoints: 0, awards: [], counters: {}, sets: {}, lessons: {}, processed: [], rating: null, unlocksSeen: [] };
}

const nat = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));

/** Brings a stored progress object back to a consistent shape (missing fields get defaults). */
export function normalizeProgress(raw: unknown): Progress {
  const p = emptyProgress();
  if (!raw || typeof raw !== 'object') return p;
  const r = raw as Partial<Progress>;
  for (const m of MODES) p.points[m] = nat(r.points?.[m]);
  p.awards = Array.isArray(r.awards) ? r.awards.filter((a) => a && typeof a.achievementId === 'string').map((a) => ({ achievementId: a.achievementId, tier: nat(a.tier), points: nat(a.points), at: String(a.at ?? '') })) : [];
  // the total is always the sum of the awards (one source of truth)
  p.achievementPoints = p.awards.reduce((s, a) => s + a.points, 0);
  for (const [k, v] of Object.entries(r.counters ?? {})) p.counters[k as MetricId] = nat(v);
  for (const [k, v] of Object.entries(r.sets ?? {})) if (Array.isArray(v)) p.sets[k as SetId] = [...new Set(v.map(String))];
  for (const [k, v] of Object.entries(r.lessons ?? {})) p.lessons[k] = nat(v);
  p.processed = Array.isArray(r.processed) ? r.processed.map(String).slice(-PROCESSED_LIMIT) : [];
  if (r.rating && typeof r.rating === 'object') {
    p.rating = { mmr: nat(r.rating.mmr), peak: Math.max(nat(r.rating.peak), nat(r.rating.mmr)), games: nat(r.rating.games) };
    const rec = recordOf(r.rating.record);
    if (rec) p.rating.record = rec;
  }
  p.unlocksSeen = Array.isArray(r.unlocksSeen) ? r.unlocksSeen.filter((c) => COSMETIC_TIERS.some((t) => t.category === c)) : [];
  return p;
}

/* ───────── levels ───────── */

export const totalPoints = (p: Pick<Progress, 'points'>) => p.points.tutorial + p.points.single + p.points.vs;

/** Game points needed to reach `level` (level 1 = 0). */
export function pointsForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return LEVEL_STEP * n * (n + 1);
}
export function levelFromPoints(points: number): number {
  let level = 1;
  while (pointsForLevel(level + 1) <= points) level++;
  return level;
}

/* ───────── cosmetics opened by the highest MMR reached ───────── */

export function unlockedCategories(peak: number | null | undefined): CosmeticCategory[] {
  return COSMETIC_TIERS.filter((t) => (peak ?? 0) >= t.mmr).map((t) => t.category);
}
export function isCategoryUnlocked(p: Pick<Progress, 'rating'>, c: CosmeticCategory): boolean {
  return unlockedCategories(p.rating?.peak).includes(c);
}
/** The next category to open and the MMR it needs (null when all are open). */
export function nextUnlock(p: Pick<Progress, 'rating'>): { category: CosmeticCategory; mmr: number } | null {
  return COSMETIC_TIERS.find((t) => (p.rating?.peak ?? 0) < t.mmr) ?? null;
}

/* ───────── measuring conditions ───────── */

const setOf = (p: Progress, s: SetId) => p.sets[s] ?? [];

const METRICS: Record<MetricId, (p: Progress) => number> = {
  'lessons.distinct': (p) => setOf(p, 'lessons').length,
  'lessons.flawless': (p) => setOf(p, 'lessonsFlawless').length,
  'lessons.completions': (p) => p.counters['lessons.completions'] ?? 0,
  'single.games': (p) => p.counters['single.games'] ?? 0,
  'single.wins': (p) => p.counters['single.wins'] ?? 0,
  'single.winsBlack': (p) => p.counters['single.winsBlack'] ?? 0,
  'single.mates': (p) => p.counters['single.mates'] ?? 0,
  'single.difficultiesWon': (p) => setOf(p, 'single.difficultiesWon').length,
  'vsLocal.games': (p) => p.counters['vsLocal.games'] ?? 0,
  'vsLocal.wins': (p) => p.counters['vsLocal.wins'] ?? 0,
  'ranked.games': (p) => p.counters['ranked.games'] ?? 0,
  'ranked.wins': (p) => p.counters['ranked.wins'] ?? 0,
  'ranked.draws': (p) => p.counters['ranked.draws'] ?? 0,
  'ranked.colorsWon': (p) => setOf(p, 'ranked.colorsWon').length,
  'rating.peak': (p) => p.rating?.peak ?? 0,
  'skill.castleKing': (p) => p.counters['skill.castleKing'] ?? 0,
  'skill.castleQueen': (p) => p.counters['skill.castleQueen'] ?? 0,
  'skill.enPassant': (p) => p.counters['skill.enPassant'] ?? 0,
  'skill.promotions': (p) => p.counters['skill.promotions'] ?? 0,
  'skill.underPromotions': (p) => p.counters['skill.underPromotions'] ?? 0,
  'skill.mates': (p) => p.counters['skill.mates'] ?? 0,
  'skill.captures': (p) => p.counters['skill.captures'] ?? 0,
  'skill.queenCaptures': (p) => p.counters['skill.queenCaptures'] ?? 0,
  'skill.checks': (p) => p.counters['skill.checks'] ?? 0,
  'skill.maxPromotionsInMatch': (p) => p.counters['skill.maxPromotionsInMatch'] ?? 0,
  'skill.quickMates': (p) => p.counters['skill.quickMates'] ?? 0,
  'skill.longGames': (p) => p.counters['skill.longGames'] ?? 0,
  'points.total': (p) => totalPoints(p),
  'points.tutorial': (p) => p.points.tutorial,
  'points.single': (p) => p.points.single,
  'points.vs': (p) => p.points.vs,
  'points.modes': (p) => MODES.filter((m) => p.points[m] > 0).length,
  achievementPoints: (p) => p.achievementPoints,
  level: (p) => levelFromPoints(totalPoints(p)),
  'look.civBoardMatches': (p) => p.counters['look.civBoardMatches'] ?? 0,
  'look.civHallMatches': (p) => p.counters['look.civHallMatches'] ?? 0,
  'look.civPiecesMatches': (p) => p.counters['look.civPiecesMatches'] ?? 0,
  'look.fullSetMatches': (p) => p.counters['look.fullSetMatches'] ?? 0,
  'puzzles.distinct': (p) => setOf(p, 'puzzles').length,
  'puzzles.clean': (p) => setOf(p, 'puzzlesClean').length,
  'puzzles.solves': (p) => p.counters['puzzles.solves'] ?? 0,
  'puzzles.dailyDays': (p) => p.counters['puzzles.dailyDays'] ?? 0,
  'puzzles.dailyBest': (p) => p.counters['puzzles.dailyBest'] ?? 0,
  'puzzles.dailyStreak': (p) => p.counters['puzzles.dailyStreak'] ?? 0,
  'puzzles.dailyLast': (p) => p.counters['puzzles.dailyLast'] ?? 0,
};

export const SUPPORTED_METRICS = new Set(Object.keys(METRICS) as MetricId[]);
export const SUPPORTED_SETS = new Set<SetId>(['lessons', 'lessonsFlawless', 'single.difficultiesWon', 'ranked.colorsWon', 'puzzles', 'puzzlesClean', 'puzzleKinds']);

export function conditionValue(p: Progress, c: Condition): number {
  return 'metric' in c ? METRICS[c.metric](p) : setOf(p, c.set).includes(c.includes) ? 1 : 0;
}

/** Current value, the next tier's target (or the last one when complete) and how many tiers are done. */
export function achievementState(p: Progress, a: Achievement): { value: number; target: number; tiersDone: number; complete: boolean; nextPoints: number } {
  const value = conditionValue(p, a.condition);
  const tiersDone = p.awards.filter((w) => w.achievementId === a.id).length;
  const next = a.tiers[tiersDone];
  return { value, target: (next ?? a.tiers[a.tiers.length - 1]).target, tiersDone, complete: !next, nextPoints: next?.points ?? 0 };
}

/* ───────── what a match did ───────── */

/** Counts the moves of `color` in a finished game. `mated` = that side delivered checkmate. */
export function moveStats(history: readonly MoveResult[], color: Color, mated: boolean): MoveStats {
  const s: MoveStats = { playerMoves: 0, castleKing: 0, castleQueen: 0, enPassant: 0, promotions: 0, underPromotions: 0, captures: 0, queenCaptures: 0, checks: 0, mated };
  for (const m of history) {
    if (m.color !== color) continue;
    s.playerMoves++;
    if (m.rookMove) m.to[0] === 'g' ? s.castleKing++ : s.castleQueen++;
    if (m.captured) {
      s.captures++;
      if (m.captured === 'q') s.queenCaptures++;
      if (m.capturedSquare && m.capturedSquare !== m.to) s.enPassant++;
    }
    if (m.promotion) {
      s.promotions++;
      if (m.promotion !== 'q') s.underPromotions++;
    }
    if (m.isCheck) s.checks++;
  }
  return s;
}

/* ───────── applying results ───────── */

const inc = (p: Progress, k: MetricId, by = 1) => (p.counters[k] = (p.counters[k] ?? 0) + by);
const addTo = (p: Progress, s: SetId, v: string) => {
  const cur = p.sets[s] ?? [];
  if (!cur.includes(v)) p.sets[s] = [...cur, v];
};

function countSkills(p: Progress, s: MoveStats, outcome: Outcome): void {
  inc(p, 'skill.castleKing', s.castleKing);
  inc(p, 'skill.castleQueen', s.castleQueen);
  inc(p, 'skill.enPassant', s.enPassant);
  inc(p, 'skill.promotions', s.promotions);
  inc(p, 'skill.underPromotions', s.underPromotions);
  inc(p, 'skill.captures', s.captures);
  inc(p, 'skill.queenCaptures', s.queenCaptures);
  inc(p, 'skill.checks', s.checks);
  p.counters['skill.maxPromotionsInMatch'] = Math.max(p.counters['skill.maxPromotionsInMatch'] ?? 0, s.promotions);
  if (s.mated && outcome === 'victory') {
    inc(p, 'skill.mates');
    if (s.playerMoves <= 25) inc(p, 'skill.quickMates');
  }
  if (s.playerMoves >= 60) inc(p, 'skill.longGames');
}

function countLook(p: Progress, look: LookCivs): void {
  if (look.board) inc(p, 'look.civBoardMatches');
  if (look.hall) inc(p, 'look.civHallMatches');
  if (look.pieces) inc(p, 'look.civPiecesMatches');
  if (look.board && look.board === look.hall && look.hall === look.pieces) inc(p, 'look.fullSetMatches');
}

function earn(p: Progress, lines: PointsLine[], mode: Mode, amount: number, source: string): void {
  if (amount <= 0) return;
  p.points[mode] += amount;
  lines.push({ mode, amount, source });
}

/** The puzzle of the day solved on `day`: once per day; the streak goes on from yesterday, else starts again. */
function applyDaily(p: Progress, day: number): void {
  const last = p.counters['puzzles.dailyLast'] ?? 0;
  if (day <= last) return;
  const streak = last === day - 1 ? (p.counters['puzzles.dailyStreak'] ?? 0) + 1 : 1;
  p.counters['puzzles.dailyLast'] = day;
  p.counters['puzzles.dailyStreak'] = streak;
  p.counters['puzzles.dailyBest'] = Math.max(p.counters['puzzles.dailyBest'] ?? 0, streak);
  inc(p, 'puzzles.dailyDays');
}

/** The days in a row the puzzle of the day was solved, as of `today` (0 once a day was missed). */
export function dailyStreak(p: Progress, today: number): number {
  const last = p.counters['puzzles.dailyLast'] ?? 0;
  return last === today || last === today - 1 ? (p.counters['puzzles.dailyStreak'] ?? 0) : 0;
}

/** Awards every tier whose target is reached (repeats until stable: awards can reach new targets). */
function settleAwards(p: Progress, now: string): Report['awards'] {
  const out: Report['awards'] = [];
  for (let guard = 0; guard < 10; guard++) {
    let changed = false;
    for (const a of ACHIEVEMENTS) {
      const st = achievementState(p, a);
      if (st.complete || st.value < a.tiers[st.tiersDone].target) continue;
      const tier = a.tiers[st.tiersDone];
      p.awards.push({ achievementId: a.id, tier: st.tiersDone, points: tier.points, at: now });
      p.achievementPoints += tier.points;
      out.push({ achievement: a, tier: st.tiersDone, points: tier.points });
      changed = true;
    }
    if (!changed) break;
  }
  return out;
}

function applyRatingTo(p: Progress, r: RatingMirror): void {
  const peak = Math.max(r.peak, r.mmr, p.rating?.peak ?? 0);
  const record = r.record ?? p.rating?.record;
  p.rating = { mmr: r.mmr, peak, games: Math.max(r.games, p.rating?.games ?? 0) };
  if (record) p.rating.record = { ...record };
}

/**
 * Applies one finished lesson or match. Returns the new progress and what it earned.
 * A result id seen before returns the progress unchanged with `duplicate: true`.
 */
export function applyResult(prev: Progress, ev: ResultEvent, now = new Date().toISOString()): { progress: Progress; report: Report } {
  const levelBefore = levelFromPoints(totalPoints(prev));
  const base: Report = { duplicate: false, points: [], awards: [], advanced: [], levelBefore, levelAfter: levelBefore, unlocked: [] };
  if (prev.processed.includes(ev.id)) return { progress: prev, report: { ...base, duplicate: true } };
  const p = structuredClone(prev) as Progress;
  p.processed = [...p.processed, ev.id].slice(-PROCESSED_LIMIT);
  const before = new Map(ACHIEVEMENTS.map((a) => [a.id, conditionValue(p, a.condition)]));
  const unlockedBefore = unlockedCategories(p.rating?.peak);
  const lines: PointsLine[] = [];
  const G = GAME_POINTS;

  if (ev.kind === 'puzzle') {
    // no game points: puzzles are practice; achievements and the daily streak only
    inc(p, 'puzzles.solves');
    addTo(p, 'puzzles', ev.puzzleId);
    if (ev.clean) addTo(p, 'puzzlesClean', ev.puzzleId);
    addTo(p, 'puzzleKinds', ev.puzzleKind);
    if (ev.daily !== undefined) applyDaily(p, ev.daily);
  } else if (ev.kind === 'lesson') {
    const first = !(p.lessons[ev.lessonId] > 0);
    p.lessons[ev.lessonId] = (p.lessons[ev.lessonId] ?? 0) + 1;
    inc(p, 'lessons.completions');
    addTo(p, 'lessons', ev.lessonId);
    if (ev.mistakes === 0) addTo(p, 'lessonsFlawless', ev.lessonId);
    if (first) earn(p, lines, 'tutorial', G.tutorial.lessonFirst, 'lesson');
  } else {
    const won = ev.outcome === 'victory';
    if (ev.kind === 'single') {
      inc(p, 'single.games');
      if (won) {
        inc(p, 'single.wins');
        addTo(p, 'single.difficultiesWon', ev.difficulty);
        if (ev.color === 'b') inc(p, 'single.winsBlack');
        if (ev.reason === 'checkmate') inc(p, 'single.mates');
      }
      if (ev.stats.playerMoves >= G.single.minPlayerMoves) {
        const table = won ? G.single.win : ev.outcome === 'draw' ? G.single.draw : G.single.loss;
        earn(p, lines, 'single', table[ev.difficulty], won ? 'win' : ev.outcome === 'draw' ? 'draw' : 'loss');
        if (won && ev.reason === 'checkmate') earn(p, lines, 'single', G.single.checkmateBonus, 'checkmate');
      } else lines.push({ mode: 'single', amount: 0, source: 'short' });
    } else if (ev.kind === 'vsLocal') {
      inc(p, 'vsLocal.games');
      if (won) inc(p, 'vsLocal.wins');
      const L = G.vs.local;
      if (ev.stats.playerMoves >= L.minPlayerMoves) earn(p, lines, 'vs', won ? L.win : ev.outcome === 'draw' ? L.draw : L.loss, won ? 'win' : ev.outcome === 'draw' ? 'draw' : 'loss');
      else lines.push({ mode: 'vs', amount: 0, source: 'short' });
    } else {
      inc(p, 'ranked.games');
      if (won) {
        inc(p, 'ranked.wins');
        addTo(p, 'ranked.colorsWon', ev.color);
      }
      if (ev.outcome === 'draw') inc(p, 'ranked.draws');
      const R = G.vs.ranked;
      earn(p, lines, 'vs', won ? R.win : ev.outcome === 'draw' ? R.draw : R.loss, won ? 'win' : ev.outcome === 'draw' ? 'draw' : 'loss');
      if (ev.rating) {
        // the match's own before/after from the server; the local mirror may already hold the new rating
        const before = ev.change ? { ...ev.rating, mmr: ev.change.before } : p.rating ? { ...p.rating } : null;
        base.rating = { before, after: ev.change ? { ...ev.rating, mmr: ev.change.after } : ev.rating };
        applyRatingTo(p, ev.rating);
      }
    }
    countSkills(p, ev.stats, ev.outcome);
    countLook(p, ev.look);
  }

  const awards = settleAwards(p, now);
  const advanced: Report['advanced'] = [];
  for (const a of ACHIEVEMENTS) {
    const st = achievementState(p, a);
    if (st.complete || awards.some((w) => w.achievement.id === a.id)) continue;
    if (st.value > (before.get(a.id) ?? 0)) advanced.push({ achievement: a, value: st.value, target: st.target });
  }
  const unlocked = unlockedCategories(p.rating?.peak).filter((c) => !unlockedBefore.includes(c));
  return { progress: p, report: { ...base, points: lines, awards, advanced, levelAfter: levelFromPoints(totalPoints(p)), unlocked } };
}

/** The server's latest rating for this player (e.g. on connect). Opens categories and MMR achievements. */
export function syncRating(prev: Progress, r: RatingMirror, now = new Date().toISOString()): { progress: Progress; unlocked: CosmeticCategory[]; awards: Report['awards'] } {
  const p = structuredClone(prev) as Progress;
  const unlockedBefore = unlockedCategories(p.rating?.peak);
  applyRatingTo(p, r);
  const awards = settleAwards(p, now);
  return { progress: p, unlocked: unlockedCategories(p.rating?.peak).filter((c) => !unlockedBefore.includes(c)), awards };
}
