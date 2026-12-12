// Chess rules engine (no Unity dependency, so it is also built and tested outside Unity).
// Squares are 0..63 with a1 = 0, h1 = 7, a8 = 56. Pieces: 0 empty, white 1..6, black 9..14.
using System;
using System.Collections.Generic;
using System.Text;

namespace ChessCiv.Core
{
    public enum PieceType { None = 0, Pawn = 1, Knight = 2, Bishop = 3, Rook = 4, Queen = 5, King = 6 }
    public enum Side { White = 0, Black = 1 }

    public enum GameOverReason { None, Checkmate, Stalemate, InsufficientMaterial, FivefoldRepetition, SeventyFiveMoves, ThreefoldRepetition, FiftyMoves, DeadPosition }

    public static class Piece
    {
        public const int BlackBit = 8;
        public static int Make(Side s, PieceType t) => (int)t | (s == Side.Black ? BlackBit : 0);
        public static PieceType Type(int p) => (PieceType)(p & 7);
        public static Side SideOf(int p) => (p & BlackBit) != 0 ? Side.Black : Side.White;
        public static Side Other(Side s) => s == Side.White ? Side.Black : Side.White;
        public static char Letter(PieceType t) => " PNBRQK"[(int)t];
    }

    [Flags]
    public enum MoveFlags { None = 0, Capture = 1, EnPassant = 2, Castle = 4, DoublePush = 8, Promotion = 16 }

    public struct Move : IEquatable<Move>
    {
        public int From, To;
        public PieceType Promotion;
        public MoveFlags Flags;
        public int Piece, Captured;

        public bool IsCapture => (Flags & MoveFlags.Capture) != 0;
        public bool Equals(Move o) => From == o.From && To == o.To && Promotion == o.Promotion;
        public override bool Equals(object obj) => obj is Move m && Equals(m);
        public override int GetHashCode() => From | (To << 6) | ((int)Promotion << 12);
        public string Uci => Sq.Name(From) + Sq.Name(To) + (Promotion != PieceType.None ? char.ToLower(Piece_Letter(Promotion)).ToString() : "");
        static char Piece_Letter(PieceType t) => ChessCiv.Core.Piece.Letter(t);
        public override string ToString() => Uci;
    }

    public static class Sq
    {
        public static int File(int s) => s & 7;
        public static int Rank(int s) => s >> 3;
        public static string Name(int s) => ((char)('a' + File(s))).ToString() + (char)('1' + Rank(s));
        public static int Parse(string n) => (n[0] - 'a') + (n[1] - '1') * 8;
        public static bool IsLight(int s) => ((File(s) + Rank(s)) & 1) == 1;
    }

    /// <summary>A move as it was played (for history, sounds and the board animation).</summary>
    public class PlayedMove
    {
        public Move Move;
        public string San;
        public Side Side;
        public PieceType PieceType, CapturedType, PromotionType;
        public int CapturedSquare = -1;
        public int RookFrom = -1, RookTo = -1;
        public bool IsCheck;
    }

    public class ChessBoard
    {
        public const string StartFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

        readonly int[] sq = new int[64];
        public Side Turn { get; private set; }
        public int Castling { get; private set; }            // 1 K, 2 Q, 4 k, 8 q
        public int EnPassant { get; private set; } = -1;
        public int HalfmoveClock { get; private set; }
        public int FullmoveNumber { get; private set; } = 1;

        struct Undo { public Move Move; public int Castling, EnPassant, Halfmove, Fullmove; public ulong Key; }
        readonly List<Undo> undo = new List<Undo>();
        readonly List<PlayedMove> played = new List<PlayedMove>();
        readonly Dictionary<ulong, int> repetitions = new Dictionary<ulong, int>();
        public ulong Key { get; private set; }

        static readonly ulong[,] Z = new ulong[15, 64];
        static readonly ulong[] ZCastle = new ulong[16];
        static readonly ulong[] ZEp = new ulong[8];
        static readonly ulong ZSide;
        static ChessBoard()
        {
            var r = new Random(20240607);
            ulong Next() { var b = new byte[8]; r.NextBytes(b); return BitConverter.ToUInt64(b, 0); }
            for (int p = 0; p < 15; p++) for (int s = 0; s < 64; s++) Z[p, s] = Next();
            for (int i = 0; i < 16; i++) ZCastle[i] = Next();
            for (int i = 0; i < 8; i++) ZEp[i] = Next();
            ZSide = Next();
        }

