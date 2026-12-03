// Main menu, first-time profile setup and match setup.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class MenuScreen : ScreenBase
    {
        // Built from the menu design (1600×900 artwork, ×1.2 for the 1920×1080 canvas): civ glyph and
        // info top-left, player top-right, crown + title centred, and the designed stone band with its
        // carved Profile | PLAY | Settings plates along the bottom.
        static readonly Color Ivory = Theme.Hex("#f1e8d6"), Parchment = Theme.Hex("#e4d9c3"), Rule = Theme.Hex("#e4d9c3", 0.42f);
        internal static readonly Dictionary<Civ, string> Born = new Dictionary<Civ, string>
        {
            { Civ.Turkish, "Born of the Steppe." }, { Civ.Japanese, "Born of the Rising Sun." },
            { Civ.Egyptian, "Born of the Nile." }, { Civ.Roman, "Born of the Seven Hills." },
        };

        public override void Build()
        {
            var p = Store.Profile;
            // readability: darken the top edge and the lower half of the hall painting
            var top = Ui.Image(root, "TopShade", Color.white, Theme.Gradient(true, 0, new Color(0.055f, 0.063f, 0.118f, 0.72f), new Color(0.055f, 0.063f, 0.118f, 0.3f), new Color(0, 0, 0, 0)));
            top.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 260));
            var low = Ui.Image(root, "LowShade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), new Color(0.047f, 0.04f, 0.04f, 0.45f), new Color(0.047f, 0.04f, 0.04f, 0.8f)));
            low.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 150), new Vector2(0, 450));

            BuildCivInfo(p);
            BuildPlayer(p);
            BuildTitle();
            BuildBand();
        }

        // ───────── top left: active civilization ─────────
        void BuildCivInfo(Profile p)
        {
            var civ = Catalog.Get(p.Civ);
            var holder = Ui.Rect("ActiveCiv", root);
            holder.Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), Vector2.zero, new Vector2(900, 160));

            // the active civilization's banner (same art as the profile and civilization picker)
            var banner = Ui.Picture(holder, "Banner", Theme.Banner(p.Civ));
            banner.rectTransform.At(50, -20, 78, 125, 0, 1);
            banner.gameObject.AddComponent<UnityEngine.UI.Shadow>().effectColor = new Color(0, 0, 0, 0.6f);
            VRule(holder, 151, -36, 98);

            var kicker = Shadowed(Ui.Label(holder, "Kicker", Ui.Spaced("ACTIVE CIVILIZATION", 1), Theme.Display, 15, Parchment, TextAnchor.UpperLeft));
            kicker.rectTransform.At(180, -40, 460, 22, 0, 1);
            var name = Shadowed(Ui.Label(holder, "CivName", civ.Name.ToUpperInvariant(), Theme.Display, 36, Ivory, TextAnchor.UpperLeft));
            name.rectTransform.At(178, -62, 460, 44, 0, 1);
            var tag = Shadowed(Ui.Label(holder, "Tag", Born[p.Civ], Theme.Name, 23, Parchment, TextAnchor.UpperLeft));
            tag.rectTransform.At(180, -104, 460, 30, 0, 1);

            float textW = Mathf.Max(kicker.preferredWidth, Mathf.Max(name.preferredWidth, tag.preferredWidth));
            float x = 180 + Mathf.Min(textW, 460) + 18;
            VRule(holder, x, -66, 44);
            var change = Ui.Rect("Change", holder);
            change.At(x + 16, -66, 170, 44, 0, 1);
            var hit = Ui.Image(change, "Hit", new Color(0, 0, 0, 0), null, true);
            hit.rectTransform.Fill();
            var icon = Ui.Picture(change, "Icon", Theme.Icon("swap"));
            icon.color = Parchment;
            icon.rectTransform.At(10, 0, 22, 22, 0, 0.5f);
            var label = Shadowed(Ui.Label(change, "Label", Ui.Spaced("CHANGE", 1), Theme.Display, 17, Parchment, TextAnchor.MiddleLeft));
            label.rectTransform.At(40, 0, 130, 30, 0, 0.5f);
            var btn = change.gameObject.AddComponent<UnityEngine.UI.Button>();
            btn.targetGraphic = label;
            Hover(btn, Parchment, Theme.Hex("#e6c98d"));
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ProfileScreen.OpenOnAppearance = true; app.Show(ScreenId.Profile); });
        }

        // ───────── top right: player ─────────
        void BuildPlayer(Profile p)
        {
            var holder = Ui.Rect("Player", root);
            holder.Place(new Vector2(1, 1), new Vector2(1, 1), new Vector2(1, 1), new Vector2(-46, -34), new Vector2(410, 100));
            var hit = Ui.Image(holder, "Hit", new Color(0, 0, 0, 0), null, true);
            hit.rectTransform.Fill();
            Medallion(holder, "Avatar", Theme.Avatar(p.Civ, p.avatar), 84).At(0, -2, 84, 84, 0, 1);
            VRule(holder, 108, 0, 90);

            var name = Shadowed(Ui.Label(holder, "Name", p.username, Theme.Name, 27, Ivory, TextAnchor.UpperLeft, FontStyle.Bold));
            name.rectTransform.At(136, -6, 274, 34, 0, 1);
            name.verticalOverflow = VerticalWrapMode.Truncate;
            var title = p.Title;
            var lvl = Shadowed(Ui.Label(holder, "Level", Ui.Spaced($"LEVEL {p.Level} · {title.Name.ToUpperInvariant()}", 1), Theme.Display, 15, Parchment, TextAnchor.UpperLeft));
            lvl.rectTransform.At(137, -42, 274, 22, 0, 1);

            int start = Progression.XpForLevel(p.Level), end = Progression.XpForLevel(p.Level + 1);
            float ratio = Mathf.Clamp01((p.xp - start) / (float)Mathf.Max(1, end - start));
            var bar = Ui.Image(holder, "XpBar", Theme.Hex("#14161e", 0.55f), Theme.Rounded);
            bar.pixelsPerUnitMultiplier = 3;
            bar.rectTransform.At(137, -74, 222, 6, 0, 1);
            var barLine = bar.gameObject.AddComponent<UnityEngine.UI.Outline>();
            barLine.effectColor = Theme.Hex("#e4d9c3", 0.3f);
            barLine.effectDistance = new Vector2(1, -1);
            var fill = Ui.Image(bar.transform, "Fill", Theme.Hex("#efe9dd"), Theme.Rounded);
            fill.pixelsPerUnitMultiplier = 3;
            fill.rectTransform.Place(Vector2.zero, new Vector2(Mathf.Max(0.03f, ratio), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);

            var btn = holder.gameObject.AddComponent<UnityEngine.UI.Button>();
            btn.targetGraphic = name;
            Hover(btn, Ivory, Theme.Hex("#e6c98d"));
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });
        }

        // ───────── centre: crown, title, motto ─────────
        void BuildTitle()
        {
            var crown = Ui.Picture(root, "Crown", Theme.Art("Ui/crown"));
            crown.rectTransform.At(0, -21, 78, 104);
            var cs = crown.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            cs.effectColor = new Color(0, 0, 0, 0.55f);
            cs.effectDistance = new Vector2(0, -4);

            var chess = Shadowed(Ui.Label(root, "Chess", "C   H   E   S   S", Theme.Display, 29, Ivory, TextAnchor.MiddleCenter));
            chess.rectTransform.At(0, -98, 700, 40);
            var main = Shadowed(Ui.Label(root, "Title", "CIVILIZATIONS", Theme.Display, 76, Ivory, TextAnchor.MiddleCenter, FontStyle.Bold));
            main.rectTransform.At(0, -166, 1400, 96);

            var motto = Shadowed(Ui.Label(root, "Motto", Ui.Spaced("EVERY MOVE SHAPES AN EMPIRE.", 1), Theme.Display, 18, Parchment, TextAnchor.MiddleCenter));
            motto.rectTransform.At(0, -234, 1000, 28);
            float half = Mathf.Min(motto.preferredWidth, 1000) / 2 + 18;
            foreach (int side in new[] { -1, 1 })
            {
                var line = Ui.Image(root, "MottoRule", Parchment);
                line.rectTransform.At(side * (half + 22), -234, 44, 1.5f);
            }
        }

        // ───────── bottom: the designed stone band; buttons sit on its carved plates ─────────
        void BuildBand()
        {
            var bandArt = Theme.Art("Ui/band");
            var band = Ui.Image(root, "Band", Color.white, bandArt, true);
            band.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 202));
            var fit = band.gameObject.AddComponent<UnityEngine.UI.AspectRatioFitter>();
            fit.aspectMode = UnityEngine.UI.AspectRatioFitter.AspectMode.WidthControlsHeight;
            fit.aspectRatio = 1600f / 168f;

            // plate rectangles in the artwork (fractions of 1600×168, measured from the bottom-left)
            PlateButton(band.rectTransform, "Profile", "user", new Rect(0.0531f, 1 - 0.286f - 0.458f, 0.2594f, 0.458f), false, () => app.Show(ScreenId.Profile));
            PlateButton(band.rectTransform, "Play", "play", new Rect(0.3363f, 1 - 0.232f - 0.53f, 0.3294f, 0.53f), true, () => app.Show(ScreenId.MatchSetup));
            PlateButton(band.rectTransform, "Settings", "settings", new Rect(0.6881f, 1 - 0.286f - 0.458f, 0.2613f, 0.458f), false, () => app.Show(ScreenId.Settings));

            if (Application.platform != RuntimePlatform.WebGLPlayer)
            {
                var quit = Ui.Button(band.transform, "Quit", "", Ui.ButtonKind.Quiet, () => app.Confirm("Quit Chess Civilizations?", "Quit", Application.Quit));
                var qr = quit.GetComponent<RectTransform>();
                qr.Place(new Vector2(0.985f, 0.5f), new Vector2(0.985f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(40, 40));
                var qi = Ui.Picture(quit.transform, "Icon", Theme.Icon("exit"));
                qi.color = Theme.Hex("#e4d9c3", 0.7f);
                qi.rectTransform.At(0, 0, 22, 22);
            }
        }

        void PlateButton(RectTransform band, string label, string iconName, Rect area, bool primary, UnityEngine.Events.UnityAction act)
        {
            var rt = Ui.Rect(label, band);
            rt.Place(new Vector2(area.x, area.y), new Vector2(area.x + area.width, area.y + area.height), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);

            // hover glow over the carved plate (invisible until hovered)
            var glow = Ui.Image(rt, "Glow", Color.white, Theme.Rounded, true);
            glow.rectTransform.Fill(6, 4, 6, 4);

            var ink = primary ? Theme.Hex("#2c1c09") : Theme.Hex("#ebe4d6");
            var text = Ui.Label(rt, "Label", Ui.Spaced(label.ToUpperInvariant(), 1), Theme.Display, primary ? 40 : 24, ink, TextAnchor.MiddleLeft, primary ? FontStyle.Bold : FontStyle.Normal);
            var shadow = text.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            shadow.effectColor = primary ? new Color(1, 0.89f, 0.63f, 0.45f) : new Color(0, 0, 0, 0.8f);
            shadow.effectDistance = new Vector2(0, -1.5f);
            float iconSize = primary ? 38 : 37, gap = primary ? 27 : 20;
            float tw = text.preferredWidth, total = iconSize + gap + tw;
            var icon = Ui.Picture(rt, "Icon", Theme.Icon(iconName));
            icon.color = ink;
            icon.rectTransform.At(-total / 2 + iconSize / 2, 0, iconSize, iconSize);
            text.rectTransform.At(-total / 2 + iconSize + gap + tw / 2, 0, tw + 8, 60);

            var b = rt.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = glow;
            var c = b.colors;
            c.normalColor = new Color(1, 1, 1, 0);
            c.selectedColor = new Color(1, 1, 1, 0);
            c.highlightedColor = primary ? new Color(1, 0.93f, 0.72f, 0.16f) : new Color(0.95f, 0.7f, 0.35f, 0.12f);
            c.pressedColor = new Color(0, 0, 0, 0.18f);
            c.fadeDuration = 0.15f;
            b.colors = c;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
        }

        // ───────── small parts ─────────
        static RectTransform Medallion(Transform parent, string name, Sprite art, float size)
        {
            var ring = Ui.Image(parent, name, Theme.Hex("#c9a35a"), Theme.Circle);
            var lit = Ui.Image(ring.transform, "Light", new Color(1, 0.93f, 0.7f, 0.5f), Theme.Circle);
            lit.rectTransform.Fill(1, 0, 2, 2);
            var shadow = ring.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            shadow.effectColor = new Color(0, 0, 0, 0.5f);
            shadow.effectDistance = new Vector2(0, -4);
            var mask = Ui.Image(ring.transform, "Mask", Color.white, Theme.Circle);
            mask.rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);
            mask.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = false;
            var pic = Ui.Image(mask.transform, "Art", Color.white, art);
            pic.rectTransform.Fill();
            return ring.rectTransform;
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
    /// <summary>First steps: 1 Civilization → 2 Identity, in the window design.</summary>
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
            var f = Win.Build(root, "First steps", $"Create your profile  ·  Step {step + 1} of 2", step == 0 ? "Choose your civilization" : "Create your identity", null);
            Stepper(f.Aside);
            if (step == 0) CivStep(f); else IdentityStep(f);
        }

        void Stepper(RectTransform aside)
        {
            string[] names = { "Civilization", "Identity" };
            for (int i = 0; i < 2; i++)
            {
                bool on = i == step, done = i < step;
                float x = -250 + i * 250;
                var dot = Ui.Image(aside, "Step" + i, on || done ? Win.GoldHi : Theme.Hex("#2a2330"), Theme.Circle);
                dot.rectTransform.At(x - 90, 0, 30, 30, 1, 0.5f);
                if (done) { var tk = Ui.Picture(dot.transform, "Tick", Theme.Icon("check")); tk.color = Win.Ink; tk.rectTransform.Fill(6, 6, 6, 6); }
                else { var n = Ui.Label(dot.transform, "No", (i + 1).ToString(), Theme.BodyBold, 15, on ? Win.Ink : Win.Muted, TextAnchor.MiddleCenter); n.rectTransform.Fill(); }
                var l = Ui.Label(aside, "StepName" + i, Ui.Spaced(names[i].ToUpperInvariant(), 1), Theme.BodyBold, 14, on ? Win.Ivory : Win.Muted, TextAnchor.MiddleLeft);
                l.rectTransform.At(x + 40, 0, 170, 26, 1, 0.5f);
            }
            var line = Ui.Image(aside, "Line", Win.Line);
            line.rectTransform.At(-268, 0, 40, 1.5f, 1, 0.5f);
        }

        void CivStep(Win.Frame f)
        {
            var help = Ui.Label(f.Body, "Help", "Civilizations change the look, never the rules. You can switch civilization later in your profile.", Theme.Name, 21, Theme.Hex("#cdbb9c"), TextAnchor.MiddleCenter);
            help.rectTransform.At(0, -34, 1400, 30, 0.5f, 1);
            float cw = (1680 - 88 - 60) / 4f;
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == civ;
                var card = Win.Choice(f.Body, "Civ" + c.Key, sel, () => { civ = id; avatar = 1; Paint(); });
                card.GetComponent<RectTransform>().At(44 + i * (cw + 20), -70, cw, 286, 0, 1);
                var flag = Ui.Picture(card.transform, "Banner", Theme.Banner(id));
                flag.rectTransform.At(0, -14, 120, 190, 0.5f, 1);
                var n = Ui.Label(card.transform, "Name", Ui.Spaced(c.Name.ToUpperInvariant(), 1), Theme.Display, 24, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, 52, cw - 20, 32, 0.5f, 0);
                var tg = Ui.Label(card.transform, "Tag", c.Tag, Theme.Name, 17, Win.Muted, TextAnchor.MiddleCenter);
                tg.rectTransform.At(0, 24, cw - 20, 24, 0.5f, 0);
                if (sel) Win.Check(card.transform);
            }
            // the chosen civilization's real pieces
            var well = Win.Well(f.Body, "Pieces");
            well.rectTransform.At(44, -380, 1680 - 88, 210, 0, 1);
            var def = Catalog.Get(civ);
            var nm = Ui.Label(well.transform, "Civ", Ui.Spaced(def.Name.ToUpperInvariant(), 1), Theme.Display, 30, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(30, -28, 400, 40, 0, 1);
            var tag = Ui.Label(well.transform, "Tag", def.Tag + "  ·  " + MenuScreen.Born[civ], Theme.Name, 19, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft);
            tag.rectTransform.At(30, -66, 400, 26, 0, 1);
            Win.Caption(well.transform, "PiecesLabel", "Your pieces", 30, -110, 300);
            var types = new[] { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            for (int i = 0; i < 6; i++)
                for (int s = 0; s < 2; s++)
                {
                    var side = s == 0 ? Side.White : Side.Black;
                    var sq = Ui.Image(well.transform, $"Sq{i}{s}", (i + s) % 2 == 0 ? Theme.Hex("#e6dcc6") : Theme.Hex("#4a3f36"));
                    sq.rectTransform.At(470 + i * 176 + s * 82, 0, 80, 80, 0, 0.5f);
                    var pc = Ui.Picture(sq.transform, "P", Theme.Piece(civ, side, types[i]));
                    pc.rectTransform.Fill(2, 2, 2, 2);
                }
            Win.Status(f, "Create your profile", "Choose the army you will lead. You can change it later.");
            Win.Actions(f, ("Continue", true, () => { step = 1; Paint(); }));
        }

        void IdentityStep(Win.Frame f)
        {
            Win.Caption(f.Body, "NameLabel", "Username", 44, -34, 400);
            var input = Win.Field(f.Body, "NameField", username, "Commander name");
            input.GetComponent<RectTransform>().At(44, -62, 620, 64, 0, 1);
            var msg = Ui.Label(f.Body, "Msg", error.Length > 0 ? error : "2–18 characters. Shown on your profile and in matches.", Theme.Name, 17, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleLeft);
            msg.rectTransform.At(44, -134, 700, 24, 0, 1);

            Win.Caption(f.Body, "AvatarLabel", "Avatar", 44, -184, 400);
            var c = Catalog.Get(civ);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = avatar == idx;
                var card = Win.Choice(f.Body, "Avatar" + idx, sel, () => { avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(44 + i * 196, -214, 180, 230, 0, 1);
                var pic = Ui.Picture(card.transform, "Art", Theme.Avatar(civ, idx));
                pic.rectTransform.At(0, -14, 140, 140, 0.5f, 1);
                var l = Ui.Label(card.transform, "Name", idx == 0 ? "Civilization emblem" : c.AvatarNames[idx - 1], Theme.Name, 17, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, 18, 168, 44, 0.5f, 0);
                if (sel) Win.Check(card.transform);
            }

            // live preview card
            Win.Caption(f.Body, "PreviewLabel", "Preview", 1100, -34, 300);
            var prev = Win.Well(f.Body, "Preview");
            prev.rectTransform.At(1100, -62, 536, 382, 0, 1);
            var frame = Ui.Image(prev.transform, "Frame", Color.white, Theme.Gradient(true, 8, Win.GoldHi, Theme.Hex("#8a6528"), Win.GoldHi));
            frame.rectTransform.At(0, -30, 170, 170, 0.5f, 1);
            var pic2 = Ui.Image(frame.transform, "Avatar", Color.white, Theme.Avatar(civ, avatar));
            pic2.rectTransform.Fill(5, 5, 5, 5);
            var nm = Ui.Label(prev.transform, "Name", username.Length > 0 ? username : "Your name", Theme.Name, 34, Win.Ivory, TextAnchor.MiddleCenter, FontStyle.Bold);
            nm.rectTransform.At(0, -228, 480, 46, 0.5f, 1);
            input.onValueChanged.AddListener(v => { username = v; nm.text = v.Length > 0 ? v : "Your name"; });
            var cv = Ui.Label(prev.transform, "Civ", $"{c.Name}  ·  {c.Tag}", Theme.Name, 19, Win.Muted, TextAnchor.MiddleCenter);
            cv.rectTransform.At(0, -274, 480, 28, 0.5f, 1);
            var later = Ui.Label(prev.transform, "Later", "You can change your name, civilization and avatar later in your profile.", Theme.Name, 16, Win.Muted, TextAnchor.MiddleCenter);
            later.rectTransform.At(0, 26, 480, 44, 0.5f, 0);

            Win.Status(f, "Create your profile", "Your name and portrait appear in every match.");
            Win.Actions(f, ("Back", false, () => { step = 0; error = ""; Paint(); }), ("Create profile", true, Create));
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

    /// <summary>Prepare for battle: both civilizations, side and difficulty, in the window design.</summary>
    public class MatchSetupScreen : ScreenBase
    {
        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            var f = Win.Build(root, "Battle setup", "Two armies. One board.", "Prepare for battle", () => app.Show(ScreenId.Menu));

            // face-off in the head: the two kings
            var aiSide = Piece.Other(app.MatchPlayerSide);
            // right to left: [king][name]  VS  [name][king]
            FaceOff(f.Aside, app.MatchPlayerCiv, app.MatchPlayerSide, -565, -350, false);
            FaceOff(f.Aside, app.MatchAiCiv, aiSide, -35, -80, true);
            var vs = Ui.Label(f.Aside, "VS", "VS", Theme.Display, 34, Win.Gold, TextAnchor.MiddleCenter);
            vs.rectTransform.At(-260, 0, 80, 50, 1, 0.5f);

            float aw = (1680 - 88 - 40) / 2f;
            Army(f.Body, "Your civilization", 44, aw, app.MatchPlayerCiv, app.MatchPlayerSide, c => { app.MatchPlayerCiv = c; Paint(); });
            Army(f.Body, "Opponent", 44 + aw + 40, aw, app.MatchAiCiv, aiSide, c => { app.MatchAiCiv = c; Paint(); });
            var vsGem = Ui.Image(f.Body, "VsGem", Theme.Hex("#3a2d1f"));
            vsGem.rectTransform.At(44 + aw + 20, -26 - ArmyH / 2, 40, 40, 0, 1);
            vsGem.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            vsGem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            var gemO = vsGem.gameObject.AddComponent<UnityEngine.UI.Outline>(); gemO.effectColor = Win.Gold;
            var vsText = Ui.Label(vsGem.transform, "VS", "VS", Theme.Display, 15, Win.Gold, TextAnchor.MiddleCenter);
            vsText.rectTransform.Fill();
            vsText.rectTransform.localRotation = Quaternion.Euler(0, 0, -45);

            // side + difficulty share one well, split by a rule with a diamond
            var opts = Win.Well(f.Body, "Options");
            opts.rectTransform.At(44, -26 - ArmyH - 14, 1680 - 88, 172, 0, 1);
            Win.Caption(opts.transform, "SideLabel", "Your side", 26, -24, 300);
            Segment(opts.transform, new[] { "White", "Black" }, new[] { "", "" }, app.MatchPlayerSide == Side.White ? 0 : 1, 26, aw - 30, i => { app.MatchPlayerSide = i == 0 ? Side.White : Side.Black; Paint(); });
            var rule = Ui.Image(opts.transform, "Rule", Win.Line);
            rule.rectTransform.At(aw + 20, -18, 1.5f, 136, 0, 1);
            Win.Caption(opts.transform, "DiffLabel", "AI difficulty", aw + 50, -24, 300);
            Segment(opts.transform, new[] { "Easy", "Normal", "Hard" }, new[] { "Relaxed play", "A worthy rival", "Grandmaster strength" }, (int)app.MatchDifficulty, aw + 50, aw - 30, i => { app.MatchDifficulty = (Difficulty)i; Paint(); });

            var pc = Catalog.Get(app.MatchPlayerCiv); var ac = Catalog.Get(app.MatchAiCiv);
            Win.Status(f, $"{pc.Name} vs {ac.Name}", $"You play {app.MatchPlayerSide} · {app.MatchDifficulty} AI. Different civilizations, the same rules.");
            Win.Actions(f, ("Back", false, () => app.Show(ScreenId.Menu)), ("Begin battle", true, () => app.Show(ScreenId.Game)));
        }

        /// <summary>A king figure (centre at <paramref name="kingX"/>) and its name block (right edge at <paramref name="nameRight"/>), both from the right edge of the head.</summary>
        static void FaceOff(RectTransform aside, Civ civ, Side side, float kingX, float nameRight, bool mirror)
        {
            var king = Ui.Picture(aside, "King" + kingX, Theme.Piece(civ, side, PieceType.King));
            king.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(kingX, 0), new Vector2(70, 96));
            if (mirror) king.rectTransform.localScale = new Vector3(-1, 1, 1);   // the two kings face each other
            var align = mirror ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft;
            var n = Ui.Label(aside, "Name" + kingX, Ui.Spaced(Catalog.Get(civ).Name.ToUpperInvariant(), 1), Theme.Display, 24, Win.Ivory, align);
            n.rectTransform.At(nameRight, 12, 170, 32, 1, 0.5f);
            var c = Ui.Label(aside, "Char" + kingX, Catalog.Get(civ).Characters[0], Theme.Name, 17, Win.Muted, align);
            c.rectTransform.At(nameRight, -16, 170, 24, 1, 0.5f);
        }

        // one column of four civilization rows per army (same order and heights on both sides)
        const float ArmyH = 446, RowH = 82, RowGap = 10, RowTop = 72;

        static void Army(RectTransform body, string header, float x, float w, Civ selected, Side side, System.Action<Civ> pick)
        {
            var well = Win.Well(body, header);
            well.rectTransform.At(x, -26, w, ArmyH, 0, 1);
            var h = Ui.Label(well.transform, "Header", Ui.Spaced(header.ToUpperInvariant(), 1), Theme.BodyBold, 16, Win.Ivory, TextAnchor.MiddleLeft);
            h.rectTransform.At(26, -30, 400, 26, 0, 1);
            var sideTag = Ui.Label(well.transform, "Side", Ui.Spaced((side == Side.White ? "WHITE" : "BLACK"), 1), Theme.BodyBold, 13, Win.Text, TextAnchor.MiddleRight);
            sideTag.rectTransform.At(-26, -30, 200, 26, 1, 1);
            var rule = Ui.Image(well.transform, "Rule", Win.LineSoft);
            rule.rectTransform.At(0, -56, w - 40, 1, 0.5f, 1);
            float cw = w - 52;
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == selected;
                var row = Win.Choice(well.transform, "Row" + c.Key, sel, () => pick(id));
                row.GetComponent<RectTransform>().At(26, -RowTop - i * (RowH + RowGap), cw, RowH, 0, 1);
                var medal = Ui.Image(row.transform, "Medal", Theme.Hex(c.Primary), Theme.Circle);
                medal.rectTransform.At(14, 0, 62, 62, 0, 0.5f);
                var em = Ui.Picture(medal.transform, "Emblem", Theme.Emblem(id));
                em.rectTransform.Fill(4, 4, 4, 4);
                var n = Ui.Label(row.transform, "Name", Ui.Spaced(c.Name.ToUpperInvariant(), 1), Theme.Display, 21, Win.Ivory, TextAnchor.LowerLeft);
                n.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0), new Vector2(96, 1), new Vector2(-160, 28));
                var t = Ui.Label(row.transform, "Tag", c.Tag, Theme.Name, 18, Theme.Hex("#cdb994"), TextAnchor.UpperLeft);
                t.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 1), new Vector2(96, -3), new Vector2(-160, 24));
                if (sel) Win.Check(row.transform, -18, -(RowH - 26) / 2, 26);
            }
        }

        static void Segment(Transform parent, string[] labels, string[] subs, int selected, float x, float w, System.Action<int> pick)
        {
            float bw = (w - (labels.Length - 1) * 12) / labels.Length;
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                bool sel = i == selected;
                var b = Win.Choice(parent, labels[i], sel, () => pick(idx));
                b.GetComponent<RectTransform>().At(x + i * (bw + 12), -54, bw, 100, 0, 1);
                var l = Ui.Label(b.transform, "Label", Ui.Spaced(labels[i].ToUpperInvariant(), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, subs[i].Length > 0 ? 14 : 0, bw - 16, 32);
                if (subs[i].Length > 0)
                {
                    var s = Ui.Label(b.transform, "Sub", subs[i], Theme.Name, 17, Theme.Hex("#cdb994"), TextAnchor.MiddleCenter);
                    s.rectTransform.At(0, -20, bw - 16, 24);
                }
            }
        }
    }
}
