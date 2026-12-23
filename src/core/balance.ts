/**
 * Balance – every number of the progression in one place: game points per mode and result,
 * the rating (MMR) method and the MMR thresholds that open the civilization cosmetics.
 * Shared by the client and the server (the server rates ranked games with RATING).
 * Change a value here and everything that shows or checks it follows.
 */

/** Game points: earned from goals in the three modes. */
export const GAME_POINTS = {
  tutorial: {
    /** First completion of a lesson (once per lesson). Repeats give nothing. */
    lessonFirst: 20,
  },
  single: {
    /** By result and difficulty of the computer. */
    win: { easy: 10, normal: 20, hard: 35 },
    draw: { easy: 4, normal: 8, hard: 14 },
    loss: { easy: 1, normal: 2, hard: 3 },
    /** Extra for a win by checkmate. */
    checkmateBonus: 5,
    /** A game shorter than this (moves by the profile player) gives no points: no farming by quick resets. */
    minPlayerMoves: 5,
  },
  vs: {
    /** Same-device game, for the profile's side only. */
    local: { win: 6, draw: 4, loss: 2, minPlayerMoves: 10 },
    /** Ranked online game, from the server's final result. */
    ranked: { win: 30, draw: 15, loss: 8 },
  },
} as const;

/** Levels come from total game points: level L needs LEVEL_STEP·(L−1)·L points (50, 150, 300, 500 …). */
export const LEVEL_STEP = 25;

/**
 * Starter piece sets that ask for a player level (total game points, see LEVEL_STEP): Cut Stone opens
 * at level 3 (150 game points), Palace Seal at level 5 (500 game points); Ivory & Ebony is open from
 * the start. The sets are listed in this order everywhere (STARTER_SETS, sorted by level).
 */
export const STARTER_SET_LEVELS: Record<string, number> = { 'cut-stone': 3, 'palace-seal': 5 };

/**
 * Rating: Elo on the server, for ranked online games only.
 * - Everyone starts at `start`; the first `provisionalGames` games move faster (kProvisional).
 * - A game that ends before both players have moved (`abortPlies`) is aborted: no rating change.
 * - The rating never falls below `floor`.
 */
export const RATING = {
  start: 1000,
  floor: 100,
  kProvisional: 40,
  provisionalGames: 10,
  k: 24,
  abortPlies: 2,
} as const;

export type CosmeticCategory = 'board' | 'hall' | 'pieces';

/**
 * Civilization cosmetics open at these MMR values, measured on the highest MMR ever reached
 * (a later loss never closes them). The classic look is always available.
 * Start 1000: three wins against an equal opponent (+20 each while provisional) open the boards,
 * about six net wins the halls, ten the piece sets.
 */
export const COSMETIC_TIERS: { category: CosmeticCategory; mmr: number }[] = [
  { category: 'board', mmr: 1060 },
  { category: 'hall', mmr: 1120 },
  { category: 'pieces', mmr: 1200 },
];

export function tierFor(category: CosmeticCategory): number {
  return COSMETIC_TIERS.find((t) => t.category === category)!.mmr;
}

/**
 * The road of ranks: step by step one profile frame and one title. The first two steps ask for a player level, the
 * later ones for the highest MMR ever reached in ranked games (a later loss never closes them).
 */
export const RANK_TIERS: { level?: number; mmr?: number }[] = [{ level: 1 }, { level: 10 }, { mmr: 1200 }, { mmr: 1400 }, { mmr: 1600 }, { mmr: 1800 }];

export const tierOpen = (tier: number, level: number, peak: number): boolean => {
  const { level: l, mmr } = RANK_TIERS[tier] ?? {};
  return mmr !== undefined ? peak >= mmr : level >= (l ?? Infinity);
};

/** The highest step open at this level and highest MMR. */
export const topTier = (level: number, peak: number): number => RANK_TIERS.reduce((top, _, i) => (tierOpen(i, level, peak) ? i : top), 0);

/** Expected score of A against B. */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

/** New rating after one game: score 1 win, 0.5 draw, 0 loss. */
export function rate(mmr: number, opponent: number, score: 0 | 0.5 | 1, gamesBefore: number): number {
  const k = gamesBefore < RATING.provisionalGames ? RATING.kProvisional : RATING.k;
  return Math.max(RATING.floor, Math.round(mmr + k * (score - expectedScore(mmr, opponent))));
}
