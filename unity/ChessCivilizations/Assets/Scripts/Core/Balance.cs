// Balance – every number of the progression in one place (same values as the web game's
// src/core/balance.ts): game points per mode and result, the level curve, the starter piece set
// levels and what opens the civilization cosmetics in this offline build.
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

        /// <summary>Level L needs LevelStep·(L−1)·L game points (50, 150, 300, 500 …).</summary>
        public const int LevelStep = 25;

        /// <summary>Starter piece sets that ask for a player level; Ivory &amp; Ebony is open from the start.</summary>
        public static readonly Dictionary<string, int> StarterSetLevels = new Dictionary<string, int> { ["cut-stone"] = 3, ["palace-seal"] = 5 };

        /// <summary>
        /// Civilization cosmetics. The web game opens them with the highest ranked MMR (1060 / 1120 / 1200);
        /// this build has no ranked play, so they open with the player level instead, in the same order.
        /// </summary>
        public static int CosmeticLevel(CosmeticCategory c) => c switch { CosmeticCategory.Board => 2, CosmeticCategory.Hall => 4, _ => 6 };
        public static readonly CosmeticCategory[] Categories = { CosmeticCategory.Board, CosmeticCategory.Hall, CosmeticCategory.Pieces };

        public static int PointsForLevel(int level) { int n = Math.Max(0, level - 1); return LevelStep * n * (n + 1); }
        public static int LevelFromPoints(int points) { int l = 1; while (PointsForLevel(l + 1) <= points) l++; return l; }
    }
}
