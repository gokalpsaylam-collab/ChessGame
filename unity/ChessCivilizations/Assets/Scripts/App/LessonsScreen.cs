// Tutorial: LESSONS | PUZZLES (web: src/ui/TutorialView.ts). A lesson is one task on a real position;
// its first completion gives game points and it can be replayed. Puzzles are positions from engine
// games (find the mate or the winning move); they give no game points but count toward achievements, and
// the puzzle of the day on top keeps a daily streak.
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class LessonsScreen : ScreenBase
    {
        public override void Build()
        {
            if (Compact) { BuildUpright(); return; }
            bool puzzles = app.TutorialTab == 1;
            var f = Win.Build(root, Lang.T("Learn by playing"), Lang.T("Learn the rules, starting with castling"), Lang.T(puzzles ? "Puzzles" : "Lessons"), () => app.Show(ScreenId.Menu));
            Win.Toggle(f.Aside, new[] { Lang.T("Lessons"), Lang.T("Puzzles") }, app.TutorialTab, i => { if (i != app.TutorialTab) { app.TutorialTab = i; app.Show(ScreenId.Lessons); } }, 190);
            var lead = Ui.Label(f.Body, "Lead", Lang.T(puzzles
                ? "Real positions from engine games. Find the winning move; the other side answers by itself. Puzzles give no game points, but they count toward achievements."
                : "Each lesson is one task on a real position. The first completion of a lesson gives game points; you can replay any lesson."), Theme.Name, 20, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft, FontStyle.Italic);
            lead.rectTransform.At(44, -22, 1680 - 88, 30, 0, 1);
            lead.horizontalOverflow = HorizontalWrapMode.Wrap;

            float bodyH = Mathf.Max(300, f.Body.rect.height > 1 ? f.Body.rect.height : 640);
            float top = -70;
            if (puzzles) { DailyCard(f.Body, top); top -= 124; }
            var list = Win.Scroll(f.Body, "List", 44, top, 1680 - 88, bodyH + top - 14, out _, puzzles ? "puzzles" : "lessons");
            float cw = (1680 - 88 - 14 - 24) / 2f, ch = 120;
            int n = puzzles ? Puzzles.All.Length : Lessons.All.Length, done = 0;
            var solved = Store.SolvedPuzzles();
            var p = Store.Profile.progress;
            for (int i = 0; i < n; i++)
            {
                string title, task, stateText; bool finished; System.Action go;
                if (puzzles)
                {
                    var pz = Puzzles.All[i];
                    finished = solved.ContainsKey(pz.Id);
                    title = pz.KindName; task = pz.Task;
                    stateText = finished ? "✓  " + Lang.T(solved[pz.Id] ? "Clean" : "Done") : "";
                    go = () => StartPuzzle(pz.Id);
                }
                else
                {
                    var l = Lessons.All[i];
                    finished = p.LessonRuns(l.Id) > 0;
                    title = l.Title; task = l.Task;
                    stateText = finished ? "✓  " + Lang.T("Done") : Lang.F("+{0} game pts", Balance.LessonFirst);
                    go = () => StartLesson(l.Id);
                }
                if (finished) done++;
                var card = Win.Choice(list, "Item" + i, false, () => go());
                card.GetComponent<RectTransform>().At((i % 2) * (cw + 24), -(i / 2) * (ch + 14), cw, ch, 0, 1);
                var t = card.transform;
                var no = Ui.Image(t, "No", Theme.Hex("#2a1d12"), Theme.Circle);
                no.rectTransform.At(22, 0, 52, 52, 0, 0.5f);
                var no2 = no.gameObject.AddComponent<UnityEngine.UI.Outline>(); no2.effectColor = Win.Gold; no2.effectDistance = new Vector2(1.5f, -1.5f);
                var nl = Ui.Label(no.transform, "N", (i + 1).ToString(), Theme.Display, 24, Win.GoldHi, TextAnchor.MiddleCenter);
                nl.rectTransform.Fill();
                var tl = Ui.Label(t, "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleLeft);
                tl.rectTransform.At(92, -18, cw - 320, 30, 0, 1);
                var tk = Ui.Label(t, "Task", task, Theme.Name, 17, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
                tk.rectTransform.At(92, -52, cw - 320, 56, 0, 1);
                tk.horizontalOverflow = HorizontalWrapMode.Wrap;
                var state = Ui.Label(t, "State", stateText, Theme.BodyBold, 16, finished ? Win.GoldHi : Win.Text, TextAnchor.MiddleRight);
                state.rectTransform.At(-22, 24, 200, 24, 1, 0.5f);
                var b = Win.Plate(t, "Start", Lang.T(finished ? "Replay" : "Start"), !finished, () => go(), 15, "play");
                b.GetComponent<RectTransform>().At(-22, -20, 180, 46, 1, 0.5f);
            }
            Win.EndScroll(list, -((n + 1) / 2) * (ch + 14), 0);
            if (puzzles) Win.Status(f, Lang.F("{0} of {1} puzzles solved", done, n), Lang.T("Puzzles count toward achievements, not game points."));
            else Win.Status(f, Lang.F("{0} of {1} lessons complete", done, n), Lang.F("Lesson game points: {0}", p.tutorial));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)));
        }

        void StartLesson(string id)
        {
            app.Mode = MatchMode.Lesson;
            app.LessonId = id;
            app.PuzzleId = null;
            app.Show(ScreenId.Game);
        }

        /// <summary>The puzzle of the day over the list: its task, today's state, the streak (web: dailyCard).</summary>
        void DailyCard(RectTransform body, float y)
        {
            int today = Puzzles.Today;
            var pz = Puzzles.Daily(today);
            var prog = Store.Profile.progress;
            bool done = prog.Count("puzzles.dailyLast") == today;
            int streak = ProgressEngine.DailyStreak(prog, today);
            var card = Win.Choice(body, "Daily", true, () => StartPuzzle(pz.Id, true));
            card.GetComponent<RectTransform>().At(44, y, 1680 - 88, 110, 0, 1);
            var t = card.transform;
            var ic = Ui.Image(t, "Icon", Theme.Hex("#2a1d12"), Theme.Circle);
            ic.rectTransform.At(26, 0, 60, 60, 0, 0.5f);
            var o = ic.gameObject.AddComponent<UnityEngine.UI.Outline>(); o.effectColor = done ? Theme.Hex("#9fd08c") : Win.Gold; o.effectDistance = new Vector2(1.5f, -1.5f);
            var il = Ui.Label(ic.transform, "Mark", done ? "✓" : "★", Theme.Display, 28, done ? Theme.Hex("#9fd08c") : Win.GoldHi, TextAnchor.MiddleCenter);
            il.rectTransform.Fill();
            var k = Ui.Label(t, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Puzzle of the day") + " · " + pz.KindName), 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(110, -14, 900, 22, 0, 1);
            var tk = Ui.Label(t, "Task", pz.Task, Theme.Display, 24, Win.Ivory, TextAnchor.MiddleLeft);
            tk.rectTransform.At(110, -40, 900, 32, 0, 1);
            var st = Ui.Label(t, "State", Lang.T(done ? "Solved today – a new one tomorrow." : "A new puzzle every day. Solve it on days in a row for a streak."), Theme.Name, 17, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft, FontStyle.Italic);
            st.rectTransform.At(110, -74, 900, 24, 0, 1);
            float right = -22;
            if (!done)
            {
                var b = Win.Plate(t, "Solve", Lang.T("Solve"), true, () => StartPuzzle(pz.Id, true), 15, "play");
                b.GetComponent<RectTransform>().At(right, 0, 170, 50, 1, 0.5f);
                right -= 190;
            }
            if (streak > 0)
            {
                var sn = Ui.Label(t, "Streak", streak.ToString(), Theme.Display, 34, Win.GoldHi, TextAnchor.MiddleCenter, FontStyle.Bold);
                sn.rectTransform.At(right - 60, 12, 150, 40, 1, 0.5f);
                var sl = Ui.Label(t, "StreakLabel", Lang.F("{0}-day streak", streak), Theme.Name, 15, Theme.Hex("#cdbb9c"), TextAnchor.MiddleCenter);
                sl.rectTransform.At(right - 60, -20, 150, 22, 1, 0.5f);
            }
        }

        void StartPuzzle(string id, bool daily = false)
        {
            app.Mode = MatchMode.Lesson;
            app.LessonId = null;
            app.PuzzleId = id;
            app.PuzzleDaily = daily ? Puzzles.Today : -1;
            app.Show(ScreenId.Game);
        }
    }
}
