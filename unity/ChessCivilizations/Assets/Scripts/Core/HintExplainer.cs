// One short sentence on what a suggested move achieves in the real position: a check, a capture, or a new
// attack on an enemy piece (in that order). Moves that do none of these get no sentence (null).
// Works on a copy of the board: the match is never changed.
using System.Collections.Generic;

namespace ChessCiv.Core
{
    public static class HintExplainer
    {
        public enum Kind { None, Check, Capture, Attack }

        public struct Explanation
        {
            public Kind Kind;
            public string Text;   // null when Kind is None
        }

        static readonly int[] Value = { 0, 1, 3, 3, 5, 9, 100 };

        public static string Name(PieceType t) => t switch
        {
            PieceType.Pawn => "pawn", PieceType.Knight => "knight", PieceType.Bishop => "bishop",
            PieceType.Rook => "rook", PieceType.Queen => "queen", PieceType.King => "king", _ => "piece",
        };

        /// <summary>Explains <paramref name="from"/>→<paramref name="to"/> for the side to move, or Kind.None if it is not legal or does none of the three.</summary>
        public static Explanation Explain(ChessBoard board, int from, int to, PieceType promotion = PieceType.None)
        {
            var b = board.Clone();
            Move move = default; bool found = false;
            foreach (var m in b.LegalMoves())
                if (m.From == from && m.To == to && (m.Promotion == promotion || promotion == PieceType.None && m.Promotion == PieceType.Queen))
                { move = m; found = true; if (m.Promotion == promotion) break; }
            if (!found) return default;

            var mover = b.Turn;
            var type = Piece.Type(b[from]);
            bool castle = (move.Flags & MoveFlags.Castle) != 0;
            string piece = "The " + Name(type);
            string target = Sq.Name(to);
            // squares of enemy pieces the moving piece attacked before the move
            var before = new HashSet<int>(Targets(b, from, mover));
            var pm = b.Play(move);
            string promo = pm.PromotionType != PieceType.None ? $" and becomes a {Name(pm.PromotionType)}" : "";
            string captured = pm.CapturedType != PieceType.None ? $"the {Name(pm.CapturedType)} on {Sq.Name(pm.CapturedSquare)}" : null;

            if (Lang.Tr)
            {
                Kind k = pm.IsCheck ? Kind.Check : captured != null ? Kind.Capture : Kind.None;
                List<int> tg = null;
                if (k == Kind.None)
                {
                    if (castle) return default;
                    tg = new List<int>();
                    foreach (var s in Targets(b, to, mover)) if (!before.Contains(s)) tg.Add(s);
                    if (tg.Count == 0) return default;
                    tg.Sort((x, y) => Value[(int)Piece.Type(b[y])].CompareTo(Value[(int)Piece.Type(b[x])]));
                    if (tg.Count > 2) tg.RemoveRange(2, tg.Count - 2);
                    k = Kind.Attack;
                }
                return new Explanation { Kind = k, Text = TrText(k, type, to, castle, pm.PromotionType, pm.CapturedType, pm.CapturedSquare, tg, b) };
            }
            if (pm.IsCheck)
            {
                string how = castle ? "Castling gives check" :
                    captured != null ? $"{piece} takes {captured}{promo} with check" :
                    $"{piece} {Goes(type)} {target}{promo} and gives check";
                return new Explanation { Kind = Kind.Check, Text = how + "." };
            }
            if (captured != null)
                return new Explanation { Kind = Kind.Capture, Text = $"{piece} takes {captured}{promo}." };
            if (castle) return default;

            // a new attack: enemy pieces the moved piece attacks from its new square and did not attack before
            var fresh = new List<int>();
            foreach (var s in Targets(b, to, mover)) if (!before.Contains(s)) fresh.Add(s);
            if (fresh.Count == 0) return default;
            fresh.Sort((x, y) => Value[(int)Piece.Type(b[y])].CompareTo(Value[(int)Piece.Type(b[x])]));
            string what = $"the {Name(Piece.Type(b[fresh[0]]))} on {Sq.Name(fresh[0])}";
            if (fresh.Count > 1) what += $" and the {Name(Piece.Type(b[fresh[1]]))} on {Sq.Name(fresh[1])}";
            return new Explanation { Kind = Kind.Attack, Text = $"{piece} {Goes(type)} {target}{promo} and attacks {what}." };
        }

        static string Goes(PieceType t) => t == PieceType.Pawn ? "advances to" : "moves to";

