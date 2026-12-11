import { describe, it, expect } from 'vitest';
import { ACHIEVEMENTS, FAMILY_ORDER, type Achievement } from '../../src/progress/achievements';
import { dailyPuzzle, dayNumber } from '../../src/progress/puzzles';
import {
  achievementState,
  applyResult,
  dailyStreak,
  emptyProgress,
  levelFromPoints,
  moveStats,
  nextUnlock,
  normalizeProgress,
  SUPPORTED_METRICS,
  SUPPORTED_SETS,
  syncRating,
  unlockedCategories,
  type MoveStats,
  type Progress,
  type ResultEvent,
} from '../../src/progress/progress';
import { COSMETIC_TIERS, GAME_POINTS, RATING, rate } from '../../src/core/balance';
import { LESSONS } from '../../src/progress/lessons';
import { rankedEvent } from '../../src/progress/matchEvents';
import { ChessEngine } from '../../src/core/ChessEngine';
import { validLook, lookCivs, CHOICES } from '../../src/profile/looks';

const NOW = '2026-12-06T00:00:00.000Z';
let seq = 0;
const id = () => `e${++seq}`;
const noLook = { board: null, hall: null, pieces: null };
const st = (o: Partial<MoveStats> = {}): MoveStats => ({ ...moveStats([], 'w', false), playerMoves: 30, ...o });
const single = (outcome: 'victory' | 'defeat' | 'draw', difficulty: 'easy' | 'normal' | 'hard' = 'normal', o: Partial<ResultEvent & { kind: 'single' }> = {}): ResultEvent =>
  ({ kind: 'single', id: id(), outcome, color: 'w', reason: outcome === 'victory' ? 'checkmate' : 'stalemate', difficulty, stats: st({ mated: outcome === 'victory' }), look: noLook, ...o }) as ResultEvent;
const apply = (p: Progress, ev: ResultEvent) => applyResult(p, ev, NOW);
const run = (p: Progress, evs: ResultEvent[]) => evs.reduce((acc, ev) => apply(acc, ev).progress, p);

describe('balance', () => {
  it('a new profile starts below the first cosmetic tier; tiers ascend board → hall → pieces', () => {
    expect(RATING.start).toBeLessThan(COSMETIC_TIERS[0].mmr);
    expect(COSMETIC_TIERS.map((t) => t.category)).toEqual(['board', 'hall', 'pieces']);
    for (let i = 1; i < COSMETIC_TIERS.length; i++) expect(COSMETIC_TIERS[i].mmr).toBeGreaterThan(COSMETIC_TIERS[i - 1].mmr);
  });
  it('Elo: equal ratings move ±K/2; provisional K is larger; the floor holds', () => {
    expect(rate(1000, 1000, 1, 0)).toBe(1020);
    expect(rate(1000, 1000, 0, 0)).toBe(980);
    expect(rate(1000, 1000, 1, RATING.provisionalGames)).toBe(1012);
    expect(rate(1000, 1000, 0.5, 3)).toBe(1000);
    expect(rate(RATING.floor, 3000, 0, 50)).toBe(RATING.floor);
  });
});

