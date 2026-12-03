// Main menu, first-time profile setup and match setup.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class MenuScreen : ScreenBase
    {
        // Layout follows the 1920×1080 reference: civ info top-left, player top-right,
        // crown + title centred above a stone band with Profile | PLAY | Settings.
        static readonly Color Ivory = Theme.Hex("#f3ead6"), Parchment = Theme.Hex("#e7dcc4"), Rule = Theme.Hex("#e8d6aa", 0.45f);

        public override void Build()
        {
            var p = Store.Profile;
            var civ = Catalog.Get(p.Civ);

            // readability: darken the top edge and the lower half of the hall painting
            var top = Ui.Image(root, "TopShade", Color.white, Theme.Gradient(true, 0, new Color(0.03f, 0.035f, 0.055f, 0.8f), new Color(0.03f, 0.035f, 0.055f, 0.3f), new Color(0, 0, 0, 0)));
            top.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 300));
            var low = Ui.Image(root, "LowShade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), new Color(0.04f, 0.03f, 0.03f, 0.55f), new Color(0.04f, 0.03f, 0.03f, 0.9f)));
            low.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 180), new Vector2(0, 520));

            BuildCivInfo(p, civ);
            BuildPlayer(p);
            BuildTitle();
            BuildBand();
        }

        // ───────── top left: active civilization ─────────
        void BuildCivInfo(Profile p, CivDef civ)
        {
            var holder = Ui.Rect("ActiveCiv", root);
            holder.Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(56, -34), new Vector2(700, 120));
            Medallion(holder, "Emblem", Theme.Emblem(p.Civ), 92).At(0, -10, 92, 92, 0, 1);
            VRule(holder, 122, -6, 110);

            var kicker = Shadowed(Ui.Label(holder, "Kicker", Ui.Spaced("ACTIVE CIVILIZATION", 1), Theme.Display, 15, Parchment, TextAnchor.UpperLeft));
            kicker.rectTransform.At(150, -6, 420, 22, 0, 1);
            var name = Shadowed(Ui.Label(holder, "CivName", civ.Name.ToUpperInvariant(), Theme.Display, 40, Ivory, TextAnchor.UpperLeft));
            name.rectTransform.At(148, -30, 420, 50, 0, 1);
            var tag = Shadowed(Ui.Label(holder, "Tag", civ.Tag, Theme.Name, 23, Parchment, TextAnchor.UpperLeft));
            tag.rectTransform.At(150, -82, 420, 30, 0, 1);

            float textW = Mathf.Max(kicker.preferredWidth, Mathf.Max(name.preferredWidth, tag.preferredWidth));
            float x = 150 + Mathf.Min(textW, 420) + 34;
            VRule(holder, x, -36, 44);
            var change = Ui.Rect("Change", holder);
            change.At(x + 20, -36, 190, 44, 0, 1);
            var hit = Ui.Image(change, "Hit", new Color(0, 0, 0, 0), null, true);
            hit.rectTransform.Fill();
            var icon = Ui.Picture(change, "Icon", Theme.Icon("swap"));
            icon.color = Parchment;
            icon.rectTransform.At(10, 0, 22, 22, 0, 0.5f);
            var label = Shadowed(Ui.Label(change, "Label", Ui.Spaced("CHANGE", 1), Theme.Display, 17, Parchment, TextAnchor.MiddleLeft));
            label.rectTransform.At(42, 0, 150, 30, 0, 0.5f);
            var btn = change.gameObject.AddComponent<UnityEngine.UI.Button>();
            btn.targetGraphic = label;
            Hover(btn, Parchment, Theme.Hex("#d4bd8f"));
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ProfileScreen.OpenOnCivilization = true; app.Show(ScreenId.Profile); });
        }

        // ───────── top right: player ─────────
        void BuildPlayer(Profile p)
        {
            var holder = Ui.Rect("Player", root);
            holder.Place(new Vector2(1, 1), new Vector2(1, 1), new Vector2(1, 1), new Vector2(-50, -34), new Vector2(440, 110));
            var hit = Ui.Image(holder, "Hit", new Color(0, 0, 0, 0), null, true);
            hit.rectTransform.Fill();
            Medallion(holder, "Avatar", Theme.Avatar(p.Civ, p.avatar), 96).At(0, -6, 96, 96, 0, 1);
            VRule(holder, 128, -6, 100);

            var name = Shadowed(Ui.Label(holder, "Name", p.username, Theme.Name, 30, Ivory, TextAnchor.UpperLeft, FontStyle.Bold));
            name.rectTransform.At(156, -10, 284, 38, 0, 1);
            name.verticalOverflow = VerticalWrapMode.Truncate;
            var title = Progression.TitleFor(p.Level);
            var lvl = Shadowed(Ui.Label(holder, "Level", Ui.Spaced($"LEVEL {p.Level} · {title.Name.ToUpperInvariant()}", 1), Theme.Display, 15, Parchment, TextAnchor.UpperLeft));
            lvl.rectTransform.At(158, -54, 284, 22, 0, 1);

            int start = Progression.XpForLevel(p.Level), end = Progression.XpForLevel(p.Level + 1);
            float ratio = Mathf.Clamp01((p.xp - start) / (float)Mathf.Max(1, end - start));
            var bar = Ui.Image(holder, "XpBar", new Color(1, 1, 1, 0.16f), Theme.Rounded);
            bar.type = UnityEngine.UI.Image.Type.Sliced;
            bar.pixelsPerUnitMultiplier = 3;
            bar.rectTransform.At(158, -88, 230, 7, 0, 1);
            var fill = Ui.Image(bar.transform, "Fill", Theme.Hex("#f1ead9"), Theme.Rounded);
            fill.type = UnityEngine.UI.Image.Type.Sliced;
            fill.pixelsPerUnitMultiplier = 3;
            fill.rectTransform.Place(Vector2.zero, new Vector2(Mathf.Max(0.04f, ratio), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);

            var btn = holder.gameObject.AddComponent<UnityEngine.UI.Button>();
            btn.targetGraphic = name;
            Hover(btn, Ivory, Theme.Hex("#d4bd8f"));
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });
        }

        // ───────── centre: crown, title, motto ─────────
        void BuildTitle()
        {
            var crown = Ui.Picture(root, "Crown", Theme.Art("Ui/crown"));
            crown.rectTransform.At(0, -10, 108, 90);
            crown.gameObject.AddComponent<UnityEngine.UI.Shadow>().effectColor = new Color(0, 0, 0, 0.6f);

            var chess = Shadowed(Ui.Label(root, "Chess", "C   H   E   S   S", Theme.Display, 34, Ivory, TextAnchor.MiddleCenter));
            chess.rectTransform.At(0, -96, 700, 48);
            var main = Shadowed(Ui.Label(root, "Title", "CIVILIZATIONS", Theme.Display, 104, Ivory, TextAnchor.MiddleCenter, FontStyle.Bold));
            main.rectTransform.At(0, -172, 1400, 124);

            var motto = Shadowed(Ui.Label(root, "Motto", Ui.Spaced("EVERY MOVE SHAPES AN EMPIRE.", 1), Theme.Display, 20, Parchment, TextAnchor.MiddleCenter));
            motto.rectTransform.At(0, -254, 1000, 30);
            float half = Mathf.Min(motto.preferredWidth, 1000) / 2 + 22;
            foreach (int side in new[] { -1, 1 })
            {
                var line = Ui.Image(root, "MottoRule", Parchment);
                line.rectTransform.At(side * (half + 24), -254, 48, 1.5f);
            }
        }

        // ───────── bottom: stone band with the three actions ─────────
        void BuildBand()
        {
            var band = Ui.Image(root, "Band", Color.white, Theme.Gradient(true, 0, Theme.Hex("#383432", 0.96f), Theme.Hex("#1e1c1c", 0.97f), Theme.Hex("#121111", 0.98f)));
            band.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 190));
            band.raycastTarget = true;
            var edge = Ui.Image(band.transform, "GoldEdge", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#e6c57a"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0)));
            edge.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 3));
            var gem = Ui.Image(band.transform, "Gem", Theme.Hex("#e8c477"));
            gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(13, 13));
            gem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);

            BandButton(band.transform, "Profile", "user", -612, 500, 84, false, () => app.Show(ScreenId.Profile));
            BandButton(band.transform, "Play", "play", 0, 628, 96, true, () => app.Show(ScreenId.MatchSetup));
            BandButton(band.transform, "Settings", "settings", 612, 500, 84, false, () => app.Show(ScreenId.Settings));

            if (Application.platform != RuntimePlatform.WebGLPlayer)
            {
                var quit = Ui.Button(band.transform, "Quit", "", Ui.ButtonKind.Quiet, () => app.Confirm("Quit Chess Civilizations?", "Quit", Application.Quit));
                quit.GetComponent<RectTransform>().At(-26, 0, 48, 48, 1, 0.5f);
                var qi = Ui.Picture(quit.transform, "Icon", Theme.Icon("exit"));
                qi.color = Theme.TextDim;
                qi.rectTransform.At(0, 0, 24, 24);
            }
        }

        void BandButton(Transform parent, string label, string iconName, float x, float w, float h, bool primary, UnityEngine.Events.UnityAction act)
        {
            var plate = Ui.Image(parent, label, Color.white, primary
                ? Theme.Gradient(true, 12, Theme.Hex("#e6c06a"), Theme.Hex("#c79a45"), Theme.Hex("#9c7128"))
                : Theme.Gradient(true, 12, Theme.Hex("#2d2c2d"), Theme.Hex("#1b1b1d")), true);
            plate.type = UnityEngine.UI.Image.Type.Sliced;
            plate.rectTransform.At(x, 0, w, h);
            var outline = plate.gameObject.AddComponent<UnityEngine.UI.Outline>();
            outline.effectColor = primary ? Theme.Hex("#4a3210", 0.9f) : new Color(0, 0, 0, 0.7f);
            outline.effectDistance = new Vector2(1.5f, -1.5f);
            var shadow = plate.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            shadow.effectColor = new Color(0, 0, 0, 0.5f);
            shadow.effectDistance = new Vector2(0, -7);

            // bevel: light top lip, gold (or dark) bottom lip
            var lipTop = Ui.Image(plate.transform, "LipTop", primary ? new Color(1, 0.96f, 0.82f, 0.7f) : new Color(1, 1, 1, 0.08f));
            lipTop.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -2), new Vector2(-20, 1.5f));
            var lipLow = Ui.Image(plate.transform, "LipLow", primary ? Theme.Hex("#5a3a0e", 0.6f) : Theme.Hex("#cea052", 0.6f));
            lipLow.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 2), new Vector2(-20, 2));

            var ink = primary ? Theme.Hex("#241707") : Theme.Hex("#e7e1d6");
            var text = Ui.Label(plate.transform, "Label", Ui.Spaced(label.ToUpperInvariant(), 1), Theme.Display, primary ? 38 : 26, ink, TextAnchor.MiddleLeft, primary ? FontStyle.Bold : FontStyle.Normal);
            float iconSize = primary ? 34 : 28, gap = primary ? 24 : 20;
            float tw = text.preferredWidth, total = iconSize + gap + tw;
            var icon = Ui.Picture(plate.transform, "Icon", Theme.Icon(iconName));
            icon.color = ink;
            icon.rectTransform.At(-total / 2 + iconSize / 2, 0, iconSize, iconSize);
            text.rectTransform.At(-total / 2 + iconSize + gap + tw / 2, 0, tw + 8, h);

            var b = plate.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = plate;
            var colors = b.colors;
            colors.normalColor = new Color(0.93f, 0.93f, 0.93f);
            colors.highlightedColor = Color.white;
            colors.selectedColor = new Color(0.93f, 0.93f, 0.93f);
            colors.pressedColor = new Color(0.8f, 0.8f, 0.8f);
            colors.fadeDuration = 0.12f;
            b.colors = colors;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
        }

        // ───────── small parts ─────────
        static RectTransform Medallion(Transform parent, string name, Sprite art, float size)
        {
            var ring = Ui.Image(parent, name, Theme.Hex("#c9a35a"), Theme.Circle);
            var lit = Ui.Image(ring.transform, "Light", new Color(1, 0.93f, 0.7f, 0.55f), Theme.Circle);
            lit.rectTransform.Fill(1, 0, 3, 3);
            var rt = ring.rectTransform;
            var shadow = ring.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            shadow.effectColor = new Color(0, 0, 0, 0.55f);
            shadow.effectDistance = new Vector2(0, -4);
            var mask = Ui.Image(ring.transform, "Mask", Color.white, Theme.Circle);
            mask.rectTransform.Fill(4, 4, 4, 4);
            mask.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = false;
            var pic = Ui.Image(mask.transform, "Art", Color.white, art);
            pic.preserveAspect = false;
            pic.rectTransform.Fill();
            return rt;
        }

        static void VRule(Transform parent, float x, float y, float height)
        {
            var r = Ui.Image(parent, "Rule", Rule);
            r.rectTransform.At(x, y, 1.5f, height, 0, 1);
        }

        static UnityEngine.UI.Text Shadowed(UnityEngine.UI.Text t)
        {
            var s = t.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            s.effectColor = new Color(0, 0, 0, 0.85f);
            s.effectDistance = new Vector2(0, -2);
            var o = t.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = new Color(0, 0, 0, 0.25f);
            o.effectDistance = new Vector2(2, -2);
            return t;
        }

        static void Hover(UnityEngine.UI.Button b, Color normal, Color hover)
        {
            b.transition = UnityEngine.UI.Selectable.Transition.ColorTint;
            var c = b.colors;
            c.normalColor = Color.white;
            c.highlightedColor = new Color(hover.r / Mathf.Max(0.01f, normal.r), hover.g / Mathf.Max(0.01f, normal.g), hover.b / Mathf.Max(0.01f, normal.b));
            c.selectedColor = Color.white;
            c.pressedColor = new Color(0.85f, 0.85f, 0.85f);
            b.colors = c;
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
