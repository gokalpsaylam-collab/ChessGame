// Main menu, first-time profile setup and match setup.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class MenuScreen : ScreenBase
    {
        public override void Build()
        {
            var p = Store.Profile;
            // darker band on the left so the title and buttons read over the hall
            var band = Ui.Image(root, "Band", new Color(0.04f, 0.045f, 0.055f, 0.62f));
            band.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(760, 0));

            var small = Ui.Label(root, "Chess", "C H E S S", Theme.Display, 34, Theme.Text, TextAnchor.MiddleLeft);
            small.rectTransform.At(110, 210, 600, 50, 0, 0.5f);
            var title = Ui.Label(root, "Title", "CIVILIZATIONS", Theme.Display, 92, Theme.White, TextAnchor.MiddleLeft, FontStyle.Bold);
            title.rectTransform.At(100, 130, 900, 120, 0, 0.5f);
            title.gameObject.AddComponent<UnityEngine.UI.Shadow>().effectDistance = new Vector2(0, -4);
            var tag = Ui.Label(root, "Tagline", "FOUR EMPIRES.  ONE BOARD.", Theme.Body, 22, Theme.TextDim, TextAnchor.MiddleLeft);
            tag.rectTransform.At(112, 60, 600, 30, 0, 0.5f);

            var items = new (string label, Ui.ButtonKind kind, UnityEngine.Events.UnityAction act)[]
            {
                ("Play", Ui.ButtonKind.Primary, () => app.Show(ScreenId.MatchSetup)),
                ("Profile", Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Profile)),
                ("Settings", Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Settings)),
                ("Quit", Ui.ButtonKind.Ghost, Application.Quit),
            };
            for (int i = 0; i < items.Length; i++)
            {
                var b = Ui.Button(root, items[i].label, items[i].label, items[i].kind, items[i].act, 26);
                b.GetComponent<RectTransform>().At(110, -40 - i * 86, 380, 68, 0, 0.5f);
            }

            // profile chip (top right)
            var chip = Ui.Panel(root, "ProfileChip");
            chip.rectTransform.At(-40, -40, 380, 84, 1, 1);
            var chipBtn = chip.gameObject.AddComponent<UnityEngine.UI.Button>();
            chipBtn.onClick.AddListener(() => app.Show(ScreenId.Profile));
            var av = Ui.Picture(chip.transform, "Avatar", Theme.Avatar(p.Civ, p.avatar));
            av.rectTransform.At(14, 0, 60, 60, 0, 0.5f);
            var name = Ui.Label(chip.transform, "Name", p.username, Theme.Name, 26, Theme.White, TextAnchor.LowerLeft, FontStyle.Bold);
            name.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0), new Vector2(88, -2), new Vector2(-100, 32));
            var title2 = Progression.TitleFor(p.Level);
            var lvl = Ui.Label(chip.transform, "Level", $"LEVEL {p.Level} · {title2.Name.ToUpperInvariant()}", Theme.BodyBold, 15, Theme.TextDim, TextAnchor.UpperLeft);
            lvl.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 1), new Vector2(88, -6), new Vector2(-100, 22));

            // active civilization card (bottom right)
            var civ = Catalog.Get(p.Civ);
            var card = Ui.Panel(root, "CivCard");
            card.rectTransform.At(-60, 80, 560, 250, 1, 0);
            var banner = Ui.Picture(card.transform, "Banner", Theme.Banner(p.Civ));
            banner.rectTransform.At(20, 0, 130, 210, 0, 0.5f);
            var label = Ui.Label(card.transform, "Label", "ACTIVE CIVILIZATION", Theme.BodyBold, 14, Theme.TextDim, TextAnchor.MiddleLeft);
            label.rectTransform.At(170, -36, 260, 22, 0, 1);
            var cn = Ui.Label(card.transform, "Civ", civ.Name.ToUpperInvariant(), Theme.Display, 40, Theme.White, TextAnchor.MiddleLeft, FontStyle.Bold);
            cn.rectTransform.At(168, -74, 260, 50, 0, 1);
            var ct = Ui.Label(card.transform, "Tag", civ.Tag, Theme.Body, 19, Theme.Text, TextAnchor.UpperLeft);
            ct.rectTransform.At(170, -110, 230, 28, 0, 1);
            var cs = Ui.Label(card.transform, "Symbol", civ.Symbol, Theme.Body, 16, Theme.TextDim, TextAnchor.UpperLeft);
            cs.rectTransform.At(170, -140, 230, 44, 0, 1);
            var change = Ui.Button(card.transform, "Change", "Change", Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Profile), 18);
            change.GetComponent<RectTransform>().At(170, 24, 130, 44, 0, 0);
            var king = Ui.Picture(card.transform, "King", Theme.Piece(p.Civ, Side.White, PieceType.King));
            king.rectTransform.At(-20, 10, 130, 200, 1, 0);

            var ver = Ui.Label(root, "Version", "v1.0 · Unity edition", Theme.Body, 15, Theme.TextDim, TextAnchor.MiddleCenter);
            ver.rectTransform.At(0, 24, 400, 24, 0.5f, 0);
        }
    }

    /// <summary>First launch: choose a civilization, then a name and an avatar.</summary>
    public class OnboardingScreen : ScreenBase
    {
        int step;
        Civ civ = Civ.Turkish;
        string username = "";
        int avatar = 1;
        string error = "";

        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            var shade = Ui.Image(root, "Shade", new Color(0.05f, 0.05f, 0.07f, 0.72f));
            shade.rectTransform.Fill();
            var eyebrow = Ui.Label(root, "Eyebrow", $"CREATE YOUR PROFILE  ·  STEP {step + 1} OF 2", Theme.BodyBold, 18, Theme.TextDim, TextAnchor.MiddleCenter);
            eyebrow.rectTransform.At(0, -60, 900, 30, 0.5f, 1);
            var title = Ui.Label(root, "Title", step == 0 ? "Choose your civilization" : "Create your identity", Theme.Display, 48, Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -110, 1200, 64, 0.5f, 1);
            if (step == 0) CivStep(); else IdentityStep();
        }

        void CivStep()
        {
            var help = Ui.Label(root, "Help", "Civilizations change how your army looks – the rules stay the same. You can change this later.", Theme.Body, 21, Theme.TextDim, TextAnchor.MiddleCenter);
            help.rectTransform.At(0, -170, 1200, 30, 0.5f, 1);
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                var card = Ui.Card(root, "Civ" + c.Key, Theme.Banner(id), c.Name, c.Tag, id == civ, () => { civ = id; avatar = 1; Paint(); });
                card.GetComponent<RectTransform>().At(-435 + i * 290, 150, 260, 380);
            }
            // the chosen civilization's real pieces
            var row = Ui.Panel(root, "Pieces");
            row.rectTransform.At(0, -170, 1000, 190);
            var lbl = Ui.Label(row.transform, "Label", $"Your pieces – {Catalog.Get(civ).Name}", Theme.BodyBold, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            lbl.rectTransform.At(24, -24, 600, 26, 0, 1);
            var types = new[] { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            for (int i = 0; i < 6; i++)
                for (int s = 0; s < 2; s++)
                {
                    var side = s == 0 ? Side.White : Side.Black;
                    var sq = Ui.Image(row.transform, $"Sq{i}{s}", (i + s) % 2 == 0 ? Theme.Hex("#e6e0d2") : Theme.Hex("#4a4f57"));
                    sq.rectTransform.At(40 + i * 156 + s * 72, -18, 70, 70, 0, 0.5f);
                    var pc = Ui.Picture(sq.transform, "P", Theme.Piece(civ, side, types[i]));
                    pc.rectTransform.Fill();
                }
            var next = Ui.Button(root, "Continue", "Continue", Ui.ButtonKind.Primary, () => { step = 1; Paint(); }, 24);
            next.GetComponent<RectTransform>().At(0, 60, 320, 64, 0.5f, 0);
        }

        void IdentityStep()
        {
            var nameLbl = Ui.Label(root, "NameLabel", "Your name", Theme.BodyBold, 20, Theme.TextDim, TextAnchor.MiddleLeft);
            nameLbl.rectTransform.At(-550, -200, 500, 30, 0.5f, 1);
            var fieldBg = Ui.Panel(root, "NameField", Theme.Hex("#121418", 0.95f));
            fieldBg.rectTransform.At(-520, -260, 560, 64, 0.5f, 1);
            var text = Ui.Label(fieldBg.transform, "Text", "", Theme.Name, 30, Theme.White, TextAnchor.MiddleLeft, FontStyle.Bold);
            text.rectTransform.Fill(18, 0, 18, 0);
            text.supportRichText = false;
            var placeholder = Ui.Label(fieldBg.transform, "Placeholder", "Commander name", Theme.Body, 24, Theme.TextDim, TextAnchor.MiddleLeft);
            placeholder.rectTransform.Fill(18, 0, 18, 0);
            var input = fieldBg.gameObject.AddComponent<UnityEngine.UI.InputField>();
            input.textComponent = text; input.placeholder = placeholder; input.characterLimit = 18; input.text = username;
            input.onValueChanged.AddListener(v => username = v);
            var msg = Ui.Label(root, "Msg", error.Length > 0 ? error : "2–18 characters. Shown on your profile and in matches.", Theme.Body, 17, error.Length > 0 ? Theme.Danger : Theme.TextDim, TextAnchor.MiddleLeft);
            msg.rectTransform.At(-500, -332, 600, 26, 0.5f, 1);

            var avLbl = Ui.Label(root, "AvatarLabel", "Avatar", Theme.BodyBold, 20, Theme.TextDim, TextAnchor.MiddleLeft);
            avLbl.rectTransform.At(-550, -390, 500, 30, 0.5f, 1);
            var c = Catalog.Get(civ);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                string label = idx == 0 ? "Civilization emblem" : c.AvatarNames[idx - 1];
                var card = Ui.Card(root, "Avatar" + idx, Theme.Avatar(civ, idx), label, null, avatar == idx, () => { avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(-726 + i * 158, -440, 148, 190, 0.5f, 1);
            }

            // live preview card
            var prev = Ui.Panel(root, "Preview");
            prev.rectTransform.At(560, 30, 400, 420);
            var pic = Ui.Picture(prev.transform, "Avatar", Theme.Avatar(civ, avatar));
            pic.rectTransform.At(0, -40, 170, 170, 0.5f, 1);
            var nm = Ui.Label(prev.transform, "Name", username.Length > 0 ? username : "Your name", Theme.Name, 34, Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            nm.rectTransform.At(0, -240, 360, 46, 0.5f, 1);
            input.onValueChanged.AddListener(v => nm.text = v.Length > 0 ? v : "Your name");
            var cv = Ui.Label(prev.transform, "Civ", $"{c.Name} · {c.Tag}", Theme.Body, 19, Theme.TextDim, TextAnchor.MiddleCenter);
            cv.rectTransform.At(0, -286, 360, 28, 0.5f, 1);
            var later = Ui.Label(prev.transform, "Later", "You can change these later.", Theme.Body, 16, Theme.TextDim, TextAnchor.MiddleCenter);
            later.rectTransform.At(0, 24, 360, 24, 0.5f, 0);

            var back = Ui.Button(root, "Back", "Back", Ui.ButtonKind.Ghost, () => { step = 0; error = ""; Paint(); }, 22);
            back.GetComponent<RectTransform>().At(-180, 60, 220, 60, 0.5f, 0);
            var create = Ui.Button(root, "Create", "Create profile", Ui.ButtonKind.Primary, Create, 24);
            create.GetComponent<RectTransform>().At(100, 60, 320, 64, 0.5f, 0);
        }

        void Create()
        {
            var name = Profile.CleanName(username);
            if (name.Length < 2) { error = "Enter a name of 2–18 characters."; Paint(); return; }
            var p = Store.Profile;
            p.username = name; p.Civ = civ; p.avatar = avatar; p.onboarded = true;
            // a new profile starts in its civilization's own hall and on its own board
            p.hallId = Catalog.FirstHall(civ); p.boardId = Catalog.FirstBoard(civ);
            Store.SaveProfile();
            app.MatchPlayerCiv = civ;
            app.MatchAiCiv = civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.Show(ScreenId.Menu);
        }
    }

    /// <summary>Prepare for battle: both civilizations, side and difficulty.</summary>
    public class MatchSetupScreen : ScreenBase
    {
        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            var shade = Ui.Image(root, "Shade", new Color(0.05f, 0.05f, 0.07f, 0.55f));
            shade.rectTransform.Fill();
            var title = Ui.Label(root, "Title", "PREPARE FOR BATTLE", Theme.Display, 52, Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -60, 1200, 70, 0.5f, 1);

            // face-off: the two kings
            var aiSide = Piece.Other(app.MatchPlayerSide);
            FaceOff(app.MatchPlayerCiv, app.MatchPlayerSide, -260, false);
            FaceOff(app.MatchAiCiv, aiSide, 260, true);
            var vs = Ui.Label(root, "VS", "VS", Theme.Display, 40, Theme.Text, TextAnchor.MiddleCenter, FontStyle.Bold);
            vs.rectTransform.At(0, -190, 120, 60, 0.5f, 1);

            CivList("YOUR CIVILIZATION", -470, app.MatchPlayerCiv, c => { app.MatchPlayerCiv = c; Paint(); });
            CivList("OPPONENT", 470, app.MatchAiCiv, c => { app.MatchAiCiv = c; Paint(); });

            // side + difficulty
            var opts = Ui.Panel(root, "Options");
            opts.rectTransform.At(0, 150, 1660, 130, 0.5f, 0);
            var sideLbl = Ui.Label(opts.transform, "SideLabel", "YOUR SIDE", Theme.BodyBold, 17, Theme.TextDim, TextAnchor.MiddleLeft);
            sideLbl.rectTransform.At(30, -26, 300, 24, 0, 1);
            Segment(opts.transform, new[] { "White", "Black" }, app.MatchPlayerSide == Side.White ? 0 : 1, 30, i => { app.MatchPlayerSide = i == 0 ? Side.White : Side.Black; Paint(); });
            var diffLbl = Ui.Label(opts.transform, "DiffLabel", "AI DIFFICULTY", Theme.BodyBold, 17, Theme.TextDim, TextAnchor.MiddleLeft);
            diffLbl.rectTransform.At(860, -26, 300, 24, 0, 1);
            Segment(opts.transform, new[] { "Easy", "Normal", "Hard" }, (int)app.MatchDifficulty, 860, i => { app.MatchDifficulty = (Difficulty)i; Paint(); });

            var back = Ui.Button(root, "Back", "Back", Ui.ButtonKind.Ghost, () => app.Show(ScreenId.Menu), 22);
            back.GetComponent<RectTransform>().At(-190, 50, 240, 64, 0.5f, 0);
            var start = Ui.Button(root, "Start", "Begin battle", Ui.ButtonKind.Primary, () => app.Show(ScreenId.Game), 24);
            start.GetComponent<RectTransform>().At(120, 50, 340, 68, 0.5f, 0);
        }

        void FaceOff(Civ civ, Side side, float x, bool mirror)
        {
            var king = Ui.Picture(root, "King" + x, Theme.Piece(civ, side, PieceType.King));
            king.rectTransform.At(x, -140, 120, 140, 0.5f, 1);
            if (mirror) king.rectTransform.localScale = new Vector3(-1, 1, 1);
            var n = Ui.Label(root, "Name" + x, Catalog.Get(civ).Name, Theme.Display, 30, Theme.White, mirror ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft, FontStyle.Bold);
            n.rectTransform.At(x + (mirror ? -170 : 170), -190, 220, 40, 0.5f, 1);
            var c = Ui.Label(root, "Char" + x, Catalog.Get(civ).Characters[0], Theme.Body, 18, Theme.TextDim, mirror ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft);
            c.rectTransform.At(x + (mirror ? -170 : 170), -224, 220, 26, 0.5f, 1);
        }

        void CivList(string header, float x, Civ selected, System.Action<Civ> pick)
        {
            var panel = Ui.Panel(root, header);
            panel.rectTransform.At(x, 25, 780, 470);
            var h = Ui.Label(panel.transform, "Header", header, Theme.BodyBold, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            h.rectTransform.At(28, -30, 400, 26, 0, 1);
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == selected;
                var row = Ui.Panel(panel.transform, "Row" + c.Key, sel ? Theme.Hex("#2e2a20", 0.95f) : Theme.PanelSoft);
                if (sel) { var o = row.GetComponent<UnityEngine.UI.Outline>(); o.effectColor = Theme.Selected; o.effectDistance = new Vector2(2, -2); }
                row.rectTransform.At(0, -70 - i * 96, 724, 84, 0.5f, 1);
                var btn = row.gameObject.AddComponent<UnityEngine.UI.Button>();
                btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); pick(id); });
                var medal = Ui.Image(row.transform, "Medal", Theme.Hex(c.Primary), Theme.Circle);
                medal.rectTransform.At(20, 0, 60, 60, 0, 0.5f);
                var em = Ui.Picture(medal.transform, "Emblem", Theme.Emblem(id));
                em.rectTransform.Fill(6, 6, 6, 6);
                var n = Ui.Label(row.transform, "Name", c.Name.ToUpperInvariant(), Theme.Display, 26, Theme.White, TextAnchor.LowerLeft, FontStyle.Bold);
                n.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0), new Vector2(98, -2), new Vector2(-140, 32));
                var t = Ui.Label(row.transform, "Tag", c.Tag, Theme.Body, 18, Theme.TextDim, TextAnchor.UpperLeft);
                t.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 1), new Vector2(98, -4), new Vector2(-140, 26));
            }
        }

        void Segment(Transform parent, string[] labels, int selected, float x, System.Action<int> pick)
        {
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                var b = Ui.Button(parent, labels[i], labels[i], i == selected ? Ui.ButtonKind.Primary : Ui.ButtonKind.Ghost, () => pick(idx), 20);
                b.GetComponent<RectTransform>().At(x + i * 230, -88, 220, 56, 0, 1);
            }
        }
    }
}