        public ChessBoard(string fen = StartFen) { Load(fen); }

        public ChessBoard Clone()
        {
            var b = new ChessBoard(Fen());
            return b;
        }

        public int this[int square] => sq[square];
        public IReadOnlyList<PlayedMove> History => played;

        // ───────── FEN ─────────
        public void Load(string fen)
        {
            Array.Clear(sq, 0, 64);
            undo.Clear(); played.Clear(); repetitions.Clear();
            var parts = fen.Trim().Split(' ');
            int rank = 7, file = 0;
            foreach (char c in parts[0])
            {
                if (c == '/') { rank--; file = 0; continue; }
                if (char.IsDigit(c)) { file += c - '0'; continue; }
                var side = char.IsUpper(c) ? Side.White : Side.Black;
                var t = "pnbrqk".IndexOf(char.ToLower(c)) + 1;
                sq[rank * 8 + file] = Piece.Make(side, (PieceType)t);
                file++;
            }
            Turn = parts.Length > 1 && parts[1] == "b" ? Side.Black : Side.White;
            Castling = 0;
            if (parts.Length > 2)
                foreach (char c in parts[2])
                    Castling |= c == 'K' ? 1 : c == 'Q' ? 2 : c == 'k' ? 4 : c == 'q' ? 8 : 0;
            EnPassant = parts.Length > 3 && parts[3] != "-" ? Sq.Parse(parts[3]) : -1;
            HalfmoveClock = parts.Length > 4 ? int.Parse(parts[4]) : 0;
            FullmoveNumber = parts.Length > 5 ? int.Parse(parts[5]) : 1;
            Key = ComputeKey();
            repetitions[Key] = 1;
        }

        public string Fen()
        {
            var b = new StringBuilder();
            for (int r = 7; r >= 0; r--)
            {
                int empty = 0;
                for (int f = 0; f < 8; f++)
                {
                    int p = sq[r * 8 + f];
                    if (p == 0) { empty++; continue; }
                    if (empty > 0) { b.Append(empty); empty = 0; }
                    char l = Piece.Letter(Piece.Type(p));
                    b.Append(Piece.SideOf(p) == Side.White ? l : char.ToLower(l));
                }
                if (empty > 0) b.Append(empty);
                if (r > 0) b.Append('/');
            }
            b.Append(Turn == Side.White ? " w " : " b ");
            string c = (Castling & 1) != 0 ? "K" : "";
            c += (Castling & 2) != 0 ? "Q" : ""; c += (Castling & 4) != 0 ? "k" : ""; c += (Castling & 8) != 0 ? "q" : "";
            b.Append(c.Length > 0 ? c : "-").Append(' ');
            b.Append(EnPassant >= 0 ? Sq.Name(EnPassant) : "-");
            b.Append(' ').Append(HalfmoveClock).Append(' ').Append(FullmoveNumber);
            return b.ToString();
        }

        ulong ComputeKey()
        {
            ulong k = 0;
            for (int s = 0; s < 64; s++) if (sq[s] != 0) k ^= Z[sq[s], s];
            k ^= ZCastle[Castling];
            if (EnPassant >= 0) k ^= ZEp[Sq.File(EnPassant)];
            if (Turn == Side.Black) k ^= ZSide;
            return k;
        }

        // ───────── attacks ─────────
        static readonly int[] KnightD = { 17, 15, 10, 6, -6, -10, -15, -17 };
        static readonly int[] KingD = { 1, -1, 8, -8, 9, 7, -7, -9 };
        static readonly int[] RookDir = { 1, -1, 8, -8 };
        static readonly int[] BishopDir = { 9, 7, -7, -9 };

        static bool Step(int from, int to) => to >= 0 && to < 64 && Math.Abs(Sq.File(from) - Sq.File(to)) <= 2;