        // ── Turkish (same sentences as the web game's src/i18n/explainText.ts): case endings on pieces and squares ──
        internal static string TrNom(PieceType t) => t switch { PieceType.Pawn => "piyon", PieceType.Knight => "at", PieceType.Bishop => "fil", PieceType.Rook => "kale", PieceType.Queen => "vezir", _ => "şah" };
        internal static string TrDat(PieceType t) => t switch { PieceType.Pawn => "piyona", PieceType.Knight => "ata", PieceType.Bishop => "file", PieceType.Rook => "kaleye", PieceType.Queen => "vezire", _ => "şaha" };
        internal static string TrAcc(PieceType t) => t switch { PieceType.Pawn => "piyonu", PieceType.Knight => "atı", PieceType.Bishop => "fili", PieceType.Rook => "kaleyi", PieceType.Queen => "veziri", _ => "şahı" };
        static readonly string[] SqDat = { "'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e" };
        static readonly string[] SqLoc = { "'de", "'de", "'te", "'te", "'te", "'da", "'de", "'de" };
        static readonly string[] SqAbl = { "'den", "'den", "'ten", "'ten", "'ten", "'dan", "'den", "'den" };
        /// <summary>A square with a Turkish case ending that follows how its number is read (e5'e, f6'daki, d3'ten).</summary>
        internal static string TrSq(int sq, char c) => Sq.Name(sq) + (c == 'd' ? SqDat : c == 'l' ? SqLoc : SqAbl)[Sq.Rank(sq)];
        internal static string Cap(string s) => s.Length == 0 ? s : Lang.Upper(s.Substring(0, 1)) + s.Substring(1);

        static string TrText(Kind kind, PieceType type, int to, bool castle, PieceType promotion, PieceType capType, int capSq, List<int> targets, ChessBoard after)
        {
            string who = Cap(TrNom(type));
            string go = type == PieceType.Pawn ? "ilerleyince" : "gidince";
            string promo = promotion != PieceType.None ? $"{TrDat(promotion)} terfi eder" : "";
            string Targets() { var parts = new List<string>(); foreach (var s in targets) parts.Add($"{TrSq(s, 'l')}ki {TrDat(Piece.Type(after[s]))}"); return string.Join(" ve ", parts); }
            if (kind == Kind.Check)
            {
                if (castle) return "Rok yapınca şah çekersin.";
                if (capType != PieceType.None) return $"{who} {TrSq(capSq, 'l')}ki {TrAcc(capType)} alır{(promo.Length > 0 ? ", " + promo : "")} ve şah çeker.";
                if (promo.Length > 0) return $"{who} {TrSq(to, 'l')} {promo} ve şah çeker.";
                return $"{who} {TrSq(to, 'd')} {go} şah çeker.";
            }
            if (kind == Kind.Capture) return $"{who} {TrSq(capSq, 'l')}ki {TrAcc(capType)} alır{(promo.Length > 0 ? " ve " + promo : "")}.";
            if (promo.Length > 0) return $"{who} {TrSq(to, 'l')} {promo} ve {Targets()} saldırır.";
            return $"{who} {TrSq(to, 'd')} {go} {Targets()} saldırır.";
        }

        /// <summary>Squares holding enemy pieces (not the king) that the piece on <paramref name="s"/> attacks.</summary>
        public static List<int> Targets(ChessBoard b, int s, Side side)
        {
            var res = new List<int>();
            int p = b[s];
            if (p == 0) return res;
            int f = Sq.File(s), r = Sq.Rank(s);
            void Add(int ff, int rr)
            {
                if (ff < 0 || ff > 7 || rr < 0 || rr > 7) return;
                int t = rr * 8 + ff, q = b[t];
                if (q != 0 && Piece.SideOf(q) != side && Piece.Type(q) != PieceType.King) res.Add(t);
            }
            void Slide(int df, int dr)
            {
                for (int ff = f + df, rr = r + dr; ff >= 0 && ff < 8 && rr >= 0 && rr < 8; ff += df, rr += dr)
                {
                    if (b[rr * 8 + ff] == 0) continue;
                    Add(ff, rr);
                    break;
                }
            }
            switch (Piece.Type(p))
            {
                case PieceType.Pawn: { int dr = side == Side.White ? 1 : -1; Add(f - 1, r + dr); Add(f + 1, r + dr); break; }
                case PieceType.Knight:
                    foreach (var (df, dr) in new[] { (1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2) }) Add(f + df, r + dr);
                    break;
                case PieceType.King:
                    for (int df = -1; df <= 1; df++) for (int dr = -1; dr <= 1; dr++) if (df != 0 || dr != 0) Add(f + df, r + dr);
                    break;
                default:
                    var t = Piece.Type(p);
                    if (t != PieceType.Rook) { Slide(1, 1); Slide(1, -1); Slide(-1, 1); Slide(-1, -1); }
                    if (t != PieceType.Bishop) { Slide(1, 0); Slide(-1, 0); Slide(0, 1); Slide(0, -1); }
                    break;
            }
            return res;
        }
    }
}
