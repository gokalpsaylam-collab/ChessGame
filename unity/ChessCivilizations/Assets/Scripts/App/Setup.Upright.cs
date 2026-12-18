// Match setup and first steps, upright phone form (unity/PHONE-LAYOUT.md): one scrolling column in the window.
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class MatchSetupScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;

        void PaintUpright(bool hotseat, bool training)
        {
            var f = Win.Build(root, Lang.T("Battle setup"),
                Lang.T(training ? "Training ground" : hotseat ? "Local Match" : "Two armies. One board."),
                Lang.T(training ? "Training Game" : hotseat ? "Two players on one device" : "Prepare for battle"), () => app.Show(ScreenId.Menu));
            var aiSide = Piece.Other(app.MatchPlayerSide);
            var c = Win.BodyScroll(f, out _);
            float y = -18;
            bool vsAi = !hotseat && !training;
            var pc = Catalog.Get(app.MatchPlayerCiv); var ac = Catalog.Get(app.MatchAiCiv);

            // the face-off line: ♔ JAPAN  VS  TURKISH ♚
            var vs = Ui.Label(c, "FaceOff", $"♔  {Ui.Spaced(Lang.Upper(Lang.T(pc.Name)), 1)}   <color=#c99a4e>VS</color>   {Ui.Spaced(Lang.Upper(Lang.T(ac.Name)), 1)}  ♚", Theme.Display, 24, Win.Ivory, TextAnchor.MiddleCenter);
            vs.rectTransform.At(0, y, Inner, 40, 0.5f, 1);
            y -= 58;

            if (training)
            {
                y = Win.PSection(c, Lang.T("Start position"), y);
                var input = Win.Field(c, "Position", app.TrainingText, Lang.T("Empty = standard position. Or paste a FEN or a PGN."), 8000);
                input.GetComponent<RectTransform>().At(Pad, y, Inner, 110, 0, 1);
                input.lineType = UnityEngine.UI.InputField.LineType.MultiLineNewline;
                input.textComponent.fontSize = L.Min;
                input.textComponent.alignment = TextAnchor.UpperLeft;
                input.textComponent.rectTransform.Fill(16, 10, 16, 10);
                ((UnityEngine.UI.Text)input.placeholder).fontSize = L.Min;
                ((UnityEngine.UI.Text)input.placeholder).alignment = TextAnchor.UpperLeft;
                ((UnityEngine.UI.Text)input.placeholder).rectTransform.Fill(16, 10, 16, 10);
                input.onValueChanged.AddListener(v => app.TrainingText = v);
                y -= 120;
                if (positionError.Length > 0) y = Win.Para(c, "PosError", Lang.T(PositionMessage(positionError)), Pad, y, Inner, L.Min, Theme.Danger);
                y -= 10;
            }

            // your civilization: four rows
            y = Win.PSection(c, Lang.T("Your civilization"), y, (app.MatchPlayerSide == Side.White ? "○  " : "●  ") + Lang.Upper(Lang.T(app.MatchPlayerSide == Side.White ? "White" : "Black")));
            for (int i = 0; i < 4; i++)
            {
                var cv = Catalog.Civs[i];
                var id = cv.Id;
                bool sel = id == app.MatchPlayerCiv;
                var row = Win.Choice(c, "Row" + cv.Key, sel, () => { app.MatchPlayerCiv = id; Paint(); });
                row.GetComponent<RectTransform>().At(Pad, y, Inner, 92, 0, 1);
                var medal = Ui.Image(row.transform, "Medal", Theme.Hex(cv.Primary), Theme.Circle);
                medal.rectTransform.At(14, 0, 64, 64, 0, 0.5f);
                var em = Ui.Picture(medal.transform, "Emblem", Theme.Emblem(id));
                em.rectTransform.Fill(4, 4, 4, 4);
                var n = Ui.Label(row.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(cv.Name)), 1), Theme.Display, L.Small, Win.Ivory, TextAnchor.MiddleLeft);
                n.rectTransform.At(96, 16, Inner - 150, 30, 0, 0.5f);
                var t = Ui.Label(row.transform, "Tag", Lang.T(cv.Tag), Theme.Name, L.Min, Theme.Hex("#cdb994"), TextAnchor.MiddleLeft);
                t.rectTransform.At(96, -16, Inner - 150, 28, 0, 0.5f);
                if (sel) Win.Check(row.transform, -18, -33, 28);
                y -= 102;
            }

            // the opponent: four tiles in a row
            y = Win.PSection(c, Lang.T(hotseat ? "Guest's civilization" : "Opponent"), y - 8, (aiSide == Side.White ? "○  " : "●  ") + Lang.Upper(Lang.T(aiSide == Side.White ? "White" : "Black")));
            float tw = (Inner - 3 * 10) / 4;
            for (int i = 0; i < 4; i++)
            {
                var cv = Catalog.Civs[i];
                var id = cv.Id;
                bool sel = id == app.MatchAiCiv;
                var tile = Win.Choice(c, "Opp" + cv.Key, sel, () => { app.MatchAiCiv = id; Paint(); });
                tile.GetComponent<RectTransform>().At(Pad + i * (tw + 10), y, tw, 126, 0, 1);
                var medal = Ui.Image(tile.transform, "Medal", Theme.Hex(cv.Primary), Theme.Circle);
                medal.rectTransform.At(0, -12, 60, 60, 0.5f, 1);
                var em = Ui.Picture(medal.transform, "Emblem", Theme.Emblem(id));
                em.rectTransform.Fill(4, 4, 4, 4);
                var n = Ui.Label(tile.transform, "Name", Lang.T(cv.Name), Theme.Display, L.Min, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, 12, tw - 8, 28, 0.5f, 0);
                if (sel) Win.Check(tile.transform, -6, -6, 24);
            }
            y -= 142;

            // side
            y = Win.PSection(c, Lang.T("Your side"), y);
            float half = (Inner - 10) / 2;
            for (int i = 0; i < 2; i++)
            {
                int idx = i;
                var b = Win.Plate(c, "Side" + i, Lang.T(i == 0 ? "White" : "Black"), (app.MatchPlayerSide == Side.White ? 0 : 1) == i, () => { app.MatchPlayerSide = idx == 0 ? Side.White : Side.Black; Paint(); }, 17);
                b.GetComponent<RectTransform>().At(Pad + i * (half + 10), y, half, 64, 0, 1);
            }
            y -= 84;

            // difficulty: tiers, then the levels of all three
            if (!hotseat)
            {
                y = Win.PSection(c, Lang.T("AI difficulty"), y, LevelName(app.MatchLevel));
                string[] tiers = { Lang.T("Easy"), Lang.T("Normal"), Lang.T("Hard") };
                float third = (Inner - 20) / 3;
                for (int i = 0; i < 3; i++)
                {
                    int idx = i;
                    var b = Win.Plate(c, "Tier" + i, tiers[i], (int)app.MatchDifficulty == i, () => { app.MatchLevel = AiLevels.Of((Difficulty)idx); Store.SaveAiSetup(app.MatchLevel, app.AiClock); Paint(); }, 17);
                    b.GetComponent<RectTransform>().At(Pad + i * (third + 10), y, third, 64, 0, 1);
                }
                y -= 74;
                float lw = (Inner - 7 * 8) / 8;
                for (int n = 1; n <= 8; n++)
                {
                    int lv = n;
                    bool sel = n == app.MatchLevel;
                    var b = Win.Choice(c, "Level" + n, sel, () => { app.MatchLevel = lv; Store.SaveAiSetup(app.MatchLevel, app.AiClock); Paint(); });
                    b.GetComponent<RectTransform>().At(Pad + (n - 1) * (lw + 8), y, lw, 56, 0, 1);
                    var l = Ui.Label(b.transform, "N", n.ToString(), Theme.Display, L.Small, sel ? Win.GoldHi : Win.Ivory, TextAnchor.MiddleCenter);
                    l.rectTransform.Fill();
                }
                y -= 76;
            }

            // clock (against the computer and on one device)
            if (!training)
            {
                y = Win.PSection(c, Lang.T("Clock"), y);
                float third = (Inner - 20) / 3;
                int cur = hotseat ? app.HotseatClock : app.AiClock;
                for (int i = 0; i < Boot.Clocks.Length; i++)
                {
                    int idx = i;
                    var ck = Boot.Clocks[i];
                    var b = Win.Choice(c, "Clock" + i, cur == i, () =>
                    {
                        if (hotseat) app.HotseatClock = idx; else { app.AiClock = idx; Store.SaveAiSetup(app.MatchLevel, app.AiClock); }
                        Paint();
                    });
                    b.GetComponent<RectTransform>().At(Pad + i * (third + 10), y, third, 92, 0, 1);
                    var l = Ui.Label(b.transform, "Label", ck.minutes == 0 ? Ui.Spaced(Lang.Upper(Lang.T("No clock")), 1) : $"{ck.minutes}+{ck.increment}", Theme.Display, L.Min, Win.Ivory, TextAnchor.MiddleCenter);
                    l.rectTransform.At(0, 14, third - 12, 30);
                    var s = Ui.Label(b.transform, "Sub", ck.minutes == 0 ? Lang.T(hotseat ? "Take-backs allowed" : "Untimed") : Lang.F("{0} min · +{1} s", ck.minutes, ck.increment), Theme.Name, L.Min, Theme.Hex("#cdb994"), TextAnchor.MiddleCenter);
                    s.rectTransform.At(0, -18, third - 12, 26);
                }
                y -= 108;
            }
            else y = Win.Para(c, "Engine", Lang.T("Position games give no rewards.") + "  ·  " + Lang.T("Engine: Kale – the game's own engine, the same on every device"), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
            Win.EndScroll(c, y);

            string side = Lang.T(app.MatchPlayerSide == Side.White ? "White" : "Black");
            var ck2 = Boot.Clocks[Mathf.Clamp(hotseat ? app.HotseatClock : app.AiClock, 0, Boot.Clocks.Length - 1)];
            string clockNote = training ? "" : " · " + (ck2.minutes > 0 ? $"{ck2.minutes}+{ck2.increment}" : Lang.T("No clock"));
            Win.Status(f, Lang.F("{0} vs {1}", Lang.T(pc.Name), Lang.T(ac.Name)), side + clockNote + (vsAi ? " · " + LevelName(app.MatchLevel) : ""));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)), ("⚔  " + Lang.T("Begin battle"), true, Begin));
        }
    }

    public partial class OnboardingScreen
    {
        /// <summary>The first-steps form in one column: name, civilization (four banners), avatar (five portraits), preview.</summary>
        void IdentityUpright(Win.Frame f)
        {
            const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;
            var c = Win.BodyScroll(f, out _);
            float y = -18;
            var cap = Win.PSection(c, Lang.T("Username"), y);
            var input = Win.Field(c, "NameField", username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(Pad, cap, Inner, 72, 0, 1);
            input.onValueChanged.AddListener(v => username = v);
            y = Win.Para(c, "Msg", error.Length > 0 ? Lang.T(error) : Lang.T("2–18 characters. Shown on your profile and in matches."), Pad, cap - 82, Inner, L.Min, error.Length > 0 ? Theme.Danger : Win.Muted);

            y = Win.PSection(c, Lang.T("Civilization"), y - 10);
            float tw = (Inner - 3 * 10) / 4;
            for (int i = 0; i < 4; i++)
            {
                var cc = Catalog.Civs[i];
                var id = cc.Id;
                bool on = id == civ;
                var card = Win.Choice(c, "Civ" + cc.Key, on, () => { civ = id; Paint(); });
                card.GetComponent<RectTransform>().At(Pad + i * (tw + 10), y, tw, 150, 0, 1);
                var banner = Ui.Picture(card.transform, "Banner", Theme.Banner(id));
                banner.rectTransform.At(0, -10, 60, 90, 0.5f, 1);
                var cn = Ui.Label(card.transform, "Name", Lang.T(cc.Name), Theme.Display, L.Min, Win.Ivory, TextAnchor.MiddleCenter);
                cn.rectTransform.At(0, 10, tw - 8, 28, 0.5f, 0);
                if (on) Win.Check(card.transform, -6, -6, 24);
            }
            var def = Catalog.Get(civ);
            y = Win.Para(c, "CivNote", $"{Lang.T(def.Tag)}  ·  {Lang.T("It changes the look, never the rules.")}", Pad, y - 160, Inner, L.Min, Win.Muted, FontStyle.Italic);

            y = Win.PSection(c, Lang.T("Avatar"), y - 10);
            float aw = (Inner - 4 * 10) / 5;
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = avatar == idx;
                var card = Win.Choice(c, "Avatar" + idx, sel, () => { avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(Pad + i * (aw + 10), y, aw, aw + 8, 0, 1);
                var pic = Ui.Picture(card.transform, "Art", Theme.Avatar(civ, idx));
                pic.rectTransform.Fill(6, 6, 6, 6);
                if (sel) Win.Check(card.transform, -4, -4, 22);
            }
            y = Win.Para(c, "AvatarName", Lang.T(avatar == 0 ? "Civilization emblem" : def.AvatarNames[avatar - 1]), Pad, y - aw - 16, Inner, L.Min, Win.Text);

            // preview
            y = Win.PSection(c, Lang.T("Preview"), y - 10);
            var prev = Win.Well(c, "Preview");
            prev.rectTransform.At(Pad, y, Inner, 150, 0, 1);
            var frame = Ui.Image(prev.transform, "Frame", Color.white, Theme.Gradient(true, 8, Win.GoldHi, Theme.Hex("#8a6528"), Win.GoldHi));
            frame.rectTransform.At(18, 0, 116, 116, 0, 0.5f);
            var pic2 = Ui.Image(frame.transform, "Avatar", Color.white, Theme.Avatar(civ, avatar));
            pic2.rectTransform.Fill(4, 4, 4, 4);
            var nm = Ui.Label(prev.transform, "Name", username.Length > 0 ? username : Lang.T("Your name"), Theme.Name, 30, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            nm.rectTransform.At(152, 24, Inner - 170, 42, 0, 0.5f);
            input.onValueChanged.AddListener(v => nm.text = v.Length > 0 ? v : Lang.T("Your name"));
            var cv = Ui.Label(prev.transform, "Civ", $"{Lang.T(def.Name)}  ·  {Lang.T(def.Tag)}", Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            cv.rectTransform.At(152, -18, Inner - 170, 28, 0, 0.5f);
            y -= 160;
            y = Win.Para(c, "Later", Lang.T("You can change your name, civilization and avatar later in your profile."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
            Win.EndScroll(c, y);

            Win.Status(f, Lang.T("Create your profile"), Lang.T("Your name and portrait appear in every match."));
            Win.Actions(f, (Lang.T("Create profile"), true, Create));
        }
    }
}
