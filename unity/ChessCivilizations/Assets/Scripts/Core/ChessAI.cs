// Computer opponent: iterative-deepening alpha-beta with quiescence search, MVV-LVA ordering
// and piece-square tables. Runs on a copy of the board, so it can run on a worker thread.
// (The web version used Stockfish; this is a self-contained engine with similar difficulty steps.)
using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace ChessCiv.Core
{
    public enum Difficulty { Easy, Normal, Hard }

    public class ChessAI
    {
        static readonly int[] Value = { 0, 100, 320, 330, 500, 900, 0 };

        // piece-square tables from White's point of view, a8 first (row 0 = rank 8)
        static readonly int[] PawnT = {
             0,  0,  0,  0,  0,  0,  0,  0,
            50, 50, 50, 50, 50, 50, 50, 50,
            10, 10, 20, 30, 30, 20, 10, 10,
             5,  5, 10, 25, 25, 10,  5,  5,
             0,  0,  0, 20, 20,  0,  0,  0,
             5, -5,-10,  0,  0,-10, -5,  5,
             5, 10, 10,-20,-20, 10, 10,  5,
             0,  0,  0,  0,  0,  0,  0,  0 };
        static readonly int[] KnightT = {
            -50,-40,-30,-30,-30,-30,-40,-50,
            -40,-20,  0,  0,  0,  0,-20,-40,
            -30,  0, 10, 15, 15, 10,  0,-30,
            -30,  5, 15, 20, 20, 15,  5,-30,
            -30,  0, 15, 20, 20, 15,  0,-30,
            -30,  5, 10, 15, 15, 10,  5,-30,
            -40,-20,  0,  5,  5,  0,-20,-40,
            -50,-40,-30,-30,-30,-30,-40,-50 };
        static readonly int[] BishopT = {
            -20,-10,-10,-10,-10,-10,-10,-20,
            -10,  0,  0,  0,  0,  0,  0,-10,
            -10,  0,  5, 10, 10,  5,  0,-10,
            -10,  5,  5, 10, 10,  5,  5,-10,
            -10,  0, 10, 10, 10, 10,  0,-10,
            -10, 10, 10, 10, 10, 10, 10,-10,
            -10,  5,  0,  0,  0,  0,  5,-10,
            -20,-10,-10,-10,-10,-10,-10,-20 };
        static readonly int[] RookT = {
             0,  0,  0,  0,  0,  0,  0,  0,
             5, 10, 10, 10, 10, 10, 10,  5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
             0,  0,  0,  5,  5,  0,  0,  0 };
        static readonly int[] QueenT = {
            -20,-10,-10, -5, -5,-10,-10,-20,
            -10,  0,  0,  0,  0,  0,  0,-10,
            -10,  0,  5,  5,  5,  5,  0,-10,
             -5,  0,  5,  5,  5,  5,  0, -5,
              0,  0,  5,  5,  5,  5,  0, -5,
            -10,  5,  5,  5,  5,  5,  0,-10,
            -10,  0,  5,  0,  0,  0,  0,-10,
            -20,-10,-10, -5, -5,-10,-10,-20 };
        static readonly int[] KingMidT = {
            -30,-40,-40,-50,-50,-40,-40,-30,
            -30,-40,-40,-50,-50,-40,-40,-30,
            -30,-40,-40,-50,-50,-40,-40,-30,
            -30,-40,-40,-50,-50,-40,-40,-30,
            -20,-30,-30,-40,-40,-30,-30,-20,
            -10,-20,-20,-20,-20,-20,-20,-10,
             20, 20,  0,  0,  0,  0, 20, 20,
             20, 30, 10,  0,  0, 10, 30, 20 };
        static readonly int[] KingEndT = {
            -50,-40,-30,-20,-20,-30,-40,-50,
            -30,-20,-10,  0,  0,-10,-20,-30,
            -30,-10, 20, 30, 30, 20,-10,-30,
            -30,-10, 30, 40, 40, 30,-10,-30,
            -30,-10, 30, 40, 40, 30,-10,-30,
            -30,-10, 20, 30, 30, 20,-10,-30,
            -30,-30,  0,  0,  0,  0,-30,-30,
            -50,-30,-30,-30,-30,-30,-30,-50 };

        public const int Mate = 100000;
        readonly Random rng;
        Stopwatch clock;
        long deadline;
        bool stopped;
        public volatile bool Cancel;
        Move bestRoot;

        public ChessAI(int seed = 0) { rng = seed == 0 ? new Random() : new Random(seed); }

        static int Pst(PieceType t, int sq, Side s, bool endgame)
        {
            int file = Sq.File(sq), rank = Sq.Rank(sq);
            int row = s == Side.White ? 7 - rank : rank;          // a8-first tables, mirrored for Black
            int i = row * 8 + file;
            switch (t)
            {
                case PieceType.Pawn: return PawnT[i];
                case PieceType.Knight: return KnightT[i];
                case PieceType.Bishop: return BishopT[i];
                case PieceType.Rook: return RookT[i];
                case PieceType.Queen: return QueenT[i];
                case PieceType.King: return endgame ? KingEndT[i] : KingMidT[i];
            }
            return 0;
        }

        /// <summary>Static evaluation from the side to move's point of view.</summary>
        public static int Evaluate(ChessBoard b)
        {
            int material = 0, queens = 0;
            for (int s = 0; s < 64; s++) { var t = Piece.Type(b[s]); if (t == PieceType.Queen) queens++; if (t != PieceType.King) material += Value[(int)t]; }
            bool endgame = queens == 0 || material < 2600;
            int score = 0;
            for (int s = 0; s < 64; s++)
            {
                int p = b[s];
                if (p == 0) continue;
                var t = Piece.Type(p); var side = Piece.SideOf(p);
                int v = Value[(int)t] + Pst(t, s, side, endgame);
                score += side == Side.White ? v : -v;
            }
            return b.Turn == Side.White ? score : -score;
        }

        static int OrderScore(Move m)
        {
            int s = 0;
            if (m.IsCapture) s += 10 * Value[(int)Piece.Type(m.Captured)] - Value[(int)Piece.Type(m.Piece)] + 10000;
            if (m.Promotion != PieceType.None) s += Value[(int)m.Promotion] + 8000;
            return s;
        }

        static void Order(List<Move> moves, Move first)
        {
            moves.Sort((a, c) =>
            {
                int sa = a.Equals(first) ? 1 << 20 : OrderScore(a);
                int sc = c.Equals(first) ? 1 << 20 : OrderScore(c);
                return sc.CompareTo(sa);
            });
        }

        bool TimeUp()
        {
            if (Cancel) return true;
            if (clock.ElapsedMilliseconds >= deadline) stopped = true;
            return stopped;
        }

        int Quiesce(ChessBoard b, int alpha, int beta, int depth)
        {
            int stand = Evaluate(b);
            if (stand >= beta) return beta;
            if (stand > alpha) alpha = stand;
            if (depth > 6) return alpha;
            var moves = b.LegalMoves(true);
            Order(moves, default);
            foreach (var m in moves)
            {
                b.MakeMove(m);
                int score = -Quiesce(b, -beta, -alpha, depth + 1);
                b.UnmakeMove();
                if (score >= beta) return beta;
                if (score > alpha) alpha = score;
            }
            return alpha;
        }

        int Search(ChessBoard b, int depth, int alpha, int beta, int ply)
        {
            if ((ply & 3) == 0 && TimeUp()) return 0;
            var moves = b.LegalMoves();
            if (moves.Count == 0) return b.InCheck() ? -Mate + ply : 0;
            if (ply > 0 && (b.HalfmoveClock >= 100 || b.InsufficientMaterial())) return 0;
            if (depth <= 0) return Quiesce(b, alpha, beta, 0);
            Order(moves, ply == 0 ? bestRoot : default);
            Move best = moves[0];
            foreach (var m in moves)
            {
                b.MakeMove(m);
                int score = -Search(b, depth - 1, -beta, -alpha, ply + 1);
                b.UnmakeMove();
                if (stopped) return 0;
                if (score > alpha) { alpha = score; best = m; if (ply == 0) bestRoot = m; }
                if (alpha >= beta) break;
            }
            return alpha;
        }

        public struct Result { public Move Move; public int Score; public int Depth; public bool Found; }

        /// <summary>Best move within the time and depth limits.</summary>
        public Result Think(ChessBoard source, int maxDepth, int timeMs)
        {
            var b = source.Clone();
            var root = b.LegalMoves();
            if (root.Count == 0) return new Result();
            clock = Stopwatch.StartNew();
            deadline = timeMs;
            stopped = false;
            bestRoot = root[0];
            var res = new Result { Move = root[0], Found = true };
            for (int d = 1; d <= maxDepth; d++)
            {
                int score = Search(b, d, -Mate - 1, Mate + 1, 0);
                if (stopped) break;
                res.Move = bestRoot; res.Score = score; res.Depth = d;
                if (Math.Abs(score) > Mate - 100) break;      // forced mate found
            }
            return res;
        }

        /// <summary>A move for a difficulty tier (its middle level).</summary>
        public Result Choose(ChessBoard source, Difficulty tier) => Choose(source, AiLevels.Of(tier));

        /// <summary>A move for a level 1–8 (AiLevels). Levels 1–2 sometimes play a weaker move; from 3 up the search
        /// grows deeper and longer.</summary>
        public Result Choose(ChessBoard source, int level)
        {
            switch (AiLevels.Clamp(level))
            {
                case 1: return Loose(source, 6, 120);
                case 2: return Loose(source, 3, 60);
                case 3: return Think(source, 3, 500);
                case 4: return Think(source, 4, 600);
                case 5: return Think(source, 4, 700);
                case 6: return Think(source, 5, 1000);
                case 7: return Think(source, 6, 1300);
                default: return Think(source, 7, 1600);
            }
        }

        /// <summary>A shallow search, then a pick among the <paramref name="among"/> best moves with some noise.</summary>
        Result Loose(ChessBoard source, int among, int noise)
        {
            var b = source.Clone();
            var scored = new List<(Move m, int s)>();
            foreach (var m in b.LegalMoves())
            {
                b.MakeMove(m);
                clock = Stopwatch.StartNew(); deadline = 400; stopped = false;
                int s = -Search(b, 1, -Mate - 1, Mate + 1, 1);
                b.UnmakeMove();
                scored.Add((m, s + rng.Next(-noise, noise + 1)));
            }
            if (scored.Count == 0) return new Result();
            scored.Sort((a, c) => c.s.CompareTo(a.s));
            var pick = scored[Math.Min(scored.Count - 1, rng.Next(0, among))];
            return new Result { Move = pick.m, Score = pick.s, Depth = 2, Found = true };
        }
    }
}
