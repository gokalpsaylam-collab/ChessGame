// The computer's strength in eight levels under the three difficulty tiers (Easy 1–2, Normal 3–5, Hard 6–8),
// the same table as the web game (src/ai/AIController.ts), and how long it waits before it answers.
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace ChessCiv.Core
{
    public static class AiLevels
    {
        public const int Min = 1, Max = 8, Default = 5;

        /// <summary>The computer answers after two seconds, so its move can be followed; under 30 s on its clock, almost at once.</summary>
        public const float ReplySeconds = 2f, LowClockSeconds = 30f, LowClockReplySeconds = 0.3f;

        public static int Clamp(int level) => Math.Max(Min, Math.Min(Max, level));

        public static Difficulty Tier(int level) => level <= 2 ? Difficulty.Easy : level <= 5 ? Difficulty.Normal : Difficulty.Hard;

        /// <summary>The level a tier button picks: Easy 2, Normal 5, Hard 8.</summary>
        public static int Of(Difficulty d) => d == Difficulty.Easy ? 2 : d == Difficulty.Normal ? 5 : 8;

        /// <summary>The levels under a tier.</summary>
        public static int[] In(Difficulty d) => d == Difficulty.Easy ? new[] { 1, 2 } : d == Difficulty.Normal ? new[] { 3, 4, 5 } : new[] { 6, 7, 8 };

        /// <summary>Stockfish per level: skill (0–20) and a depth, or a move time in ms.</summary>
        public static (int skill, int depth, int movetime) Uci(int level) => Clamp(level) switch
        {
            1 => (0, 1, 0),
            2 => (0, 2, 0),
            3 => (3, 5, 0),
            4 => (6, 7, 0),
            5 => (8, 8, 0),
            6 => (12, 10, 0),
            7 => (16, 0, 800),
            _ => (20, 0, 1200),
        };

        /// <summary>How long the computer waits before its move shows (seconds); <paramref name="clockLeft"/> &lt; 0 = no clock.</summary>
        public static float ReplyDelay(float clockLeft) => clockLeft >= 0 && clockLeft < LowClockSeconds ? LowClockReplySeconds : ReplySeconds;
    }

    /// <summary>An unfinished local game (against the computer, a training position or two on one device), kept
    /// after every move and offered again on the next start. A finished game is let go.</summary>
    [Serializable]
    public class SavedGame
    {
        public string mode = "single";        // single · hotseat · training
        public int playerCiv, aiCiv;
        public int playerSide;                // Side
        public int level = AiLevels.Default;
        public int clock;                     // index into the clock choices (0 none, 1 = 5+0, 2 = 10+5)
        public string startFen = "";
        public List<string> startMoves = new List<string>();
        public List<string> moves = new List<string>();
        public float whiteClock = -1, blackClock = -1;   // seconds left (-1: no clock)
        public string runId = "";
        public long savedAt;

        static readonly Regex UciMove = new Regex("^[a-h][1-8][a-h][1-8][qrbn]?$");

        /// <summary>A stored game is trusted only when every field makes sense (anything else is let go).</summary>
        public bool Valid(int clockChoices)
        {
            if (mode != "single" && mode != "hotseat" && mode != "training") return false;
            if (playerCiv < 0 || playerCiv > 3 || aiCiv < 0 || aiCiv > 3 || (playerSide != 0 && playerSide != 1)) return false;
            if (level < AiLevels.Min || level > AiLevels.Max || clock < 0 || clock >= clockChoices) return false;
            if (moves == null || moves.Count == 0 || moves.Count > 1200 || startMoves == null || startMoves.Count > 1200) return false;
            foreach (var m in moves) if (m == null || !UciMove.IsMatch(m)) return false;
            foreach (var m in startMoves) if (m == null || !UciMove.IsMatch(m)) return false;
            if (startFen == null || startFen.Length > 120) return false;
            if (clock > 0 && (whiteClock < 0 || blackClock < 0 || float.IsNaN(whiteClock) || float.IsNaN(blackClock))) return false;
            return true;
        }

        /// <summary>Full moves played since the start position (for "stopped after move n").</summary>
        public int FullMoves => (moves.Count + 1) / 2;
    }
}
