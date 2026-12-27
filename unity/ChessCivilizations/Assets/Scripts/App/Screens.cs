// Main menu, first-time profile setup and match setup.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class MenuScreen : ScreenBase
    {
        static readonly Color Ivory = Theme.Hex("#f1e8d6"), Parchment = Theme.Hex("#e4d9c3"), GoldHi = Theme.Hex("#e6c98d");

        // the five modes, in the order of the web menu: the short name on the strip, and the line under PLAY
        static readonly (string name, string line, string icon)[] Modes =
        {
            ("Computer", "vs Computer", "cpu"), ("Local", "Local Match", "users"), ("Friend", "With a friend", "link"),
            ("Lessons", "Lessons", "book"), ("Custom", "Custom Position", "board"),
        };

        void OpenMode(int i)
        {
            switch (i)
            {
                case 0: app.Mode = MatchMode.Single; app.Show(ScreenId.MatchSetup); break;
                case 1: app.Mode = MatchMode.Hotseat; app.Show(ScreenId.MatchSetup); break;
                case 2: LobbyScreen.Kind = LobbyKind.Friend; app.Show(ScreenId.Lobby); break;
                case 3: app.Show(ScreenId.Lessons); break;
                case 4: app.Mode = MatchMode.Training; app.Show(ScreenId.MatchSetup); break;
            }
        }

        public override bool SupportsCompact => true;

        public override void Build()
        {
            var p = Store.Profile;
            Iap.Start();   // the shop's price, and purchases that did not reach the server yet
            if (Compact) BuildUpright(p);
            else BuildRegular(p);
            // online: refresh the rating; a game still running on the server can be resumed
            if (Net.Configured)
            {
                Net.Client.Welcome += OnWelcome;
                Net.Connect();
            }
            Social.Changed += PaintFriends;
            Social.Refresh();
        }

        public override void Leave()
        {
            Social.Changed -= PaintFriends;
            friendsSheet?.Leave();
            if (Net.Configured) Net.Client.Welcome -= OnWelcome;
        }

        /// <summary>Puts the sportsmanship rosette before the name on the bar; the friends plate carries the count.</summary>
        System.Action<Sportsmanship> markName;

        void OnWelcome(PlayerInfo me, MatchView m, string queued, OnlineRating rating)
        {
            if (root == null) return;
            markName?.Invoke(me?.Fair);
            // the ranked tab shows the server's numbers as soon as they arrive
            if (rankedTab && rating != null) { Net.Rating = rating; PaintTab(); }
            if (m == null || !m.Active) return;
            app.Confirm(Lang.T("Your online game is still running."), Lang.T("Return to match"), () => { Net.Live = m; app.Mode = MatchMode.Online; app.Show(ScreenId.Game); });
        }

        static bool HasQuit => Application.platform != RuntimePlatform.IPhonePlayer;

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

    /// <summary>First steps: 1 Civilization → 2 Identity, in the window design.</summary>
    public partial class OnboardingScreen : ScreenBase
    {
        // as on the web: a new player picks a name, a civilization (Turkish preselected) and a portrait on
        // one form; the look (board, hall, pieces) is changed later in the profile
        Civ civ = Civ.Turkish;
        string username = "";
        int avatar = 1;
        string error = "";

        /// <summary>The name to start from (an account that has a name but no profile yet).</summary>
        public static string Prefill;

        public override void Build()
        {
            if (Prefill != null) { username = Prefill; Prefill = null; }
            if (CivFixed) civ = Store.Profile.Civ;
            if (NameFixed) username = Store.Profile.DisplayName;
            Paint();
        }

        /// <summary>The account had a profile before (reset): its civilization stays.</summary>
        static bool CivFixed => CloudSync.CivFixed && Net.Configured && Net.Client.Account != null;
        /// <summary>… and so does its name.</summary>
        static bool NameFixed => CivFixed && CloudSync.NameFixed;
        static bool Signed => Net.Configured && Net.Client.Account != null;
        /// <summary>Under the name: an account's cannot be changed once it is saved.</summary>
        static string NameNote => Lang.T(NameFixed ? "Your account's name; it can't be changed." : Signed ? "2–18 characters. It can't be changed later." : "2–18 characters. Shown on your profile and in matches.");
        static string LaterNote => Lang.T(Signed ? "You can change your avatar later. Your name and civilization stay with your account." : "You can change your name and avatar later. Your civilization stays with this profile.");
        static string CivNote => Lang.T(CivFixed ? "Saved with your account; it stays the same." : "It changes the look, never the rules.");

        /// <summary>The foot bar: who the profile is for (account or guest), Create, and for a guest the way back to the sign-in screen.</summary>
        void Foot(Win.Frame f)
        {
            var acc = Net.Configured ? Net.Client.Account : null;
            if (acc != null)
            {
                Win.Status(f, Lang.F("Signed in with {0}", SignInFlow.NameOf(acc.Provider)), Lang.T("This profile is saved to your account."), Win.GoldHi);
                Win.Actions(f, (Lang.T("Create profile"), true, Create));
                return;
            }
            Win.Status(f, Lang.T("Playing as a guest"), Lang.T("This profile stays on this device. You can sign in later."));
            if (Boot.FirstScreen == ScreenId.Welcome) Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Welcome)), (Lang.T("Create profile"), true, Create));
            else Win.Actions(f, (Lang.T("Create profile"), true, Create));
        }

        public override bool OnEscape()
        {
            if (Boot.FirstScreen != ScreenId.Welcome) return false;
            app.Show(ScreenId.Welcome);
            return true;
        }

        void Paint()
        {
            Ui.Clear(root);
            var f = Win.Build(root, Lang.T("First steps"), Lang.T("Create your profile"), Lang.T("Create your identity"), null, tagline: Lang.T("One identity. A world of civilizations."));
            if (Compact) { IdentityUpright(f); return; }
            IdentityStep(f);
        }

        void IdentityStep(Win.Frame f)
        {
            Win.Caption(f.Body, "NameLabel", Lang.T("Username"), 44, -34, 400);
            var input = Win.Field(f.Body, "NameField", username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(44, -62, 620, 64, 0, 1);
            if (NameFixed) Win.FixedField(input, 24);
            var msg = Ui.Label(f.Body, "Msg", error.Length > 0 ? Lang.T(error) : NameNote, Theme.Name, 17, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleLeft);
            msg.rectTransform.At(44, -134, 700, 24, 0, 1);

            // the civilization: four banners in a row; the avatars and the preview follow it (the avatar
            // keeps its place in the list, so a chosen portrait stays chosen in the new civilization)
            Win.Caption(f.Body, "CivLabel", Lang.T("Civilization"), 44, -184, 400);
            for (int i = 0; i < 4; i++)
            {
                var cc = Catalog.Civs[i];
                var id = cc.Id;
                bool on = id == civ;
                var card = Win.Choice(f.Body, "Civ" + cc.Key, on, () => { civ = id; Paint(); });
                card.GetComponent<RectTransform>().At(44 + i * 196, -214, 180, 128, 0, 1);
                var banner = Ui.Picture(card.transform, "Banner", Theme.Banner(id));
                banner.rectTransform.At(0, -10, 56, 80, 0.5f, 1);
                var cn = Ui.Label(card.transform, "Name", Lang.T(cc.Name), Theme.Display, 19, Win.Ivory, TextAnchor.MiddleCenter);
                cn.rectTransform.At(0, 8, 168, 28, 0.5f, 0);
                if (on) Win.Check(card.transform);
                else if (CivFixed) Win.Locked(card, -10, -10, 20);
            }
            var c = Catalog.Get(civ);
            var civNote = Ui.Label(f.Body, "CivNote", $"{Lang.T(c.Tag)}  ·  {CivNote}", Theme.Name, 16, Win.Muted, TextAnchor.MiddleLeft, FontStyle.Italic);
            civNote.rectTransform.At(44, -350, 780, 24, 0, 1);

            Win.Caption(f.Body, "AvatarLabel", Lang.T("Avatar"), 44, -388, 400);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = avatar == idx;
                var card = Win.Choice(f.Body, "Avatar" + idx, sel, () => { avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(44 + i * 196, -418, 180, 210, 0, 1);
                var pic = Ui.Picture(card.transform, "Art", Theme.Avatar(civ, idx));
                pic.rectTransform.At(0, -12, 126, 126, 0.5f, 1);
                var l = Ui.Label(card.transform, "Name", Lang.T(idx == 0 ? "Civilization emblem" : c.AvatarNames[idx - 1]), Theme.Name, 17, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, 18, 168, 44, 0.5f, 0);
                if (sel) Win.Check(card.transform);
            }

            // live preview card
            Win.Caption(f.Body, "PreviewLabel", Lang.T("Preview"), 1100, -34, 300);
            var prev = Win.Well(f.Body, "Preview");
            prev.rectTransform.At(1100, -62, 536, 382, 0, 1);
            var frame = Ui.Image(prev.transform, "Frame", Color.white, Theme.Gradient(true, 8, Win.GoldHi, Theme.Hex("#8a6528"), Win.GoldHi));
            frame.rectTransform.At(0, -30, 170, 170, 0.5f, 1);
            var pic2 = Ui.Image(frame.transform, "Avatar", Color.white, Theme.Avatar(civ, avatar));
            pic2.rectTransform.Fill(5, 5, 5, 5);
            var nm = Ui.Label(prev.transform, "Name", username.Length > 0 ? username : Lang.T("Your name"), Theme.Name, 34, Win.Ivory, TextAnchor.MiddleCenter, FontStyle.Bold);
            nm.rectTransform.At(0, -228, 480, 46, 0.5f, 1);
            input.onValueChanged.AddListener(v => { username = v; nm.text = v.Length > 0 ? v : Lang.T("Your name"); });
            var cv = Ui.Label(prev.transform, "Civ", $"{Lang.T(c.Name)}  ·  {Lang.T(c.Tag)}", Theme.Name, 19, Win.Muted, TextAnchor.MiddleCenter);
            cv.rectTransform.At(0, -274, 480, 28, 0.5f, 1);
            var later = Ui.Label(prev.transform, "Later", LaterNote, Theme.Name, 16, Win.Muted, TextAnchor.MiddleCenter);
            later.rectTransform.At(0, 26, 480, 44, 0.5f, 0);

            Foot(f);
        }

        bool creating;

        async void Create()
        {
            if (creating) return;
            var name = Profile.CleanName(NameFixed ? Store.Profile.username : username);
            if (name.Length < 2) { error = "Enter a name of 2–18 characters."; Paint(); return; }
            if (NameError(name) is string bad) { error = bad; Paint(); return; }
            if (!NameFixed)
            {
                creating = true;
                string taken;
                try { taken = await CloudSync.TakeName(name); }
                finally { creating = false; }
                if (root == null) return;   // left meanwhile
                if (taken != null) { error = taken; Paint(); return; }
            }
            var p = Store.Profile;
            p.username = name; p.Civ = civ; p.avatar = avatar; p.onboarded = true;
            // a new profile starts with the classic look (board, hall) and the Ivory & Ebony pieces
            p.look = new Look();
            Store.SaveProfile();
            Net.NameSession();
            app.MatchPlayerCiv = civ;
            app.MatchAiCiv = civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.Show(ScreenId.Menu);
        }
    }

    /// <summary>Prepare for battle: both civilizations, side and difficulty (same device: the clock instead;
    /// custom position: a FEN or PGN start), in the window design.</summary>
    public partial class MatchSetupScreen : ScreenBase
    {
        string positionError = "";

        public override void Build()
        {
            app.MatchPlayerCiv = Store.Profile.Civ;   // chosen with the profile (a resumed older game may have had another)
            Paint();
        }

        void Paint()
        {
            Ui.Clear(root);
            bool hotseat = app.Mode == MatchMode.Hotseat, training = app.Mode == MatchMode.Training;
            if (!hotseat && !training) app.Mode = MatchMode.Single;
            if (Compact) { PaintUpright(hotseat, training); return; }
            var f = Win.Build(root, Lang.T("Battle setup"),
                Lang.T(training ? "Training ground" : hotseat ? "Local Match" : "Two armies. One board."),
                Lang.T(training ? "Training Game" : hotseat ? "Two players on one device" : "Prepare for battle"), () => app.Show(ScreenId.Menu));

            var aiSide = Piece.Other(app.MatchPlayerSide);
            string set = Looks.PieceSet(Store.Profile.look);
            if (training) PositionField(f.Aside);
            else
            {
                // face-off in the head: the two kings, right to left: [king][name]  VS  [name][king]
                FaceOff(f.Aside, set, app.MatchPlayerCiv, app.MatchPlayerSide, -565, -350, false, hotseat ? Lang.T("Profile") : null);
                FaceOff(f.Aside, set, app.MatchAiCiv, aiSide, -35, -80, true, hotseat ? Lang.T("Guest") : null);
                var vs = Ui.Label(f.Aside, "VS", "VS", Theme.Display, 34, Win.Gold, TextAnchor.MiddleCenter);
                vs.rectTransform.At(-260, 0, 80, 50, 1, 0.5f);
            }

            float aw = (1680 - 88 - 40) / 2f;
            Army(f.Body, Lang.T("Your civilization"), 44, aw, app.MatchPlayerCiv, app.MatchPlayerSide, null);
            Army(f.Body, Lang.T(hotseat ? "Guest's civilization" : "Opponent"), 44 + aw + 40, aw, app.MatchAiCiv, aiSide, c => { app.MatchAiCiv = c; Paint(); });
            var vsGem = Ui.Image(f.Body, "VsGem", Theme.Hex("#3a2d1f"));
            vsGem.rectTransform.At(44 + aw + 20, -26 - ArmyH / 2, 40, 40, 0, 1);
            vsGem.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            vsGem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            var gemO = vsGem.gameObject.AddComponent<UnityEngine.UI.Outline>(); gemO.effectColor = Win.Gold;
            var vsText = Ui.Label(vsGem.transform, "VS", "VS", Theme.Display, 15, Win.Gold, TextAnchor.MiddleCenter);
            vsText.rectTransform.Fill();
            vsText.rectTransform.localRotation = Quaternion.Euler(0, 0, -45);

            // side + difficulty + clock (same device: side + clock; training: side + difficulty) share one well,
            // split by rules; under each difficulty tier sit its levels (Easy 1–2, Normal 3–5, Hard 6–8)
            var opts = Win.Well(f.Body, "Options");
            opts.rectTransform.At(44, -26 - ArmyH - 14, 1680 - 88, 172, 0, 1);
            bool vsAi = !hotseat && !training;
            float sideW = vsAi ? 360 : aw - 30, diffX = vsAi ? 430 : aw + 50, diffW = vsAi ? 640 : aw - 30;
            Win.Caption(opts.transform, "SideLabel", Lang.T("Your side"), 26, -24, 300);
            Segment(opts.transform, new[] { Lang.T("White"), Lang.T("Black") }, new[] { "", "" }, app.MatchPlayerSide == Side.White ? 0 : 1, 26, sideW, i => { app.MatchPlayerSide = i == 0 ? Side.White : Side.Black; Paint(); });
            Rule(opts.transform, 26 + sideW + 20);
            var labels = new string[Boot.Clocks.Length]; var subs = new string[Boot.Clocks.Length];
            for (int i = 0; i < labels.Length; i++)
            {
                var c = Boot.Clocks[i];
                labels[i] = c.minutes == 0 ? Lang.T("No clock") : $"{c.minutes}+{c.increment}";
                subs[i] = c.minutes == 0 ? Lang.T(hotseat ? "Take-backs allowed" : "Untimed") : Lang.F("{0} min · +{1} s per move", c.minutes, c.increment);
            }
            if (hotseat)
            {
                Win.Caption(opts.transform, "ClockLabel", Lang.T("Clock"), aw + 50, -24, 300);
                Segment(opts.transform, labels, subs, app.HotseatClock, aw + 50, aw - 30, i => { app.HotseatClock = i; Paint(); });
            }
            else
            {
                var tier = app.MatchDifficulty;
                Win.Caption(opts.transform, "DiffLabel", Lang.T("AI difficulty"), diffX, -24, 300);
                var now = Ui.Label(opts.transform, "LevelNow", LevelName(app.MatchLevel), Theme.Name, 17, Win.GoldHi, TextAnchor.MiddleRight, FontStyle.Italic);
                now.rectTransform.At(diffX + diffW - 300, -24, 300, 22, 0, 1);
                const float tierH = 64;
                Segment(opts.transform, new[] { Lang.T("Easy"), Lang.T("Normal"), Lang.T("Hard") }, new[] { Lang.T("Levels 1–2"), Lang.T("Levels 3–5"), Lang.T("Levels 6–8") }, (int)tier, diffX, diffW,
                    i => { app.MatchLevel = AiLevels.Of((Difficulty)i); Store.SaveAiSetup(app.MatchLevel, app.AiClock); Paint(); }, tierH, 19, 15);
                LevelChips(opts.transform, diffX, diffW, -54 - tierH - 8);
                if (vsAi)
                {
                    Rule(opts.transform, diffX + diffW + 20);
                    float cx = diffX + diffW + 44, cw = 1592 - 26 - cx;
                    Win.Caption(opts.transform, "ClockLabel", Lang.T("Clock"), cx, -24, 300);
                    Segment(opts.transform, labels, subs, app.AiClock, cx, cw, i => { app.AiClock = i; Store.SaveAiSetup(app.MatchLevel, app.AiClock); Paint(); }, 100, 20, 15);
                }
            }

            var pc = Catalog.Get(app.MatchPlayerCiv); var ac = Catalog.Get(app.MatchAiCiv);
            string side = Lang.T(app.MatchPlayerSide == Side.White ? "White" : "Black");
            var ck = Boot.Clocks[Mathf.Clamp(app.AiClock, 0, Boot.Clocks.Length - 1)];
            string clockNote = ck.minutes > 0 ? $" · {ck.minutes}+{ck.increment}" : "";
            string note = hotseat ? Lang.F("Rewards go to your profile's side ({0}) only.", side)
                : training ? Lang.T("Position games give no rewards.") + "   ·   " + Lang.T("Engine: Kale – the game's own engine, the same on every device")
                : Lang.F("You play {0} · computer {1}{2}. Different civilizations, the same rules.", side, LevelName(app.MatchLevel), clockNote);
            Win.Status(f, Lang.F("{0} vs {1}", Lang.T(pc.Name), Lang.T(ac.Name)), note);
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)), (Lang.T("Begin battle"), true, Begin));
        }

        /// <summary>Training: the start position (empty = standard; or a FEN / PGN), in the window head.</summary>
        void PositionField(RectTransform aside)
        {
            var cap = Ui.Label(aside, "PosLabel", Ui.Spaced(Lang.Upper(Lang.T("Start position")), 1), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            cap.rectTransform.At(-20, 40, 700, 22, 1, 0.5f);   // right-anchored: its left edge lines up with the field
            var input = Win.Field(aside, "Position", app.TrainingText, Lang.T("Empty = standard position. Or paste a FEN or a PGN."), 8000);
            input.GetComponent<RectTransform>().At(0, 2, 720, 52, 1, 0.5f);
            input.lineType = UnityEngine.UI.InputField.LineType.MultiLineNewline;
            input.textComponent.fontSize = 18;
            ((UnityEngine.UI.Text)input.placeholder).fontSize = 17;
            input.onValueChanged.AddListener(v => app.TrainingText = v);
            var err = Ui.Label(aside, "PosError", positionError.Length > 0 ? Lang.T(PositionMessage(positionError)) : "", Theme.Name, 16, Theme.Danger, TextAnchor.MiddleLeft);
            err.rectTransform.At(-20, -40, 700, 22, 1, 0.5f);
        }

        static string PositionMessage(string code) => code switch
        {
            "invalid_fen" => "That FEN is not a legal position.",
            "invalid_pgn" => "That PGN could not be read.",
            "game_over" => "The game in that position is already over.",
            _ => "Paste a FEN or PGN, or leave the field empty.",
        };

        void Begin()
        {
            if (app.Mode == MatchMode.Training)
            {
                app.StartFen = null; app.StartMoves.Clear();
                if (app.TrainingText.Trim().Length > 0)
                {
                    var pos = PositionInput.Parse(app.TrainingText);
                    if (!pos.Ok) { positionError = pos.Error; Paint(); return; }
                    app.StartFen = pos.Fen; app.StartMoves = pos.Moves;
                }
                positionError = "";
            }
            app.Show(ScreenId.Game);
        }

        /// <summary>A king figure (centre at <paramref name="kingX"/>) and its name block (right edge at <paramref name="nameRight"/>), both from the right edge of the head.</summary>
        static void FaceOff(RectTransform aside, string set, Civ civ, Side side, float kingX, float nameRight, bool mirror, string tag)
        {
            var king = Ui.Picture(aside, "King" + kingX, Theme.Piece(set, side, PieceType.King));
            king.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(kingX, 0), new Vector2(70, 96));
            if (mirror) king.rectTransform.localScale = new Vector3(-1, 1, 1);   // the two kings face each other
            var align = mirror ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft;
            var n = Ui.Label(aside, "Name" + kingX, Ui.Spaced(Lang.Upper(Lang.T(Catalog.Get(civ).Name)), 1), Theme.Display, 24, Win.Ivory, align);
            n.rectTransform.At(nameRight, 12, 170, 32, 1, 0.5f);
            var pc = Looks.PieceCiv(set);
            var c = Ui.Label(aside, "Char" + kingX, tag ?? (pc != null ? Lang.T(Catalog.Get(pc.Value).Characters[0]) : Lang.T(Looks.SetName(set))), Theme.Name, 17, Win.Muted, align);
            c.rectTransform.At(nameRight, -16, 170, 24, 1, 0.5f);
        }

        // one column of four civilization rows per army (same order and heights on both sides)
        const float ArmyH = 446, RowH = 82, RowGap = 10, RowTop = 72;

        /// <summary>One side's four civilizations; without <paramref name="pick"/> only the chosen one is open (the player's own).</summary>
        static void Army(RectTransform body, string header, float x, float w, Civ selected, Side side, System.Action<Civ> pick)
        {
            var well = Win.Well(body, header);
            well.rectTransform.At(x, -26, w, ArmyH, 0, 1);
            var h = Ui.Label(well.transform, "Header", Ui.Spaced(Lang.Upper(header), 1), Theme.BodyBold, 16, Win.Ivory, TextAnchor.MiddleLeft);
            h.rectTransform.At(26, -30, 400, 26, 0, 1);
            var sideTag = Ui.Label(well.transform, "Side", Ui.Spaced(Lang.Upper(Lang.T(side == Side.White ? "White" : "Black")), 1), Theme.BodyBold, 13, Win.Text, TextAnchor.MiddleRight);
            sideTag.rectTransform.At(-26, -30, 200, 26, 1, 1);
            var rule = Ui.Image(well.transform, "Rule", Win.LineSoft);
            rule.rectTransform.At(0, -56, w - 40, 1, 0.5f, 1);
            float cw = w - 52;
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == selected;
                var row = Win.Choice(well.transform, "Row" + c.Key, sel, () => pick?.Invoke(id));
                row.GetComponent<RectTransform>().At(26, -RowTop - i * (RowH + RowGap), cw, RowH, 0, 1);
                var medal = Ui.Image(row.transform, "Medal", Theme.Hex(c.Primary), Theme.Circle);
                medal.rectTransform.At(14, 0, 62, 62, 0, 0.5f);
                var em = Ui.Picture(medal.transform, "Emblem", Theme.Emblem(id));
                em.rectTransform.Fill(4, 4, 4, 4);
                var n = Ui.Label(row.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(c.Name)), 1), Theme.Display, 21, Win.Ivory, TextAnchor.LowerLeft);
                n.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0), new Vector2(96, 1), new Vector2(-160, 28));
                var t = Ui.Label(row.transform, "Tag", Lang.T(c.Tag), Theme.Name, 18, Theme.Hex("#cdb994"), TextAnchor.UpperLeft);
                t.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 1), new Vector2(96, -3), new Vector2(-160, 24));
                if (sel) Win.Check(row.transform, -18, -(RowH - 26) / 2, 26);
                else if (pick == null) Win.Locked(row, -20, 0, 22, 0.5f);
            }
        }

        static void Segment(Transform parent, string[] labels, string[] subs, int selected, float x, float w, System.Action<int> pick, float h = 100, int labelSize = 22, int subSize = 17)
        {
            float bw = (w - (labels.Length - 1) * 12) / labels.Length;
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                bool sel = i == selected;
                var b = Win.Choice(parent, labels[i], sel, () => pick(idx));
                b.GetComponent<RectTransform>().At(x + i * (bw + 12), -54, bw, h, 0, 1);
                var l = Ui.Label(b.transform, "Label", Ui.Spaced(Lang.Upper(labels[i]), 1), Theme.Display, labelSize, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, subs[i].Length > 0 ? h * 0.14f : 0, bw - 16, labelSize + 10);
                if (subs[i].Length > 0)
                {
                    var s = Ui.Label(b.transform, "Sub", subs[i], Theme.Name, subSize, Theme.Hex("#cdb994"), TextAnchor.MiddleCenter);
                    s.rectTransform.At(0, -h * 0.2f, bw - 16, subSize + 7);
                }
            }
        }

        static void Rule(Transform parent, float x)
        {
            var rule = Ui.Image(parent, "Rule", Win.Line);
            rule.rectTransform.At(x, -18, 1.5f, 136, 0, 1);
        }

        static string LevelName(int level) => Lang.F("Level {0} · {1}", level, Lang.T(AiLevels.Tier(level).ToString()));

        /// <summary>The levels 1–8 as small chips, each under its tier's button (same thirds as the tier row).</summary>
        void LevelChips(Transform parent, float x, float w, float y)
        {
            float bw = (w - 2 * 12) / 3;
            foreach (Difficulty t in new[] { Difficulty.Easy, Difficulty.Normal, Difficulty.Hard })
            {
                var lv = AiLevels.In(t);
                float cw = (bw - (lv.Length - 1) * 6) / lv.Length;
                for (int i = 0; i < lv.Length; i++)
                {
                    int n = lv[i];
                    bool sel = n == app.MatchLevel;
                    var b = Win.Choice(parent, "Level" + n, sel, () => { app.MatchLevel = n; Store.SaveAiSetup(app.MatchLevel, app.AiClock); Paint(); });
                    b.GetComponent<RectTransform>().At(x + (int)t * (bw + 12) + i * (cw + 6), y, cw, 30, 0, 1);
                    var l = Ui.Label(b.transform, "N", n.ToString(), Theme.Display, 17, sel ? Win.GoldHi : Win.Ivory, TextAnchor.MiddleCenter);
                    l.rectTransform.Fill();
                }
            }
        }
    }
}