        public bool IsAttacked(int s, Side by)
        {
            int pawn = Piece.Make(by, PieceType.Pawn);
            int dir = by == Side.White ? -8 : 8;
            foreach (int df in new[] { -1, 1 })
            {
                int f = Sq.File(s) + df, t = s + dir + df;
                if (f >= 0 && f < 8 && t >= 0 && t < 64 && sq[t] == pawn) return true;
            }
            int knight = Piece.Make(by, PieceType.Knight);
            foreach (int d in KnightD) { int t = s + d; if (Step(s, t) && sq[t] == knight) return true; }
            int king = Piece.Make(by, PieceType.King);
            foreach (int d in KingD) { int t = s + d; if (t >= 0 && t < 64 && Math.Abs(Sq.File(s) - Sq.File(t)) <= 1 && sq[t] == king) return true; }
            int rook = Piece.Make(by, PieceType.Rook), bishop = Piece.Make(by, PieceType.Bishop), queen = Piece.Make(by, PieceType.Queen);
            foreach (int d in RookDir) if (Ray(s, d, rook, queen)) return true;
            foreach (int d in BishopDir) if (Ray(s, d, bishop, queen)) return true;
            return false;
        }

        bool Ray(int s, int d, int a, int b)
        {
            int t = s;
            while (true)
            {
                int n = t + d;
                if (n < 0 || n >= 64 || Math.Abs(Sq.File(n) - Sq.File(t)) > 1) return false;
                t = n;
                if (sq[t] == 0) continue;
                return sq[t] == a || sq[t] == b;
            }
        }

        public int KingSquare(Side s)
        {
            int k = Piece.Make(s, PieceType.King);
            for (int i = 0; i < 64; i++) if (sq[i] == k) return i;
            return -1;
        }

        public bool InCheck(Side s) { int k = KingSquare(s); return k >= 0 && IsAttacked(k, Piece.Other(s)); }
        public bool InCheck() => InCheck(Turn);

        // ───────── move generation ─────────
        public List<Move> PseudoMoves(bool capturesOnly = false)
        {
            var list = new List<Move>(48);
            var us = Turn;
            for (int s = 0; s < 64; s++)
            {
                int p = sq[s];
                if (p == 0 || Piece.SideOf(p) != us) continue;
                switch (Piece.Type(p))
                {
                    case PieceType.Pawn: GenPawn(s, p, list, capturesOnly); break;
                    case PieceType.Knight: foreach (int d in KnightD) { int t = s + d; if (Step(s, t)) Add(list, s, t, p, capturesOnly); } break;
                    case PieceType.Bishop: Slide(s, p, BishopDir, list, capturesOnly); break;
                    case PieceType.Rook: Slide(s, p, RookDir, list, capturesOnly); break;
                    case PieceType.Queen: Slide(s, p, BishopDir, list, capturesOnly); Slide(s, p, RookDir, list, capturesOnly); break;
                    case PieceType.King:
                        foreach (int d in KingD) { int t = s + d; if (t >= 0 && t < 64 && Math.Abs(Sq.File(s) - Sq.File(t)) <= 1) Add(list, s, t, p, capturesOnly); }
                        if (!capturesOnly) GenCastles(s, p, list);
                        break;
                }
            }
            return list;
        }

        void Add(List<Move> list, int from, int to, int p, bool capturesOnly)
        {
            int c = sq[to];
            if (c != 0 && Piece.SideOf(c) == Piece.SideOf(p)) return;
            if (capturesOnly && c == 0) return;
            list.Add(new Move { From = from, To = to, Piece = p, Captured = c, Flags = c != 0 ? MoveFlags.Capture : MoveFlags.None });
        }

        void Slide(int s, int p, int[] dirs, List<Move> list, bool capturesOnly)
        {
            foreach (int d in dirs)
            {
                int t = s;
                while (true)
                {
                    int n = t + d;
                    if (n < 0 || n >= 64 || Math.Abs(Sq.File(n) - Sq.File(t)) > 1) break;
                    t = n;
                    if (sq[t] == 0) { if (!capturesOnly) list.Add(new Move { From = s, To = t, Piece = p }); continue; }
                    if (Piece.SideOf(sq[t]) != Piece.SideOf(p)) list.Add(new Move { From = s, To = t, Piece = p, Captured = sq[t], Flags = MoveFlags.Capture });
                    break;
                }
            }
        }

