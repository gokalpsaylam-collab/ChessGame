// Post-game analysis (web: src/ui/AnalysisView.ts): every position of the finished game is scored
// (Stockfish at full strength where it runs, else the built-in engine), then a window shows each side's
// accuracy and slips, the winning-chances graph and the key moments. A moment opens that position on the
// board with the better move marked.
using System.Collections.Generic;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class GameScreen
    {
        GameReview review;
        string reviewKey;
        Task<GameReview> reviewTask;
        volatile int reviewDone;
        bool reviewRough;

        bool CanAnalyse => over && board.History.Count >= 2;

        List<string> GameMoves() { var l = new List<string>(); foreach (var m in board.History) l.Add(m.Move.Uci); return l; }

        void OpenAnalysis()
        {
            if (!CanAnalyse) return;
            var moves = GameMoves();
            string key = startFen + "|" + string.Join(" ", moves);
            if (review != null && reviewKey == key) { ShowAnalysis(); return; }
            if (reviewTask != null && reviewKey == key) { app.StartCoroutine(AnalysisProgress()); return; }
            reviewKey = key;
            review = null;
            reviewDone = 0;
            var analyse = Stockfish.Analyser();
            reviewRough = analyse == null;
            string fen0 = startFen;
            reviewTask = analyse != null ? WithStockfish(fen0, moves, analyse) : Task.Run(() =>
            {
                var positions = Analysis.Positions(fen0, moves);
                var evals = new PositionEval[positions.Count];
                for (int i = 0; i < positions.Count; i++)
                {
                    var b = positions[i];
                    var raw = Analysis.Terminal(b) ?? Analysis.EvaluateWithAI(b);
                    evals[i] = Analysis.ToWhite(raw, b.Turn);
                    reviewDone = i + 1;
                }
                return Analysis.Review(fen0, moves, evals);
            });
            app.StartCoroutine(AnalysisProgress());
        }

        /// <summary>The review with Stockfish (a worker thread, or the WebGL worker): one position at a time; a position
        /// it cannot score falls back to the built-in engine.</summary>
        async Task<GameReview> WithStockfish(string fen0, List<string> moves, System.Func<string, Task<RawEval?>> analyse)
        {
            var positions = Analysis.Positions(fen0, moves);
            var evals = new PositionEval[positions.Count];
            for (int i = 0; i < positions.Count; i++)
            {
                var b = positions[i];
                var raw = Analysis.Terminal(b) ?? await analyse(b.Fen()) ?? Analysis.EvaluateWithAI(b);
                evals[i] = Analysis.ToWhite(raw, b.Turn);
                reviewDone = i + 1;
            }
            return Analysis.Review(fen0, moves, evals);
        }

        System.Collections.IEnumerator AnalysisProgress()
        {
            int total = board.History.Count + 1;
            var d = app.OpenModal(720, 300);
            var title = Ui.Label(d, "Title", Ui.Spaced(Lang.Upper(Lang.T("Game analysis")), 1), Theme.Display, 34, Win.GoldHi, TextAnchor.MiddleCenter);
            title.rectTransform.At(0, -50, 660, 50, 0.5f, 1);
            var label = Ui.Label(d, "Progress", "", Theme.Name, 22, Win.Ivory, TextAnchor.MiddleCenter);
            label.rectTransform.At(0, -120, 660, 32, 0.5f, 1);
            var track = Ui.Image(d, "Track", Theme.Hex("#120b08"), Theme.Rounded);
            track.rectTransform.At(0, -170, 560, 10, 0.5f, 1);
            var fill = Ui.Image(track.transform, "Fill", Win.Gold, Theme.Rounded).rectTransform;
            fill.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            var task = reviewTask;
            while (task != null && !task.IsCompleted)
            {
                if (label == null) yield break;   // the window was closed
                label.text = Lang.F("Analysing positions… {0} / {1}", reviewDone, total);
                fill.anchorMax = new Vector2(reviewDone / (float)total, 1);
                yield return new WaitForSeconds(0.1f);
            }
            if (task == null || task != reviewTask || label == null) yield break;
            reviewTask = null;
            if (task.IsFaulted) { label.text = Lang.T("The analysis could not run."); yield break; }
            review = task.Result;
            ShowAnalysis();
        }

        static string Glyph(MoveLabel l) => l == MoveLabel.Blunder ? "??" : l == MoveLabel.Mistake ? "?" : l == MoveLabel.Inaccuracy ? "?!" : "";
        static string LabelName(MoveLabel l) => Lang.T(l == MoveLabel.Blunder ? "Blunder" : l == MoveLabel.Mistake ? "Mistake" : l == MoveLabel.Inaccuracy ? "Inaccuracy" : "Good move");
        string MoveNo(MoveReview m)
        {
            int full = new ChessBoard(startFen).FullmoveNumber + (m.Ply + (new ChessBoard(startFen).Turn == Side.Black ? 1 : 0)) / 2;
            return full + (m.Side == Side.White ? "." : "…");
        }

        /// <summary>The key moments: mistakes and blunders (else the inaccuracies), the worst first, at most eight.</summary>
        List<MoveReview> Moments()
        {
            var bad = review.Moves.FindAll(m => m.Label >= MoveLabel.Mistake);
            if (bad.Count == 0) bad = review.Moves.FindAll(m => m.Label == MoveLabel.Inaccuracy);
            bad.Sort((a, b) => b.Loss.CompareTo(a.Loss));
            if (bad.Count > 8) bad.RemoveRange(8, bad.Count - 8);
            bad.Sort((a, b) => a.Ply.CompareTo(b.Ply));
            return bad;
        }

        void ShowAnalysis()
        {
            var moments = Moments();
            float h = 540 + Mathf.Max(1, moments.Count) * 52;   // the rows, then room for the Close plate
            var d = app.OpenModal(900, h);
            var title = Ui.Label(d, "Title", Ui.Spaced(Lang.Upper(Lang.T("Game analysis")), 1), Theme.Display, 34, Win.GoldHi, TextAnchor.MiddleCenter);
            title.rectTransform.At(0, -44, 840, 46, 0.5f, 1);
            var sub = Ui.Label(d, "Engine", Lang.T(reviewRough ? "Built-in engine (rough)" : "Stockfish"), Theme.Name, 18, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
            sub.rectTransform.At(0, -82, 840, 24, 0.5f, 1);

            // accuracy and slips per side
            for (int s = 0; s < 2; s++)
            {
                float x = s == 0 ? -215 : 215;
                var who = Ui.Label(d, "Side" + s, Ui.Spaced(Lang.Upper(Lang.T(s == 0 ? "White" : "Black")), 1), Theme.BodyBold, 16, Win.Gold, TextAnchor.MiddleCenter);
                who.rectTransform.At(x, -120, 400, 22, 0.5f, 1);
                var acc = Ui.Label(d, "Acc" + s, Lang.F("{0}% accuracy", review.Accuracy[s]), Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
                acc.rectTransform.At(x, -152, 400, 40, 0.5f, 1);
                var cnt = Ui.Label(d, "Counts" + s, Lang.F("{0} inaccuracies · {1} mistakes · {2} blunders", review.Counts[s, 0], review.Counts[s, 1], review.Counts[s, 2]), Theme.Name, 17, Win.Text, TextAnchor.MiddleCenter);
                cnt.rectTransform.At(x, -190, 400, 24, 0.5f, 1);
            }

            // the winning-chances graph: White above the line, Black below; a dot on each slip
            const float GW = 800, GH = 120;
            var g = Ui.Image(d, "Graph", Theme.Hex("#120b08", 0.85f), Theme.Rounded);
            g.rectTransform.At(0, -220 - GH / 2, GW, GH, 0.5f, 1);
            var mid = Ui.Image(g.transform, "Mid", Theme.Hex("#967654", 0.5f));
            mid.rectTransform.At(0, 0, GW - 8, 1, 0.5f, 0.5f);
            int n = review.Evals.Length;
            float step = (GW - 16) / Mathf.Max(1, n);   // one column per position, inside the frame
            for (int i = 0; i < n; i++)
            {
                float w = (float)Analysis.WinChance(review.Evals[i]);
                float bh = Mathf.Max(1, Mathf.Abs(w) * (GH / 2 - 6));
                var bar = Ui.Image(g.transform, "P" + i, w >= 0 ? Theme.Hex("#e6d6b8", 0.85f) : Theme.Hex("#5a4a3c", 0.95f));
                bar.rectTransform.At(8 + (i + 0.5f) * step - GW / 2, (w >= 0 ? bh : -bh) / 2, Mathf.Max(2, step - 1), bh, 0.5f, 0.5f);
            }
            foreach (var m in review.Moves)
            {
                if (m.Label < MoveLabel.Inaccuracy) continue;
                float w = (float)Analysis.WinChance(review.Evals[m.Ply + 1]);
                var dot = Ui.Image(g.transform, "Slip" + m.Ply, m.Label == MoveLabel.Blunder ? Theme.Hex("#d9534f") : m.Label == MoveLabel.Mistake ? Theme.Hex("#e8a33d") : Theme.Hex("#e3d36a"), Theme.Circle);
                dot.rectTransform.At(8 + (m.Ply + 1.5f) * step - GW / 2, w * (GH / 2 - 6), 12, 12, 0.5f, 0.5f);
            }

            // key moments
            var head = Ui.Label(d, "MomentsTitle", Ui.Spaced(Lang.Upper(Lang.T("Key moments")), 1), Theme.BodyBold, 16, Win.Gold, TextAnchor.MiddleLeft);
            head.rectTransform.At(50, -372, 600, 24, 0, 1);
            if (moments.Count == 0)
            {
                var clean = Ui.Label(d, "Clean", Lang.T("No mistakes – a clean game."), Theme.Name, 20, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Italic);
                clean.rectTransform.At(50, -406, 800, 30, 0, 1);
            }
            for (int i = 0; i < moments.Count; i++)
            {
                var m = moments[i];
                string text = $"{MoveNo(m)} {m.San}{Glyph(m.Label)}   {LabelName(m.Label)}" + (m.BestSan != null ? "   ·   " + Lang.F("Better: {0}", m.BestSan) : "");
                var row = Win.Choice(d, "Moment" + i, false, () => ShowMoment(m));
                row.GetComponent<RectTransform>().At(0, -404 - i * 52, 800, 44, 0.5f, 1);
                var l = Ui.Label(row.transform, "Text", text, Theme.Name, 19, Win.Ivory, TextAnchor.MiddleLeft);
                l.rectTransform.Fill(18, 0, 18, 0);
            }
            var close = Win.Plate(d, "Close", Lang.T("Close"), true, () => app.CloseModal(), 16);
            close.GetComponent<RectTransform>().At(0, 40, 220, 56, 0.5f, 0);
        }

        /// <summary>A key moment on the board: the position the move was played in, with the better move marked.</summary>
        void ShowMoment(MoveReview m)
        {
            app.CloseModal();
            ShowPly(m.Ply);
            if (m.BestUci != null) view.ShowHint(Sq.Parse(m.BestUci.Substring(0, 2)), Sq.Parse(m.BestUci.Substring(2, 2)));
            Notice($"<b>{MoveNo(m)} {m.San}{Glyph(m.Label)}</b>  {LabelName(m.Label)}" + (m.BestSan != null ? "  ·  " + Lang.F("Better: {0}", m.BestSan) : ""));
        }
    }
}
