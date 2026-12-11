// Lessons (Tutorial): one task per lesson on a real position. The first completion of a lesson gives
// game points; every lesson can be replayed (web: the lesson picker of src/ui/UIManager.ts).
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class LessonsScreen : ScreenBase
    {
        public override void Build()
        {
            var f = Win.Build(root, Lang.T("Learn by playing"), Lang.T("Learn the rules, starting with castling"), Lang.T("Lessons"), () => app.Show(ScreenId.Menu));
            var p = Store.Profile.progress;
            var lead = Ui.Label(f.Body, "Lead", Lang.T("Each lesson is one task on a real position. The first completion of a lesson gives game points; you can replay any lesson."), Theme.Name, 20, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft, FontStyle.Italic);
            lead.rectTransform.At(44, -22, 1680 - 88, 30, 0, 1);
            lead.horizontalOverflow = HorizontalWrapMode.Wrap;

            float cw = (1680 - 88 - 24) / 2f, ch = 136;
            int done = 0;
            for (int i = 0; i < Lessons.All.Length; i++)
            {
                var l = Lessons.All[i];
                bool finished = p.LessonRuns(l.Id) > 0;
                if (finished) done++;
                var card = Win.Choice(f.Body, "Lesson" + l.Id, false, () => Start(l.Id));
                card.GetComponent<RectTransform>().At(44 + (i % 2) * (cw + 24), -74 - (i / 2) * (ch + 16), cw, ch, 0, 1);
                var t = card.transform;
                var no = Ui.Image(t, "No", Theme.Hex("#2a1d12"), Theme.Circle);
                no.rectTransform.At(24, 0, 56, 56, 0, 0.5f);
                var no2 = no.gameObject.AddComponent<UnityEngine.UI.Outline>(); no2.effectColor = Win.Gold; no2.effectDistance = new Vector2(1.5f, -1.5f);
                var nl = Ui.Label(no.transform, "N", (i + 1).ToString(), Theme.Display, 26, Win.GoldHi, TextAnchor.MiddleCenter);
                nl.rectTransform.Fill();
                var title = Ui.Label(t, "Title", Ui.Spaced(Lang.Upper(l.Title), 1), Theme.Display, 24, Win.Ivory, TextAnchor.MiddleLeft);
                title.rectTransform.At(100, -22, cw - 330, 32, 0, 1);
                var task = Ui.Label(t, "Task", l.Task, Theme.Name, 18, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
                task.rectTransform.At(100, -60, cw - 330, 60, 0, 1);
                task.horizontalOverflow = HorizontalWrapMode.Wrap;
                var state = Ui.Label(t, "State", finished ? "✓  " + Lang.T("Done") : Lang.F("+{0} game pts", Balance.LessonFirst), Theme.BodyBold, 17, finished ? Win.GoldHi : Win.Text, TextAnchor.MiddleRight);
                state.rectTransform.At(-24, 26, 200, 26, 1, 0.5f);
                var go = Win.Plate(t, "Start", Lang.T(finished ? "Replay" : "Start"), !finished, () => Start(l.Id), 15, "play");
                go.GetComponent<RectTransform>().At(-24, -24, 190, 50, 1, 0.5f);
            }
            Win.Status(f, Lang.F("{0} of {1} lessons complete", done, Lessons.All.Length), Lang.F("Lesson game points: {0}", p.tutorial));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)));
        }

        void Start(string id)
        {
            app.Mode = MatchMode.Lesson;
            app.LessonId = id;
            app.Show(ScreenId.Game);
        }
    }
}