        void GenPawn(int s, int p, List<Move> list, bool capturesOnly)
        {
            var us = Piece.SideOf(p);
            int dir = us == Side.White ? 8 : -8;
            int startRank = us == Side.White ? 1 : 6, lastRank = us == Side.White ? 7 : 0;
            int one = s + dir;
            if (one >= 0 && one < 64 && sq[one] == 0)
            {
                if (Sq.Rank(one) == lastRank) AddPromotions(list, s, one, p, 0);
                else if (!capturesOnly)
                {
                    list.Add(new Move { From = s, To = one, Piece = p });
                    int two = one + dir;
                    if (Sq.Rank(s) == startRank && sq[two] == 0) list.Add(new Move { From = s, To = two, Piece = p, Flags = MoveFlags.DoublePush });
                }
            }
            foreach (int df in new[] { -1, 1 })
            {
                int f = Sq.File(s) + df;
                if (f < 0 || f > 7) continue;
                int t = one + df;
                if (t < 0 || t >= 64) continue;
                int c = sq[t];
                if (c != 0 && Piece.SideOf(c) != us)
                {
                    if (Sq.Rank(t) == lastRank) AddPromotions(list, s, t, p, c);
                    else list.Add(new Move { From = s, To = t, Piece = p, Captured = c, Flags = MoveFlags.Capture });
                }
                else if (t == EnPassant)
                    list.Add(new Move { From = s, To = t, Piece = p, Captured = Piece.Make(Piece.Other(us), PieceType.Pawn), Flags = MoveFlags.Capture | MoveFlags.EnPassant });
            }
        }

        static void AddPromotions(List<Move> list, int from, int to, int p, int captured)
        {
            foreach (var t in new[] { PieceType.Queen, PieceType.Rook, PieceType.Bishop, PieceType.Knight })
                list.Add(new Move { From = from, To = to, Piece = p, Captured = captured, Promotion = t, Flags = MoveFlags.Promotion | (captured != 0 ? MoveFlags.Capture : 0) });
        }

        void GenCastles(int s, int p, List<Move> list)
        {
            var us = Piece.SideOf(p);
            var them = Piece.Other(us);
            int home = us == Side.White ? 4 : 60;
            if (s != home || IsAttacked(s, them)) return;
            int kBit = us == Side.White ? 1 : 4, qBit = us == Side.White ? 2 : 8;
            int rook = Piece.Make(us, PieceType.Rook);
            if ((Castling & kBit) != 0 && sq[s + 1] == 0 && sq[s + 2] == 0 && sq[s + 3] == rook && !IsAttacked(s + 1, them) && !IsAttacked(s + 2, them))
                list.Add(new Move { From = s, To = s + 2, Piece = p, Flags = MoveFlags.Castle });
            if ((Castling & qBit) != 0 && sq[s - 1] == 0 && sq[s - 2] == 0 && sq[s - 3] == 0 && sq[s - 4] == rook && !IsAttacked(s - 1, them) && !IsAttacked(s - 2, them))
                list.Add(new Move { From = s, To = s - 2, Piece = p, Flags = MoveFlags.Castle });
        }

        public List<Move> LegalMoves(bool capturesOnly = false)
        {
            var us = Turn;
            var res = new List<Move>();
            foreach (var m in PseudoMoves(capturesOnly))
            {
                MakeMove(m);
                if (!InCheck(us)) res.Add(m);
                UnmakeMove();
            }
            return res;
        }

        public List<Move> LegalMovesFrom(int from)
        {
            var res = new List<Move>();
            foreach (var m in LegalMoves()) if (m.From == from) res.Add(m);
            return res;
        }

        // ───────── make / unmake ─────────
        static readonly int[] CastleMask = BuildCastleMask();
        static int[] BuildCastleMask()
        {
            var m = new int[64];
            for (int i = 0; i < 64; i++) m[i] = 15;
            m[4] = 15 & ~3; m[0] = 15 & ~2; m[7] = 15 & ~1;
            m[60] = 15 & ~12; m[56] = 15 & ~8; m[63] = 15 & ~4;
            return m;
        }

