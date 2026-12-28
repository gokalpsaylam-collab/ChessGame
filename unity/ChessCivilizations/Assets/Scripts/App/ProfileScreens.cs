// Player Profile window (PROFILE / STATISTICS / COLLECTION / ACHIEVEMENTS; YOUR ARMY opens from the collection), in the shared window
// design (Window.cs); what the tabs show is drawn in Profile.Parts.cs, the phone form is Profile.Upright.cs, the settings are SettingsScreen.cs.
// Changes are made on a draft and stored with Save Changes. The collection chooses board, hall and pieces
// separately (classic and the starter sets for everyone, a civilization's own items only while playing it,
// opened by level) and the main-menu theme (same rules as the web game).
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class ProfileScreen : ScreenBase
    {
        enum Mode { Profile, Stats, Appearance, Achievements, Army }
        Mode mode = Mode.Profile;
        /// <summary>Set before showing the profile to open it on APPEARANCE (the menu's "Change").</summary>
        public static bool OpenOnAppearance;
        Profile draft;
        string error = "";
        /// <summary>The avatar picker under the portrait (opened by clicking the portrait or its edit button).</summary>
        bool avatarOpen;

        const float IdW = 340;

        public override void Build()
        {
            draft = JsonUtility.FromJson<Profile>(JsonUtility.ToJson(Store.Profile));
            if (OpenOnAppearance) mode = Mode.Appearance;
            OpenOnAppearance = false;
            Paint();
            CheckOwnName();
        }

        /// <summary>A guest whose name an account has taken since: said on opening the page, so another one can be chosen.</summary>
        async void CheckOwnName()
        {
            var name = Store.Profile.DisplayName;
            if (!Store.Profile.onboarded || !Net.Configured || Net.Client.Account != null || CloudSync.NameFixed || name.Length < 2 || ScreenBase.NameError(name) != null) return;
            var taken = await CloudSync.TakeName(name);
            if (taken == null || root == null || Net.Client.Account != null || Dirty || mode != Mode.Profile) return;
            error = taken;
            PaintFoot();
        }

        bool Dirty => JsonUtility.ToJson(draft) != JsonUtility.ToJson(Store.Profile);
        Win.Frame foot;
        Button saveButton;
        bool footDirty;

        /// <summary>The foot's words and the Save plate, following the draft without rebuilding the screen: a tap on Save
        /// ends the name's editing first, and a rebuild there would take the plate away from under the finger.</summary>
        void WatchFoot(Win.Frame f, Button save) { foot = f; saveButton = save; PaintFoot(); }

        static string NameHint => Lang.T(CloudSync.NameFixed ? "Your account's name; it can't be changed." : CloudSync.NameOpen ? "You can change this name once." : "2–18 characters");

        void NameEdited(string v)
        {
            draft.username = v;
            if (error.Length > 0 || Dirty != footDirty) { error = ""; PaintFoot(); }
        }

        void PaintFoot()
        {
            foreach (var n in new[] { "StatusTitle", "StatusNote" })
                if (foot.Foot.Find(n) is Transform old) { old.name = "Old"; Object.Destroy(old.gameObject); }
            footDirty = Dirty;
            var f = foot;
            if (error.Length > 0) Win.Status(f, Lang.T(error), Lang.T(error == CloudSync.NameTaken && Net.Client.Account == null ? "If it is yours, sign in to your account." : "Fix the name to save your changes."), Theme.Danger);
            else if (footDirty) Win.Status(f, Lang.T("Unsaved changes"), Lang.T("Save to keep them, or cancel to discard them."), Win.GoldHi);
            else if (mode == Mode.Appearance && Trying) Win.Status(f, Lang.F("Preview: {0}", TryingNames), Lang.T("Not open yet, so not saved. Your saved choice stays."));
            else if (mode == Mode.Appearance) Win.Status(f, Lang.T("Your appearance is up to date"), Lang.T("Looks never change the rules; the classic look is always available."));
            else if (mode == Mode.Achievements) Win.Status(f, Lang.T("Achievements"), Lang.T("Ranked achievements need online play."));
            else if (mode == Mode.Army) Win.Status(f, Lang.T("Your army"), Lang.T("Every civilization plays by the same rules."));
            else Win.Status(f, Lang.T("Your profile is up to date"), Lang.T("Statistics and history are recorded after every match."));
            FitStatus();
            saveButton.interactable = footDirty;
        }

        /// <summary>The account's progress came in while the profile is open: the new numbers, with the player's own
        /// unsaved choices (name, portrait, looks, frame, title) kept.</summary>
        public void TakeRemote()
        {
            var mine = Dirty ? draft : null;
            draft = JsonUtility.FromJson<Profile>(JsonUtility.ToJson(Store.Profile));
            if (mine != null)
            {
                if (!CloudSync.NameFixed) draft.username = mine.username;
                draft.avatar = mine.avatar; draft.look = mine.look;
                draft.menuThemeId = mine.menuThemeId; draft.frameId = mine.frameId;
                if (mine.ranks[mine.civ].chosen) draft.ChooseTitle(mine.titleId);
            }
            Paint();
        }

        static string Two(int n) => n.ToString("00");

        static string[] Tabs => new[] { Lang.T("Profile"), Lang.T("Statistics"), Lang.T("Collection"), Lang.T("Achievements") };

        void Paint()
        {
            Ui.Clear(root);
            if (Compact) { PaintUpright(); return; }
            var f = Win.Build(root, Lang.T("Your identity. Your legacy."), "", "", Close, barTitle: Lang.T("Player Profile"), tagline: null);
            Head(f.Head);
            Win.Toggle(f.Aside, Tabs, mode == Mode.Army ? (int)Mode.Appearance : (int)mode, i => Go((Mode)i), 206);

            Identity(f.Body);
            var main = Ui.Rect("Main", f.Body);
            main.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(IdW / 2, 0), new Vector2(-IdW, 0));
            if (mode == Mode.Appearance) CollectionTab(main); else if (mode == Mode.Army) Army(main); else if (mode == Mode.Achievements) AchievementsTab(main); else if (mode == Mode.Stats) StatsTab(main); else RoadTab(main);
            if (avatarOpen) AvatarPicker(f.Body);

            // foot: status + actions
            // the online account and the game archive (sign up, sign in, games, blocks): only where online play works
            var acts = Net.Supported && mode == Mode.Profile
                ? Win.Actions(f, (Lang.T("Account & games"), false, OpenAccount), (Lang.T("Cancel"), false, Close), (Lang.T("Save changes"), true, Save))
                : Win.Actions(f, (Lang.T("Cancel"), false, Close), (Lang.T("Save changes"), true, Save));
            CentreFoot(f, acts);
            WatchFoot(f, acts[acts.Count - 1]);
            if (mode == Mode.Profile)
            {
                var reset = Ui.Button(f.Foot, "Reset", Lang.Upper(Lang.T("Reset profile")), Ui.ButtonKind.Quiet, () => app.Confirm(Lang.T("Delete this profile and start again?"), Lang.T("Reset"), () => CloudSync.ResetProfile(app)), 15);
                reset.GetComponent<RectTransform>().At(-28, 0, 190, 48, 1, 0.5f);
            }
        }

        /// <summary>The foot's plates in one size, side by side in a groove in the middle, right under the gem (web: .pf-plates in
        /// src/profile-screens.css): the status keeps the left side, Reset the right one.</summary>
        void CentreFoot(Win.Frame f, System.Collections.Generic.List<Button> acts)
        {
            const float pw = 270, ph = 60, gap = 8, pad = 8;
            float w = acts.Count * pw + (acts.Count - 1) * gap + 2 * pad;
            var well = Win.Well(f.Foot, "Plates");
            well.rectTransform.At(0, -2, w, ph + 2 * pad);
            for (int i = 0; i < acts.Count; i++)
            {
                acts[i].transform.SetParent(well.transform, false);
                acts[i].GetComponent<RectTransform>().At(pad + i * (pw + gap), 0, pw, ph, 0, 0.5f);
            }
            statusW = (f.Foot.rect.width - w) / 2 - 40 - 24;
        }

        /// <summary>The room for the foot's words beside the plates; the note may take two lines there.</summary>
        float statusW;
        void FitStatus()
        {
            if (Compact || statusW <= 0) return;
            if (foot.Foot.Find("StatusTitle") is RectTransform t) t.At(40, 27, statusW, 30, 0, 0.5f);
            if (foot.Foot.Find("StatusNote") is RectTransform n)
            {
                n.At(40, -16, statusW, 54, 0, 0.5f);
                n.GetComponent<Text>().alignment = TextAnchor.UpperLeft;
            }
        }

        // ───────────────────────── identity column ─────────────────────────

        void Identity(RectTransform body)
        {
            var col = Ui.Rect("Identity", body);
            col.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(IdW, 0));
            var rule = Ui.Image(col, "Rule", Win.Line);
            rule.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(1, 0.5f), Vector2.zero, new Vector2(1.5f, 0));

            var tried = mode == Mode.Profile ? System.Array.Find(Catalog.Frames, x => x.Id == tryFrame) : null;
            var fr = tried ?? draft.Frame;
            // the two finest frames stand larger than their ring: the ring steps back so that they keep clear of the edges
            float av = fr.Art == null ? 184 : fr.Id == "crown" ? 126 : 138;
            const float mid = -126;
            var card0 = Ui.Rect("PlayerCard", col).At(0, -18, 304, 340, 0.5f, 1);
            PlayerFrame.Plate(card0, Primary, true);
            var frame = PlayerFrame.Round(col, "AvatarFrame", Theme.Avatar(draft.Civ, draft.avatar), av, fr, Primary);
            frame.At(0, mid + av / 2, av, av, 0.5f, 1);
            var hit = Ui.Image(frame, "Hit", new Color(0, 0, 0, 0.001f), Theme.Circle, true);
            hit.rectTransform.Fill();
            // clicking the portrait (or its pencil) opens the avatar picker
            var fb = hit.gameObject.AddComponent<Button>();
            fb.targetGraphic = hit;
            fb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); avatarOpen = !avatarOpen; Paint(); });
            EditBadge(col, "AvatarEdit", av * 0.37f, mid - av * 0.3f, 36, () => { avatarOpen = !avatarOpen; Paint(); });
            // the username is edited right under the avatar
            var input = Win.Field(col, "NameField", draft.username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(0, -240, 276, 56, 0.5f, 1);
            input.textComponent.alignment = TextAnchor.MiddleCenter;
            if (input.placeholder is Text ph) ph.alignment = TextAnchor.MiddleCenter;
            input.onValueChanged.AddListener(NameEdited);
            input.onEndEdit.AddListener(NameEdited);
            input.textComponent.rectTransform.Fill(40, 0, 40, 0);
            SocialUi.MarkField(input, Social.Me?.Fair, 30, 34);
            if (CloudSync.NameFixed) Win.FixedField(input, 20);
            else EditBadge(col, "NameEdit", 116, -253, 30, () => { input.Select(); input.ActivateInputField(); });
            var hint = Ui.Label(col, "Hint", NameHint, Theme.Name, 15, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleCenter);
            hint.rectTransform.At(0, -302, IdW, 22, 0, 1);
            if (tried != null)
            {
                hint.gameObject.SetActive(false);
                Win.Need(col, $"{Lang.T(tried.Name)} · {NeedOf(System.Array.IndexOf(Catalog.Frames, tried))}", true, IdW / 2, -300, 290, 16, Win.Bright);
            }

            // rank card
            var card = Win.Panel(col, "Rank", 0, 0, 304, 176);
            card.At(0, -374, 304, 176, 0.5f, 1);
            var title = draft.Title;
            var insignia = Ui.Picture(card.transform, "Insignia", Theme.Art("Ranks/" + title.Id));
            insignia.rectTransform.At(16, -12, 58, 58, 0, 1);
            Win.Caption(card.transform, "RankLabel", Lang.T("Current rank"), 84, -22, 190);
            var rk = Ui.Label(card.transform, "RankName", Ui.Spaced(Lang.Upper(Lang.T(title.Name)), 1), Theme.Display, 26, Win.Ivory, TextAnchor.MiddleLeft);
            rk.rectTransform.At(84, -46, 190, 34, 0, 1);
            rk.resizeTextForBestFit = true; rk.resizeTextMinSize = 14; rk.resizeTextMaxSize = 26;
            // level and game points (all modes together)
            int pts = draft.Points, start = Balance.PointsForLevel(draft.Level), end = Balance.PointsForLevel(draft.Level + 1);
            var lv = Ui.Label(card.transform, "Level", $"<size=13>{Ui.Spaced(Lang.Upper(Lang.T("Level")), 1)}</size>   {Two(draft.Level)}", Theme.Display, 26, Win.Ivory, TextAnchor.MiddleLeft);
            lv.rectTransform.At(22, -96, 170, 32, 0, 1);
            var xp = Ui.Label(card.transform, "Xp", $"{pts - start} <size=14>/ {end - start} {Lang.T("pts")}</size>", Theme.Display, 20, Win.Text, TextAnchor.MiddleRight);
            xp.rectTransform.At(-22, -96, 150, 32, 1, 1);
            Win.Bar(card, "XpBar", 22, -127, 260, 8, (pts - start) / (float)Mathf.Max(1, end - start));
            // one line, as the web: "50 points to level 02" (the number in gold)
            var next = Ui.Label(card.transform, "Next", Lang.F("{0} points to level {1}", $"<color=#e6c98d>{end - pts}</color>", Two(draft.Level + 1)), Theme.Name, 15, Win.Muted, TextAnchor.MiddleLeft);
            next.rectTransform.At(22, -152, 246, 22, 0, 1);

        }

        /// <summary>Window head: the civilization's banner, "Active civilization", its name and tag.</summary>
        void Head(RectTransform head)
        {
            var def = Catalog.Get(draft.Civ);
            var banner = Ui.Picture(head, "Banner", Theme.Banner(draft.Civ));
            banner.rectTransform.At(52, -2, 64, 104, 0, 0.5f);
            var k = Ui.Label(head, "CivKicker", Ui.Spaced(Lang.Upper(Lang.T("Active Civilization")), 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(140, 36, 520, 22, 0, 0.5f);
            var nm = Ui.Label(head, "CivName", Ui.Spaced(Lang.Upper(Lang.T(def.Name)), 1), Theme.Display, 44, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(138, 2, 640, 54, 0, 0.5f);
            var sh = nm.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.5f); sh.effectDistance = new Vector2(0, -2);
            var tg = Ui.Label(head, "CivTag", "◇  " + Lang.T(def.Tag), Theme.Name, 19, Win.GoldHi, TextAnchor.MiddleLeft);
            tg.rectTransform.At(140, -36, 520, 24, 0, 0.5f);
        }

        // ───────────────────────── your army ─────────────────────────

        // the showcase's state: which set is shown and the piece being studied (-1 none)
        Side armySide = Side.White;
        int armyStudy = -1;

        void Army(RectTransform main)
        {
            var def = Catalog.Get(draft.Civ);
            float y = Win.SectionHead(main, Lang.T(def.Name), Lang.T("Your army"), "", -22);
            var back = Win.Plate(main, "ToCollection", Lang.T("Collection"), false, () => Go(Mode.Appearance), 15);
            back.GetComponent<RectTransform>().At(-44, 14, 240, 56, 1, 0);
            // Ivory / Obsidian: the same figures in the two colours of the board
            var setHolder = Ui.Rect("Set", main);
            setHolder.Place(new Vector2(1, 1), new Vector2(1, 1), new Vector2(1, 1), new Vector2(-44, -30), new Vector2(10, 60));
            Win.Toggle(setHolder, new[] { Lang.T("Ivory"), Lang.T("Obsidian") }, armySide == Side.White ? 0 : 1,
                i => { armySide = i == 0 ? Side.White : Side.Black; Paint(); }, 150, 44);
            float cw = (1340 - 88 - 5 * 14) / 6f, ch = 450;
            PieceType[] order = { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            bool motion = Store.Settings.animations;
            for (int i = 0; i < order.Length; i++)
            {
                int role = Catalog.RoleIndex(order[i]), idx = i;
                bool study = armyStudy == i;
                var slot = Ui.Rect("Slot" + Catalog.RoleNames[role], main);
                slot.At(44 + i * (cw + 14), y, cw, ch, 0, 1);
                var card = Ui.Image(slot, "Piece" + Catalog.RoleNames[role], Theme.Hex(study ? "#2a1d12" : "#120d0a", study ? 0.8f : 0.45f), null, true);
                card.rectTransform.Fill();
                var o = card.gameObject.AddComponent<Outline>();
                o.effectColor = study ? Win.Gold : Win.LineSoft; o.effectDistance = study ? new Vector2(2, -2) : new Vector2(1, -1);
                var btn = card.gameObject.AddComponent<Button>();
                btn.targetGraphic = card;
                var colors = btn.colors; colors.highlightedColor = new Color(1.25f, 1.2f, 1.1f); colors.colorMultiplier = 1.3f; btn.colors = colors;
                btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); armyStudy = armyStudy == idx ? -1 : idx; Paint(); });
                var glow = Ui.Image(card.transform, "Glow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), Theme.Hex(def.Primary, study ? 0.6f : 0.35f)));
                glow.rectTransform.Fill();
                var pic = Ui.Picture(card.transform, "Art", Theme.Piece(draft.Civ, armySide, order[i]));
                pic.rectTransform.At(0, -24, cw - 24, 310, 0.5f, 1);
                if (study)
                {
                    pic.rectTransform.localScale = Vector3.one * 1.06f;
                    if (motion) pic.gameObject.AddComponent<Bob>();
                }
                var r = Ui.Label(card.transform, "Role", Ui.Spaced(Lang.Upper(Lang.T(Catalog.RoleTitles[role])), 1), Theme.BodyBold, 13, Win.Gold, TextAnchor.MiddleCenter);
                r.rectTransform.At(0, -352, cw - 16, 20, 0.5f, 1);
                var n = Ui.Label(card.transform, "Name", Lang.T(def.Characters[role]), Theme.Display, 20, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, -378, cw - 16, 50, 0.5f, 1);
                // the shelf rises in one card after another (web: rise-in), only when the view opens
                if (motion && !armyShown) card.gameObject.AddComponent<RiseIn>().Delay = 0.05f + i * 0.06f;
            }
            armyShown = true;
            var hint = Ui.Label(main, "Hint", Lang.T(def.Tag) + "  ·  " + Lang.T("Select a piece to study it. The same figures stand on the board in your matches."),
                Theme.Name, 18, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft);
            hint.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(44, y - ch - 14), new Vector2(-88, 30));
        }
        bool armyShown;

        // ───────────────────────── the tabs (their parts: Profile.Parts.cs) ─────────────────────────

        const float MainW = 1680 - IdW, MainPad = 34, MainInner = MainW - 2 * MainPad;

        void RoadTab(RectTransform main) => Road(main, MainPad, -14, MainInner);

        void StatsTab(RectTransform main)
        {
            const float gap = 12, h1 = 206, h2 = 166;
            float lw = Mathf.Round((MainInner - gap) * 0.575f), rw = MainInner - gap - lw, y = -18;
            RecordPanel(main, MainPad, y, lw, h1);
            RatingPanel(main, MainPad + lw + gap, y, rw, h1);
            y -= h1 + gap;
            PointsPanel(main, MainPad, y, lw, h2);
            AwardPanel(main, MainPad + lw + gap, y, rw, h2);
            y -= h2 + gap;
            HistoryTable(main, MainPad, y, MainInner, main.rect.height + y - 14);
        }

        /// <summary>The match history as a table; the list runs in its own frame.</summary>
        void HistoryTable(Transform t, float x, float y, float w, float h)
        {
            var p = Win.Panel(t, "History", x, y, w, h);
            const float pad = 24;
            float iw = w - 2 * pad;
            Win.PanelTitle(p, Lang.T("Match history"), pad, -10, iw, 16);
            if (draft.history.Count == 0) { NoHistory(p, pad, -52, iw); return; }
            float[] at = { 0, 0.125f, 0.25f, 0.47f, 0.68f, 0.76f, 0.83f, 1 };
            string[] heads = { "Date", "Result", "Against", "Mode", "Side", "Move count", "Game points" };
            void Cell(Transform row, int i, string text, Color c, bool bold)
            {
                var l = Ui.Label(row, "C" + i, text, bold ? Theme.BodyBold : Theme.Name, 17, c, i == 6 ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft);
                l.rectTransform.At(at[i] * (iw - 22), 0, (at[i + 1] - at[i]) * (iw - 22) - 10, 28, 0, 0.5f);
            }
            var head = Ui.Rect("Heads", p).At(pad, -42, iw, 28, 0, 1);
            for (int i = 0; i < heads.Length; i++) Cell(head, i, Lang.T(heads[i]), Win.Sand, false);
            var content = Win.Scroll(p, "Games", pad, -72, iw, h - 82, out _);
            float cy = 0;
            foreach (var g in draft.history.Take(50))
            {
                var row = Ui.Rect("Game", content).At(0, cy, iw - 14, 38, 0, 1);
                var line = Ui.Image(row, "Line", Win.LineSoft);
                line.rectTransform.Place(new Vector2(0, 1), Vector2.one, new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 1));
                var (res, color) = ResultOf(g);
                Cell(row, 0, DayOf(g), Win.Text, false); Cell(row, 1, res, color, true); Cell(row, 2, OpponentOf(g), Win.Text, false); Cell(row, 3, ModeName(g), Win.Text, false);
                Cell(row, 4, Lang.T(g.color == (int)Side.White ? "White" : "Black"), Win.Text, false); Cell(row, 5, g.moves.ToString(), Win.Text, false); Cell(row, 6, PointsOf(g), Theme.Hex("#f0d08a"), true);
                cy -= 38;
            }
            Win.EndScroll(content, cy, 4);
        }

        void CollectionTab(RectTransform main)
        {
            const float sw = 420, gap = 26;
            float h = main.rect.height, y = -18;
            StageSwitch(main, MainPad, y, sw, 46);
            float stageH = h - 18 - 46 - 10 - 14 - 132 - 14;
            Stage(main, MainPad, y - 56, sw, stageH);
            CivBox(main, MainPad, y - 56 - stageH - 14, sw, 60);
            // one height whichever line is open, so nothing else moves
            const float headH = 72, rg = 12;
            float th = Mathf.Clamp(h - 18 - 14 - 4 * headH - 3 * rg - 28 - 16, 110, 200);
            CollectionRows(main, MainPad + sw + gap, y, MainInner - sw - gap, headH, th, rg);
        }

        void AchievementsTab(RectTransform main)
        {
            var p = draft.progress;
            int done = Achievements.All.Count(a => ProgressEngine.State(p, a).Complete);
            float y = Say(main, Lang.F("{0} of {1} achievements won", done, Achievements.All.Length), Lang.F("{0} achievement points", p.achievementPoints), MainPad, -16, MainInner);
            y = Families(main, MainPad, y, MainInner);
            var content = Win.Scroll(main, "AchList", MainPad, y, MainInner, Mathf.Max(200, main.rect.height + y - 10), out _, family);
            const float g = 10, ch = 126;
            float cw = (MainInner - 14 - 2 * g) / 3;
            var list = Achievements.All.Where(a => a.Family == family).ToList();
            for (int i = 0; i < list.Count; i++) Medal(content, list[i], (i % 3) * (cw + g), -(i / 3) * (ch + g), cw, ch);
            Win.EndScroll(content, -((list.Count + 2) / 3) * (ch + g), 4);
        }

        /// <summary>A small round gold button with a pencil: shows that the portrait and the name can be changed.</summary>
        static void EditBadge(RectTransform parent, string name, float x, float y, float size, UnityEngine.Events.UnityAction onClick)
        {
            var b = Ui.Image(parent, name, Theme.Hex("#5a3d14"), Theme.Circle, true);
            var gold = Ui.Image(b.transform, "Gold", Theme.Hex("#e8c27a"), Theme.Circle);
            gold.rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);
            b.rectTransform.At(x, y, size, size, 0.5f, 1);
            var sh = b.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.5f); sh.effectDistance = new Vector2(0, -3);
            var ic = Ui.Picture(b.transform, "Icon", Theme.Icon("edit"));
            ic.color = Theme.Hex("#2a1c0a");
            ic.rectTransform.At(0, 0, size * 0.5f, size * 0.5f);
            var btn = b.gameObject.AddComponent<Button>();
            btn.targetGraphic = b;
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
        }

        /// <summary>The civilization's 4 photos and its emblem, in a framed panel under the portrait; a click outside closes it.</summary>
        void AvatarPicker(RectTransform body)
        {
            var catcher = Ui.Image(body, "AvatarCatcher", new Color(0, 0, 0, 0));
            catcher.rectTransform.Fill();
            var cb = catcher.gameObject.AddComponent<Button>();
            cb.targetGraphic = catcher;
            cb.onClick.AddListener(() => { avatarOpen = false; Paint(); });
            const float W = 310, H = 124;
            var pop = Ui.Image(body, "AvatarPicker", Theme.Hex("#241a14", 0.98f));
            pop.rectTransform.At(IdW / 2 - W / 2, -228, W, H, 0, 1);
            var o1 = pop.gameObject.AddComponent<Outline>();
            o1.effectColor = Theme.Hex("#8a6a3c"); o1.effectDistance = new Vector2(1, -1);
            var sh = pop.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.6f); sh.effectDistance = new Vector2(0, -12);
            var inner = Ui.Image(pop.transform, "Rule", new Color(0, 0, 0, 0));
            inner.rectTransform.Fill(4, 4, 4, 4);
            var io = inner.gameObject.AddComponent<Outline>();
            io.effectColor = new Color(0.79f, 0.64f, 0.4f, 0.35f); io.effectDistance = new Vector2(1, -1);
            var r = pop.rectTransform;
            PickTitle(r, Lang.T("Avatar"), -12, draft.avatar > 0 ? $"{Two(draft.avatar)} — 04" : "— — 04", W - 32);
            ((RectTransform)r.Find(Lang.T("Avatar") + "Title")).anchoredPosition += new Vector2(16, 0);
            var aside = r.Find(Lang.T("Avatar") + "Aside");
            if (aside != null) ((RectTransform)aside).anchoredPosition += new Vector2(16, 0);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = draft.avatar == idx;
                var ring = Ui.Image(r, "Avatar" + idx, sel ? Win.GoldHi : Theme.Hex("#55432f"), Theme.Circle, true);
                ring.rectTransform.At(16 + i * 56, -50, 50, 50, 0, 1);
                var face = Ui.Image(ring.transform, "Face", Color.white, Theme.Circle);
                face.rectTransform.Fill(3, 3, 3, 3);
                face.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                var pic = Ui.Picture(face.transform, "Pic", Theme.Avatar(draft.Civ, idx));
                pic.preserveAspect = false;
                pic.rectTransform.Fill();
                var b = ring.gameObject.AddComponent<Button>();
                b.targetGraphic = ring;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); draft.avatar = idx; avatarOpen = false; error = ""; Paint(); });
                if (sel) Win.Check(ring.transform, 2, 2, 18);
            }
        }

        static void PickTitle(RectTransform parent, string title, float y, string aside, float w)
        {
            var t = Ui.Label(parent, title + "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleLeft);
            t.rectTransform.At(0, y, w, 28, 0, 1);
            if (aside.Length > 0)
            {
                var a = Ui.Label(parent, title + "Aside", aside, Theme.Name, 16, Win.Muted, TextAnchor.MiddleRight);
                a.rectTransform.At(0, y, w, 28, 0, 1);
            }
        }

        // ───────────────────────── behaviour ─────────────────────────

        void Close()
        {
            if (Dirty) app.Confirm(Lang.T("Discard your unsaved changes?"), Lang.T("Discard"), () => app.Show(ScreenId.Menu));
            else app.Show(ScreenId.Menu);
        }

        public override bool OnEscape() { Close(); return true; }

        void OpenAccount()
        {
            void Go() { AccountScreen.BackTo = ScreenId.Profile; AccountScreen.OpenTab = AccountScreen.Tab.Account; app.Show(ScreenId.Account); }
            if (Dirty) app.Confirm(Lang.T("Discard your unsaved changes?"), Lang.T("Discard"), Go);
            else Go();
        }

        void OpenShop()
        {
            void Go() => app.OpenShop(ScreenId.Profile);
            if (Dirty) app.Confirm(Lang.T("Discard your unsaved changes?"), Lang.T("Discard"), Go);
            else Go();
        }

        /// <summary>A name that cannot be saved: back to the tab where it stands.</summary>
        void Refuse() { mode = Mode.Profile; Paint(); }

        bool saving;

        async void Save()
        {
            if (saving) return;
            if (CloudSync.NameFixed) draft.username = Store.Profile.username;   // signed in since the screen opened
            var nm = Profile.CleanName(draft.username);
            if (nm.Length < 2) { error = "Your name needs 2–18 characters."; Refuse(); return; }
            if (ScreenBase.NameError(nm) is string bad) { error = bad; Refuse(); return; }
            draft.username = nm;
            if (!CloudSync.NameFixed && nm != Store.Profile.username)
            {
                saving = true;
                string taken;
                try { taken = await CloudSync.TakeName(nm); }
                finally { saving = false; }
                if (root == null) return;   // left meanwhile
                if (taken != null) { error = taken; Refuse(); return; }
            }
            draft.Normalize();
            error = "";
            JsonUtility.FromJsonOverwrite(JsonUtility.ToJson(draft), Store.Profile);
            Store.SaveProfile();
            app.MatchPlayerCiv = Store.Profile.Civ;
            if (app.MatchAiCiv == Store.Profile.Civ) app.MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.SetBackground(Boot.MenuArt, true);
            app.Toast(Lang.T(mode == Mode.Appearance ? "Appearance saved" : "Profile saved"));
            Paint();
        }
    }
}