describe('achievement catalog', () => {
  it('has 54 unique permanent ids with the family split 14/8/8/12/8/4', () => {
    expect(ACHIEVEMENTS).toHaveLength(54);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(54);
    const by = (f: string) => ACHIEVEMENTS.filter((a) => a.family === f).length;
    expect(FAMILY_ORDER.map(by)).toEqual([14, 8, 8, 12, 8, 4]);
  });
  it('the first slice is 12 achievements split 3/2/2/2/2/1', () => {
    const slice = ACHIEVEMENTS.filter((a) => a.slice);
    expect(slice).toHaveLength(12);
    expect(FAMILY_ORDER.map((f) => slice.filter((a) => a.family === f).length)).toEqual([3, 2, 2, 2, 2, 1]);
  });
  it('every achievement has a Turkish name and description, modes, a supported condition and ascending tiers with points', () => {
    for (const a of ACHIEVEMENTS) {
      expect(a.name.tr.length, a.id).toBeGreaterThan(2);
      expect(a.desc.tr.length, a.id).toBeGreaterThan(5);
      expect(a.name.en.length, a.id).toBeGreaterThan(2);
      expect(a.modes.length, a.id).toBeGreaterThan(0);
      if ('metric' in a.condition) expect(SUPPORTED_METRICS.has(a.condition.metric), a.id).toBe(true);
      else expect(SUPPORTED_SETS.has(a.condition.set), a.id).toBe(true);
      expect(a.tiers.length, a.id).toBeGreaterThan(0);
      a.tiers.forEach((t, i) => {
        expect(t.points, a.id).toBeGreaterThan(0);
        expect(t.target, a.id).toBeGreaterThan(0);
        if (i) expect(t.target, a.id).toBeGreaterThan(a.tiers[i - 1].target);
      });
    }
  });
  it('a new target for an existing condition needs only a catalog entry', () => {
    const extra: Achievement = { id: 'test.ten-wins', family: 'single', modes: ['single'], condition: { metric: 'single.wins' }, tiers: [{ target: 2, points: 1 }], name: { tr: 'x', en: 'x' }, desc: { tr: 'xxxxxx', en: 'xxxxxx' } };
    ACHIEVEMENTS.push(extra);
    try {
      const p = run(emptyProgress(), [single('victory'), single('victory')]);
      expect(p.awards.some((w) => w.achievementId === 'test.ten-wins')).toBe(true);
    } finally {
      ACHIEVEMENTS.pop();
    }
  });
});

