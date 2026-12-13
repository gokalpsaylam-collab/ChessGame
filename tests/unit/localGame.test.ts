/**
 * Local games: the computer's eight levels and their tiers, its reply delay (2 s, shorter when its
 * clock runs low), the clock against the computer, and an unfinished game saved and resumed.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GameManager } from '../../src/game/GameManager';
import { AI_LEVELS, AI_REPLY_MS, LOW_CLOCK_REPLY_MS, TIER_LEVEL, tierOf, type AIController } from '../../src/ai/AIController';
import { KALE_LEVELS } from '../../src/ai/kale';
import { parseSavedGame } from '../../src/game/savedGame';

beforeAll(() => {
  // the clock ticks with window.setInterval
  (globalThis as { window?: unknown }).window ??= globalThis;
});
afterEach(() => vi.useRealTimers());

function manualAi() {
  const pending: { fen: string; delay: number; resolve: (v: { uci: string; scoreCp: number | null } | null) => void }[] = [];
  const levels: number[] = [];
  const ai = {
    init: async () => true,
    newGame: async (l: number) => void levels.push(l),
    cancel: () => undefined,
    isUsingFallback: () => false,
    getMove: (fen: string, _legal: string[], delay: number) => new Promise((resolve) => pending.push({ fen, delay, resolve })),
    hint: async () => null,
  } as unknown as AIController;
  return { ai, pending, levels };
}
const cfg = { playerCiv: 'turkish', aiCiv: 'roman', playerColor: 'w', difficulty: 'normal' } as const;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('computer levels', () => {
  it('eight levels, each in one tier; picking a tier gives the strength it had before levels', () => {
    expect(AI_LEVELS.map(tierOf)).toEqual(['easy', 'easy', 'normal', 'normal', 'normal', 'hard', 'hard', 'hard']);
    expect(TIER_LEVEL).toEqual({ easy: 2, normal: 5, hard: 8 });
    expect(KALE_LEVELS[8]).toMatchObject({ noise: 0 });
    expect(KALE_LEVELS[1].noise).toBeGreaterThan(0);
    // strength never drops as the level rises: deeper, longer, less noise
    const depths = AI_LEVELS.map((l) => KALE_LEVELS[l].depth), times = AI_LEVELS.map((l) => KALE_LEVELS[l].timeMs), noise = AI_LEVELS.map((l) => KALE_LEVELS[l].noise);
    expect([...depths].sort((a, b) => a - b)).toEqual(depths);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect([...noise].sort((a, b) => b - a)).toEqual(noise);
    // the slowest search still answers inside the two-second "thinking" pause
    expect(Math.max(...times)).toBeLessThan(AI_REPLY_MS);
  });

  it('the engine is set to the chosen level (or the tier\'s own level)', async () => {
    const { ai, levels } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, level: 3 });
    await gm.start({ ...cfg, difficulty: 'hard' });
    expect(levels).toEqual([3, 8]);
  });
});

describe('the computer takes its time', () => {
  it('asks for a reply no sooner than 2 s', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start(cfg);
    gm.playerMove('e2', 'e4');
    expect(AI_REPLY_MS).toBe(2000);
    expect(pending[0].delay).toBe(2000);
  });

  it('answers quickly when its own clock runs low', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, clock: { minutes: 5, increment: 0 } }, { moves: ['e2e4', 'e7e5'], clocks: { w: 200_000, b: 25_000 } });
    gm.playerMove('g1', 'f3');
    expect(pending.at(-1)!.delay).toBe(LOW_CLOCK_REPLY_MS);
    gm.abandon();
  });
});

describe('the clock against the computer', () => {
  it('runs for both sides: the computer\'s reply charges its clock and adds the increment', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, clock: { minutes: 5, increment: 2 } });
    gm.playerMove('e2', 'e4');
    expect(gm.runningClock()).toBe('b');
    vi.advanceTimersByTime(3000);
    pending[0].resolve({ uci: 'e7e5', scoreCp: 0 });
    await tick();
    expect(gm.runningClock()).toBe('w');
    expect(gm.clockMs('b')).toBe(300_000 - 3000 + 2000);
    gm.abandon();
  });

  it('a flag fall against the computer ends the game', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const { ai } = manualAi();
    const gm = new GameManager(ai);
    const over: string[] = [];
    gm.on((e) => e.type === 'over' && over.push(`${e.result.reason}:${e.result.outcome}`));
    await gm.start({ ...cfg, clock: { minutes: 1, increment: 0 } });
    gm.playerMove('e2', 'e4');
    vi.advanceTimersByTime(61_000);
    expect(over).toEqual(['timeout:victory']);
  });
});

describe('an unfinished game is saved and resumed', () => {
  it('the snapshot holds the moves since the start (not a training position\'s own moves) and the clocks', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, startMoves: ['d2d4', 'd7d5'] });
    gm.playerMove('c2', 'c4');
    pending[0].resolve({ uci: 'e7e6', scoreCp: 0 });
    await tick();
    expect(gm.snapshot()).toEqual({ moves: ['c2c4', 'e7e6'] });
  });

  it('resuming replays the moves, restores the clocks and hands the move to whoever was to play', async () => {
    const { ai, pending } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, playerColor: 'b', clock: { minutes: 10, increment: 5 } }, { moves: ['e2e4', 'c7c5'], clocks: { w: 590_000, b: 595_000 } });
    expect(gm.engine.history().map((m) => m.san)).toEqual(['e4', 'c5']);
    expect(gm.isAiThinking).toBe(true); // white (the computer) is to move
    expect(pending).toHaveLength(1);
    expect(Math.round(gm.clockMs('b') / 1000)).toBe(595);
    expect(gm.runningClock()).toBe('w');
    gm.abandon();
  });

  it('a finished game leaves no snapshot', async () => {
    const { ai } = manualAi();
    const gm = new GameManager(ai);
    await gm.start({ ...cfg, opponent: 'human' });
    for (const [a, b] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) gm.playerMove(a as never, b as never);
    expect(gm.gameResult?.reason).toBe('checkmate');
    expect(gm.snapshot()).toBeNull();
  });

  it('a stored game is read back field by field; anything malformed reads as none', () => {
    const good = { mode: 'local', cfg: { ...cfg, level: 6, clock: { minutes: 5, increment: 0 } }, snap: { moves: ['e2e4', 'e7e5'], clocks: { w: 1000, b: 2000 } }, resultId: 'x1', savedAt: 1 };
    expect(parseSavedGame(good)).toEqual(good);
    expect(parseSavedGame({ ...good, mode: 'lesson' })).toBeNull();
    expect(parseSavedGame({ ...good, cfg: { ...good.cfg, level: 9 } })).toBeNull();
    expect(parseSavedGame({ ...good, cfg: { ...good.cfg, playerCiv: 'atlantis' } })).toBeNull();
    expect(parseSavedGame({ ...good, snap: { moves: ['e2e4', 'zz'] } })).toBeNull();
    expect(parseSavedGame({ ...good, snap: { moves: [] } })).toBeNull();
    expect(parseSavedGame('nonsense')).toBeNull();
    // extra fields (e.g. a lesson's accept function) are not carried
    expect(parseSavedGame({ ...good, cfg: { ...good.cfg, accept: 'x' } })?.cfg).not.toHaveProperty('accept');
  });
});
