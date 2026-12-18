// Lessons and puzzles, upright phone form (unity/PHONE-LAYOUT.md): the two tabs as plates, the lead, the puzzle
// of the day, then one card per line (number, title, task, state, Start / Replay).
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class LessonsScreen
    {
        void BuildUpright()
        {
            const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;
            bool puzzles = app.TutorialTab == 1;
            var f = Win.Build(root, Lang.T("Learn by playing"), Lang.T("Learn the rules, starting with castling"), Lang.T(puzzles ? "Puzzles" : "Lessons"), () => app.Show(ScreenId.Menu));
            var c = Win.BodyScroll(f, out _);
            float y = -18;
            Win.PlateRow(c, Pad, y, Inner, 64, L.Min, (Lang.T("Lessons"), !puzzles, () => { if (puzzles) { app.TutorialTab = 0; app.Show(ScreenId.Lessons); } }),
                (Lang.T("Puzzles"), puzzles, () => { if (!puzzles) { app.TutorialTab = 1; app.Show(ScreenId.Lessons); } }));
            y -= 80;
            y = Win.Para(c, "Lead", Lang.T(puzzles
                ? "Real positions from engine games. Find the winning move; the other side answers by itself. Puzzles give no game points, but they count toward achievements."
                : "Each lesson is one task on a real position. The first completion of a lesson gives game points; you can replay any lesson."), Pad, y, Inner, L.Min, Theme.Hex("#cdbb9c"), FontStyle.Italic) - 8;

            if (puzzles)
            {
                int today = Puzzles.Today;
                var pz = Puzzles.Daily(today);
                var prog = Store.Profile.progress;
                bool solvedToday = prog.Count("puzzles.dailyLast") == today;
                int streak = ProgressEngine.DailyStreak(prog, today);
                var card = Win.Choice(c, "Daily", true, () => StartPuzzle(pz.Id, true));
                card.GetComponent<RectTransform>().At(Pad, y, Inner, 210, 0, 1);
                var t = card.transform;
                var k = Ui.Label(t, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Puzzle of the day")), 1) + " · " + pz.KindName, Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleLeft);
                k.rectTransform.At(20, -14, Inner - 40, 26, 0, 1);
                Win.Para(t, "Task", pz.Task, 20, -44, Inner - 40, L.Body, Win.Ivory);
                var st = Ui.Label(t, "State", Lang.T(solvedToday ? "Solved today – a new one tomorrow." : "A new puzzle every day. Solve it on days in a row for a streak."), Theme.Name, L.Min, Theme.Hex("#cdbb9c"), TextAnchor.UpperLeft, FontStyle.Italic);
                st.horizontalOverflow = HorizontalWrapMode.Wrap;
                st.rectTransform.At(20, -106, Inner - 40 - (solvedToday ? 0 : 190), 58, 0, 1);
                if (streak > 0)
                {
                    var sl = Ui.Label(t, "Streak", $"<b>{streak}</b>  " + Lang.F("{0}-day streak", streak), Theme.Name, L.Min, Win.GoldHi, TextAnchor.MiddleLeft);
                    sl.rectTransform.At(20, 18, Inner - 230, 26, 0, 0);
                }
                if (!solvedToday)
                {
                    var b = Win.Plate(t, "Solve", Lang.T("Solve"), true, () => StartPuzzle(pz.Id, true), L.Min, "play");
                    b.GetComponent<RectTransform>().At(-16, 16, 180, 64, 1, 0);
                }
                y -= 226;
            }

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
                const float ch = 176;
                var card = Win.Choice(c, "Item" + i, false, () => go());
                card.GetComponent<RectTransform>().At(Pad, y, Inner, ch, 0, 1);
                var t = card.transform;
                var no = Ui.Image(t, "No", Theme.Hex("#2a1d12"), Theme.Circle);
                no.rectTransform.At(16, -16, 52, 52, 0, 1);
                var no2 = no.gameObject.AddComponent<UnityEngine.UI.Outline>(); no2.effectColor = Win.Gold; no2.effectDistance = new Vector2(1.5f, -1.5f);
                var nl = Ui.Label(no.transform, "N", (i + 1).ToString(), Theme.Display, 24, Win.GoldHi, TextAnchor.MiddleCenter);
                nl.rectTransform.Fill();
                var tl = Ui.Label(t, "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, L.Small, Win.Ivory, TextAnchor.MiddleLeft);
                tl.rectTransform.At(84, -18, Inner - 100, 32, 0, 1);
                var tk = Ui.Label(t, "Task", task, Theme.Name, L.Min, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
                tk.rectTransform.At(84, -54, Inner - 100, 56, 0, 1);
                tk.horizontalOverflow = HorizontalWrapMode.Wrap;
                tk.resizeTextForBestFit = true; tk.resizeTextMinSize = 14; tk.resizeTextMaxSize = L.Min;
                var state = Ui.Label(t, "State", stateText, Theme.BodyBold, L.Min, finished ? Win.GoldHi : Win.Text, TextAnchor.MiddleLeft);
                state.rectTransform.At(84, 22, 220, 28, 0, 0);
                var b = Win.Plate(t, "Start", Lang.T(finished ? "Replay" : "Start"), !finished, () => go(), L.Min, "play");
                b.GetComponent<RectTransform>().At(-14, 12, 190, 60, 1, 0);
                y -= ch + 12;
            }
            Win.EndScroll(c, y);
            if (puzzles) Win.Status(f, Lang.F("{0} of {1} puzzles solved", done, n), Lang.T("Puzzles count toward achievements, not game points."));
            else Win.Status(f, Lang.F("{0} of {1} lessons complete", done, n), Lang.F("Lesson game points: {0}", p.tutorial));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)));
        }
    }
}
