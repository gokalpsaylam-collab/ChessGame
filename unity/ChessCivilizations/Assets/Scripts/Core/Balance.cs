// Balance – every number of the progression in one place (same values as the web game's
// src/core/balance.ts): game points per mode and result, the level curve, the starter piece set
// levels, the ranked rating rules and the MMR that opens the civilization cosmetics.
using System;
using System.Collections.Generic;

namespace ChessCiv.Core
{
    public enum Mode { Tutorial, Single, Vs }
    public enum CosmeticCategory { Board, Hall, Pieces }

    public static class Balance
    {
        // ── game points ──
        /// <summary>First completion of a lesson (once per lesson). Repeats give nothing.</summary>
        public const int LessonFirst = 20;
        /// <summary>Single: by result and difficulty (easy, normal, hard).</summary>
        public static readonly int[] SingleWin = { 10, 20, 35 }, SingleDraw = { 4, 8, 14 }, SingleLoss = { 1, 2, 3 };
        /// <summary>Extra for a win by checkmate.</summary>
        public const int CheckmateBonus = 5;
        /// <summary>A game shorter than this (moves by the profile player) gives no points.</summary>
        public const int SingleMinPlayerMoves = 5;
        /// <summary>Same-device game, for the profile's side only.</summary>
        public const int LocalWin = 6, LocalDraw = 4, LocalLoss = 2, LocalMinPlayerMoves = 10;
        /// <summary>Ranked online game, from the server's final result.</summary>
        public const int RankedWin = 30, RankedDraw = 15, RankedLoss = 8;
        /// <summary>The server's rating floor and the rating of a new player (Elo, rated on the server only).</summary>
        public const int RatingStart = 1000;

        /// <summary>Level L needs LevelStep·(L−1)·L game points (50, 150, 300, 500 …).</summary>
        public const int LevelStep = 25;

        /// <summary>Starter piece sets that ask for a player level; Ivory &amp; Ebony is open from the start.</summary>
        public static readonly Dictionary<string, int> StarterSetLevels = new Dictionary<string, int> { ["cut-stone"] = 3, ["palace-seal"] = 5 };

        /// <summary>Player levels that open a civilization's two menu tracks (MenuMusic), for that civilization only.</summary>
        public static readonly int[] CivMusicLevels = { 6, 12 };

        /// <summary>Civilization cosmetics open with the highest ranked MMR reached (as in the web game).</summary>
        public static int CosmeticMmr(CosmeticCategory c) => c switch { CosmeticCategory.Board => 1060, CosmeticCategory.Hall => 1120, _ => 1200 };
        public static readonly CosmeticCategory[] Categories = { CosmeticCategory.Board, CosmeticCategory.Hall, CosmeticCategory.Pieces };

        /// <summary>The road of ranks: step by step one profile frame and one title. The first two steps ask for a player level,
        /// the later ones for the highest MMR ever reached in ranked games (a later loss never closes them).</summary>
        public static readonly (int level, int mmr)[] RankTiers = { (1, 0), (10, 0), (0, 1200), (0, 1400), (0, 1600), (0, 1800) };
        public static bool TierOpen(int tier, int level, int peak)
        {
            if (tier < 0 || tier >= RankTiers.Length) return false;
            var (l, mmr) = RankTiers[tier];
            return mmr > 0 ? peak >= mmr : level >= l;
        }
        /// <summary>The highest step open at this level and highest MMR.</summary>
        public static int TopTier(int level, int peak)
        {
            int top = 0;
            for (int i = 0; i < RankTiers.Length; i++) if (TierOpen(i, level, peak)) top = i;
            return top;
        }

        /// <summary>The next rating that opens something after the highest MMR reached (a civilization look, or a frame with its title); 0 = all open.</summary>
        public static int NextMmr(int peak)
        {
            int next = 0;
            foreach (var c in Categories) { int m = CosmeticMmr(c); if (m > peak && (next == 0 || m < next)) next = m; }
            foreach (var t in RankTiers) if (t.mmr > peak && (next == 0 || t.mmr < next)) next = t.mmr;
            return next;
        }

        public static int PointsForLevel(int level) { int n = Math.Max(0, level - 1); return LevelStep * n * (n + 1); }
        public static int LevelFromPoints(int points) { int l = 1; while (PointsForLevel(l + 1) <= points) l++; return l; }
    }
}
