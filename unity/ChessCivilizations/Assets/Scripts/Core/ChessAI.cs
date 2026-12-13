// The computer opponent, its hints and the analysis searches: a thin layer over Kale (Core/Kale.cs), the game's
// own engine, which is the same engine as the web game's (src/ai/kale.ts). It works on a copy of the position, so
// it can run on a worker thread; Cancel stops a search from another thread.
using System;

namespace ChessCiv.Core
{
    public enum Difficulty { Easy, Normal, Hard }

    public class ChessAI
    {
        /// <summary>Scores near this are mates (Kale.Mate − plies to mate).</summary>
        public const int Mate = Kale.Mate;

        readonly Random rng;
        readonly Kale engine;

        /// <summary>Stops the search in progress (it then returns the best move found so far).</summary>
        public bool Cancel { get => engine.Cancel; set => engine.Cancel = value; }

        /// <param name="seed">0: a fresh random seed for every move; otherwise the same moves every time (tests).</param>
        /// <param name="ttBits">The transposition table holds 2^ttBits entries (2^18 ≈ 3.4 MB).</param>
        public ChessAI(int seed = 0, int ttBits = 18)
        {
            rng = seed == 0 ? new Random() : new Random(seed);
            engine = new Kale(ttBits);
        }

        public struct Result { public Move Move; public int Score; public int Depth; public bool Found; }

        /// <summary>Forgets what was learnt in the last game (a new game, or a test that must not depend on it).</summary>
        public void NewGame() => engine.NewGame();

        /// <summary>Full strength within the depth and time limits (hints, analysis).</summary>
        public Result Think(ChessBoard source, int maxDepth, int timeMs) => ToResult(source, engine.Best(source.Fen(), maxDepth, timeMs));

        /// <summary>A move for a difficulty tier (its middle level).</summary>
        public Result Choose(ChessBoard source, Difficulty tier) => Choose(source, AiLevels.Of(tier));

        /// <summary>A move for a level 1–8 (Kale.Levels); <paramref name="timeMs"/> &gt; 0 caps the search (a low clock, WebGL).</summary>
        public Result Choose(ChessBoard source, int level, int timeMs = 0) =>
            ToResult(source, engine.Choose(source.Fen(), AiLevels.Clamp(level), rng.Next(1, int.MaxValue), timeMs));

        /// <summary>Kale's answer as a move of the game's own board (only a legal move counts).</summary>
        static Result ToResult(ChessBoard source, KaleResult r)
        {
            if (r.Move == null) return new Result { Score = r.Score };
            foreach (var m in source.LegalMoves())
                if (m.Uci == r.Move) return new Result { Move = m, Score = r.Score, Depth = r.Depth, Found = true };
            return new Result { Score = r.Score };
        }
    }
}
