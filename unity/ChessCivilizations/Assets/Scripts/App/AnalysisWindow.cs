// Post-game analysis (web: src/ui/AnalysisView.ts): every position of a finished game is scored by Kale at
// full strength (a short search each, as the web game), then a window shows each side's
// accuracy and slips, the winning-chances graph and the key moments. A moment hands the position back to
// the caller (the game screen, or the archived-game replay in the Account window), which shows it on its
// board with the better move marked. One analysis at a time; the last one is kept, so reopening is instant.
using System.Collections.Generic;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class AnalysisWindow
    {
        static GameReview review;
        static string key, fen0;
        static Task<GameReview> task;
        static volatile int done;
        static int total;

        /// <summary>Analyses the game (start position + UCI moves) and opens the window; <paramref name="onMoment"/>
        /// gets a key moment the player picks (the window is closed first).</summary>
        public static void Open(Boot app, string startFen, List<string> moves, System.Action<MoveReview> onMoment)
        {
            if (moves == null || moves.Count < 2) return;
            startFen = string.IsNullOrEmpty(startFen) ? ChessBoard.StartFen : startFen;
            string k = startFen + "|" + string.Join(" ", moves);
            if (review != null && key == k) { Show(app, onMoment); return; }
            if (task != null && key == k) { app.StartCoroutine(Progress(app, onMoment)); return; }
            key = k;
            fen0 = startFen;
            review = null;
            done = 0;
            total = moves.Count + 1;
            string f0 = startFen;
            var list = new List<string>(moves);
#if UNITY_WEBGL && !UNITY_EDITOR
            // no threads in the browser: one position per frame, each a shorter search
            var tcs = new TaskCompletionSource<GameReview>();
            task = tcs.Task;
            app.StartCoroutine(StepWise(f0, list, tcs));
#else
            task = Task.Run(() => Score(f0, list));
#endif
            app.StartCoroutine(Progress(app, onMoment));
        }

        /// <summary>One line for a key moment: "12. Qxb7??  Blunder  ·  Better: Nf3" (no markup).</summary>
        public static string Line(string startFen, MoveReview m) =>
            $"{MoveNo(string.IsNullOrEmpty(startFen) ? ChessBoard.StartFen : startFen, m)} {m.San}{Glyph(m.Label)}   {LabelName(m.Label)}" + (m.BestSan != null ? "   ·   " + Lang.F("Better: {0}", m.BestSan) : "");

        /// <summary>Every position scored by Kale on a worker thread; one engine for the whole game (its table carries over).</summary>
        static GameReview Score(string f0, List<string> moves)
        {
            var engine = new ChessAI(1);
            var positions = Analysis.Positions(f0, moves);
            var evals = new PositionEval[positions.Count];
            for (int i = 0; i < positions.Count; i++)
            {
                var b = positions[i];
                var raw = Analysis.Terminal(b) ?? Analysis.Evaluate(engine, b);
                evals[i] = Analysis.ToWhite(raw, b.Turn);
                done = i + 1;
            }
            return Analysis.Review(f0, moves, evals);
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        static System.Collections.IEnumerator StepWise(string f0, List<string> moves, TaskCompletionSource<GameReview> tcs)
        {
            var engine = new ChessAI(1, 16);
            var positions = Analysis.Positions(f0, moves);
            var evals = new PositionEval[positions.Count];
            for (int i = 0; i < positions.Count; i++)
            {
                var b = positions[i];
                var raw = Analysis.Terminal(b) ?? Analysis.Evaluate(engine, b, 120);
                evals[i] = Analysis.ToWhite(raw, b.Turn);
                done = i + 1;
                yield return null;
            }
            tcs.SetResult(Analysis.Review(f0, moves, evals));
        }
#endif

        static System.Collections.IEnumerator Progress(Boot app, System.Action<MoveReview> onMoment)
        {
            // the upright phone form: the full canvas width, not scaled down (unity/PHONE-LAYOUT.md)
            bool c = Boot.ScreenCompact;
            float dw = c ? PDialog.W : 720, cw = c ? PDialog.Inner : 660;
            var d = app.OpenModal(dw, 300);
            var title = Ui.Label(d, "Title", Ui.Spaced(Lang.Upper(Lang.T("Game analysis")), 1), Theme.Display, 34, Win.GoldHi, TextAnchor.MiddleCenter);
            title.rectTransform.At(0, -50, cw, 50, 0.5f, 1);
            var label = Ui.Label(d, "Progress", "", Theme.Name, 22, Win.Ivory, TextAnchor.MiddleCenter);
            label.rectTransform.At(0, -120, cw, 32, 0.5f, 1);
            var track = Ui.Image(d, "Track", Theme.Hex("#120b08"), Theme.Rounded);
            track.rectTransform.At(0, -170, c ? cw : 560, 10, 0.5f, 1);
            var fill = Ui.Image(track.transform, "Fill", Win.Gold, Theme.Rounded).rectTransform;
            fill.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            var t = task;
            while (t != null && !t.IsCompleted)
            {
                if (label == null) yield break;   // the window was closed
                label.text = Lang.F("Analysing positions… {0} / {1}", done, total);
                fill.anchorMax = new Vector2(done / (float)total, 1);
                yield return new WaitForSeconds(0.1f);
            }
            if (t == null || t != task || label == null) yield break;
            task = null;
            if (t.IsFaulted) { label.text = Lang.T("The analysis could not run."); yield break; }
            review = t.Result;
            Show(app, onMoment);
        }

        public static string Glyph(MoveLabel l) => l == MoveLabel.Blunder ? "??" : l == MoveLabel.Mistake ? "?" : l == MoveLabel.Inaccuracy ? "?!" : "";
        public static string LabelName(MoveLabel l) => Lang.T(l == MoveLabel.Blunder ? "Blunder" : l == MoveLabel.Mistake ? "Mistake" : l == MoveLabel.Inaccuracy ? "Inaccuracy" : "Good move");
        public static string MoveNo(string startFen, MoveReview m)
        {
            var b0 = new ChessBoard(startFen);
            int full = b0.FullmoveNumber + (m.Ply + (b0.Turn == Side.Black ? 1 : 0)) / 2;
            return full + (m.Side == Side.White ? "." : "…");
        }

        /// <summary>The key moments: mistakes and blunders (else the inaccuracies), the worst first, at most eight.</summary>
        static List<MoveReview> Moments()
        {
            var bad = review.Moves.FindAll(m => m.Label >= MoveLabel.Mistake);
            if (bad.Count == 0) bad = review.Moves.FindAll(m => m.Label == MoveLabel.Inaccuracy);
            bad.Sort((a, b) => b.Loss.CompareTo(a.Loss));
            if (bad.Count > 8) bad.RemoveRange(8, bad.Count - 8);
            bad.Sort((a, b) => a.Ply.CompareTo(b.Ply));
            return bad;
        }

        static void Show(Boot app, System.Action<MoveReview> onMoment)
        {
            var moments = Moments();
            // the upright phone form: the full canvas width and larger rows, not scaled down (unity/PHONE-LAYOUT.md)
            bool c = Boot.ScreenCompact;
            float dw = c ? PDialog.W : 900, cw = c ? PDialog.Inner : 840;
            float graphTop = c ? -262 : -220, rowH = c ? 64 : 44, rowStep = c ? 72 : 52, plateH = c ? L.Touch : 56;
            const float GH = 120;
            float GW = c ? cw : 800;
            float headY = graphTop - GH - 32, rowsTop = headY - 32;
            float h = c ? -rowsTop + Mathf.Max(1, moments.Count) * rowStep + 24 + plateH + 30
                        : 540 + Mathf.Max(1, moments.Count) * 52;   // the rows, then room for the Close plate
            var d = app.OpenModal(dw, h);
            var title = Ui.Label(d, "Title", Ui.Spaced(Lang.Upper(Lang.T("Game analysis")), 1), Theme.Display, 34, Win.GoldHi, TextAnchor.MiddleCenter);
            title.rectTransform.At(0, -44, cw, 46, 0.5f, 1);
            var sub = Ui.Label(d, "Engine", Lang.T("Kale engine, full strength"), Theme.Name, c ? L.Min : 18, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
            sub.rectTransform.At(0, -82, cw, 24, 0.5f, 1);

            // accuracy and slips per side
            for (int s = 0; s < 2; s++)
            {
                float colW = c ? cw / 2 - 8 : 400;
                float x = (s == 0 ? -1 : 1) * (c ? cw / 4 : 215);
                var who = Ui.Label(d, "Side" + s, Ui.Spaced(Lang.Upper(Lang.T(s == 0 ? "White" : "Black")), 1), Theme.BodyBold, c ? L.Min : 16, Win.Gold, TextAnchor.MiddleCenter);
                who.rectTransform.At(x, -120, colW, 24, 0.5f, 1);
                var acc = Ui.Label(d, "Acc" + s, Lang.F("{0}% accuracy", review.Accuracy[s]), Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
                acc.resizeTextForBestFit = true; acc.resizeTextMinSize = 22; acc.resizeTextMaxSize = 30;
                acc.rectTransform.At(x, -152, colW, 40, 0.5f, 1);
                var cnt = Ui.Label(d, "Counts" + s, Lang.F("{0} inaccuracies · {1} mistakes · {2} blunders", review.Counts[s, 0], review.Counts[s, 1], review.Counts[s, 2]), Theme.Name, c ? L.Min : 17, Win.Text, c ? TextAnchor.UpperCenter : TextAnchor.MiddleCenter);
                if (c) cnt.horizontalOverflow = HorizontalWrapMode.Wrap;
                cnt.rectTransform.At(x, c ? -196 : -190, colW, c ? 56 : 24, 0.5f, 1);
            }

            // the winning-chances graph: White above the line, Black below; a dot on each slip
            var g = Ui.Image(d, "Graph", Theme.Hex("#120b08", 0.85f), Theme.Rounded);
            g.rectTransform.At(0, graphTop - GH / 2, GW, GH, 0.5f, 1);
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
            float left = (dw - (c ? cw : 800)) / 2;
            var head = Ui.Label(d, "MomentsTitle", Ui.Spaced(Lang.Upper(Lang.T("Key moments")), 1), Theme.BodyBold, c ? L.Min : 16, Win.Gold, TextAnchor.MiddleLeft);
            head.rectTransform.At(left, headY, 600, 24, 0, 1);
            if (moments.Count == 0)
            {
                var clean = Ui.Label(d, "Clean", Lang.T("No mistakes – a clean game."), Theme.Name, 20, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Italic);
                clean.rectTransform.At(left, rowsTop - 2, c ? cw : 800, 30, 0, 1);
            }
            for (int i = 0; i < moments.Count; i++)
            {
                var m = moments[i];
                string text = $"{MoveNo(fen0, m)} {m.San}{Glyph(m.Label)}   {LabelName(m.Label)}" + (m.BestSan != null ? "   ·   " + Lang.F("Better: {0}", m.BestSan) : "");
                var row = Win.Choice(d, "Moment" + i, false, () => { app.CloseModal(); onMoment(m); });
                row.GetComponent<RectTransform>().At(0, rowsTop - i * rowStep, c ? cw : 800, rowH, 0.5f, 1);
                var l = Ui.Label(row.transform, "Text", text, Theme.Name, c ? 20 : 19, Win.Ivory, TextAnchor.MiddleLeft);
                if (c) { l.resizeTextForBestFit = true; l.resizeTextMinSize = L.Min; l.resizeTextMaxSize = 20; l.horizontalOverflow = HorizontalWrapMode.Wrap; }
                l.rectTransform.Fill(18, 0, 18, 0);
            }
            var close = Win.Plate(d, "Close", Lang.T("Close"), true, () => app.CloseModal(), c ? L.Min : 16);
            close.GetComponent<RectTransform>().At(0, c ? 30 : 40, c ? 280 : 220, plateH, 0.5f, 0);
        }
    }
}
