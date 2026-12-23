// Player Profile window (PROFILE / APPEARANCE / ACHIEVEMENTS / YOUR ARMY) and Settings, in the shared window design (Window.cs).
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
        enum Mode { Profile, Appearance, Achievements, Army }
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
        }

        bool Dirty => JsonUtility.ToJson(draft) != JsonUtility.ToJson(Store.Profile);
        Win.Frame foot;
        Button saveButton;
        bool footDirty;

        /// <summary>The foot's words and the Save plate, following the draft without rebuilding the screen: a tap on Save
        /// ends the name's editing first, and a rebuild there would take the plate away from under the finger.</summary>
        void WatchFoot(Win.Frame f, Button save) { foot = f; saveButton = save; PaintFoot(); }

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
            if (error.Length > 0) Win.Status(f, Lang.T(error), Lang.T("Fix the name to save your changes."), Theme.Danger);
            else if (footDirty) Win.Status(f, Lang.T("Unsaved changes"), Lang.T("Save to keep them, or cancel to discard them."), Win.GoldHi);
            else if (mode == Mode.Appearance) Win.Status(f, Lang.T("Your appearance is up to date"), Lang.T("Looks never change the rules; the classic look is always available."));
            else if (mode == Mode.Achievements) Win.Status(f, Lang.T("Achievements"), Lang.T("Ranked achievements need online play."));
            else if (mode == Mode.Army) Win.Status(f, Lang.T("Your army"), Lang.T("Every civilization plays by the same rules."));
            else Win.Status(f, Lang.T("Your profile is up to date"), Lang.T("Statistics and history are recorded after every match."));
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
                draft.username = mine.username; draft.avatar = mine.avatar; draft.look = mine.look;
                draft.menuThemeId = mine.menuThemeId; draft.frameId = mine.frameId;
                if (mine.ranks[mine.civ].chosen) draft.ChooseTitle(mine.titleId);
            }
            Paint();
        }

        static string Two(int n) => n.ToString("00");

        void Paint()
        {
            Ui.Clear(root);
            if (Compact) { PaintUpright(); return; }
            var f = Win.Build(root, Lang.T("Your identity. Your legacy."), "", "", Close, barTitle: Lang.T("Player Profile"));
            Head(f.Head);
            Win.Toggle(f.Aside, new[] { Lang.T("Profile"), Lang.T("Appearance"), Lang.T("Achievements"), Lang.T("Your army") }, (int)mode, i => { if (mode != (Mode)i) armyShown = false; mode = (Mode)i; Paint(); }, 168);

            Identity(f.Body);
            var main = Ui.Rect("Main", f.Body);
            main.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(IdW / 2, 0), new Vector2(-IdW, 0));
            if (mode == Mode.Appearance) Appearance(main); else if (mode == Mode.Army) Army(main); else if (mode == Mode.Achievements) AchievementsMode(main); else ProfileMode(main);
            if (avatarOpen) AvatarPicker(f.Body);

            // foot: status + actions
            // the online account and the game archive (sign up, sign in, games, blocks): only where online play works
            var acts = Net.Supported
                ? Win.Actions(f, (Lang.T("Account & games"), false, OpenAccount), (Lang.T("Cancel"), false, Close), (Lang.T("Save changes"), true, Save))
                : Win.Actions(f, (Lang.T("Cancel"), false, Close), (Lang.T("Save changes"), true, Save));
            WatchFoot(f, acts[acts.Count - 1]);
            if (mode == Mode.Appearance)
            {
                var shop = Ui.Button(f.Foot, "Shop", Lang.Upper(Lang.T("Change civilization")), Ui.ButtonKind.Quiet, OpenShop, 15);
                shop.GetComponent<RectTransform>().At(-610, 0, 240, 40, 1, 0.5f);
            }
            if (mode == Mode.Profile)
            {
                var reset = Ui.Button(f.Foot, "Reset", Lang.Upper(Lang.T("Reset profile")), Ui.ButtonKind.Quiet, () => app.Confirm(Lang.T("Delete this profile and start again?"), Lang.T("Reset"), () => CloudSync.ResetProfile(app)), 15);
                reset.GetComponent<RectTransform>().At(-610, 0, 190, 40, 1, 0.5f);
            }
        }

        // ───────────────────────── identity column ─────────────────────────

        void Identity(RectTransform body)
        {
            var col = Ui.Rect("Identity", body);
            col.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(IdW, 0));
            var rule = Ui.Image(col, "Rule", Win.Line);
            rule.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(1, 0.5f), Vector2.zero, new Vector2(1.5f, 0));

            var fr = draft.Frame;
            var frame = Ui.Image(col, "AvatarFrame", Color.white, Theme.Gradient(true, 8, Theme.Hex(fr.Hi), Theme.Hex(fr.Lo), Theme.Hex(fr.Hi)));
            frame.rectTransform.At(0, -34, 180, 180, 0.5f, 1);
            var av = Ui.Image(frame.transform, "Avatar", Color.white, Theme.Avatar(draft.Civ, draft.avatar));
            av.preserveAspect = false;
            av.rectTransform.Fill(5, 5, 5, 5);
            // clicking the portrait (or its pencil) opens the avatar picker
            var fb = frame.gameObject.AddComponent<Button>();
            fb.targetGraphic = frame;
            fb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); avatarOpen = !avatarOpen; Paint(); });
            EditBadge(col, "AvatarEdit", 88, -194, 34, () => { avatarOpen = !avatarOpen; Paint(); });
            // the username is edited right under the avatar
            Win.Caption(col, "PlayerLabel", Lang.T("Player"), 0, -230, IdW, TextAnchor.MiddleCenter);
            var input = Win.Field(col, "NameField", draft.username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(0, -254, 290, 56, 0.5f, 1);
            input.textComponent.alignment = TextAnchor.MiddleCenter;
            if (input.placeholder is Text ph) ph.alignment = TextAnchor.MiddleCenter;
            input.onValueChanged.AddListener(NameEdited);
            input.onEndEdit.AddListener(NameEdited);
            input.textComponent.rectTransform.Fill(40, 0, 40, 0);
            SocialUi.MarkField(input, Social.Me?.Fair, 30, 34);
            EditBadge(col, "NameEdit", 123, -266, 30, () => { input.Select(); input.ActivateInputField(); });
            var hint = Ui.Label(col, "Hint", Lang.T("2–18 characters"), Theme.Name, 15, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleCenter);
            hint.rectTransform.At(0, -314, IdW, 22, 0, 1);

            // rank card
            var card = Ui.Image(col, "Rank", Theme.Hex("#120d0a", 0.55f));
            card.rectTransform.At(0, -356, 290, 176, 0.5f, 1);
            var co = card.gameObject.AddComponent<Outline>();
            co.effectColor = Win.LineSoft; co.effectDistance = new Vector2(1, -1);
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
            var bar = Ui.Image(card.transform, "XpBar", Theme.Hex("#0a0705"), Theme.Rounded);
            bar.rectTransform.At(0, -128, 246, 6, 0.5f, 1);
            var fill = Ui.Image(bar.transform, "Fill", Win.GoldHi, Theme.Rounded).rectTransform;
            fill.Place(Vector2.zero, new Vector2(Mathf.Clamp01((pts - start) / (float)Mathf.Max(1, end - start)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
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

        // ───────────────────────── appearance studio ─────────────────────────

        void Appearance(RectTransform main)
        {
            float y = -16;
            var civs = Win.Well(main, "Civilizations");
            civs.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, y), new Vector2(-88, 84));
            float pw = (1340 - 88 - 16 - 30) / 4f;
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == draft.Civ;
                var p = Win.Plate(civs.transform, "Civ" + c.Key, "", sel, null);
                p.GetComponent<RectTransform>().At(8 + i * (pw + 10), 0, pw, 68, 0, 0.5f);
                var flag = Ui.Picture(p.transform, "Flag", Theme.Banner(id));
                flag.rectTransform.At(30, 0, 38, 60, 0, 0.5f);
                var nm = Ui.Label(p.transform, "Name", Ui.Spaced(c.Name.ToUpperInvariant(), 1), Theme.Display, 22, sel ? Win.Ink : Win.Ivory, TextAnchor.LowerLeft);
                nm.rectTransform.At(82, 4, pw - 120, 28, 0, 0.5f);
                nm.rectTransform.pivot = new Vector2(0, 0);
                var tg = Ui.Label(p.transform, "Tag", c.Tag, Theme.Name, 15, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.UpperLeft);
                tg.rectTransform.At(82, -2, pw - 120, 22, 0, 0.5f);
                tg.rectTransform.pivot = new Vector2(0, 1);
                if (sel)
                {
                    var tick = Ui.Picture(p.transform, "Mark", Theme.Icon("check"));
                    tick.color = Win.Ink;
                    tick.rectTransform.At(-14, 0, 20, 20, 1, 0.5f);
                }
                else Win.Locked(p, -14, 0, 20, 0.5f);
            }

            float top = y - 98;
            // live preview (left) and the collection (right): board, hall and pieces, each a row of tiles
            const float stageW = 520, stageH = 368;
            var stage = Ui.Image(main, "Stage", Color.black, null, true);
            stage.rectTransform.At(44, top, stageW, stageH, 0, 1);
            stage.gameObject.AddComponent<RectMask2D>();
            var so = stage.gameObject.AddComponent<Outline>();
            so.effectColor = Theme.Hex("#55432f"); so.effectDistance = new Vector2(1.5f, -1.5f);
            var look = draft.look;
            if (look.hall == Looks.Classic) { var bg = Ui.Image(stage.transform, "Hall", Color.white, ClassicHall); bg.rectTransform.Fill(); }
            else Ui.Cover(stage.transform, "Hall", Theme.Hall(look.hall, true), Color.white);
            var shade = Ui.Image(stage.transform, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.5f), new Color(0, 0, 0, 0.05f), new Color(0, 0, 0, 0.6f)));
            shade.rectTransform.Fill();
            var hn = Ui.Label(stage.transform, "HallName", Ui.Spaced(Lang.Upper(Lang.T("Live preview")), 1), Theme.Display, 18, Win.Ivory, TextAnchor.MiddleLeft);
            hn.rectTransform.At(18, -12, stageW - 36, 26, 0, 1);
            var holder = Ui.Rect("BoardHolder", stage.transform);
            holder.At(0, 0, 270, 270);
            string set = Looks.PieceSet(look);
            var view = BoardView.Create(holder, 270, look.board, set, Side.White);
            view.SetPosition(new ChessBoard());
            view.SetInteractive(false);
            var setName = Ui.Label(stage.transform, "SetName", Lang.T(Looks.SetName(set)), Theme.Name, 17, Win.Ivory, TextAnchor.MiddleLeft);
            setName.rectTransform.At(18, 12, 300, 24, 0, 0);
            var hallName = Ui.Label(stage.transform, "Hall", look.hall == Looks.Classic ? Lang.T("Classic") : Lang.T(Catalog.Hall(look.hall).Name), Theme.Name, 17, Win.GoldHi, TextAnchor.MiddleRight);
            hallName.rectTransform.At(-18, 12, 220, 24, 1, 0);

            float cx = 44 + stageW + 30, cw = 1340 - cx - 44;
            float ry = top;
            foreach (var cat in Balance.Categories)
            {
                string capText = Lang.T(cat == CosmeticCategory.Board ? "Board" : cat == CosmeticCategory.Hall ? "Hall" : "Pieces");
                var c = Win.Caption(main, "Cat" + cat, capText, cx, ry, 200);
                var items = Looks.Visible(cat, draft.Civ).ToList();
                const float tw = 132, th = 92, gap = 10;
                for (int i = 0; i < items.Count; i++)
                {
                    var it = items[i];
                    bool open = Looks.IsOpen(it, draft.progress);
                    // starter sets ask for a player level; civilization items for the highest ranked MMR
                    string need = it.Level > 0 ? Lang.F("Level {0}", it.Level) : it.Free ? "" : "MMR " + Balance.CosmeticMmr(cat);
                    string cur = cat == CosmeticCategory.Board ? look.board : cat == CosmeticCategory.Hall ? look.hall : look.pieces;
                    Sprite art; bool pieceArt = false;
                    if (cat == CosmeticCategory.Board) art = Theme.LookBoardThumb(it.Id);
                    else if (cat == CosmeticCategory.Hall) art = it.Id == Looks.Classic ? ClassicHall : Theme.Hall(it.Id, true);
                    else { art = Theme.Piece(it.Id, Side.White, PieceType.Knight); pieceArt = true; }
                    string name = cat == CosmeticCategory.Pieces ? Looks.SetName(it.Id) : it.Id == Looks.Classic ? "Classic" : cat == CosmeticCategory.Board ? Catalog.Board(it.Id).Name : Catalog.Hall(it.Id).Name;
                    var catLocal = cat;
                    Tile(main, cat + it.Id, art, pieceArt, Lang.T(name), it.Id == cur, open, need, cx + i * (tw + gap), ry - 26, tw, th, () =>
                    {
                        if (catLocal == CosmeticCategory.Board) draft.look.board = it.Id;
                        else if (catLocal == CosmeticCategory.Hall) draft.look.hall = it.Id;
                        else draft.look.pieces = it.Id;
                        Paint();
                    });
                }
                ry -= 26 + th + 14;
            }

            // the main-menu theme: five paintings, opened by level
            float ty = top - stageH - 18;
            Win.Caption(main, "ThemeLabel", Lang.T("Menu Theme"), 44, ty, 300);
            string theme = Looks.EffectiveTheme(draft.menuThemeId, draft.progress);
            float thw = (1340 - 88 - 4 * 12) / 5f;
            for (int i = 0; i < Looks.Themes.Length; i++)
            {
                var t = Looks.Themes[i];
                Tile(main, "Theme" + t.Id, Theme.Hall(t.Art, true), false, t.Name, t.Id == theme, Looks.IsThemeOpen(t, draft.progress), Lang.F("Level {0}", t.Level), 44 + i * (thw + 12), ty - 26, thw, 92, () => { draft.menuThemeId = t.Id; Paint(); });
            }
        }

        static Sprite classicHall;
        /// <summary>The classic hall: a warm dark vignette (no painting).</summary>
        static Sprite ClassicHall => classicHall != null ? classicHall : classicHall = Theme.Gradient(true, 0, Theme.Hex("#1b1714"), Theme.Hex("#4a3a2c"), Theme.Hex("#1b1714"));

        /// <summary>A collection tile: art, its name, gold edge when selected; a lock and the level it needs while closed.</summary>
        void Tile(RectTransform parent, string id, Sprite art, bool pieceArt, string name, bool selected, bool open, string lockText, float x, float y, float w, float h, System.Action pick)
        {
            var card = Ui.Image(parent, "Tile" + id, selected ? Win.GoldHi : Theme.Hex("#55432f"), null, true);
            card.rectTransform.At(x, y, w, h, 0, 1);
            var clip = Ui.Rect("Clip", card.transform).Fill(selected ? 3 : 1, selected ? 3 : 1, selected ? 3 : 1, selected ? 3 : 1);
            clip.gameObject.AddComponent<RectMask2D>();
            if (pieceArt)
            {
                var bg = Ui.Image(clip, "Bg", Color.white, Theme.Gradient(true, 0, Theme.Hex("#3a2d22"), Theme.Hex("#1a130e")));
                bg.rectTransform.Fill();
                var pc = Ui.Picture(clip, "Piece", art);
                pc.preserveAspect = true;
                pc.rectTransform.Fill(8, 4, 8, 22);
            }
            else Ui.Cover(clip, "Img", art, Color.white);
            var band = Ui.Image(clip, "Band", new Color(0, 0, 0, 0.62f));
            int fs = Compact ? L.Min : 14;
            band.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, Compact ? 32 : 24));
            var n = Ui.Label(band.transform, "Name", name, Theme.Name, fs, Win.Ivory, TextAnchor.MiddleCenter);
            n.rectTransform.Fill(4, 0, 4, 0);
            n.resizeTextForBestFit = true; n.resizeTextMinSize = 10; n.resizeTextMaxSize = fs;
            if (!open)
            {
                var dim = Ui.Image(clip, "Locked", new Color(0.04f, 0.03f, 0.02f, 0.62f));
                dim.rectTransform.Fill();
                var lk = Ui.Picture(dim.transform, "Lock", Theme.Icon("lock"));
                lk.color = Win.GoldHi;
                lk.rectTransform.At(0, Compact ? 18 : 14, Compact ? 28 : 22, Compact ? 28 : 22);
                var lv = Ui.Label(dim.transform, "Level", lockText, Theme.BodyBold, fs, Win.GoldHi, TextAnchor.MiddleCenter);
                lv.rectTransform.At(0, Compact ? -12 : -10, w - 8, Compact ? 26 : 20);
            }
            else if (selected) Win.Check(card.transform, -5, -5, 20);
            var b = card.gameObject.AddComponent<Button>();
            b.targetGraphic = card;
            b.onClick.AddListener(() =>
            {
                Sfx.Play(SoundName.Select);
                if (open) pick(); else app.Toast(lockText);
            });
        }

        // ───────────────────────── achievements ─────────────────────────

        static float achScroll = 1;

        void AchievementsMode(RectTransform main)
        {
            var p = draft.progress;
            int done = Achievements.All.Count(a => ProgressEngine.State(p, a).Complete);
            float y = Win.SectionHead(main, Lang.T("Goals"), Lang.T("Achievements"), Lang.F("{0} of {1} complete · {2} achievement points", done, Achievements.All.Length, p.achievementPoints), -22);
            var content = Win.Scroll(main, "AchList", 44, y, 1340 - 88, Mathf.Max(200, main.rect.height + y - 12), out var scroll);
            float cy = -4, cw = (1340 - 88 - 24 - 16) / 2f;
            foreach (var fam in Achievements.FamilyOrder)
            {
                var famName = Lang.T(fam switch { "tutorial" => "Lessons", "single" => "Vs computer", "vs" => "Vs players", "skill" => "Skills", "points" => "Game points", _ => "Civilization collection" });
                var h = Ui.Label(content, "Fam" + fam, Ui.Spaced(Lang.Upper(famName), 1), Theme.Display, 20, Win.GoldHi, TextAnchor.MiddleLeft);
                h.rectTransform.At(0, cy, 600, 30, 0, 1);
                cy -= 38;
                var list = Achievements.All.Where(a => a.Family == fam).ToList();
                for (int i = 0; i < list.Count; i++)
                {
                    AchievementCard(content, list[i], p, (i % 2) * (cw + 16), cy - (i / 2) * 104, cw);
                }
                cy -= ((list.Count + 1) / 2) * 104 + 12;
            }
            content.sizeDelta = new Vector2(content.sizeDelta.x, -cy + 8);
            scroll.verticalNormalizedPosition = achScroll;
            scroll.onValueChanged.AddListener(v => achScroll = v.y);
        }

        static void AchievementCard(RectTransform parent, Achievement a, Progress p, float x, float y, float w, float k = 1)
        {
            var st = ProgressEngine.State(p, a);
            var card = Ui.Image(parent, "Ach" + a.Id, st.Complete ? Theme.Hex("#3a2c17", 0.85f) : Theme.Hex("#120d0a", 0.5f));
            card.rectTransform.At(x, y, w, 94 * k, 0, 1);
            if (k != 1)
            {
                // the phone card: the same parts, larger type, the description on two lines
                int Sz(float v) => Mathf.RoundToInt(v * k);
                var ol = card.gameObject.AddComponent<Outline>();
                ol.effectColor = st.Complete ? Win.Gold : Win.LineSoft; ol.effectDistance = new Vector2(1, -1);
                var s2 = Ui.Label(card.transform, "Star", st.Complete ? "★" : "☆", Theme.Name, Sz(30), st.Complete ? Win.GoldHi : Win.Muted, TextAnchor.MiddleCenter);
                s2.rectTransform.At(10, 0, 48, 48, 0, 0.5f);
                string tiers2 = a.Tiers.Length > 1 ? $"  <size={Sz(14)}><color=#bfae92>{st.TiersDone}/{a.Tiers.Length}</color></size>" : "";
                var n2 = Ui.Label(card.transform, "Name", a.Name + tiers2, Theme.Display, L.Min, Win.Ivory, TextAnchor.MiddleLeft);
                n2.rectTransform.At(66, -12, w - 66 - 130, 30, 0, 1);
                var d2 = Ui.Label(card.transform, "Desc", a.Desc + (a.OnlineOnly ? "  ·  " + Lang.T("Ranked") : ""), Theme.Name, 16, Win.Muted, TextAnchor.UpperLeft);
                d2.rectTransform.At(66, -44, w - 66 - 16, 52, 0, 1);
                d2.horizontalOverflow = HorizontalWrapMode.Wrap; d2.resizeTextForBestFit = true; d2.resizeTextMinSize = 13; d2.resizeTextMaxSize = 16;
                var p2 = Ui.Label(card.transform, "Pts", st.Complete ? Lang.T("Complete") : $"+{st.NextPoints} {Lang.T("pts")}", Theme.BodyBold, 16, st.Complete ? Win.GoldHi : Win.Text, TextAnchor.MiddleRight);
                p2.rectTransform.At(-14, -12, 120, 30, 1, 1);
                var b2 = Ui.Image(card.transform, "Bar", Theme.Hex("#0a0705"), Theme.Rounded);
                b2.rectTransform.At(66, 16, w - 66 - 130, 6, 0, 0);
                var f2 = Ui.Image(b2.transform, "Fill", st.Complete ? Win.GoldHi : Win.Gold, Theme.Rounded).rectTransform;
                f2.Place(Vector2.zero, new Vector2(Mathf.Clamp01(st.Value / (float)Mathf.Max(1, st.Target)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
                var v2 = Ui.Label(card.transform, "Value", $"{Mathf.Min(st.Value, st.Target)} / {st.Target}", Theme.Name, 16, Win.Muted, TextAnchor.MiddleRight);
                v2.rectTransform.At(-14, 8, 110, 26, 1, 0);
                return;
            }
            var o = card.gameObject.AddComponent<Outline>();
            o.effectColor = st.Complete ? Win.Gold : Win.LineSoft; o.effectDistance = new Vector2(1, -1);
            var star = Ui.Label(card.transform, "Star", st.Complete ? "★" : "☆", Theme.Name, 30, st.Complete ? Win.GoldHi : Win.Muted, TextAnchor.MiddleCenter);
            star.rectTransform.At(12, 0, 40, 40, 0, 0.5f);
            string tiers = a.Tiers.Length > 1 ? $"  <size=14><color=#bfae92>{st.TiersDone}/{a.Tiers.Length}</color></size>" : "";
            var n = Ui.Label(card.transform, "Name", a.Name + tiers, Theme.Display, 19, Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(62, -12, w - 200, 26, 0, 1);
            var d = Ui.Label(card.transform, "Desc", a.Desc + (a.OnlineOnly ? "  ·  " + Lang.T("Ranked") : ""), Theme.Name, 15, Win.Muted, TextAnchor.UpperLeft);
            d.rectTransform.At(62, -40, w - 80, 22, 0, 1);
            d.horizontalOverflow = HorizontalWrapMode.Wrap; d.resizeTextForBestFit = true; d.resizeTextMinSize = 11; d.resizeTextMaxSize = 15;
            var pts = Ui.Label(card.transform, "Pts", st.Complete ? Lang.T("Complete") : $"+{st.NextPoints} {Lang.T("pts")}", Theme.BodyBold, 14, st.Complete ? Win.GoldHi : Win.Text, TextAnchor.MiddleRight);
            pts.rectTransform.At(-14, -12, 130, 26, 1, 1);
            var bar = Ui.Image(card.transform, "Bar", Theme.Hex("#0a0705"), Theme.Rounded);
            bar.rectTransform.At(62, 14, w - 200, 6, 0, 0);
            var fill = Ui.Image(bar.transform, "Fill", st.Complete ? Win.GoldHi : Win.Gold, Theme.Rounded).rectTransform;
            fill.Place(Vector2.zero, new Vector2(Mathf.Clamp01(st.Value / (float)Mathf.Max(1, st.Target)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            var v = Ui.Label(card.transform, "Value", $"{Mathf.Min(st.Value, st.Target)} / {st.Target}", Theme.Name, 14, Win.Muted, TextAnchor.MiddleRight);
            v.rectTransform.At(-14, 8, 120, 20, 1, 0);
        }

        /// <summary>A choice as a plate of the game's buttons: gold when chosen, stone when open, dimmed stone with a lock and
        /// its level while locked. The art slot is on the left, the name in the middle.</summary>
        RectTransform OptionRow(Transform parent, string name, string label, int unlockLevel, bool selected, float x, float y, float w, UnityEngine.Events.UnityAction pick)
        {
            bool locked = unlockLevel > draft.Level;
            float h = Compact ? 76 : 58, side = Compact ? 104 : 84;
            var b = Win.Plate(parent, name, label, selected, pick, Compact ? L.Small : 16);
            b.GetComponent<RectTransform>().At(x, y, w, h, 0, 1);
            var l = b.transform.Find("Label").GetComponent<Text>();
            l.rectTransform.Fill(side, 0, side, 0);
            if (locked)
            {
                b.interactable = false;
                l.color = Theme.Hex("#a99c88");
                var lk = Ui.Picture(b.transform, "Lock", Theme.Icon("lock"));
                lk.color = Win.Gold;
                lk.rectTransform.At(Compact ? -78 : -62, 0, Compact ? 20 : 16, Compact ? 20 : 16, 1, 0.5f);
                var lv = Ui.Label(b.transform, "Level", Lang.F("Lv {0}", unlockLevel), Theme.BodyBold, Compact ? L.Min : 13, Win.GoldHi, TextAnchor.MiddleRight);
                lv.rectTransform.At(Compact ? -22 : -18, 0, Compact ? 54 : 42, 26, 1, 0.5f);
            }
            else if (selected)
            {
                float cs = Compact ? 30 : 24;
                var c = Ui.Image(b.transform, "Check", Theme.Hex("#2f1f0b"), Theme.Circle);
                c.rectTransform.At(Compact ? -26 : -20, 0, cs, cs, 1, 0.5f);
                var tick = Ui.Picture(c.transform, "Tick", Theme.Icon("check"));
                tick.color = Theme.Hex("#ffdf9a");
                tick.rectTransform.Fill(cs * 0.2f, cs * 0.2f, cs * 0.2f, cs * 0.2f);
            }
            return b.GetComponent<RectTransform>();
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

        // ───────────────────────── profile ─────────────────────────

        void ProfileMode(RectTransform main)
        {
            float y = Win.SectionHead(main, Lang.T("Commander's record"), Lang.T("Your profile"), Lang.T("Progress is saved after every match."), -22);
            const float colW = 420, titleW = 400, cardH = 452;   // both cards: caption at the top, rows below
            // left: name + profile frames (each with a preview of the avatar in that frame)
            var card = Ui.Image(main, "IdentityCard", Theme.Hex("#120d0a", 0.4f));
            card.rectTransform.At(44, y, colW, cardH, 0, 1);
            var co = card.gameObject.AddComponent<Outline>();
            co.effectColor = Win.LineSoft; co.effectDistance = new Vector2(1, -1);
            Win.Caption(card.transform, "FramesLabel", Lang.T("Profile frame"), 24, -24, 300);
            for (int i = 0; i < Catalog.Frames.Length; i++)
            {
                var fd = Catalog.Frames[i];
                var row = OptionRow(card.transform, "Frame" + fd.Id, Lang.T(fd.Name), fd.UnlockLevel, draft.frameId == fd.Id, 24, -52 - i * 64, colW - 48, () => { draft.frameId = fd.Id; Paint(); });
                var ring = Ui.Image(row, "Ring", Color.white, Theme.Circle);
                ring.sprite = Theme.Circle;
                ring.color = Theme.Hex(fd.Hi);
                ring.rectTransform.At(10, 0, 42, 42, 0, 0.5f);
                var inner = Ui.Image(ring.transform, "Lo", Theme.Hex(fd.Lo), Theme.Circle);
                inner.rectTransform.Fill(3, 3, 3, 3);
                var face = Ui.Image(inner.transform, "Face", Color.white, Theme.Circle);
                face.rectTransform.Fill(2, 2, 2, 2);
                face.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                var pic = Ui.Picture(face.transform, "Pic", Theme.Avatar(draft.Civ, draft.avatar));
                pic.preserveAspect = false;
                pic.rectTransform.Fill();
                if (fd.UnlockLevel > draft.Level) ring.color = Color.Lerp(ring.color, Color.black, 0.35f);
            }

            // middle: ranks, top to bottom, each with its insignia
            var ranks = Ui.Image(main, "RankCard", Theme.Hex("#120d0a", 0.4f));
            ranks.rectTransform.At(44 + colW + 20, y, titleW, cardH, 0, 1);
            var ro = ranks.gameObject.AddComponent<Outline>();
            ro.effectColor = Win.LineSoft; ro.effectDistance = new Vector2(1, -1);
            Win.Caption(ranks.transform, "TitleLabel", Lang.T("Title"), 24, -24, 300);
            for (int i = 0; i < Catalog.Titles.Length; i++)
            {
                var ti = Catalog.Titles[i];
                var row = OptionRow(ranks.transform, "Rank" + ti.Id, Lang.T(ti.Name), ti.UnlockLevel, draft.titleId == ti.Id, 24, -52 - i * 64, titleW - 48, () => { draft.ChooseTitle(ti.Id); Paint(); });
                var art = Ui.Picture(row, "Insignia", Theme.Art("Ranks/" + ti.Id));
                art.rectTransform.At(8, 0, 46, 46, 0, 0.5f);
                if (ti.UnlockLevel > draft.Level) art.color = Theme.Hex("#7a7068", 0.85f);
            }

            // statistics: 8 tiles + recent matches
            string Rate() => draft.matches == 0 ? "–" : Mathf.RoundToInt(100f * draft.victories / draft.matches) + "%";
            var pr = draft.progress;
            var stats = new (string, string)[] { ("Total matches", draft.matches.ToString()), ("Victories", draft.victories.ToString()), ("Defeats", draft.defeats.ToString()), ("Draws", draft.draws.ToString()), ("Win rate", Rate()), ("Checkmates", draft.checkmates.ToString()), ("Game points", $"{draft.Points}<size=15>  ·  {pr.tutorial} / {pr.single} / {pr.vs}</size>"), ("Achievement points", pr.achievementPoints.ToString()) };
            float sx = 44 + colW + 20 + titleW + 24, sw = (1340 - sx - 44 - 10) / 2f;
            for (int i = 0; i < stats.Length; i++)
            {
                var box = Win.Well(main, "Stat" + i);
                box.rectTransform.At(sx + (i % 2) * (sw + 10), y - (i / 2) * 116, sw, 104, 0, 1);
                var v = Ui.Label(box.transform, "Value", stats[i].Item2, Theme.Display, 34, Win.Ivory, TextAnchor.MiddleLeft);
                v.rectTransform.At(18, 12, sw - 30, 44, 0, 0.5f);
                var l = Ui.Label(box.transform, "Label", Ui.Spaced(Lang.Upper(Lang.T(stats[i].Item1)), 1), Theme.BodyBold, 11, Win.Muted, TextAnchor.MiddleLeft);
                l.rectTransform.At(18, -24, sw - 24, 20, 0, 0.5f);
            }
            var recentY = y - cardH - 22;
            Win.Caption(main, "RecentLabel", Lang.T("Recent matches"), 44, recentY, 400);
            var lines = draft.history.Take(6).Select(HistoryLine);
            var recent = Ui.Label(main, "Recent", draft.history.Count == 0 ? Lang.T("No matches yet – your first battle awaits.") : string.Join("\n", lines), Theme.Name, 19, Win.Text, TextAnchor.UpperLeft);
            recent.rectTransform.At(44, recentY - 30, 1340 - 88, 170, 0, 1);
            if (draft.history.Count == 0)
            {
                var go = Win.Plate(main, "FirstBattle", Lang.T("Begin your first battle"), true, () => { app.Mode = MatchMode.Single; app.Show(ScreenId.MatchSetup); }, 16);
                go.GetComponent<RectTransform>().At(44, recentY - 70, 360, 58, 0, 1);
            }
        }

        /// <summary>One line of the match history: date, mode, result, opponent, reason, moves and points.</summary>
        static string HistoryLine(MatchRecord r)
        {
            string mode = Lang.T(r.mode == "vsLocal" ? "Local Match" : r.mode == "ranked" ? "Ranked" : r.mode == "friend" ? "Play a Friend" : "Vs computer");
            string res = Lang.Upper(Lang.T(r.outcome == "victory" ? "Victory" : r.outcome == "defeat" ? "Defeat" : "Draw"));
            string opp = r.mode == "vsLocal" ? Lang.T("Guest") : r.mode == "ranked" || r.mode == "friend" ? $"{r.opponentName} · {Lang.T(Catalog.Get((Civ)r.opponentCiv).Name)}" : $"{Lang.T(Catalog.Get((Civ)r.opponentCiv).Name)} · {Lang.T(((Difficulty)r.difficulty).ToString())}";
            string reward = r.points > 0 ? $"+{r.points} {Lang.T("pts")}" : r.xp > 0 ? $"+{r.xp} XP" : "";
            return $"{r.date}   <b>{res}</b>   {mode}  ·  {opp}  ·  {Lang.F("{0} moves", r.moves)}{(reward.Length > 0 ? "  ·  " + reward : "")}";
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

        void Save()
        {
            var nm = Profile.CleanName(draft.username);
            if (nm.Length < 2) { error = "Your name needs 2–18 characters."; Paint(); return; }
            if (ScreenBase.NameError(nm) is string bad) { error = bad; Paint(); return; }
            draft.username = nm;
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

    public partial class SettingsScreen : ScreenBase
    {
        // the upright column's scroll; a repaint after a change (a switch, a pack, the language) keeps the
        // reader where they were, only opening the screen starts at the top
        ScrollRect uprightScroll;

        public override void Build()
        {
            uprightScroll = null;
            Social.Changed += OnSocial;
            hidden = Social.Hidden; friends = Social.State;
            Paint();
            Social.Refresh();
        }

        public override void Leave() => Social.Changed -= OnSocial;

        bool hidden;
        Social.Load friends;
        /// <summary>The friends switch follows the server; nothing else here is worth a repaint.</summary>
        void OnSocial()
        {
            if (root == null || hidden == Social.Hidden && friends == Social.State) return;
            hidden = Social.Hidden; friends = Social.State;
            Paint();
        }

        async void HideStatus(bool hide)
        {
            Social.Hidden = hidden = hide;
            var r = await Net.Client.HideStatus(hide);
            if (r.Ok) return;
            app.Toast(Social.Error(r.Error));
            Social.Refresh();
        }

        void Paint()
        {
            float keepY = uprightScroll != null && uprightScroll.content != null ? uprightScroll.content.anchoredPosition.y : -1;
            Ui.Clear(root);
            if (Compact) { PaintUpright(keepY); return; }
            var s = Store.Settings;
            var f = Win.Build(root, Lang.T("Game settings"), Lang.T("Sound. Motion. Clarity."), Lang.T("Settings"), () => app.Show(ScreenId.Menu), 1500);
            var body = f.Body;

            // audio column
            var colW = 760f;
            // the heading's note sits at the right of the audio column, not of the whole window
            var audio = Ui.Rect("Audio", body);
            audio.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(0, 0), new Vector2(colW + 88, 0));
            float y = Win.SectionHead(audio, "", Lang.T("Audio"), Lang.T("Music, effects and the voice of your army."), -26);
            // the two volumes share a row: a caption and a slider each
            Row(body, Lang.T("Volume"), "", 44, y, colW, 190);
            Win.Caption(body, "CEffects", Lang.T("Effects"), 44 + 200, y - 8, 100);
            VolumeSlider(body, "Effects", 44 + 300, y - 22, 160, 8, 26, s.sfxVolume, v => s.sfxVolume = v);
            Win.Caption(body, "CMusic", Lang.T("Music"), 44 + 500, y - 8, 90);
            VolumeSlider(body, "Music", 44 + 590, y - 22, colW - 600, 8, 26, s.musicVolume, v => { s.musicVolume = v; Music.Refresh(); });

            y -= 76;
            Row(body, Lang.T("Menu music"), MusicHint, 44, y, colW, colW - 400);
            TrackPicker(body, 44 + colW - 380, y + 2, 380, 50, 15);

            y -= 76;
            Row(body, Lang.T("Piece sounds"), Lang.T("Choose a sound pack – a short preview plays."), 44, y, colW);
            string[] packs = { "Classic Wood", "Marble", "Soft Felt" };
            string[] desc = { "Heavy wooden pieces, a deep round tok", "Weighted stone pieces, a firm clack", "Felt-based pieces, soft and deep" };
            var well = Win.Well(body, "Packs");
            well.rectTransform.At(44, y - 60, colW, 3 * 46 + 12, 0, 1);
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                bool sel = s.soundPack == i;
                var b = Win.Plate(well.transform, "Pack" + i, "", sel, () => { s.soundPack = idx; Store.SaveSettings(); Sfx.Preview((SoundPack)idx); Paint(); });
                b.GetComponent<RectTransform>().At(8, -6 - i * 46, colW - 16, 42, 0, 1);
                var n = Ui.Label(b.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(packs[i])), 1), Theme.BodyBold, 15, sel ? Win.Ink : Theme.Hex("#e8dfcf"), TextAnchor.MiddleLeft);
                n.rectTransform.At(24, 0, 300, 24, 0, 0.5f);
                var d = Ui.Label(b.transform, "Desc", Lang.T(desc[i]), Theme.Name, 17, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.MiddleLeft);
                d.rectTransform.At(300, 0, colW - 380, 24, 0, 0.5f);
                var play = Ui.Label(b.transform, "Play", "▶", Theme.Name, 18, sel ? Win.Ink : Win.GoldHi, TextAnchor.MiddleCenter);
                play.rectTransform.At(-30, 0, 24, 24, 1, 0.5f);
            }
            y -= 60 + 3 * 46 + 12 + 24;
            Toggle(body, Lang.T("Battle cries"), Lang.T("Each army calls \"Check!\" in its own language"), 44, y, colW, s.battleCries, v => s.battleCries = v);
            if (Net.Supported)
                Toggle(body, Lang.T("Opponent messages"), Lang.T("Show the quick messages your online opponent sends"), 44, y - 84, colW, s.opponentPhrases, v => s.opponentPhrases = v);
            Toggle(body, Lang.T("Opening film"), Lang.T("The intro film plays when the game starts (once per launch)"), 44, y - (Net.Supported ? 168 : 84), colW, s.introVideo, v => s.introVideo = v);

            // gameplay column
            float gx = 44 + colW + 60, gw = 1500 - gx - 44;
            var gameplay = Ui.Rect("Gameplay", body);
            gameplay.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(gx - 44, 0), new Vector2(gw + 88, 0));
            float gy = Win.SectionHead(gameplay, "", Lang.T("Gameplay"), "", -26);
            var note = Ui.Label(gameplay, "Note", Lang.T("How the board helps you read the game."), Theme.Name, 20, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft);
            note.rectTransform.At(44, gy + 14, gw, 28, 0, 1);
            gy -= 40;
            Toggle(gameplay, Lang.T("Show legal moves"), Lang.T("Highlight the squares a piece can reach."), 44, gy, gw, s.showLegalMoves, v => s.showLegalMoves = v);
            Toggle(gameplay, Lang.T("Animations"), Lang.T("Moves slide and pieces react."), 44, gy - 96, gw, s.animations, v => s.animations = v);

            // interface language
            Row(gameplay, Lang.T("Language"), Lang.T("Interface language"), 44, gy - 192, gw);
            string[] codes = { "en", "tr" }, names = { "English", "Türkçe" };
            for (int i = 0; i < 2; i++)
            {
                string code = codes[i];
                bool on = Lang.Code == code;
                var b = Win.Plate(gameplay, "Lang" + code, names[i], on, () => { s.language = code; Lang.Set(code); Store.SaveSettings(); Paint(); }, 15);
                b.GetComponent<RectTransform>().At(44 + gw - 250 + i * 130, gy - 194, 120, 50, 0, 1);
            }

            // phone layout: automatic on small screens; can be forced (e.g. to check it on a desktop)
            // the three choices sit on the label's line; the hint runs under them across the column
            Row(gameplay, Lang.T("Phone layout"), "", 44, gy - 290, gw, gw - 410);
            var phoneHint = Ui.Label(gameplay, "HPhone", Lang.T("Larger board, text and buttons for small screens."), Theme.Name, 18, Win.Muted, TextAnchor.MiddleLeft);
            phoneHint.rectTransform.At(44, gy - 350, gw, 24, 0, 1);
            string[] forms = { Lang.T("Auto"), Lang.T("On"), Lang.T("Off") };
            for (int i = 0; i < 3; i++)
            {
                int form = i;
                var b = Win.Plate(gameplay, "Phone" + i, forms[i], s.phoneLayout == i, () => { s.phoneLayout = form; Store.SaveSettings(); app.Relayout(); }, 15);
                b.GetComponent<RectTransform>().At(44 + gw - 390 + i * 130, gy - 292, 120, 50, 0, 1);
            }

            if (Social.State == Social.Load.Ready)
                Toggle(gameplay, Lang.T("Hide my online status"), Lang.T("Your friends see you as offline and cannot watch or invite you"), 44, gy - 396, gw, Social.Hidden, HideStatus);

            Win.Status(f, Lang.T("Changes are saved instantly"), Lang.T("They apply to every match and every civilization."));
            Win.Actions(f, (Lang.T("Privacy"), false, () => app.OpenLegal(LegalPage.Privacy)), (Lang.T("Support"), false, () => app.OpenLegal(LegalPage.Support)),
                (Lang.T("Terms"), false, () => app.OpenLegal(LegalPage.Terms)),
                (Lang.T("Back"), true, () => app.Show(ScreenId.Menu)));
        }

        /// <summary>A gold-filled slider with an ivory handle; every move is saved.</summary>
        static Slider VolumeSlider(Transform t, string name, float x, float y, float w, float h, float handleSize, float value, System.Action<float> set)
        {
            var bg = Ui.Image(t, "Slider" + name, Theme.Hex("#120d0a"), Theme.Rounded, true);
            bg.rectTransform.At(x, y, w, h, 0, 1);
            var fillArea = Ui.Rect("Fill Area", bg.transform).Fill();
            var fill = Ui.Image(fillArea, "Fill", Win.GoldHi, Theme.Rounded);
            fill.rectTransform.Fill();
            var handleArea = Ui.Rect("Handle Area", bg.transform).Fill();
            var handle = Ui.Image(handleArea, "Handle", Win.Ivory, Theme.Circle, true);
            handle.rectTransform.sizeDelta = new Vector2(handleSize, handleSize);
            var slider = bg.gameObject.AddComponent<Slider>();
            slider.fillRect = fill.rectTransform; slider.handleRect = handle.rectTransform; slider.targetGraphic = handle;
            slider.minValue = 0; slider.maxValue = 1; slider.value = value;
            slider.onValueChanged.AddListener(v => { set(v); Store.SaveSettings(); });
            return slider;
        }

        /// <summary>The menu music picker: ‹ arrow, the track's name in a well (and its place, e.g. 3 / 11), › arrow. It
        /// steps through the shared tracks and the player's civilization's own; a step to an open track saves it and the
        /// music crossfades to it, a locked one shows a lock and the level that opens it (nothing changes).</summary>
        /// <summary>The menu music row's hint (names the levels that open the civilization's own tracks).</summary>
        static string MusicHint => Lang.F("Plays on the main menu. Your civilization's own music opens at levels {0} and {1}.", Balance.CivMusicLevels[0], Balance.CivMusicLevels[1]);

        static void TrackPicker(Transform t, float x, float y, float w, float h, int size)
        {
            var well = Win.Well(t, "Track");
            well.rectTransform.At(x + h + 8, y, w - 2 * (h + 8), h, 0, 1);
            var name = Ui.Label(well.transform, "Name", "", Theme.BodyBold, size, Win.Ivory, TextAnchor.MiddleCenter);
            name.rectTransform.Fill(12 + size + 6, 0, 12, 0);
            var lockIcon = Ui.Picture(well.transform, "Lock", Theme.Icon("lock"));
            lockIcon.color = Win.Muted;
            lockIcon.rectTransform.At(12, 0, size, size, 0, 0.5f);
            var civ = Store.Profile.Civ;
            int level = Store.Profile.Level;
            int view = MenuMusic.Index(MenuMusic.Resolve(Store.Settings.menuMusic, civ, level));
            void Show()
            {
                var tr = MenuMusic.Tracks[view];
                bool open = MenuMusic.Open(tr, civ, level);
                var shown = MenuMusic.Shown(civ);
                string label = Ui.Spaced(Lang.Upper(Lang.T(tr.Name)), 1);
                name.text = open
                    ? label + "   " + (System.Array.IndexOf(shown, view) + 1) + " / " + shown.Length
                    : label + "   " + Lang.F("Level {0}", tr.Level);
                name.color = open ? Win.Ivory : Win.Muted;
                lockIcon.enabled = !open;
            }
            void Step(int d)
            {
                view = MenuMusic.Step(view, d, civ);
                var tr = MenuMusic.Tracks[view];
                if (MenuMusic.Open(tr, civ, level))
                {
                    Store.Settings.menuMusic = tr.Key;
                    Store.SaveSettings();
                    Music.Refresh();
                }
                Show();
            }
            var prev = Win.Plate(t, "TrackPrev", "‹", false, () => Step(-1), size + 8);
            prev.GetComponent<RectTransform>().At(x, y, h, h, 0, 1);
            var next = Win.Plate(t, "TrackNext", "›", false, () => Step(1), size + 8);
            next.GetComponent<RectTransform>().At(x + w - h, y, h, h, 0, 1);
            Show();
        }

        /// <summary>A setting's label and hint; <paramref name="textW"/> is the room left of its controls.</summary>
        static void Row(Transform t, string label, string hint, float x, float y, float w, float textW = 0)
        {
            if (textW <= 0) textW = w - 150;
            var l = Ui.Label(t, "L" + label, Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, 17, Win.Ivory, TextAnchor.MiddleLeft);
            l.rectTransform.At(x, y, Mathf.Min(w - 280, textW), 26, 0, 1);
            if (hint.Length > 0)
            {
                // two lines when the hint is longer than the room beside the controls
                var h = Ui.Label(t, "H" + label, hint, Theme.Name, 18, Win.Muted, TextAnchor.UpperLeft);
                h.rectTransform.At(x, y - 28, textW, 52, 0, 1);
                h.lineSpacing = 0.85f;
            }
            var rule = Ui.Image(t, "R" + label, Win.LineSoft);
            rule.rectTransform.At(x, y + 14, w, 1, 0, 1);
        }

        void Toggle(Transform t, string label, string hint, float x, float y, float w, bool value, System.Action<bool> set)
        {
            Row(t, label, hint, x, y, w);
            var b = Win.Plate(t, "T" + label, Lang.T(value ? "On" : "Off"), value, () => { set(!value); Store.SaveSettings(); Paint(); }, 15);
            b.GetComponent<RectTransform>().At(x + w - 120, y - 2, 120, 50, 0, 1);
        }
    }
}