        /// <summary>Plays a move generated by this board (no legality check).</summary>
        public void MakeMove(Move m)
        {
            undo.Add(new Undo { Move = m, Castling = Castling, EnPassant = EnPassant, Halfmove = HalfmoveClock, Fullmove = FullmoveNumber, Key = Key });
            var us = Turn;
            int p = sq[m.From];
            sq[m.From] = 0;
            if ((m.Flags & MoveFlags.EnPassant) != 0) sq[m.To + (us == Side.White ? -8 : 8)] = 0;
            sq[m.To] = m.Promotion != PieceType.None ? Piece.Make(us, m.Promotion) : p;
            if ((m.Flags & MoveFlags.Castle) != 0)
            {
                if (m.To > m.From) { sq[m.From + 1] = sq[m.From + 3]; sq[m.From + 3] = 0; }
                else { sq[m.From - 1] = sq[m.From - 4]; sq[m.From - 4] = 0; }
            }
            Castling &= CastleMask[m.From] & CastleMask[m.To];
            EnPassant = (m.Flags & MoveFlags.DoublePush) != 0 ? (m.From + m.To) / 2 : -1;
            HalfmoveClock = Piece.Type(p) == PieceType.Pawn || m.IsCapture ? 0 : HalfmoveClock + 1;
            if (us == Side.Black) FullmoveNumber++;
            Turn = Piece.Other(us);
            Key = ComputeKey();
        }

        public void UnmakeMove()
        {
            var u = undo[undo.Count - 1];
            undo.RemoveAt(undo.Count - 1);
            var m = u.Move;
            Turn = Piece.Other(Turn);
            var us = Turn;
            sq[m.From] = m.Piece;
            sq[m.To] = 0;
            if ((m.Flags & MoveFlags.EnPassant) != 0) sq[m.To + (us == Side.White ? -8 : 8)] = m.Captured;
            else if (m.IsCapture) sq[m.To] = m.Captured;
            if ((m.Flags & MoveFlags.Castle) != 0)
            {
                if (m.To > m.From) { sq[m.From + 3] = sq[m.From + 1]; sq[m.From + 1] = 0; }
                else { sq[m.From - 4] = sq[m.From - 1]; sq[m.From - 1] = 0; }
            }
            Castling = u.Castling; EnPassant = u.EnPassant; HalfmoveClock = u.Halfmove; FullmoveNumber = u.Fullmove; Key = u.Key;
        }

        // ───────── game-level moves (history, SAN, repetitions) ─────────
        public PlayedMove Play(Move m)
        {
            string san = San(m);
            var pm = new PlayedMove
            {
                Move = m,
                Side = Turn,
                PieceType = Piece.Type(m.Piece),
                CapturedType = Piece.Type(m.Captured),
                PromotionType = m.Promotion,
            };
            if (m.IsCapture) pm.CapturedSquare = (m.Flags & MoveFlags.EnPassant) != 0 ? m.To + (Turn == Side.White ? -8 : 8) : m.To;
            if ((m.Flags & MoveFlags.Castle) != 0)
            {
                pm.RookFrom = m.To > m.From ? m.From + 3 : m.From - 4;
                pm.RookTo = m.To > m.From ? m.From + 1 : m.From - 1;
            }
            MakeMove(m);
            pm.IsCheck = InCheck();
            pm.San = san;
            played.Add(pm);
            repetitions.TryGetValue(Key, out int n);
            repetitions[Key] = n + 1;
            return pm;
        }

        /// <summary>Plays a move from square names, e.g. ("e2","e4") or with promotion.</summary>
        public PlayedMove TryPlay(int from, int to, PieceType promotion = PieceType.None)
        {
            foreach (var m in LegalMoves())
                if (m.From == from && m.To == to && (m.Promotion == promotion || (m.Promotion == PieceType.None && promotion == PieceType.None)))
                    return Play(m);
            return null;
        }

        public PlayedMove TryPlayUci(string uci)
        {
            if (uci == null || uci.Length < 4) return null;
            var promo = uci.Length > 4 ? (PieceType)("pnbrqk".IndexOf(uci[4]) + 1) : PieceType.None;
            return TryPlay(Sq.Parse(uci.Substring(0, 2)), Sq.Parse(uci.Substring(2, 2)), promo);
        }

