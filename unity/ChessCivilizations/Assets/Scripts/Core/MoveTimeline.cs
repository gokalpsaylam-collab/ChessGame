// The match record with undo / redo and history review, for a player against the AI (or, Hotseat, two
// players on one device: Undo and Redo then step one move).
// Undo keeps the moves it removes; Redo plays them back in the same order (the player's move, then the
// AI's recorded reply). A move that differs from the next undone move drops them. Reviewing shows a copy
// of an earlier position: it never changes the record, and the player cannot move while reviewing.
using System.Collections.Generic;

namespace ChessCiv.Core
{
    public class MoveTimeline
    {
        public ChessBoard Board { get; }
        public Side Player { get; }
        readonly string startFen;
        readonly List<Move> redo = new List<Move>();   // undone moves, in play order

        /// <summary>Same-device game: both sides are players, Undo / Redo step one move at a time.</summary>
        public bool Hotseat { get; }

        public MoveTimeline(Side player, string fen = ChessBoard.StartFen, bool hotseat = false)
        {
            Player = player;
            Hotseat = hotseat;
            startFen = fen;
            Board = new ChessBoard(fen);
        }

        public IReadOnlyList<PlayedMove> History => Board.History;
        public IReadOnlyList<Move> RedoMoves => redo;

        // ───────── review ─────────
        /// <summary>Number of moves shown while reviewing (the position after that many moves), or -1 for the live position.</summary>
        public int ReviewPly { get; private set; } = -1;
        public bool Reviewing => ReviewPly >= 0;

        /// <summary>Shows the position after <paramref name="ply"/> moves. Reviewing the last move returns to the live position.</summary>
        public ChessBoard Review(int ply)
        {
            if (ply < 0) ply = 0;
            if (ply >= Board.History.Count) { ReturnToLive(); return Board; }
            ReviewPly = ply;
            return PositionAt(ply);
        }

        public void ReturnToLive() => ReviewPly = -1;

        /// <summary>A separate board after the first <paramref name="ply"/> moves of the record.</summary>
        public ChessBoard PositionAt(int ply)
        {
            var b = new ChessBoard(startFen);
            var h = Board.History;
            for (int i = 0; i < ply && i < h.Count; i++) b.Play(h[i].Move);
            return b;
        }

        // ───────── play ─────────
        /// <summary>Plays a move for the side to move. The player's moves are refused while reviewing.</summary>
        public PlayedMove Play(int from, int to, PieceType promotion = PieceType.None)
        {
            if (Reviewing && (Hotseat || Board.Turn == Player)) return null;
            var pm = Board.TryPlay(from, to, promotion);
            if (pm == null) return null;
            if (redo.Count > 0)
            {
                if (redo[0].Equals(pm.Move)) redo.RemoveAt(0);   // the same move as the record: the rest stays
                else redo.Clear();                               // a different move: the undone line is gone
            }
            return pm;
        }

        // ───────── undo / redo ─────────
        public bool CanTakeBack
        {
            get { if (Reviewing) return false; if (Hotseat) return Board.History.Count > 0; foreach (var pm in Board.History) if (pm.Side == Player) return true; return false; }
        }

        /// <summary>Takes back the player's last move and everything after it; returns the moves removed (latest first).</summary>
        public List<PlayedMove> TakeBack()
        {
            var removed = new List<PlayedMove>();
            if (!CanTakeBack) return removed;
            while (Board.History.Count > 0)
            {
                var pm = Board.TakeBack();
                removed.Add(pm);
                redo.Insert(0, pm.Move);
                if (Hotseat || pm.Side == Player) break;
            }
            return removed;
        }

        public bool CanRedo => !Reviewing && redo.Count > 0 && (Hotseat || Board.Turn == Player);

        /// <summary>Plays back the next undone player move and the AI's recorded reply; returns the moves played in order.</summary>
        public List<PlayedMove> Redo()
        {
            var done = new List<PlayedMove>();
            if (!CanRedo) return done;
            do
            {
                var m = redo[0];
                redo.RemoveAt(0);
                var pm = Board.TryPlay(m.From, m.To, m.Promotion);
                if (pm == null) { redo.Clear(); break; }
                done.Add(pm);
            } while (!Hotseat && redo.Count > 0 && Board.Turn != Player && Board.AutomaticEnd() == GameOverReason.None);
            return done;
        }

        /// <summary>Drops the undone moves (e.g. when the match ends).</summary>
        public void ClearRedo() => redo.Clear();
    }
}
