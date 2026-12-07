// A short reason for a refused move of the side to move. First the moves the rules forbid for the king's
// sake (a pinned piece, a check left unanswered, the king walking into check), then castling attempts,
// then a plain "cannot move there". Reads the board only: nothing is played.
using System;

namespace ChessCiv.Core
{
    public static class IllegalMoveExplainer
    {
        public enum Kind { None, Pinned, InCheck, KingIntoCheck, Castling, Unreachable }

        public struct Reason
        {
            public Kind Kind;
            public string Text;   // null when Kind is None (a legal move, or no piece of the side to move)
        }

        /// <summary>Why <paramref name="from"/>→<paramref name="to"/> is not allowed, or Kind.None if it is legal.</summary>
        public static Reason Explain(ChessBoard board, int from, int to)
        {
            if (from < 0 || from > 63 || to < 0 || to > 63 || from == to) return default;
            int p = board[from];
            var side = board.Turn;
            if (p == 0 || Piece.SideOf(p) != side) return default;
            foreach (var m in board.LegalMovesFrom(from)) if (m.To == to) return default;

            var type = Piece.Type(p);
            string name = HintExplainer.Name(type);

            // castling: the king two files sideways on its home rank, or onto its own rook
            int home = side == Side.White ? 4 : 60;
            int q = board[to];
            bool ontoOwnRook = q != 0 && Piece.SideOf(q) == side && Piece.Type(q) == PieceType.Rook;
            if (type == PieceType.King && from == home && Sq.Rank(to) == Sq.Rank(from) && (Math.Abs(to - from) == 2 || ontoOwnRook))
            {
                foreach (var m in board.LegalMovesFrom(from))
                    if (ontoOwnRook && (m.Flags & MoveFlags.Castle) != 0 && (m.To > from) == (to > from))
                        return R(Kind.Castling, Lang.Tr ? $"Rok için şahını iki kare, {HintExplainer.TrSq(m.To, 'd')} götür." : $"To castle, move your king two squares, to {Sq.Name(m.To)}.");
                return Castle(board, from, to > from, side);
            }

            // a move the piece can make, refused because of the king
            foreach (var m in board.PseudoMoves())
            {
                if (m.From != from || m.To != to) continue;
                if (type == PieceType.King)
                    return R(Kind.KingIntoCheck, Lang.Tr ? $"Şahın {HintExplainer.TrSq(to, 'd')} gidemez: orada tehdit altında kalır." : $"Your king cannot go to {Sq.Name(to)}: it would be in check.");
                if (board.InCheck())
                    return R(Kind.InCheck, Lang.Tr ? "Şahın tehdit altında: bu hamle tehdidi kaldırmıyor." : "Your king is in check: this move does not stop the attack.");
                return R(Kind.Pinned, Lang.Tr ? $"Bu {HintExplainer.TrAcc(type)} oynatırsan şahın açıkta kalır." : $"If you move this {name}, your king is left exposed.");
            }
            if (q != 0 && Piece.SideOf(q) == side)
                return R(Kind.Unreachable, Lang.Tr ? $"{HintExplainer.Cap(HintExplainer.TrNom(type))} kendi taşını alamaz." : $"The {name} cannot take your own piece.");
            return R(Kind.Unreachable, Lang.Tr ? $"{HintExplainer.Cap(HintExplainer.TrNom(type))} {HintExplainer.TrSq(to, 'd')} gidemez." : $"The {name} cannot move to {Sq.Name(to)}.");
        }

        static Reason Castle(ChessBoard b, int king, bool kingside, Side side)
        {
            var them = Piece.Other(side);
            int bit = side == Side.White ? (kingside ? 1 : 2) : (kingside ? 4 : 8);
            string wing = kingside ? "kingside" : "queenside";
            string tw = kingside ? "Kısa rok" : "Uzun rok";
            bool tr = Lang.Tr;
            if ((b.Castling & bit) == 0)
                return R(Kind.Castling, tr ? $"{tw} yapamazsın: şahın ya da o kale daha önce oynadı." : $"You cannot castle {wing}: your king or that rook has already moved.");
            int dir = kingside ? 1 : -1, rook = kingside ? king + 3 : king - 4;
            for (int s = king + dir; s != rook; s += dir)
                if (b[s] != 0) return R(Kind.Castling, tr ? $"{tw} yapamazsın: şahınla kale arasında taş var." : $"You cannot castle {wing}: there are pieces between your king and the rook.");
            if (b.InCheck())
                return R(Kind.Castling, tr ? "Şahın tehdit altındayken rok yapamazsın." : "You cannot castle while your king is in check.");
            if (b.IsAttacked(king + dir, them))
                return R(Kind.Castling, tr ? $"{tw} yapamazsın: şahın tehdit altındaki {HintExplainer.TrSq(king + dir, 'a')} geçer." : $"You cannot castle {wing}: your king would pass through {Sq.Name(king + dir)}, which is attacked.");
            if (b.IsAttacked(king + 2 * dir, them))
                return R(Kind.Castling, tr ? $"{tw} yapamazsın: şahın {HintExplainer.TrSq(king + 2 * dir, 'l')} tehdit altında kalır." : $"You cannot castle {wing}: your king would be in check on {Sq.Name(king + 2 * dir)}.");
            return R(Kind.Castling, tr ? $"Şu an {(kingside ? "kısa rok" : "uzun rok")} yapamazsın." : $"You cannot castle {wing} now.");
        }

        static Reason R(Kind k, string text) => new Reason { Kind = k, Text = text };
    }
}