        public bool NeedsPromotion(int from, int to)
        {
            foreach (var m in LegalMoves()) if (m.From == from && m.To == to && m.Promotion != PieceType.None) return true;
            return false;
        }

        /// <summary>Takes back the last game move.</summary>
        public PlayedMove TakeBack()
        {
            if (played.Count == 0) return null;
            var pm = played[played.Count - 1];
            played.RemoveAt(played.Count - 1);
            if (repetitions.TryGetValue(Key, out int n)) { if (n <= 1) repetitions.Remove(Key); else repetitions[Key] = n - 1; }
            UnmakeMove();
            return pm;
        }

        public string San(Move m)
        {
            string s;
            var t = Piece.Type(m.Piece);
            if ((m.Flags & MoveFlags.Castle) != 0) s = m.To > m.From ? "O-O" : "O-O-O";
            else
            {
                var b = new StringBuilder();
                if (t == PieceType.Pawn)
                {
                    if (m.IsCapture) b.Append((char)('a' + Sq.File(m.From))).Append('x');
                    b.Append(Sq.Name(m.To));
                    if (m.Promotion != PieceType.None) b.Append('=').Append(Piece.Letter(m.Promotion));
                }
                else
                {
                    b.Append(Piece.Letter(t));
                    bool sameFile = false, sameRank = false, ambiguous = false;
                    foreach (var o in LegalMoves())
                    {
                        if (o.To != m.To || o.From == m.From || o.Piece != m.Piece) continue;
                        ambiguous = true;
                        if (Sq.File(o.From) == Sq.File(m.From)) sameFile = true;
                        if (Sq.Rank(o.From) == Sq.Rank(m.From)) sameRank = true;
                    }
                    if (ambiguous)
                    {
                        if (!sameFile) b.Append((char)('a' + Sq.File(m.From)));
                        else if (!sameRank) b.Append((char)('1' + Sq.Rank(m.From)));
                        else b.Append(Sq.Name(m.From));
                    }
                    if (m.IsCapture) b.Append('x');
                    b.Append(Sq.Name(m.To));
                }
                s = b.ToString();
            }
            MakeMove(m);
            if (InCheck()) s += LegalMoves().Count == 0 ? "#" : "+";
            UnmakeMove();
            return s;
        }

        // ───────── game over ─────────
        public int RepetitionCount => repetitions.TryGetValue(Key, out int n) ? n : 0;

        public bool InsufficientMaterial()
        {
            int minors = 0; int bishopsLight = 0, bishopsDark = 0, knights = 0;
            for (int s = 0; s < 64; s++)
            {
                var t = Piece.Type(sq[s]);
                if (t == PieceType.None || t == PieceType.King) continue;
                if (t == PieceType.Pawn || t == PieceType.Rook || t == PieceType.Queen) return false;
                minors++;
                if (t == PieceType.Knight) knights++;
                else if (Sq.IsLight(s)) bishopsLight++; else bishopsDark++;
            }
            if (minors <= 1) return true;
            return knights == 0 && (bishopsLight == 0 || bishopsDark == 0);  // bishops all on one colour
        }

