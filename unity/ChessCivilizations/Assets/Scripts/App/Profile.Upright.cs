// Player Profile, upright phone form (unity/PHONE-LAYOUT.md): one scrolling column in the window:
// the active civilization (banner, kicker, name, tag), the four tabs as a 2 × 2 grid of plates, then the tab:
//   PROFILE       portrait (tap: the avatar row), name field, rank card, statistics in two columns, recent matches,
//                 profile frames and titles;
//   APPEARANCE    civilization plates, live preview, board / hall / pieces tiles, menu theme;
//   ACHIEVEMENTS  the families with one card per line;
//   YOUR ARMY     Ivory / Obsidian, the six pieces in two rows of three.
// The foot keeps Account & games · Cancel · Save changes.
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class ProfileScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;
        static float uprightScroll = 1;
        static int uprightScrollMode = -1;

        void PaintUpright()
        {
            var f = Win.Build(root, "", "", "", Close);
            var c = Win.BodyScroll(f, out var scroll);
            float y = UprightHead(c, -16);

            // the four tabs, two by two
            string[] tabs = { Lang.T("Profile"), Lang.T("Appearance"), Lang.T("Achievements"), Lang.T("Your army") };
            float half = (Inner - 10) / 2;
            for (int i = 0; i < 4; i++)
            {
                int idx = i;
                var b = Win.Plate(c, "Tab" + i, tabs[i], (int)mode == i, () => { if (mode != (Mode)idx) { armyShown = false; uprightScroll = 1; } mode = (Mode)idx; Paint(); }, 16);
                b.GetComponent<RectTransform>().At(Pad + (i % 2) * (half + 10), y - (i / 2) * 70, half, 60, 0, 1);
            }
            y -= 150;

            if (mode == Mode.Appearance) y = UprightAppearance(c, y);
            else if (mode == Mode.Army) y = UprightArmy(c, y);
            else if (mode == Mode.Achievements) y = UprightAchievements(c, y);
            else y = UprightProfile(c, y);
            Win.EndScroll(c, y);
            // keep the place in the column while a choice repaints it
            if (uprightScrollMode == (int)mode) scroll.verticalNormalizedPosition = uprightScroll;
            uprightScrollMode = (int)mode;
            scroll.onValueChanged.AddListener(v => uprightScroll = v.y);

            if (error.Length > 0) Win.Status(f, Lang.T(error), Lang.T("Fix the name to save your changes."), Theme.Danger);
            else if (Dirty) Win.Status(f, Lang.T("Unsaved changes"), Lang.T("Save to keep them, or cancel to discard them."), Win.GoldHi);
            else if (mode == Mode.Appearance) Win.Status(f, Lang.T("Your appearance is up to date"), Lang.T("Looks never change the rules; the classic look is always available."));
            else if (mode == Mode.Achievements) Win.Status(f, Lang.T("Achievements"), Lang.T("Ranked achievements need online play."));
            else if (mode == Mode.Army) Win.Status(f, Lang.T("Your army"), Lang.T("Every civilization plays by the same rules."));
            else Win.Status(f, Lang.T("Your profile is up to date"), Lang.T("Statistics and history are recorded after every match."));
            var acts = Net.Supported
                ? Win.Actions(f, (Lang.T("Account"), false, OpenAccount), (Lang.T("Cancel"), false, Close), (Lang.T("Save"), true, Save))
                : Win.Actions(f, (Lang.T("Cancel"), false, Close), (Lang.T("Save"), true, Save));
            acts[acts.Count - 1].interactable = Dirty;
        }

        /// <summary>Banner, ACTIVE CIVILIZATION, the name, its tag.</summary>
        float UprightHead(RectTransform c, float y)
        {
            var def = Catalog.Get(draft.Civ);
            var banner = Ui.Picture(c, "Banner", Theme.Banner(draft.Civ));
            banner.rectTransform.At(Pad, y, 64, 104, 0, 1);
            var k = Ui.Label(c, "CivKicker", Ui.Spaced(Lang.Upper(Lang.T("Active Civilization")), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(Pad + 84, y - 4, Inner - 84, 28, 0, 1);
            var nm = Ui.Label(c, "CivName", Ui.Spaced(Lang.Upper(Lang.T(def.Name)), 1), Theme.Display, 38, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(Pad + 82, y - 30, Inner - 84, 50, 0, 1);
            var sh = nm.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.5f); sh.effectDistance = new Vector2(0, -2);
            var tg = Ui.Label(c, "CivTag", "◇  " + Lang.T(def.Tag), Theme.Name, L.Small, Win.GoldHi, TextAnchor.MiddleLeft);
            tg.rectTransform.At(Pad + 84, y - 78, Inner - 84, 28, 0, 1);
            var rule = Ui.Image(c, "HeadRule", Win.Line);
            rule.rectTransform.At(Pad, y - 120, Inner, 1.5f, 0, 1);
            return y - 138;
        }

        // ───────── profile ─────────
        float UprightProfile(RectTransform c, float y)
        {
            // the player's card: the portrait in its frame, the name under it, everything on the middle axis
            var fr = draft.Frame;
            var primary = Theme.Hex(Catalog.Get(draft.Civ).Primary);
            const float Av = 196, CardH = 356;
            var card0 = Ui.Rect("PlayerCard", c).At(Pad, y, Inner, CardH, 0, 1);
            PlayerFrame.Plate(card0, primary, true);
            var light = Ui.Image(card0, "Light", Color.Lerp(primary, Theme.Hex(fr.Hi), 0.35f), Theme.Art("Ui/soft-light"));
            light.rectTransform.At(0, 40, 420, 360, 0.5f, 1);
            var lc = light.color; lc.a = 0.75f; light.color = lc;
            foreach (int s in new[] { -1, 1 })
            {
                var wing = Ui.Image(card0, s < 0 ? "RuleL" : "RuleR", Color.white, s < 0 ? Theme.Gradient(false, 0, new Color(0.89f, 0.76f, 0.53f, 0), new Color(0.89f, 0.76f, 0.53f, 0.75f)) : Theme.Gradient(false, 0, new Color(0.89f, 0.76f, 0.53f, 0.75f), new Color(0.89f, 0.76f, 0.53f, 0)));
                wing.rectTransform.At(s * (Av / 2 + 80), -20 - Av / 2, 110, 1.5f, 0.5f, 1);
            }
            var frame = PlayerFrame.Round(card0, "AvatarFrame", Theme.Avatar(draft.Civ, draft.avatar), Av, Theme.Hex(fr.Hi), Theme.Hex(fr.Lo), primary);
            frame.At(0, -20, Av, Av, 0.5f, 1);
            var hit = Ui.Image(frame, "Hit", new Color(0, 0, 0, 0.001f), Theme.Circle, true);
            hit.rectTransform.Fill();
            var fb = hit.gameObject.AddComponent<Button>();
            fb.targetGraphic = hit;
            fb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); avatarOpen = !avatarOpen; Paint(); });
            EditBadge(card0, "AvatarEdit", Av * 0.36f, -20 - Av + 48, 48, () => { avatarOpen = !avatarOpen; Paint(); });

            const float nw = 380;
            var input = Win.Field(card0, "NameField", draft.username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(0, -20 - Av - 14, nw, 68, 0.5f, 1);
            input.textComponent.alignment = TextAnchor.MiddleCenter;
            if (input.placeholder is Text ph) ph.alignment = TextAnchor.MiddleCenter;
            input.onValueChanged.AddListener(v => { draft.username = v; });
            input.onEndEdit.AddListener(v => { draft.username = v; error = ""; Paint(); });
            var hint = Ui.Label(card0, "Hint", Lang.T("2–18 characters"), Theme.Name, L.Min, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleCenter);
            hint.rectTransform.At(0, -20 - Av - 88, nw, 26, 0.5f, 1);
            y -= CardH + 14;

            if (avatarOpen)
            {
                // the civilization's four photos and its emblem
                float aw = (Inner - 4 * 10) / 5;
                for (int i = 0; i <= 4; i++)
                {
                    int idx = i == 4 ? 0 : i + 1;
                    bool sel = draft.avatar == idx;
                    var ring = Ui.Image(c, "Avatar" + idx, sel ? Win.GoldHi : Theme.Hex("#55432f"), Theme.Circle, true);
                    ring.rectTransform.At(Pad + i * (aw + 10), y, aw, aw, 0, 1);
                    var face = Ui.Image(ring.transform, "Face", Color.white, Theme.Circle);
                    face.rectTransform.Fill(4, 4, 4, 4);
                    face.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                    var pic = Ui.Picture(face.transform, "Pic", Theme.Avatar(draft.Civ, idx));
                    pic.preserveAspect = false;
                    pic.rectTransform.Fill();
                    var b = ring.gameObject.AddComponent<Button>();
                    b.targetGraphic = ring;
                    b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); draft.avatar = idx; avatarOpen = false; error = ""; Paint(); });
                    if (sel) Win.Check(ring.transform, 2, 2, 24);
                }
                y -= aw + 16;
            }

            // rank card
            var card = Win.Well(c, "Rank");
            card.rectTransform.At(Pad, y, Inner, 140, 0, 1);
            var title = draft.Title;
            var insignia = Ui.Picture(card.transform, "Insignia", Theme.Art("Ranks/" + title.Id));
            insignia.rectTransform.At(22, 0, 88, 88, 0, 0.5f);
            var rk = Ui.Label(card.transform, "RankName", Ui.Spaced(Lang.Upper(Lang.T(title.Name)), 1), Theme.Display, 28, Win.Ivory, TextAnchor.MiddleLeft);
            rk.rectTransform.At(132, -16, Inner - 156, 38, 0, 1);
            int pts = draft.Points, start = Balance.PointsForLevel(draft.Level), end = Balance.PointsForLevel(draft.Level + 1);
            var lv = Ui.Label(card.transform, "Level", $"{Lang.T("Level")} {Two(draft.Level)}  ·  {pts - start} / {end - start} {Lang.T("pts")}", Theme.Name, L.Min, Win.Text, TextAnchor.MiddleLeft);
            lv.rectTransform.At(132, -54, Inner - 156, 28, 0, 1);
            var bar = Ui.Image(card.transform, "XpBar", Theme.Hex("#0a0705"), Theme.Rounded);
            bar.rectTransform.At(132, -88, Inner - 156, 8, 0, 1);
            var fill = Ui.Image(bar.transform, "Fill", Win.GoldHi, Theme.Rounded).rectTransform;
            fill.Place(Vector2.zero, new Vector2(Mathf.Clamp01((pts - start) / (float)Mathf.Max(1, end - start)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            var next = Ui.Label(card.transform, "Next", Lang.F("{0} points to level {1}", $"<color=#e6c98d>{end - pts}</color>", Two(draft.Level + 1)), Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            next.rectTransform.At(132, -102, Inner - 156, 26, 0, 1);
            y -= 140 + 26;

            // statistics
            y = Win.PSection(c, Lang.T("Commander's record"), y);
            string Rate() => draft.matches == 0 ? "–" : Mathf.RoundToInt(100f * draft.victories / draft.matches) + "%";
            var pr = draft.progress;
            var stats = new (string, string)[] { ("Total matches", draft.matches.ToString()), ("Victories", draft.victories.ToString()), ("Defeats", draft.defeats.ToString()), ("Draws", draft.draws.ToString()), ("Win rate", Rate()), ("Checkmates", draft.checkmates.ToString()), ("Game points", draft.Points.ToString()), ("Achievement points", pr.achievementPoints.ToString()) };
            float sw = (Inner - 10) / 2;
            for (int i = 0; i < stats.Length; i++)
            {
                var box = Win.Well(c, "Stat" + i);
                box.rectTransform.At(Pad + (i % 2) * (sw + 10), y - (i / 2) * 106, sw, 96, 0, 1);
                var v = Ui.Label(box.transform, "Value", stats[i].Item2, Theme.Display, 32, Win.Ivory, TextAnchor.MiddleLeft);
                v.rectTransform.At(18, 14, sw - 30, 44, 0, 0.5f);
                var l = Ui.Label(box.transform, "Label", Ui.Spaced(Lang.Upper(Lang.T(stats[i].Item1)), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
                l.rectTransform.At(18, -24, sw - 24, 24, 0, 0.5f);
            }
            y -= 4 * 106 + 8;
            y = Win.Para(c, "PointsSplit", $"{Lang.T("Game points")}: {Lang.T("Lessons")} {pr.tutorial} · {Lang.T("Vs computer")} {pr.single} · {Lang.T("Vs players")} {pr.vs}", Pad, y, Inner, 16, Win.Muted, FontStyle.Italic);

            y = Win.PSection(c, Lang.T("Recent matches"), y - 8);
            if (draft.history.Count == 0)
            {
                y = Win.Para(c, "Recent", Lang.T("No matches yet – your first battle awaits."), Pad, y, Inner, L.Min, Win.Text);
                var go = Win.Plate(c, "FirstBattle", Lang.T("Begin your first battle"), true, () => { app.Mode = MatchMode.Single; app.Show(ScreenId.MatchSetup); }, 17);
                go.GetComponent<RectTransform>().At(Pad, y, Inner, 68, 0, 1);
                y -= 84;
            }
            else foreach (var r in draft.history.Take(6)) y = Win.Para(c, "Recent", HistoryLine(r), Pad, y, Inner, 17, Win.Text) - 4;

            // frames and titles
            y = Win.PSection(c, Lang.T("Profile frame"), y - 8);
            for (int i = 0; i < Catalog.Frames.Length; i++)
            {
                var fd = Catalog.Frames[i];
                var row = OptionRow(c, "Frame" + fd.Id, Lang.T(fd.Name), fd.UnlockLevel, draft.frameId == fd.Id, Pad, y, Inner, () => { draft.frameId = fd.Id; Paint(); });
                var ring = PlayerFrame.Round(row, "Ring", Theme.Avatar(draft.Civ, draft.avatar), 62, Theme.Hex(fd.Hi), Theme.Hex(fd.Lo), primary);
                ring.At(24, 0, 62, 62, 0, 0.5f);
                y -= 86;
            }
            y = Win.PSection(c, Lang.T("Title"), y - 8);
            for (int i = 0; i < Catalog.Titles.Length; i++)
            {
                var ti = Catalog.Titles[i];
                var row = OptionRow(c, "Rank" + ti.Id, Lang.T(ti.Name), ti.UnlockLevel, draft.titleId == ti.Id, Pad, y, Inner, () => { draft.titleId = ti.Id; Paint(); });
                var art = Ui.Picture(row, "Insignia", Theme.Art("Ranks/" + ti.Id));
                art.rectTransform.At(26, 0, 58, 58, 0, 0.5f);
                if (draft.titleId == ti.Id) art.color = Win.Ink;   // gold on the gold plate would vanish
                else if (ti.UnlockLevel > draft.Level) art.color = Theme.Hex("#8f8578", 0.9f);
                y -= 86;
            }
            var reset = Ui.Button(c, "Reset", Lang.Upper(Lang.T("Reset profile")), Ui.ButtonKind.Quiet, () => app.Confirm(Lang.T("Delete this profile and start again?"), Lang.T("Reset"), () => CloudSync.ResetProfile(app)), L.Min);
            reset.GetComponent<RectTransform>().At(0, y - 10, 300, L.Touch, 0.5f, 1);
            return y - 90;
        }

        // ───────── appearance ─────────
        float UprightAppearance(RectTransform c, float y)
        {
            y = Win.PSection(c, Lang.T("Civilization"), y);
            float half = (Inner - 10) / 2;
            for (int i = 0; i < 4; i++)
            {
                var cv = Catalog.Civs[i];
                var id = cv.Id;
                bool sel = id == draft.Civ;
                var p = Win.Plate(c, "Civ" + cv.Key, "", sel, null);
                p.GetComponent<RectTransform>().At(Pad + (i % 2) * (half + 10), y - (i / 2) * 92, half, 82, 0, 1);
                var flag = Ui.Picture(p.transform, "Flag", Theme.Banner(id));
                flag.rectTransform.At(16, 0, 44, 70, 0, 0.5f);
                var nm = Ui.Label(p.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(cv.Name)), 1), Theme.Display, L.Min, sel ? Win.Ink : Win.Ivory, TextAnchor.MiddleLeft);
                nm.rectTransform.At(70, 14, half - 110, 28, 0, 0.5f);
                var tg = Ui.Label(p.transform, "Tag", Lang.T(cv.Tag), Theme.Name, L.Min, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.MiddleLeft);
                tg.rectTransform.At(70, -14, half - 90, 24, 0, 0.5f);
                if (sel) { var tick = Ui.Picture(p.transform, "Mark", Theme.Icon("check")); tick.color = Win.Ink; tick.rectTransform.At(-14, 14, 22, 22, 1, 0.5f); }
                else Win.Locked(p, -14, 14, 20, 0.5f);
            }
            y -= 2 * 92;
            Win.Plate(c, "Shop", Lang.T("Change civilization"), false, OpenShop, L.Min, "shop").GetComponent<RectTransform>().At(Pad, y, Inner, L.Touch, 0, 1);
            y -= L.Touch + 14;

            // live preview: the hall behind the board with the chosen pieces
            var look = draft.look;
            const float stageH = 340;
            var stage = Ui.Image(c, "Stage", Color.black, null, true);
            stage.rectTransform.At(Pad, y, Inner, stageH, 0, 1);
            stage.gameObject.AddComponent<RectMask2D>();
            if (look.hall == Looks.Classic) { var bg = Ui.Image(stage.transform, "Hall", Color.white, ClassicHall); bg.rectTransform.Fill(); }
            else Ui.Cover(stage.transform, "Hall", Theme.Hall(look.hall, true), Color.white);
            var shade = Ui.Image(stage.transform, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.5f), new Color(0, 0, 0, 0.05f), new Color(0, 0, 0, 0.6f)));
            shade.rectTransform.Fill();
            var hn = Ui.Label(stage.transform, "HallName", Ui.Spaced(Lang.Upper(Lang.T("Live preview")), 1), Theme.Display, L.Min, Win.Ivory, TextAnchor.MiddleLeft);
            hn.rectTransform.At(16, -10, Inner - 32, 28, 0, 1);
            var holder = Ui.Rect("BoardHolder", stage.transform);
            holder.At(0, -4, 250, 250);
            string set = Looks.PieceSet(look);
            var view = BoardView.Create(holder, 250, look.board, set, Side.White);
            view.SetPosition(new ChessBoard());
            view.SetInteractive(false);
            var setName = Ui.Label(stage.transform, "SetName", Lang.T(Looks.SetName(set)), Theme.Name, L.Min, Win.Ivory, TextAnchor.MiddleLeft);
            setName.rectTransform.At(16, 10, Inner / 2, 26, 0, 0);
            var hallName = Ui.Label(stage.transform, "Hall", look.hall == Looks.Classic ? Lang.T("Classic") : Lang.T(Catalog.Hall(look.hall).Name), Theme.Name, L.Min, Win.GoldHi, TextAnchor.MiddleRight);
            hallName.rectTransform.At(-16, 10, Inner / 2 - 20, 26, 1, 0);
            y -= stageH + 16;

            // the collection: three tiles a line
            const float gap = 10;
            float tw = (Inner - 2 * gap) / 3, th = 128;
            foreach (var cat in Balance.Categories)
            {
                y = Win.PSection(c, Lang.T(cat == CosmeticCategory.Board ? "Board" : cat == CosmeticCategory.Hall ? "Hall" : "Pieces"), y);
                var items = Looks.Visible(cat, draft.Civ).ToList();
                for (int i = 0; i < items.Count; i++)
                {
                    var it = items[i];
                    bool open = Looks.IsOpen(it, draft.progress);
                    string need = it.Level > 0 ? Lang.F("Level {0}", it.Level) : it.Free ? "" : "MMR " + Balance.CosmeticMmr(cat);
                    string cur = cat == CosmeticCategory.Board ? look.board : cat == CosmeticCategory.Hall ? look.hall : look.pieces;
                    Sprite art; bool pieceArt = false;
                    if (cat == CosmeticCategory.Board) art = Theme.LookBoardThumb(it.Id);
                    else if (cat == CosmeticCategory.Hall) art = it.Id == Looks.Classic ? ClassicHall : Theme.Hall(it.Id, true);
                    else { art = Theme.Piece(it.Id, Side.White, PieceType.Knight); pieceArt = true; }
                    string name = cat == CosmeticCategory.Pieces ? Looks.SetName(it.Id) : it.Id == Looks.Classic ? "Classic" : cat == CosmeticCategory.Board ? Catalog.Board(it.Id).Name : Catalog.Hall(it.Id).Name;
                    var catLocal = cat;
                    Tile(c, cat + it.Id, art, pieceArt, Lang.T(name), it.Id == cur, open, need, Pad + (i % 3) * (tw + gap), y - (i / 3) * (th + gap), tw, th, () =>
                    {
                        if (catLocal == CosmeticCategory.Board) draft.look.board = it.Id;
                        else if (catLocal == CosmeticCategory.Hall) draft.look.hall = it.Id;
                        else draft.look.pieces = it.Id;
                        Paint();
                    });
                }
                y -= ((items.Count + 2) / 3) * (th + gap) + 10;
            }

            y = Win.PSection(c, Lang.T("Menu Theme"), y);
            string theme = Looks.EffectiveTheme(draft.menuThemeId, draft.progress);
            for (int i = 0; i < Looks.Themes.Length; i++)
            {
                var t = Looks.Themes[i];
                Tile(c, "Theme" + t.Id, Theme.Hall(t.Art, true), false, t.Name, t.Id == theme, Looks.IsThemeOpen(t, draft.progress), Lang.F("Level {0}", t.Level), Pad + (i % 3) * (tw + gap), y - (i / 3) * (th + gap), tw, th, () => { draft.menuThemeId = t.Id; Paint(); });
            }
            y -= ((Looks.Themes.Length + 2) / 3) * (th + gap) + 10;
            return y;
        }

        // ───────── achievements ─────────
        float UprightAchievements(RectTransform c, float y)
        {
            var p = draft.progress;
            int done = Achievements.All.Count(a => ProgressEngine.State(p, a).Complete);
            y = Win.Para(c, "Summary", Lang.F("{0} of {1} complete · {2} achievement points", done, Achievements.All.Length, p.achievementPoints), Pad, y, Inner, L.Min, Theme.Hex("#cdbb9c"), FontStyle.Italic);
            const float k = 1.3f;
            foreach (var fam in Achievements.FamilyOrder)
            {
                var famName = Lang.T(fam switch { "tutorial" => "Lessons", "single" => "Vs computer", "vs" => "Vs players", "skill" => "Skills", "points" => "Game points", _ => "Civilization collection" });
                y = Win.PSection(c, famName, y - 6);
                foreach (var a in Achievements.All.Where(a => a.Family == fam))
                {
                    AchievementCard(c, a, p, Pad, y, Inner, k);
                    y -= 94 * k + 10;
                }
            }
            return y;
        }

        // ───────── your army ─────────
        float UprightArmy(RectTransform c, float y)
        {
            var def = Catalog.Get(draft.Civ);
            float half = (Inner - 10) / 2;
            for (int i = 0; i < 2; i++)
            {
                int idx = i;
                var b = Win.Plate(c, "Set" + i, Lang.T(i == 0 ? "Ivory" : "Obsidian"), (armySide == Side.White ? 0 : 1) == i, () => { armySide = idx == 0 ? Side.White : Side.Black; Paint(); }, 16);
                b.GetComponent<RectTransform>().At(Pad + i * (half + 10), y, half, 60, 0, 1);
            }
            y -= 76;
            PieceType[] order = { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            bool motion = Store.Settings.animations;
            float cw = (Inner - 2 * 10) / 3, ch = 300;
            for (int i = 0; i < order.Length; i++)
            {
                int role = Catalog.RoleIndex(order[i]), idx = i;
                bool study = armyStudy == i;
                var slot = Ui.Rect("Slot" + Catalog.RoleNames[role], c);
                slot.At(Pad + (i % 3) * (cw + 10), y - (i / 3) * (ch + 10), cw, ch, 0, 1);
                var card = Ui.Image(slot, "Piece" + Catalog.RoleNames[role], Theme.Hex(study ? "#2a1d12" : "#120d0a", study ? 0.8f : 0.45f), null, true);
                card.rectTransform.Fill();
                var o = card.gameObject.AddComponent<Outline>();
                o.effectColor = study ? Win.Gold : Win.LineSoft; o.effectDistance = study ? new Vector2(2, -2) : new Vector2(1, -1);
                var btn = card.gameObject.AddComponent<Button>();
                btn.targetGraphic = card;
                btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); armyStudy = armyStudy == idx ? -1 : idx; Paint(); });
                var glow = Ui.Image(card.transform, "Glow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), Theme.Hex(def.Primary, study ? 0.6f : 0.35f)));
                glow.rectTransform.Fill();
                var pic = Ui.Picture(card.transform, "Art", Theme.Piece(draft.Civ, armySide, order[i]));
                pic.rectTransform.At(0, -14, cw - 20, 190, 0.5f, 1);
                if (study) { pic.rectTransform.localScale = Vector3.one * 1.06f; if (motion) pic.gameObject.AddComponent<Bob>(); }
                var r = Ui.Label(card.transform, "Role", Ui.Spaced(Lang.Upper(Lang.T(Catalog.RoleTitles[role])), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleCenter);
                r.rectTransform.At(0, -214, cw - 12, 24, 0.5f, 1);
                var n = Ui.Label(card.transform, "Name", Lang.T(def.Characters[role]), Theme.Display, L.Min, Win.Ivory, TextAnchor.UpperCenter);
                n.rectTransform.At(0, -242, cw - 12, 52, 0.5f, 1);
                n.horizontalOverflow = HorizontalWrapMode.Wrap;
                n.resizeTextForBestFit = true; n.resizeTextMinSize = 13; n.resizeTextMaxSize = L.Min;
                if (motion && !armyShown) card.gameObject.AddComponent<RiseIn>().Delay = 0.05f + i * 0.06f;
            }
            armyShown = true;
            y -= 2 * (ch + 10) + 6;
            return Win.Para(c, "Hint", Lang.T(def.Tag) + "  ·  " + Lang.T("Select a piece to study it. The same figures stand on the board in your matches."), Pad, y, Inner, 17, Theme.Hex("#cdbb9c"));
        }
    }
}
