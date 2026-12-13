// Post-game analysis, from the web game's src/ai/analysis.ts: every position of a game is scored by an
// engine, then each move is judged by how much of the mover's winning chances it gave away (best · good ·
// inaccuracy · mistake · blunder) and each side gets an accuracy in percent (Lichess's published formulas).
// The engine is passed in, so this is plain logic (CoreTests).
using System;
using System.Collections.Generic;

namespace ChessCiv.Core
{
    /// <summary>An engine's verdict from the side to move: centipawns, or mate in n (negative: being mated).</summary>
    public struct RawEval
    {
        public int? Cp, Mate;
        public string Best;
    }

    /// <summary>A position's score from White's side.</summary>
    public struct PositionEval
    {
        public int Cp;
        public int? Mate;
        public string Best;
    }

    public enum MoveLabel { Best, Good, Inaccuracy, Mistake, Blunder }

    public class MoveReview
    {
        public int Ply;
        public Side Side;
        public string San, Uci, BestSan, BestUci;
        public MoveLabel Label;
        public double Loss;
    }

    public class GameReview
    {
        public PositionEval[] Evals;
        public List<MoveReview> Moves = new List<MoveReview>();
        public int[] Accuracy = new int[2];
        /// <summary>[side][0 inaccuracy, 1 mistake, 2 blunder]</summary>
        public int[,] Counts = new int[2, 3];
    }

    public static class Analysis
    {
        const int MateCp = 10000;

        public static PositionEval ToWhite(RawEval raw, Side turn)
        {
            int sign = turn == Side.White ? 1 : -1;
            if (raw.Mate.HasValue)
            {
                int mate = raw.Mate.Value * sign;
                return new PositionEval { Cp = mate > 0 ? MateCp : mate < 0 ? -MateCp : -MateCp * sign, Mate = mate, Best = raw.Best };
            }
            return new PositionEval { Cp = Math.Max(-MateCp, Math.Min(MateCp, (raw.Cp ?? 0) * sign)), Best = raw.Best };
        }

        /// <summary>White's winning chances, −1 … +1.</summary>
        public static double WinChance(PositionEval e)
        {
            if (e.Mate.HasValue) return e.Mate > 0 ? 1 : e.Mate < 0 ? -1 : e.Cp > 0 ? 1 : -1;
            double cp = Math.Max(-1000, Math.Min(1000, e.Cp));
            return 2 / (1 + Math.Exp(-0.00368208 * cp)) - 1;
        }

        public static double MoveAccuracy(double winPctBefore, double winPctAfter)
        {
            double drop = Math.Max(0, winPctBefore - winPctAfter);
            return Math.Max(0, Math.Min(100, 103.1668 * Math.Exp(-0.04354 * drop) - 3.1669));
        }

        public static MoveLabel LabelOf(double loss, bool isBest) =>
            isBest ? MoveLabel.Best : loss >= 0.3 ? MoveLabel.Blunder : loss >= 0.2 ? MoveLabel.Mistake : loss >= 0.1 ? MoveLabel.Inaccuracy : MoveLabel.Good;

        /// <summary>The verdict on a position the game ended in, without an engine (mate or a drawn end).</summary>
        public static RawEval? Terminal(ChessBoard b)
        {
            var end = b.AutomaticEnd();
            if (end == GameOverReason.Checkmate) return new RawEval { Mate = 0 };
            if (end != GameOverReason.None) return new RawEval { Cp = 0 };
            return null;
        }

        /// <summary>Depth and time cap per position of the post-game analysis (the same as the web game's Analyzer).</summary>
        public const int Depth = 12, TimeMs = 250;

        /// <summary>A position scored by Kale at full strength: side to move.</summary>
        public static RawEval EvaluateWithAI(ChessBoard b, int timeMs = TimeMs, int depth = Depth) => Evaluate(new ChessAI(1), b, timeMs, depth);

        /// <summary>The same with an engine kept between positions (its table speeds up the next one).</summary>
        public static RawEval Evaluate(ChessAI engine, ChessBoard b, int timeMs = TimeMs, int depth = Depth)
        {
            var r = engine.Think(b, depth, timeMs);
            if (!r.Found) return new RawEval { Cp = 0 };
            int score = r.Score;
            if (Math.Abs(score) > ChessAI.Mate - 256)
            {
                int plies = ChessAI.Mate - Math.Abs(score);
                int moves = Math.Max(1, (plies + 1) / 2);
                return new RawEval { Mate = score > 0 ? moves : -moves, Best = r.Move.Uci };
            }
            return new RawEval { Cp = Math.Max(-1500, Math.Min(1500, score)), Best = r.Move.Uci };
        }

        /// <summary>The positions of a game: the start and one after each move (boards to score).</summary>
        public static List<ChessBoard> Positions(string startFen, IList<string> moves)
        {
            var b = new ChessBoard(startFen);
            var list = new List<ChessBoard> { b.Clone() };
            foreach (var m in moves) { b.TryPlayUci(m); list.Add(b.Clone()); }
            return list;
        }

        /// <summary>Judges each move from the scores of the positions before and after it.</summary>
        public static GameReview Review(string startFen, IList<string> moves, PositionEval[] evals)
        {
            var b = new ChessBoard(startFen);
            var r = new GameReview { Evals = evals };
            double[] sum = new double[2]; int[] n = new int[2];
            for (int i = 0; i < moves.Count; i++)
            {
                string uci = moves[i];
                var side = b.Turn;
                int sign = side == Side.White ? 1 : -1;
                string best = evals[i].Best, bestSan = null;
                if (best != null && best != uci)
                {
                    var c = b.Clone();
                    foreach (var m in c.LegalMoves()) if (m.Uci == best) { bestSan = c.San(m); break; }
                }
                var pm = b.TryPlayUci(uci);
                if (pm == null || i + 1 >= evals.Length) break;
                double wBefore = sign * WinChance(evals[i]), wAfter = sign * WinChance(evals[i + 1]);
                double loss = Math.Max(0, wBefore - wAfter);
                var label = LabelOf(loss, best == uci || b.AutomaticEnd() == GameOverReason.Checkmate);
                bool isBest = label == MoveLabel.Best;
                r.Moves.Add(new MoveReview { Ply = i, Side = side, San = pm.San, Uci = uci, Label = label, Loss = loss, BestSan = isBest ? null : bestSan, BestUci = isBest ? null : best });
                if (label >= MoveLabel.Inaccuracy) r.Counts[(int)side, (int)label - 2]++;
                sum[(int)side] += MoveAccuracy(50 + 50 * wBefore, 50 + 50 * wAfter);
                n[(int)side]++;
            }
            for (int s = 0; s < 2; s++) r.Accuracy[s] = n[s] > 0 ? (int)Math.Round(sum[s] / n[s], MidpointRounding.AwayFromZero) : 0;
            return r;
        }
    }
}