        /// <summary>
        /// A dead position the web game also proves (src/core/rules.ts isDeadPosition): only kings and pawns,
        /// every pawn blocked by a pawn for good, no pawn capture possible, and no king can ever reach an enemy
        /// pawn that no enemy pawn defends. Nothing can then change but the kings' walks and nobody can give
        /// check. A sufficient test: positions it cannot prove play on.
        /// </summary>
        public bool IsDeadPosition()
        {
            int pawns = 0, kings = 0;
            var attacked = new bool[2, 64];
            for (int s = 0; s < 64; s++)
            {
                int p = sq[s];
                if (p == 0) continue;
                var t = Piece.Type(p);
                if (t == PieceType.King) { kings++; continue; }
                if (t != PieceType.Pawn) return false;
                pawns++;
                var side = Piece.SideOf(p);
                int dr = side == Side.White ? 1 : -1, f = Sq.File(s), r = Sq.Rank(s) + dr;
                if (r < 0 || r > 7 || Piece.Type(sq[r * 8 + f]) != PieceType.Pawn) return false;   // not blocked for good
                for (int df = -1; df <= 1; df += 2)
                {
                    int af = f + df;
                    if (af < 0 || af > 7) continue;
                    int a = r * 8 + af, q = sq[a];
                    if (q != 0 && Piece.Type(q) == PieceType.Pawn && Piece.SideOf(q) != side) return false;   // a capture now
                    attacked[(int)side, a] = true;
                }
            }
            if (pawns == 0 || kings != 2) return false;
            for (int s = 0; s < 64; s++)
            {
                if (sq[s] == 0 || Piece.Type(sq[s]) != PieceType.King) continue;
                int enemy = 1 - (int)Piece.SideOf(sq[s]);
                var seen = new bool[64]; seen[s] = true;
                var stack = new Stack<int>(); stack.Push(s);
                while (stack.Count > 0)
                {
                    int cur = stack.Pop();
                    for (int df = -1; df <= 1; df++)
                        for (int dr = -1; dr <= 1; dr++)
                        {
                            if (df == 0 && dr == 0) continue;
                            int f = Sq.File(cur) + df, r = Sq.Rank(cur) + dr;
                            if (f < 0 || f > 7 || r < 0 || r > 7) continue;
                            int n = r * 8 + f;
                            if (seen[n]) continue;
                            int q = sq[n];
                            if (q != 0 && Piece.Type(q) == PieceType.Pawn)
                            {
                                if ((int)Piece.SideOf(q) == enemy && !attacked[enemy, n]) return false;   // it could take it
                                continue;
                            }
                            if (attacked[enemy, n]) continue;
                            seen[n] = true; stack.Push(n);
                        }
                }
            }
            return true;
        }

        /// <summary>Can <paramref name="side"/> still mate by some legal sequence (FIDE 6.9, a flag fall)? Same rules as the web game.</summary>
        public bool CanStillMate(Side side)
        {
            if (IsDeadPosition()) return false;
            int own = 0, other = 0, ownMinor = 0, bishops = 0, light = 0, nonBishop = 0;
            for (int s = 0; s < 64; s++)
            {
                int p = sq[s];
                if (p == 0 || Piece.Type(p) == PieceType.King) continue;
                var t = Piece.Type(p);
                if (Piece.SideOf(p) == side) { own++; if (t == PieceType.Knight || t == PieceType.Bishop) ownMinor++; }
                else other++;
                if (t == PieceType.Bishop) { bishops++; if (Sq.IsLight(s)) light++; } else nonBishop++;
            }
            if (own == 0) return false;
            if (own == 1 && ownMinor == 1 && other == 0) return false;
            if (nonBishop == 0 && (light == 0 || light == bishops)) return false;   // bishops on one colour only
            return true;
        }

        /// <summary>Automatic game end (claimable draws are separate).</summary>
        public GameOverReason AutomaticEnd()
        {
            if (LegalMoves().Count == 0) return InCheck() ? GameOverReason.Checkmate : GameOverReason.Stalemate;
            if (InsufficientMaterial()) return GameOverReason.InsufficientMaterial;
            if (IsDeadPosition()) return GameOverReason.DeadPosition;
            if (RepetitionCount >= 5) return GameOverReason.FivefoldRepetition;
            if (HalfmoveClock >= 150) return GameOverReason.SeventyFiveMoves;
            return GameOverReason.None;
        }

        public bool CanClaimThreefold => RepetitionCount >= 3;
        public bool CanClaimFifty => HalfmoveClock >= 100;

        public string Pgn(IDictionary<string, string> headers, string result)
        {
            var b = new StringBuilder();
            foreach (var kv in headers) b.Append('[').Append(kv.Key).Append(" \"").Append(kv.Value).Append("\"]\n");
            b.Append('\n');
            for (int i = 0; i < played.Count; i++)
            {
                if (played[i].Side == Side.White) b.Append(i / 2 + 1).Append(". ");
                else if (i == 0) b.Append("1... ");
                b.Append(played[i].San).Append(' ');
            }
            b.Append(result);
            return b.ToString();
        }
    }
}
