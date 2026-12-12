// Post-game analysis from the game screen: the shared window (AnalysisWindow) scores the finished game;
// a key moment opens that position here in history review with the better move marked.
using System.Collections.Generic;
using ChessCiv.Core;

namespace ChessCiv.App
{
    public partial class GameScreen
    {
        bool CanAnalyse => over && board.History.Count >= 2;

        List<string> GameMoves() { var l = new List<string>(); foreach (var m in board.History) l.Add(m.Move.Uci); return l; }

        void OpenAnalysis()
        {
            if (!CanAnalyse) return;
            AnalysisWindow.Open(app, startFen, GameMoves(), ShowMoment);
        }

        /// <summary>A key moment on the board: the position the move was played in, with the better move marked.</summary>
        void ShowMoment(MoveReview m)
        {
            ShowPly(m.Ply);
            if (m.BestUci != null) view.ShowHint(Sq.Parse(m.BestUci.Substring(0, 2)), Sq.Parse(m.BestUci.Substring(2, 2)));
            var mv = AnalysisWindow.MoveNo(startFen, m);
            Notice($"<b>{mv} {m.San}{AnalysisWindow.Glyph(m.Label)}</b>  {AnalysisWindow.LabelName(m.Label)}" + (m.BestSan != null ? "  ·  " + Lang.F("Better: {0}", m.BestSan) : ""));
        }
    }
}
