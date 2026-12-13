// Kale – the game's own chess engine (all code ours, no third-party engine).
//
// The same engine is written twice, line for line: here for Unity and in TypeScript for the web game and the
// iOS / Android / Windows apps (src/ai/kale.ts). With the same position, depth and seed both give the same move,
// score and node count; tests/fixtures/kale-bench.json holds those numbers and both test suites check them.
//
// Board: 0x88 (a1 = 0, h8 = 119), pieces type | color (white 0, black 8): P1 N2 B3 R4 Q5 K6.
// Search: iterative deepening, principal variation search, transposition table (Zobrist keys as two 32-bit
// halves), check extension, null move, reverse futility, late move reductions, killer and history ordering,
// quiescence on captures and promotions, repetition and 50-move draws.
// Evaluation: material and piece-square tables tapered between middlegame and endgame, bishop pair, mobility,
// pawn structure (doubled, isolated, passed), rooks on open files and the king's pawn shield.
// Levels 1–8: the lower ones score every root move and pick with seeded noise; the higher ones search deeper.
// Integer maths only, so both languages agree. Pure C#: it runs on every platform Unity builds for (iOS too).
using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace ChessCiv.Core
{
    /// <summary>One level of the computer: deepest iteration, time cap (ms) and the noise on root scores (± cp).</summary>
    public struct KaleLevel
    {
        public int Depth, TimeMs, Noise;
        public KaleLevel(int depth, int timeMs, int noise) { Depth = depth; TimeMs = timeMs; Noise = noise; }
    }

    public struct KaleResult
    {
        /// <summary>The move (UCI), or null when the side to move has none.</summary>
        public string Move;
        /// <summary>Score from the side to move, centipawns (mates near ±Mate).</summary>
        public int Score;
        /// <summary>Moves to mate (+ the side to move mates, − it is mated), or null.</summary>
        public int? MateIn;
        public int Depth;
        public long Nodes;
    }

    /// <summary>A seeded xorshift32 (the same sequence as the TypeScript one) for the lower levels' noise.</summary>
    public sealed class KaleRandom
    {
        uint s;
        public KaleRandom(int seed) { s = seed == 0 ? 0x2545f491u : unchecked((uint)seed); }
        public uint Next() { uint x = s; x ^= x << 13; x ^= x >> 17; x ^= x << 5; s = x; return x; }
        /// <summary>An integer in [-n, n].</summary>
        public int Spread(int n) => n <= 0 ? 0 : (int)(Next() % (uint)(2 * n + 1)) - n;
    }

    public sealed class Kale
    {
        public const int Mate = 32000;
        const int MateBound = Mate - 256;
        const int Inf = 32767;
        const int MaxPly = 96;

        const int White = 0, Black = 1;
        const int Pawn = 1, Knight = 2, Bishop = 3, Rook = 4, Queen = 5, King = 6;
        const int FCapture = 1, FEp = 2, FCastle = 4, FDouble = 8;

        static readonly int[] KnightD = { 33, 31, 18, 14, -14, -18, -31, -33 };
        static readonly int[] KingD = { 17, 16, 15, 1, -1, -15, -16, -17 };
        static readonly int[] BishopD = { 17, 15, -15, -17 };
        static readonly int[] RookD = { 16, 1, -1, -16 };
        static readonly int[] Promos = { Queen, Rook, Bishop, Knight };

        static readonly int[] MgValue = { 0, 100, 320, 330, 500, 950, 0 };
        static readonly int[] EgValue = { 0, 120, 300, 320, 540, 960, 0 };
        static readonly int[] PhaseW = { 0, 0, 1, 1, 2, 4, 0 };
        static readonly int[] OrderValue = { 0, 100, 320, 330, 500, 950, 2000 };

        static readonly int[] PstPawnMg = {
            0, 0, 0, 0, 0, 0, 0, 0,
            50, 50, 50, 50, 50, 50, 50, 50,
            10, 10, 20, 30, 30, 20, 10, 10,
            5, 5, 10, 25, 25, 10, 5, 5,
            0, 0, 0, 20, 20, 0, 0, 0,
            5, -5, -10, 0, 0, -10, -5, 5,
            5, 10, 10, -20, -20, 10, 10, 5,
            0, 0, 0, 0, 0, 0, 0, 0 };
        static readonly int[] PstPawnEg = {
            0, 0, 0, 0, 0, 0, 0, 0,
            80, 80, 80, 80, 80, 80, 80, 80,
            50, 50, 50, 50, 50, 50, 50, 50,
            30, 30, 30, 30, 30, 30, 30, 30,
            15, 15, 15, 15, 15, 15, 15, 15,
            5, 5, 5, 5, 5, 5, 5, 5,
            0, 0, 0, 0, 0, 0, 0, 0,
            0, 0, 0, 0, 0, 0, 0, 0 };
        static readonly int[] PstKnight = {
            -50, -40, -30, -30, -30, -30, -40, -50,
            -40, -20, 0, 0, 0, 0, -20, -40,
            -30, 0, 10, 15, 15, 10, 0, -30,
            -30, 5, 15, 20, 20, 15, 5, -30,
            -30, 0, 15, 20, 20, 15, 0, -30,
            -30, 5, 10, 15, 15, 10, 5, -30,
            -40, -20, 0, 5, 5, 0, -20, -40,
            -50, -40, -30, -30, -30, -30, -40, -50 };
        static readonly int[] PstBishop = {
            -20, -10, -10, -10, -10, -10, -10, -20,
            -10, 0, 0, 0, 0, 0, 0, -10,
            -10, 0, 5, 10, 10, 5, 0, -10,
            -10, 5, 5, 10, 10, 5, 5, -10,
            -10, 0, 10, 10, 10, 10, 0, -10,
            -10, 10, 10, 10, 10, 10, 10, -10,
            -10, 5, 0, 0, 0, 0, 5, -10,
            -20, -10, -10, -10, -10, -10, -10, -20 };
        static readonly int[] PstRook = {
            0, 0, 0, 0, 0, 0, 0, 0,
            5, 10, 10, 10, 10, 10, 10, 5,
            -5, 0, 0, 0, 0, 0, 0, -5,
            -5, 0, 0, 0, 0, 0, 0, -5,
            -5, 0, 0, 0, 0, 0, 0, -5,
            -5, 0, 0, 0, 0, 0, 0, -5,
            -5, 0, 0, 0, 0, 0, 0, -5,
            0, 0, 0, 5, 5, 0, 0, 0 };
        static readonly int[] PstQueen = {
            -20, -10, -10, -5, -5, -10, -10, -20,
            -10, 0, 0, 0, 0, 0, 0, -10,
            -10, 0, 5, 5, 5, 5, 0, -10,
            -5, 0, 5, 5, 5, 5, 0, -5,
            0, 0, 5, 5, 5, 5, 0, -5,
            -10, 5, 5, 5, 5, 5, 0, -10,
            -10, 0, 5, 0, 0, 0, 0, -10,
            -20, -10, -10, -5, -5, -10, -10, -20 };
        static readonly int[] PstKingMg = {
            -30, -40, -40, -50, -50, -40, -40, -30,
            -30, -40, -40, -50, -50, -40, -40, -30,
            -30, -40, -40, -50, -50, -40, -40, -30,
            -30, -40, -40, -50, -50, -40, -40, -30,
            -20, -30, -30, -40, -40, -30, -30, -20,
            -10, -20, -20, -20, -20, -20, -20, -10,
            20, 20, 0, 0, 0, 0, 20, 20,
            20, 30, 10, 0, 0, 10, 30, 20 };
        static readonly int[] PstKingEg = {
            -50, -40, -30, -20, -20, -30, -40, -50,
            -30, -20, -10, 0, 0, -10, -20, -30,
            -30, -10, 20, 30, 30, 20, -10, -30,
            -30, -10, 30, 40, 40, 30, -10, -30,
            -30, -10, 30, 40, 40, 30, -10, -30,
            -30, -10, 20, 30, 30, 20, -10, -30,
            -30, -30, 0, 0, 0, 0, -30, -30,
            -50, -30, -30, -30, -30, -30, -30, -50 };
        static readonly int[][] PstMg = { null, PstPawnMg, PstKnight, PstBishop, PstRook, PstQueen, PstKingMg };
        static readonly int[][] PstEg = { null, PstPawnEg, PstKnight, PstBishop, PstRook, PstQueen, PstKingEg };
        static readonly int[] PassedMg = { 0, 5, 10, 20, 35, 60, 100, 0 };
        static readonly int[] PassedEg = { 0, 10, 20, 40, 70, 120, 180, 0 };

        /// <summary>The computer's eight levels (index 1–8; 0 unused). Levels with noise score every root move.</summary>
        public static readonly KaleLevel[] Levels = {
            new KaleLevel(1, 300, 0),
            new KaleLevel(1, 300, 260),
            new KaleLevel(2, 300, 160),
            new KaleLevel(3, 400, 100),
            new KaleLevel(4, 500, 60),
            new KaleLevel(5, 600, 30),
            new KaleLevel(6, 700, 0),
            new KaleLevel(9, 1000, 0),
            new KaleLevel(64, 1600, 0),
        };

        // Zobrist keys: xorshift32 from a fixed seed, two 32-bit halves each (the same numbers as the TypeScript)
        static readonly int[] ZPieceLo = new int[16 * 128], ZPieceHi = new int[16 * 128];
        static readonly int ZSideLo, ZSideHi;
        static readonly int[] ZCastleLo = new int[16], ZCastleHi = new int[16];
        static readonly int[] ZEpLo = new int[8], ZEpHi = new int[8];
        static readonly int[] CastleMask = new int[128];

        static Kale()
        {
            uint z = 0x9e3779b9u;
            int Next() { z ^= z << 13; z ^= z >> 17; z ^= z << 5; return unchecked((int)z); }
            for (int i = 0; i < 16 * 128; i++) { ZPieceLo[i] = Next(); ZPieceHi[i] = Next(); }
            ZSideLo = Next(); ZSideHi = Next();
            for (int i = 0; i < 16; i++) { ZCastleLo[i] = Next(); ZCastleHi[i] = Next(); }
            for (int i = 0; i < 8; i++) { ZEpLo[i] = Next(); ZEpHi[i] = Next(); }
            for (int i = 0; i < 128; i++) CastleMask[i] = 15;
            CastleMask[0] = 13; CastleMask[4] = 12; CastleMask[7] = 14;
            CastleMask[112] = 7; CastleMask[116] = 3; CastleMask[119] = 11;
        }

        // position
        readonly int[] board = new int[128];
        int side, castle, ep = -1, half;
        readonly int[] kings = new int[2];
        int hashLo, hashHi;

        // undo stack
        int sp;
        readonly int[] uMove = new int[1024], uCap = new int[1024], uCastle = new int[1024], uEp = new int[1024], uHalf = new int[1024], uLo = new int[1024], uHi = new int[1024];

        // move lists, one slice per ply
        readonly int[] moves = new int[MaxPly * 256];
        readonly int[] scores = new int[MaxPly * 256];

        // transposition table
        readonly int ttMask;
        readonly int[] ttHi, ttMove;
        readonly short[] ttScore;
        readonly sbyte[] ttDepth, ttFlag;

        readonly int[] killers = new int[MaxPly * 2];
        readonly int[] history = new int[2 * 128 * 128];

        long nodes, nodeLimit, deadline;
        bool stopped;
        int rootBest;
        readonly Stopwatch clock = new Stopwatch();
        /// <summary>Set from another thread to stop the search (the game was left, a move was taken back).</summary>
        public volatile bool Cancel;

        public Kale(int ttBits = 18)
        {
            int size = 1 << ttBits;
            ttMask = size - 1;
            ttHi = new int[size]; ttMove = new int[size]; ttScore = new short[size]; ttDepth = new sbyte[size]; ttFlag = new sbyte[size];
            SetFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
        }

        /// <summary>Forgets everything learnt (table, killers, history).</summary>
        public void NewGame()
        {
            Array.Clear(ttHi, 0, ttHi.Length); Array.Clear(ttMove, 0, ttMove.Length); Array.Clear(ttScore, 0, ttScore.Length);
            Array.Clear(ttDepth, 0, ttDepth.Length); Array.Clear(ttFlag, 0, ttFlag.Length);
            Array.Clear(history, 0, history.Length);
            Array.Clear(killers, 0, killers.Length);
        }

        // ───────── position ─────────

        /// <summary>Sets the position from a FEN; false if it cannot be read.</summary>
        public bool SetFen(string fen)
        {
            Array.Clear(board, 0, 128);
            side = White; castle = 0; ep = -1; half = 0; sp = 0;
            kings[0] = kings[1] = -1;
            var parts = (fen ?? "").Trim().Split(new[] { ' ', '\t', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
            var rows = (parts.Length > 0 ? parts[0] : "").Split('/');
            if (rows.Length != 8) return false;
            for (int r = 0; r < 8; r++)
            {
                int file = 0;
                foreach (char ch in rows[r])
                {
                    if (ch >= '1' && ch <= '8') { file += ch - '0'; continue; }
                    int t = "pnbrqk".IndexOf(char.ToLowerInvariant(ch)) + 1;
                    if (t == 0 || file > 7) return false;
                    int color = char.IsLower(ch) ? Black : White;
                    int sq = (7 - r) * 16 + file;
                    board[sq] = t | (color << 3);
                    if (t == King) kings[color] = sq;
                    file++;
                }
                if (file != 8) return false;
            }
            if (kings[0] < 0 || kings[1] < 0) return false;
            side = parts.Length > 1 && parts[1] == "b" ? Black : White;
            string c = parts.Length > 2 ? parts[2] : "-";
            if (c.Contains("K") && board[4] == King && board[7] == Rook) castle |= 1;
            if (c.Contains("Q") && board[4] == King && board[0] == Rook) castle |= 2;
            if (c.Contains("k") && board[116] == (King | 8) && board[119] == (Rook | 8)) castle |= 4;
            if (c.Contains("q") && board[116] == (King | 8) && board[112] == (Rook | 8)) castle |= 8;
            string e = parts.Length > 3 ? parts[3] : "-";
            if (e.Length == 2 && e[0] >= 'a' && e[0] <= 'h' && (e[1] == '3' || e[1] == '6')) ep = (e[1] - '1') * 16 + (e[0] - 'a');
            int h = 0;
            if (parts.Length > 4 && int.TryParse(parts[4], out var hv)) h = hv;
            half = Math.Max(0, Math.Min(200, h));
            ComputeHash();
            return true;
        }

        void ComputeHash()
        {
            int lo = 0, hi = 0;
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = board[sq];
                if (p != 0) { lo ^= ZPieceLo[p * 128 + sq]; hi ^= ZPieceHi[p * 128 + sq]; }
            }
            if (side == Black) { lo ^= ZSideLo; hi ^= ZSideHi; }
            lo ^= ZCastleLo[castle]; hi ^= ZCastleHi[castle];
            if (ep >= 0) { lo ^= ZEpLo[ep & 7]; hi ^= ZEpHi[ep & 7]; }
            hashLo = lo; hashHi = hi;
        }

        /// <summary>The key of the current position (two 32-bit halves joined, for tests).</summary>
        public string Key() => unchecked((uint)hashHi).ToString("x") + ":" + unchecked((uint)hashLo).ToString("x");

        // ───────── attacks ─────────

        bool Attacked(int sq, int by)
        {
            var b = board;
            int c = by << 3;
            if (by == White)
            {
                int s = sq - 15; if ((s & 0x88) == 0 && b[s] == Pawn) return true;
                s = sq - 17; if ((s & 0x88) == 0 && b[s] == Pawn) return true;
            }
            else
            {
                int s = sq + 15; if ((s & 0x88) == 0 && b[s] == (Pawn | 8)) return true;
                s = sq + 17; if ((s & 0x88) == 0 && b[s] == (Pawn | 8)) return true;
            }
            for (int i = 0; i < 8; i++) { int s = sq + KnightD[i]; if ((s & 0x88) == 0 && b[s] == (Knight | c)) return true; }
            for (int i = 0; i < 8; i++) { int s = sq + KingD[i]; if ((s & 0x88) == 0 && b[s] == (King | c)) return true; }
            for (int i = 0; i < 4; i++)
            {
                int d = BishopD[i], s = sq + d;
                while ((s & 0x88) == 0)
                {
                    int p = b[s];
                    if (p != 0) { if (p == (Bishop | c) || p == (Queen | c)) return true; break; }
                    s += d;
                }
            }
            for (int i = 0; i < 4; i++)
            {
                int d = RookD[i], s = sq + d;
                while ((s & 0x88) == 0)
                {
                    int p = b[s];
                    if (p != 0) { if (p == (Rook | c) || p == (Queen | c)) return true; break; }
                    s += d;
                }
            }
            return false;
        }

        public bool InCheck() => Attacked(kings[side], side ^ 1);

        // ───────── move generation ─────────

        int Generate(int bas, bool quiet)
        {
            var b = board; var mv = moves;
            int us = side, them = us ^ 1;
            int n = bas;
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = b[sq];
                if (p == 0 || (p >> 3) != us) continue;
                int t = p & 7;
                if (t == Pawn)
                {
                    int fwd = us == White ? 16 : -16;
                    int startRank = us == White ? 1 : 6, lastRank = us == White ? 7 : 0;
                    int to = sq + fwd;
                    if ((to & 0x88) == 0 && b[to] == 0)
                    {
                        if ((to >> 4) == lastRank)
                        {
                            foreach (int pr in Promos) if (quiet || pr == Queen) mv[n++] = sq | (to << 7) | (pr << 14);
                        }
                        else if (quiet)
                        {
                            mv[n++] = sq | (to << 7);
                            int to2 = to + fwd;
                            if ((sq >> 4) == startRank && b[to2] == 0) mv[n++] = sq | (to2 << 7) | (FDouble << 17);
                        }
                    }
                    for (int k = 0; k < 2; k++)
                    {
                        int d = us == White ? (k == 0 ? 15 : 17) : (k == 0 ? -17 : -15);
                        int c = sq + d;
                        if ((c & 0x88) != 0) continue;
                        int q = b[c];
                        if (q != 0 && (q >> 3) == them)
                        {
                            if ((c >> 4) == lastRank) { foreach (int pr in Promos) mv[n++] = sq | (c << 7) | (pr << 14) | (FCapture << 17); }
                            else mv[n++] = sq | (c << 7) | (FCapture << 17);
                        }
                        else if (c == ep) mv[n++] = sq | (c << 7) | ((FCapture | FEp) << 17);
                    }
                    continue;
                }
                if (t == Knight || t == King)
                {
                    var ds = t == Knight ? KnightD : KingD;
                    for (int i = 0; i < 8; i++)
                    {
                        int to = sq + ds[i];
                        if ((to & 0x88) != 0) continue;
                        int q = b[to];
                        if (q == 0) { if (quiet) mv[n++] = sq | (to << 7); }
                        else if ((q >> 3) == them) mv[n++] = sq | (to << 7) | (FCapture << 17);
                    }
                    if (t == King && quiet)
                    {
                        if (us == White && sq == 4)
                        {
                            if ((castle & 1) != 0 && b[5] == 0 && b[6] == 0 && !Attacked(4, them) && !Attacked(5, them)) mv[n++] = 4 | (6 << 7) | (FCastle << 17);
                            if ((castle & 2) != 0 && b[3] == 0 && b[2] == 0 && b[1] == 0 && !Attacked(4, them) && !Attacked(3, them)) mv[n++] = 4 | (2 << 7) | (FCastle << 17);
                        }
                        else if (us == Black && sq == 116)
                        {
                            if ((castle & 4) != 0 && b[117] == 0 && b[118] == 0 && !Attacked(116, them) && !Attacked(117, them)) mv[n++] = 116 | (118 << 7) | (FCastle << 17);
                            if ((castle & 8) != 0 && b[115] == 0 && b[114] == 0 && b[113] == 0 && !Attacked(116, them) && !Attacked(115, them)) mv[n++] = 116 | (114 << 7) | (FCastle << 17);
                        }
                    }
                    continue;
                }
                var dirs = t == Bishop ? BishopD : t == Rook ? RookD : KingD;
                for (int i = 0; i < dirs.Length; i++)
                {
                    int d = dirs[i], to = sq + d;
                    while ((to & 0x88) == 0)
                    {
                        int q = b[to];
                        if (q == 0) { if (quiet) mv[n++] = sq | (to << 7); }
                        else { if ((q >> 3) == them) mv[n++] = sq | (to << 7) | (FCapture << 17); break; }
                        to += d;
                    }
                }
            }
            return n - bas;
        }

        // ───────── make / unmake ─────────

        static void RookSquares(int to, out int rf, out int rt)
        {
            if (to == 6) { rf = 7; rt = 5; } else if (to == 2) { rf = 0; rt = 3; } else if (to == 118) { rf = 119; rt = 117; } else { rf = 112; rt = 115; }
        }

        bool Make(int m)
        {
            var b = board;
            int from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
            int piece = b[from], us = side;
            int i = sp++;
            uMove[i] = m; uCastle[i] = castle; uEp[i] = ep; uHalf[i] = half; uLo[i] = hashLo; uHi[i] = hashHi;
            int lo = hashLo, hi = hashHi;
            int cap = 0;
            if ((flags & FEp) != 0)
            {
                int cs = to + (us == White ? -16 : 16);
                cap = b[cs]; b[cs] = 0;
                lo ^= ZPieceLo[cap * 128 + cs]; hi ^= ZPieceHi[cap * 128 + cs];
            }
            else if ((flags & FCapture) != 0)
            {
                cap = b[to];
                lo ^= ZPieceLo[cap * 128 + to]; hi ^= ZPieceHi[cap * 128 + to];
            }
            uCap[i] = cap;
            int placed = promo != 0 ? promo | (us << 3) : piece;
            b[from] = 0; b[to] = placed;
            lo ^= ZPieceLo[piece * 128 + from] ^ ZPieceLo[placed * 128 + to];
            hi ^= ZPieceHi[piece * 128 + from] ^ ZPieceHi[placed * 128 + to];
            if ((flags & FCastle) != 0)
            {
                RookSquares(to, out int rf, out int rt);
                int r = b[rf]; b[rf] = 0; b[rt] = r;
                lo ^= ZPieceLo[r * 128 + rf] ^ ZPieceLo[r * 128 + rt];
                hi ^= ZPieceHi[r * 128 + rf] ^ ZPieceHi[r * 128 + rt];
            }
            if ((piece & 7) == King) kings[us] = to;
            lo ^= ZCastleLo[castle]; hi ^= ZCastleHi[castle];
            castle &= CastleMask[from] & CastleMask[to];
            lo ^= ZCastleLo[castle]; hi ^= ZCastleHi[castle];
            if (ep >= 0) { lo ^= ZEpLo[ep & 7]; hi ^= ZEpHi[ep & 7]; }
            ep = (flags & FDouble) != 0 ? (from + to) >> 1 : -1;
            if (ep >= 0) { lo ^= ZEpLo[ep & 7]; hi ^= ZEpHi[ep & 7]; }
            half = (piece & 7) == Pawn || cap != 0 ? 0 : half + 1;
            side = us ^ 1;
            lo ^= ZSideLo; hi ^= ZSideHi;
            hashLo = lo; hashHi = hi;
            if (Attacked(kings[us], us ^ 1)) { Unmake(); return false; }
            return true;
        }

        void Unmake()
        {
            int i = --sp;
            int m = uMove[i];
            var b = board;
            int from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
            int us = side ^ 1;
            side = us;
            int moved = b[to];
            b[from] = promo != 0 ? Pawn | (us << 3) : moved;
            b[to] = 0;
            int cap = uCap[i];
            if ((flags & FEp) != 0) b[to + (us == White ? -16 : 16)] = cap;
            else if (cap != 0) b[to] = cap;
            if ((flags & FCastle) != 0)
            {
                RookSquares(to, out int rf, out int rt);
                b[rf] = b[rt]; b[rt] = 0;
            }
            if ((moved & 7) == King) kings[us] = from;
            castle = uCastle[i]; ep = uEp[i]; half = uHalf[i];
            hashLo = uLo[i]; hashHi = uHi[i];
        }

        void MakeNull()
        {
            int i = sp++;
            uMove[i] = 0; uCap[i] = 0; uCastle[i] = castle; uEp[i] = ep; uHalf[i] = half; uLo[i] = hashLo; uHi[i] = hashHi;
            if (ep >= 0) { hashLo ^= ZEpLo[ep & 7]; hashHi ^= ZEpHi[ep & 7]; }
            ep = -1;
            half = 0;   // a null move ends the repetition chain
            side ^= 1;
            hashLo ^= ZSideLo; hashHi ^= ZSideHi;
        }

        void UnmakeNull()
        {
            int i = --sp;
            side ^= 1;
            ep = uEp[i]; half = uHalf[i];
            hashLo = uLo[i]; hashHi = uHi[i];
        }

        // ───────── perft and legal moves ─────────

        public long Perft(int depth, int ply = 0)
        {
            if (depth == 0) return 1;
            int bas = ply * 256;
            int n = Generate(bas, true);
            long total = 0;
            for (int k = 0; k < n; k++)
            {
                if (!Make(moves[bas + k])) continue;
                total += Perft(depth - 1, ply + 1);
                Unmake();
            }
            return total;
        }

        List<int> Legal()
        {
            int n = Generate(0, true);
            var list = new List<int>();
            for (int k = 0; k < n; k++)
            {
                int m = moves[k];
                if (!Make(m)) continue;
                Unmake();
                list.Add(m);
            }
            return list;
        }

        /// <summary>The legal moves (UCI), in generation order.</summary>
        public List<string> LegalMoves() { var l = new List<string>(); foreach (int m in Legal()) l.Add(Uci(m)); return l; }

        // ───────── can anyone still mate? (dead positions, FIDE 5.2.2 / 6.9) ─────────

        /// <summary>
        /// Which sides can still give checkmate by some series of legal moves? Same walk as the web game's
        /// <c>Kale.mateReach</c>: breadth first over every position reachable without a pawn move or a capture
        /// (such moves are reversible, so that is everything the game can still become while its material and
        /// pawns stay). A mate found proves that side can mate; a walk that ends without ever meeting a pawn
        /// move or capture proves a side with no mate in it never can. A pawn move or capture anywhere, or more
        /// than <paramref name="cap"/> positions, leaves it open. Returns (white, black): true / false / null.
        /// </summary>
        public (bool? White, bool? Black) MateReach(int cap)
        {
            var b = board;
            bool?[] found = { null, null };
            var code = new List<int>();
            var curList = new List<int>();
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = b[sq];
                if (p != 0 && (p & 7) != Pawn) { code.Add(p); curList.Add(sq); }
            }
            int n = code.Count, w = n + 2;
            var cur = curList.ToArray();
            var rootSquares = curList.ToArray();
            var states = new byte[(cap + 1) * w];
            int size = 1;
            while (size < cap * 2) size <<= 1;
            int mask = size - 1;
            var seenLo = new int[size]; var seenHi = new int[size]; var used = new bool[size];
            bool Insert(int lo, int hi)
            {
                int i = lo & mask;
                while (used[i])
                {
                    if (seenLo[i] == lo && seenHi[i] == hi) return false;
                    i = (i + 1) & mask;
                }
                used[i] = true; seenLo[i] = lo; seenHi[i] = hi;
                return true;
            }
            int rSide = side, rCastle = castle, rEp = ep, rHalf = half, rSp = sp, rLo = hashLo, rHi = hashHi;
            states[0] = (byte)side; states[1] = (byte)castle;
            for (int j = 0; j < n; j++) states[2 + j] = (byte)cur[j];
            Insert(hashLo, hashHi);
            int count = 1;
            bool open = false;
            var next = new int[n];
            for (int s = 0; s < count && !open; s++)
            {
                if (s > 0)
                {
                    for (int j = 0; j < n; j++) b[cur[j]] = 0;
                    int o = s * w;
                    for (int j = 0; j < n; j++)
                    {
                        int sq = states[o + 2 + j];
                        cur[j] = sq; b[sq] = code[j];
                        if ((code[j] & 7) == King) kings[code[j] >> 3] = sq;
                    }
                    side = states[o]; castle = states[o + 1]; ep = -1;
                    ComputeHash();
                }
                int total = Generate(0, true);
                bool legal = false;
                for (int k = 0; k < total; k++)
                {
                    int m = moves[k];
                    int from = m & 127, to = (m >> 7) & 127, flags = m >> 17;
                    bool pawn = (b[from] & 7) == Pawn;
                    if (!Make(m)) continue;
                    legal = true;
                    if (pawn || (flags & FCapture) != 0) { Unmake(); open = true; break; }
                    if (Insert(hashLo, hashHi))
                    {
                        if (count > cap) { Unmake(); open = true; break; }
                        for (int j = 0; j < n; j++) next[j] = cur[j] == from ? to : cur[j];
                        if ((flags & FCastle) != 0)
                        {
                            int rf = to == 6 ? 7 : to == 2 ? 0 : to == 118 ? 119 : 112;
                            int rt = to == 6 ? 5 : to == 2 ? 3 : to == 118 ? 117 : 115;
                            for (int j = 0; j < n; j++) if (next[j] == rf && (code[j] & 7) == Rook) next[j] = rt;
                        }
                        int o = count * w;
                        states[o] = (byte)side; states[o + 1] = (byte)castle;
                        for (int j = 0; j < n; j++) states[o + 2 + j] = (byte)next[j];
                        count++;
                    }
                    Unmake();
                }
                if (open) break;
                if (!legal && InCheck())
                {
                    found[side ^ 1] = true;
                    if (found[0] == true && found[1] == true) break;
                }
            }
            // put the starting position back
            for (int j = 0; j < n; j++) b[cur[j]] = 0;
            for (int j = 0; j < n; j++)
            {
                b[rootSquares[j]] = code[j];
                if ((code[j] & 7) == King) kings[code[j] >> 3] = rootSquares[j];
            }
            side = rSide; castle = rCastle; ep = rEp; half = rHalf; sp = rSp; hashLo = rLo; hashHi = rHi;
            bool? rest = open ? (bool?)null : false;
            return (found[0] ?? rest, found[1] ?? rest);
        }

        // ───────── evaluation ─────────

        /// <summary>Static evaluation from the side to move, centipawns.</summary>
        public int Evaluate()
        {
            var b = board;
            int mg = 0, eg = 0, phase = 0, wBishops = 0, bBishops = 0;
            var wPawns = new int[8]; var bPawns = new int[8];
            var wMin = new int[8]; var bMax = new int[8];
            for (int f = 0; f < 8; f++) { wMin[f] = 8; bMax[f] = -1; }
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = b[sq];
                if (p == Pawn) { int f = sq & 7, r = sq >> 4; wPawns[f]++; if (r < wMin[f]) wMin[f] = r; }
                else if (p == (Pawn | 8)) { int f = sq & 7, r = sq >> 4; bPawns[f]++; if (r > bMax[f]) bMax[f] = r; }
            }

            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = b[sq];
                if (p == 0) continue;
                int t = p & 7, color = p >> 3, sign = color == White ? 1 : -1;
                int file = sq & 7, rank = sq >> 4;
                int idx = color == White ? (7 - rank) * 8 + file : rank * 8 + file;
                int m = MgValue[t] + PstMg[t][idx];
                int e = EgValue[t] + PstEg[t][idx];
                phase += PhaseW[t];
                if (t == Pawn)
                {
                    var own = color == White ? wPawns : bPawns;
                    if (own[file] > 1) { m -= 10; e -= 20; }
                    int left = file > 0 ? own[file - 1] : 0, right = file < 7 ? own[file + 1] : 0;
                    if (left == 0 && right == 0) { m -= 12; e -= 15; }
                    bool passed = true;
                    for (int f = file - 1; f <= file + 1; f++)
                    {
                        if (f < 0 || f > 7) continue;
                        if (color == White ? bMax[f] > rank : wMin[f] < rank) { passed = false; break; }
                    }
                    if (passed)
                    {
                        int rel = color == White ? rank : 7 - rank;
                        m += PassedMg[rel]; e += PassedEg[rel];
                    }
                }
                else if (t == Knight)
                {
                    int mob = 0;
                    for (int i = 0; i < 8; i++) { int s = sq + KnightD[i]; if ((s & 0x88) == 0 && (b[s] == 0 || (b[s] >> 3) != color)) mob++; }
                    m += (mob - 4) * 4; e += (mob - 4) * 4;
                }
                else if (t == Bishop || t == Rook || t == Queen)
                {
                    if (t == Bishop) { if (color == White) wBishops++; else bBishops++; }
                    var dirs = t == Bishop ? BishopD : t == Rook ? RookD : KingD;
                    int mob = 0;
                    for (int i = 0; i < dirs.Length; i++)
                    {
                        int s = sq + dirs[i];
                        while ((s & 0x88) == 0)
                        {
                            int q = b[s];
                            if (q != 0) { if ((q >> 3) != color) mob++; break; }
                            mob++;
                            s += dirs[i];
                        }
                    }
                    if (t == Bishop) { m += (mob - 7) * 5; e += (mob - 7) * 5; }
                    else if (t == Rook)
                    {
                        m += (mob - 7) * 2; e += (mob - 7) * 4;
                        var own = color == White ? wPawns : bPawns; var opp = color == White ? bPawns : wPawns;
                        if (own[file] == 0) { if (opp[file] == 0) { m += 25; e += 10; } else { m += 12; e += 6; } }
                    }
                    else { m += mob - 14; e += (mob - 14) * 2; }
                }
                else if (t == King)
                {
                    int fwd = color == White ? 16 : -16;
                    int homeRank = color == White ? 0 : 7;
                    if (rank == homeRank && (file <= 2 || file >= 5))
                    {
                        for (int f = file - 1; f <= file + 1; f++)
                        {
                            if (f < 0 || f > 7) continue;
                            int s1 = sq + fwd + (f - file), s2 = s1 + fwd;
                            int pawn = Pawn | (color << 3);
                            if (b[s1] == pawn) m += 12;
                            else if ((s2 & 0x88) == 0 && b[s2] == pawn) m += 6;
                            else m -= 12;
                            var own = color == White ? wPawns : bPawns;
                            if (own[f] == 0) m -= 10;
                        }
                    }
                }
                mg += sign * m; eg += sign * e;
            }
            if (wBishops >= 2) { mg += 30; eg += 50; }
            if (bBishops >= 2) { mg -= 30; eg -= 50; }
            mg += side == White ? 10 : -10;
            if (phase > 24) phase = 24;
            int score = (mg * phase + eg * (24 - phase)) / 24;
            if (score > 0 && Pawnless(White) && Material(White) - Material(Black) < 400) score /= 8;
            else if (score < 0 && Pawnless(Black) && Material(Black) - Material(White) < 400) score /= 8;
            return side == White ? score : -score;
        }

        bool Pawnless(int color)
        {
            int pawn = Pawn | (color << 3);
            for (int sq = 0; sq < 128; sq++) { if ((sq & 0x88) != 0) { sq += 7; continue; } if (board[sq] == pawn) return false; }
            return true;
        }

        int Material(int color)
        {
            int v = 0;
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = board[sq];
                if (p != 0 && (p >> 3) == color) v += MgValue[p & 7];
            }
            return v;
        }

        bool Insufficient()
        {
            int minors = 0;
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int t = board[sq] & 7;
                if (t == Pawn || t == Rook || t == Queen) return false;
                if (t == Knight || t == Bishop) minors++;
            }
            return minors <= 1;
        }

        bool HasPieces(int color)
        {
            for (int sq = 0; sq < 128; sq++)
            {
                if ((sq & 0x88) != 0) { sq += 7; continue; }
                int p = board[sq];
                if (p != 0 && (p >> 3) == color) { int t = p & 7; if (t != Pawn && t != King) return true; }
            }
            return false;
        }

        bool Repetition()
        {
            int stop = Math.Max(0, sp - half);
            for (int i = sp - 2; i >= stop; i -= 2) if (uLo[i] == hashLo && uHi[i] == hashHi) return true;
            return false;
        }

        // ───────── search ─────────

        void CheckLimits()
        {
            if ((nodes & 1023) != 0) return;
            if (Cancel) stopped = true;
            else if (nodeLimit > 0 && nodes >= nodeLimit) stopped = true;
            else if (deadline > 0 && clock.ElapsedMilliseconds >= deadline) stopped = true;
        }

        void ScoreMoves(int bas, int n, int ttMv, int ply)
        {
            var b = board; var mv = moves; var sc = scores;
            int k1 = killers[ply * 2], k2 = killers[ply * 2 + 1];
            for (int k = bas; k < bas + n; k++)
            {
                int m = mv[k];
                if (m == ttMv) { sc[k] = 2000000; continue; }
                int from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
                if ((flags & FCapture) != 0)
                {
                    int victim = (flags & FEp) != 0 ? Pawn : b[to] & 7;
                    sc[k] = 1000000 + OrderValue[victim] * 8 - (b[from] & 7) + (promo == Queen ? 5000 : 0);
                }
                else if (promo == Queen) sc[k] = 950000;
                else if (m == k1) sc[k] = 900000;
                else if (m == k2) sc[k] = 890000;
                else if (promo != 0) sc[k] = -100000 + promo;
                else sc[k] = history[(side * 128 + from) * 128 + to];
            }
        }

        int Pick(int k, int end)
        {
            var mv = moves; var sc = scores;
            int best = k;
            for (int j = k + 1; j < end; j++) if (sc[j] > sc[best]) best = j;
            if (best != k)
            {
                int m = mv[k]; mv[k] = mv[best]; mv[best] = m;
                int s = sc[k]; sc[k] = sc[best]; sc[best] = s;
            }
            return mv[k];
        }

        int Quiesce(int alpha, int beta, int ply)
        {
            nodes++;
            CheckLimits();
            if (stopped) return 0;
            if (ply >= MaxPly - 1) return Evaluate();
            bool inCheck = InCheck();
            int best = -Inf, stand = 0;
            if (!inCheck)
            {
                stand = Evaluate();
                if (stand >= beta) return stand;
                if (stand > alpha) alpha = stand;
                best = stand;
            }
            int bas = ply * 256;
            int n = Generate(bas, inCheck);
            ScoreMoves(bas, n, 0, ply);
            int legal = 0;
            for (int k = bas; k < bas + n; k++)
            {
                int m = Pick(k, bas + n);
                int flags = m >> 17;
                if (!inCheck && (flags & FCapture) != 0 && ((m >> 14) & 7) == 0)
                {
                    int victim = (flags & FEp) != 0 ? Pawn : board[(m >> 7) & 127] & 7;
                    if (stand + OrderValue[victim] + 200 < alpha) continue;   // delta pruning
                }
                if (!Make(m)) continue;
                legal++;
                int score = -Quiesce(-beta, -alpha, ply + 1);
                Unmake();
                if (stopped) return 0;
                if (score > best)
                {
                    best = score;
                    if (score > alpha) { alpha = score; if (score >= beta) return score; }
                }
            }
            if (inCheck && legal == 0) return -Mate + ply;
            return best;
        }

        int Search(int depth, int alpha, int beta, int ply, bool allowNull)
        {
            bool pv = beta - alpha > 1;
            if (ply > 0)
            {
                if (half >= 100 || Repetition() || Insufficient()) return 0;
                int ma = Math.Max(alpha, -Mate + ply), mb = Math.Min(beta, Mate - ply - 1);
                if (ma >= mb) return ma;
                alpha = ma; beta = mb;
                if (ply >= MaxPly - 1) return Evaluate();
            }
            bool inCheck = InCheck();
            if (inCheck) depth++;
            if (depth <= 0) return Quiesce(alpha, beta, ply);
            nodes++;
            CheckLimits();
            if (stopped) return 0;

            int slot = hashLo & ttMask;
            int ttMv = 0;
            if (ttHi[slot] == hashHi && ttFlag[slot] != 0)
            {
                ttMv = ttMove[slot];
                if (ply > 0 && !pv && ttDepth[slot] >= depth)
                {
                    int s = ttScore[slot];
                    if (s > MateBound) s -= ply; else if (s < -MateBound) s += ply;
                    int f = ttFlag[slot];
                    if (f == 1 || (f == 2 && s >= beta) || (f == 3 && s <= alpha)) return s;
                }
            }

            if (!inCheck && !pv && ply > 0)
            {
                int ev = Evaluate();
                if (depth <= 3 && ev - 120 * depth >= beta && Math.Abs(beta) < MateBound) return ev;
                if (allowNull && depth >= 3 && ev >= beta && HasPieces(side))
                {
                    int r = depth >= 6 ? 3 : 2;
                    MakeNull();
                    int s = -Search(depth - 1 - r, -beta, -beta + 1, ply + 1, false);
                    UnmakeNull();
                    if (stopped) return 0;
                    if (s >= beta) return s >= MateBound ? beta : s;
                }
            }

            int bas = ply * 256;
            int n = Generate(bas, true);
            ScoreMoves(bas, n, ttMv, ply);
            int alpha0 = alpha;
            int best = -Inf, bestMove = 0, legal = 0;
            for (int k = bas; k < bas + n; k++)
            {
                int m = Pick(k, bas + n);
                if (!Make(m)) continue;
                legal++;
                int flags = m >> 17;
                bool quiet = (flags & FCapture) == 0 && ((m >> 14) & 7) == 0;
                bool givesCheck = InCheck();
                int score;
                if (legal == 1) score = -Search(depth - 1, -beta, -alpha, ply + 1, true);
                else
                {
                    int r = 0;
                    if (depth >= 3 && legal > 3 && quiet && !inCheck && !givesCheck) r = legal > 8 && depth >= 6 ? 2 : 1;
                    score = -Search(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
                    if (score > alpha && r > 0) score = -Search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
                    if (score > alpha && score < beta) score = -Search(depth - 1, -beta, -alpha, ply + 1, true);
                }
                Unmake();
                if (stopped) return 0;
                if (score > best)
                {
                    best = score; bestMove = m;
                    if (ply == 0) rootBest = m;
                    if (score > alpha)
                    {
                        alpha = score;
                        if (score >= beta)
                        {
                            if (quiet)
                            {
                                if (killers[ply * 2] != m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
                                int h = (side * 128 + (m & 127)) * 128 + ((m >> 7) & 127);
                                history[h] += depth * depth;
                                if (history[h] > 800000) for (int i = 0; i < history.Length; i++) history[i] >>= 1;
                            }
                            break;
                        }
                    }
                }
            }
            if (legal == 0) return inCheck ? -Mate + ply : 0;

            if (ttHi[slot] != hashHi || depth >= ttDepth[slot] || ttFlag[slot] == 0)
            {
                int s = best;
                if (s > MateBound) s += ply; else if (s < -MateBound) s -= ply;
                ttHi[slot] = hashHi;
                ttMove[slot] = bestMove;
                ttScore[slot] = (short)s;
                ttDepth[slot] = (sbyte)(depth > 127 ? 127 : depth);
                ttFlag[slot] = (sbyte)(best >= beta ? 2 : best > alpha0 ? 1 : 3);
            }
            return best;
        }

        void Begin(int timeMs, long nodeCap)
        {
            nodes = 0;
            stopped = false;
            nodeLimit = nodeCap;
            deadline = timeMs > 0 ? timeMs : 0;
            clock.Restart();
            Array.Clear(killers, 0, killers.Length);
        }

        /// <summary>The best move for the current position within the limits (0 = no limit).</summary>
        public KaleResult Think(int depth = 64, int timeMs = 0, long nodeCap = 0)
        {
            int maxDepth = Math.Max(1, Math.Min(64, depth));
            Begin(timeMs, nodeCap);
            var roots = Legal();
            if (roots.Count == 0) return new KaleResult { Move = null, Score = InCheck() ? -Mate : 0, MateIn = InCheck() ? 0 : (int?)null };
            int bestMove = 0, bestScore = 0, done = 0;
            for (int d = 1; d <= maxDepth; d++)
            {
                rootBest = 0;
                int s = Search(d, -Inf, Inf, 0, false);
                if (stopped && d > 1) break;
                if (rootBest != 0) { bestMove = rootBest; bestScore = s; done = d; }
                if (stopped) break;
                if (Math.Abs(s) > MateBound && d >= 2 && Mate - Math.Abs(s) < d) break;
            }
            if (bestMove == 0) bestMove = roots[0];
            return Result(bestMove, bestScore, done);
        }

        KaleResult Result(int m, int score, int depth)
        {
            int? mate = null;
            if (Math.Abs(score) > MateBound)
            {
                int plies = Mate - Math.Abs(score);
                mate = score > 0 ? (plies + 1) >> 1 : -((plies + 1) >> 1);
            }
            return new KaleResult { Move = m != 0 ? Uci(m) : null, Score = score, MateIn = mate, Depth = depth, Nodes = nodes };
        }

        List<(int m, int s)> RootScores(int depth)
        {
            var outList = new List<(int, int)>();
            int n = Generate(0, true);
            var list = new int[n];
            Array.Copy(moves, 0, list, 0, n);
            foreach (int m in list)
            {
                if (!Make(m)) continue;
                int s = -Search(depth - 1, -Inf, Inf, 1, true);
                Unmake();
                outList.Add((m, s));
                if (stopped) break;
            }
            return outList;
        }

        /// <summary>The move a level (1–8) plays; <paramref name="timeMs"/> &gt; 0 caps the search of the full-strength levels.</summary>
        public KaleResult Choose(string fen, int level, int seed, int timeMs = 0)
        {
            if (!SetFen(fen)) return new KaleResult();
            var lv = Levels[Math.Max(1, Math.Min(8, level))];
            if (lv.Noise == 0) return Think(lv.Depth, timeMs > 0 ? timeMs : lv.TimeMs);
            Begin(0, 3000000);
            var scored = new List<(int m, int s)>();
            for (int d = 1; d <= lv.Depth; d++)
            {
                var s = RootScores(d);
                if (stopped && scored.Count > 0) break;
                scored = s;
                if (stopped) break;
            }
            if (scored.Count == 0) return new KaleResult { Move = null, Score = InCheck() ? -Mate : 0, Nodes = nodes };
            var rng = new KaleRandom(seed);
            int pickMove = scored[0].m, pickScore = scored[0].s, pickKey = -Inf * 4;
            foreach (var (m, s) in scored)
            {
                // a mate in hand is never thrown away, and a mate against is never walked into on purpose
                int key = Math.Abs(s) > MateBound ? s * 2 : s + rng.Spread(lv.Noise);
                if (key > pickKey) { pickKey = key; pickMove = m; pickScore = s; }
            }
            return Result(pickMove, pickScore, lv.Depth);
        }

        /// <summary>Full strength within the limits (hints and analysis).</summary>
        public KaleResult Best(string fen, int depth = 64, int timeMs = 0, long nodeCap = 0)
        {
            if (!SetFen(fen)) return new KaleResult();
            return Think(depth, timeMs, nodeCap);
        }

        static string Uci(int m)
        {
            int from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
            string Sqn(int s) => ((char)('a' + (s & 7))).ToString() + (char)('1' + (s >> 4));
            return Sqn(from) + Sqn(to) + (promo != 0 ? " pnbrq"[promo].ToString() : "");
        }
    }
}