describe('game points and idempotency', () => {
  it('lessons: points once per lesson; replays count towards repetition but give no points', () => {
    let p = emptyProgress();
    const first = apply(p, { kind: 'lesson', id: 'l1', lessonId: 'castle', mistakes: 0 });
    expect(first.report.points).toEqual([{ mode: 'tutorial', amount: GAME_POINTS.tutorial.lessonFirst, source: 'lesson' }]);
    expect(first.report.awards.map((a) => a.achievement.id)).toEqual(expect.arrayContaining(['tut.first-lesson', 'tut.first-castle', 'tut.flawless']));
    p = first.progress;
    const replay = apply(p, { kind: 'lesson', id: 'l2', lessonId: 'castle', mistakes: 2 });
    expect(replay.report.points).toEqual([]);
    expect(replay.progress.points.tutorial).toBe(20);
    expect(replay.progress.lessons.castle).toBe(2);
  });
  it('the same result id (refresh, reconnect, double click) is applied once', () => {
    const ev = single('victory', 'hard');
    const a = apply(emptyProgress(), ev);
    const b = apply(a.progress, ev);
    expect(b.report.duplicate).toBe(true);
    expect(b.progress).toBe(a.progress);
    expect(a.progress.points.single).toBe(GAME_POINTS.single.win.hard + GAME_POINTS.single.checkmateBonus);
  });
  it('Single: points by result and difficulty; a very short game gives none', () => {
    const p = run(emptyProgress(), [single('draw', 'easy'), single('defeat', 'hard')]);
    expect(p.points.single).toBe(GAME_POINTS.single.draw.easy + GAME_POINTS.single.loss.hard);
    const short = apply(emptyProgress(), single('victory', 'easy', { stats: st({ playerMoves: 2, mated: true }) }));
    expect(short.progress.points.single).toBe(0);
    expect(short.report.points[0].source).toBe('short');
    expect(short.progress.counters['single.wins']).toBe(1); // the win still counts for achievements
  });
  it('VS same device: only the profile side is rewarded; no MMR', () => {
    const r = apply(emptyProgress(), { kind: 'vsLocal', id: 'v1', outcome: 'victory', color: 'b', reason: 'checkmate', stats: st({ mated: true }), look: noLook });
    expect(r.progress.points.vs).toBe(GAME_POINTS.vs.local.win);
    expect(r.progress.rating).toBeNull();
  });
  it('the three mode shares and the total are stored separately; achievement points come from awards', () => {
    let p = run(emptyProgress(), [{ kind: 'lesson', id: 'a', lessonId: 'castle', mistakes: 1 }, single('victory')]);
    p = apply(p, { kind: 'vsLocal', id: 'v', outcome: 'draw', color: 'w', reason: 'stalemate', stats: st(), look: noLook }).progress;
    expect(p.points).toEqual({ tutorial: 20, single: 25, vs: 4 });
    expect(p.achievementPoints).toBe(p.awards.reduce((s, a) => s + a.points, 0));
    expect(p.awards.some((a) => a.achievementId === 'points.three-modes')).toBe(true);
    expect(normalizeProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('skills are credited to the player who made the move', () => {
  it('counts only the given colour’s moves', () => {
    const e = new ChessEngine('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
    e.moveUci('e1g1');
    e.moveUci('e8c8');
    expect(moveStats(e.history(), 'w', false).castleKing).toBe(1);
    expect(moveStats(e.history(), 'w', false).castleQueen).toBe(0);
    expect(moveStats(e.history(), 'b', false).castleQueen).toBe(1);
    expect(moveStats(e.history(), 'b', false).castleKing).toBe(0);
  });
  it('en passant, promotion and under-promotion are recognised', () => {
    const e = new ChessEngine('4k3/1P6/8/3pP3/8/8/8/4K3 w - d6 0 1');
    e.moveUci('e5d6');
    e.moveUci('e8f7');
    e.moveUci('b7b8n');
    const s = moveStats(e.history(), 'w', false);
    expect([s.enPassant, s.captures, s.promotions, s.underPromotions]).toEqual([1, 1, 1, 1]);
  });
});

describe('MMR cosmetics', () => {
  it('opens categories at their thresholds by the peak; a later loss keeps them', () => {
    const [board, hall, pieces] = COSMETIC_TIERS.map((t) => t.mmr);
    expect(unlockedCategories(board - 1)).toEqual([]);
    expect(unlockedCategories(board)).toEqual(['board']);
    expect(unlockedCategories(hall)).toEqual(['board', 'hall']);
    expect(unlockedCategories(pieces)).toEqual(['board', 'hall', 'pieces']);
    let p = syncRating(emptyProgress(), { mmr: board - 1, peak: board - 1, games: 3 }, NOW).progress;
    expect(nextUnlock(p)).toEqual({ category: 'board', mmr: board });
    expect(validLook({ board: 'roman-silver' }, p).board).toBe('classic');
    const up = syncRating(p, { mmr: board, peak: board, games: 4 }, NOW);
    expect(up.unlocked).toEqual(['board']);
    p = up.progress;
    expect(validLook({ board: 'roman-silver' }, p).board).toBe('roman-silver');
    p = syncRating(p, { mmr: board - 40, peak: board, games: 5 }, NOW).progress;
    expect(p.rating).toEqual({ mmr: board - 40, peak: board, games: 5 });
    expect(validLook({ board: 'roman-silver' }, p).board).toBe('roman-silver');
    expect(validLook({ hall: 'colosseum' }, p).hall).toBe('classic');
  });
  it('each category has four civilizations, every one usable', () => {
    for (const cat of ['board', 'hall', 'pieces'] as const) {
      const civs = new Set(CHOICES[cat].filter((c) => !c.free).map((c) => c.civ));
      expect(civs).toEqual(new Set(['turkish', 'japanese', 'roman', 'egyptian']));
    }
    expect(lookCivs({ board: 'japanese-navy', hall: 'sakura-garden', pieces: 'japanese' })).toEqual({ board: 'japanese', hall: 'japanese', pieces: 'japanese' });
  });
});

describe('ranked results come only from the server record', () => {
  const view = (o: object = {}) => ({
    id: 'm1',
    status: 'finished',
    you: 'b' as const,
    rated: true,
    result: '0-1',
    reason: 'checkmate',
    startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'].map((uci) => ({ uci })),
    rating: { w: { before: 1000, after: 980 }, b: { before: 1000, after: 1020 } },
    myRating: { mmr: 1020, peak: 1020, games: 1 },
    ...o,
  });
  it('builds the event from the server view (result, moves, rating) with the match id', () => {
    const ev = rankedEvent(view(), noLook)!;
    expect(ev.id).toBe('ranked:m1');
    expect(ev.outcome).toBe('victory');
    expect(ev.stats.mated).toBe(true);
    expect(ev.stats.checks).toBe(1);
    const r = apply(emptyProgress(), ev);
    expect(r.progress.points.vs).toBe(GAME_POINTS.vs.ranked.win);
    expect(r.progress.rating).toEqual({ mmr: 1020, peak: 1020, games: 1 });
    expect(r.report.rating?.after.mmr).toBe(1020);
    expect(apply(r.progress, rankedEvent(view(), noLook)!).report.duplicate).toBe(true);
  });
  it('the shown MMR change is the match’s own, even when the new rating was synced first', () => {
    const synced = emptyProgress();
    synced.rating = { mmr: 1020, peak: 1020, games: 1 };
    const r = apply(synced, rankedEvent(view(), noLook)!);
    expect(r.report.rating?.before?.mmr).toBe(1000);
    expect(r.report.rating?.after.mmr).toBe(1020);
    expect(r.progress.rating).toEqual({ mmr: 1020, peak: 1020, games: 1 });
  });
  it('no rewards for unrated, unfinished or aborted matches', () => {
    expect(rankedEvent(view({ rated: false, rating: null }), noLook)).toBeNull();
    expect(rankedEvent(view({ status: 'active', result: null }), noLook)).toBeNull();
    expect(rankedEvent(view({ rating: { aborted: true } }), noLook)).toBeNull();
    expect(rankedEvent(view({ rating: null }), noLook)).toBeNull();
  });
});

describe('puzzles', () => {
  const puzzle = (puzzleId: string, extra: Partial<{ clean: boolean; daily: number; puzzleKind: string }> = {}) =>
    ({ kind: 'puzzle', id: id(), puzzleId, puzzleKind: 'mate1', clean: true, ...extra }) as const;
  it('give no game points but count distinct and clean solves', () => {
    let r = apply(emptyProgress(), puzzle('a'));
    expect(r.report.points).toEqual([]);
    expect(r.report.awards.map((a) => a.achievement.id)).toContain('puzzle.first');
    r = apply(r.progress, puzzle('a', { clean: false }));
    r = apply(r.progress, puzzle('b', { clean: false }));
    expect(r.progress.points.tutorial).toBe(0);
    expect(r.progress.counters['puzzles.solves']).toBe(3);
    expect(r.progress.sets.puzzles).toEqual(['a', 'b']);
    expect(r.progress.sets.puzzlesClean).toEqual(['a']);
  });
  it('the same solve id twice changes nothing', () => {
    const ev = puzzle('a', { daily: 100 });
    const one = apply(emptyProgress(), ev).progress;
    const two = apply(one, ev);
    expect(two.report.duplicate).toBe(true);
    expect(two.progress.counters['puzzles.dailyDays']).toBe(1);
  });
  it('the daily streak goes on from yesterday, counts a day once and starts again after a gap', () => {
    let p = emptyProgress();
    for (const day of [100, 101, 101, 102]) p = apply(p, puzzle(`d${day}`, { daily: day })).progress;
    expect(p.counters['puzzles.dailyStreak']).toBe(3);
    expect(p.counters['puzzles.dailyDays']).toBe(3);
    expect(dailyStreak(p, 102)).toBe(3);
    expect(dailyStreak(p, 103)).toBe(3); // today not solved yet: still alive
    expect(dailyStreak(p, 104)).toBe(0);
    p = apply(p, puzzle('d105', { daily: 105 })).progress;
    expect(p.counters['puzzles.dailyStreak']).toBe(1);
    expect(p.counters['puzzles.dailyBest']).toBe(3);
    p = apply(p, puzzle('old', { daily: 99 })).progress; // an older day never rewinds the streak
    expect(p.counters['puzzles.dailyLast']).toBe(105);
  });
  it('the puzzle of the day is stable for a day and changes over the days', () => {
    expect(dailyPuzzle(20000).id).toBe(dailyPuzzle(20000).id);
    expect(new Set(Array.from({ length: 14 }, (_, i) => dailyPuzzle(20000 + i).id)).size).toBeGreaterThan(10);
    expect(dayNumber(new Date(2026, 0, 2, 23, 59))).toBe(dayNumber(new Date(2026, 0, 2, 0, 1)));
    expect(dayNumber(new Date(2026, 0, 3)) - dayNumber(new Date(2026, 0, 2))).toBe(1);
  });
});

describe('every achievement is reachable', () => {
  it('a dedicated player completes all 54 (every tier) through the three modes and the puzzles', () => {
    let p = emptyProgress();
    // Puzzles: 25 different ones (15 clean, one mate in 3), the daily one on 10 days in a row
    for (let i = 0; i < 25; i++) p = apply(p, { kind: 'puzzle', id: id(), puzzleId: `p${i}`, puzzleKind: i === 3 ? 'mate3' : 'mate2', clean: i < 15, ...(i < 10 ? { daily: 20000 + i } : {}) }).progress;
    // Tutorial: every lesson flawless, then repeats
    for (const l of LESSONS) p = apply(p, { kind: 'lesson', id: id(), lessonId: l.id, mistakes: 0 }).progress;
    for (let i = 0; i < 10; i++) p = apply(p, { kind: 'lesson', id: id(), lessonId: 'castle', mistakes: 1 }).progress;
    // Single: wins at every level, as black, with skills, in civilization looks
    const full = { board: 'roman', hall: 'roman', pieces: 'roman' } as const;
    const skills = st({ castleKing: 1, castleQueen: 1, enPassant: 1, promotions: 2, underPromotions: 1, captures: 6, queenCaptures: 1, checks: 3, mated: true, playerMoves: 22 });
    for (let i = 0; i < 45; i++) {
      const difficulty = (['easy', 'normal', 'hard'] as const)[i % 3];
      p = apply(p, single('victory', difficulty, { color: i % 2 ? 'b' : 'w', stats: skills, look: full })).progress;
    }
    p = apply(p, single('draw', 'normal', { stats: st({ playerMoves: 61 }) })).progress;
    // the long road to 5000 game points: hard wins (40 each)
    for (let i = 0; i < 80; i++) p = apply(p, single('victory', 'hard')).progress;
    // VS: same device games and ranked wins with both colours, rating up to the last tier
    for (let i = 0; i < 10; i++) p = apply(p, { kind: 'vsLocal', id: id(), outcome: 'victory', color: 'w', reason: 'checkmate', stats: st({ mated: true }), look: noLook }).progress;
    for (let i = 0; i < 15; i++)
      p = apply(p, { kind: 'ranked', id: id(), outcome: 'victory', color: i % 2 ? 'b' : 'w', reason: 'resignation', stats: st(), look: noLook, rating: { mmr: 1000 + (i + 1) * 15, peak: 1000 + (i + 1) * 15, games: i + 1 } }).progress;
    const missing = ACHIEVEMENTS.filter((a) => !achievementState(p, a).complete).map((a) => `${a.id} ${achievementState(p, a).value}/${achievementState(p, a).target}`);
    expect(missing).toEqual([]);
    expect(p.awards).toHaveLength(ACHIEVEMENTS.reduce((n, a) => n + a.tiers.length, 0));
    expect(levelFromPoints(p.points.tutorial + p.points.single + p.points.vs)).toBeGreaterThanOrEqual(5);
  });
});
