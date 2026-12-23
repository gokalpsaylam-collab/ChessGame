// Player Profile, upright phone form (unity/PHONE-LAYOUT.md): the four tabs in one line over a scrolling column (what they show is
// drawn in Profile.Parts.cs):
//   PROFILE       the player's card (picture, name), level and rank, then the road of ranks: frames and titles, three a line;
//   STATISTICS    the record, the rating, the points, the match history (a game in two lines);
//   COLLECTION    the stage beside its switch, the civilization, its army and the shop, then four lines of tiles, all on one screen;
//   ACHIEVEMENTS  the six families, then one medal a line.
// YOUR ARMY opens from the collection. The foot keeps Cancel · Save; on PROFILE also the account and what is saved.
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class ProfileScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;

        void PaintUpright()
        {
            var f = Win.Build(root, "", "", "", Close, slim: mode != Mode.Profile);
            const float tabH = 72;
            Win.PhoneTabs(f.Body, Tabs, mode == Mode.Army ? (int)Mode.Appearance : (int)mode, i => Go((Mode)i), -10, tabH);
            var c = Win.BodyScroll(f, out _, tabH + 14, mode == Mode.Achievements ? family : mode.ToString());
            float y = -10;
            if (mode == Mode.Appearance) y = UprightCollection(c, y, Win.BodyHeight(f) - tabH - 14);
            else if (mode == Mode.Army) y = UprightArmy(c, y);
            else if (mode == Mode.Achievements) y = UprightAchievements(c, y);
            else if (mode == Mode.Stats) y = UprightStats(c, y);
            else y = UprightProfile(c, y);
            Win.EndScroll(c, y, mode == Mode.Appearance ? 0 : 24);

            var acts = Net.Supported && mode == Mode.Profile
                ? Win.Actions(f, (Lang.T("Account"), false, OpenAccount), (Lang.T("Cancel"), false, Close), (Lang.T("Save"), true, Save))
                : Win.Actions(f, (Lang.T("Cancel"), false, Close), (Lang.T("Save changes"), true, Save));
            WatchFoot(f, acts[acts.Count - 1]);
        }

        // ───────── profile ─────────
        float UprightProfile(RectTransform c, float y)
        {
            // the player's card in one line: the picture in its frame, the name beside it
            var tried = System.Array.Find(Catalog.Frames, x => x.Id == tryFrame);
            var fr = tried ?? draft.Frame;
            float av = fr.Art == null ? 160 : fr.Id == "crown" ? 114 : 126, cardH = fr.Art == null ? 192 : 212;
            const float mid = 116;
            var card0 = Ui.Rect("PlayerCard", c).At(Pad, y, Inner, cardH, 0, 1);
            PlayerFrame.Plate(card0, Primary, true);
            var frame = PlayerFrame.Round(card0, "AvatarFrame", Theme.Avatar(draft.Civ, draft.avatar), av, fr, Primary);
            frame.At(mid - av / 2, fr.Id == "crown" ? -5 : 0, av, av, 0, 0.5f);
            var hit = Ui.Image(frame, "Hit", new Color(0, 0, 0, 0.001f), Theme.Circle, true);
            hit.rectTransform.Fill();
            var fb = hit.gameObject.AddComponent<Button>();
            fb.targetGraphic = hit;
            fb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); avatarOpen = !avatarOpen; Paint(); });
            EditBadge(card0, "AvatarEdit", mid + av * 0.4f - Inner / 2, -cardH / 2 - av * 0.18f, 46, () => { avatarOpen = !avatarOpen; Paint(); });

            const float nx = 232;
            float nw = Inner - nx - 20, top = -(cardH - 104) / 2;
            var input = Win.Field(card0, "NameField", draft.username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(nx, top, nw, 68, 0, 1);
            input.textComponent.alignment = TextAnchor.MiddleCenter;
            if (input.placeholder is Text ph) ph.alignment = TextAnchor.MiddleCenter;
            input.textComponent.rectTransform.Fill(44, 0, 44, 0);
            // a long name in smaller letters, so that it always shows whole
            void Fit(string v)
            {
                var name = input.textComponent;
                float room = nw - 88 - (Social.Me?.Fair?.Rosette > 0 ? 44 : 0);
                name.fontSize = 28;
                float pw = name.cachedTextGeneratorForLayout.GetPreferredWidth(v, name.GetGenerationSettings(Vector2.zero)) / name.pixelsPerUnit;
                name.fontSize = Mathf.Clamp(Mathf.FloorToInt(28 * room / Mathf.Max(1, pw)), 15, 28);
                var ruler = input.transform.Find("Ruler");
                if (ruler != null) ruler.GetComponent<Text>().fontSize = name.fontSize;
            }
            Fit(draft.username);
            input.onValueChanged.AddListener(Fit);
            SocialUi.MarkField(input, Social.Me?.Fair, 32, 44);
            input.onValueChanged.AddListener(NameEdited);
            input.onEndEdit.AddListener(NameEdited);
            EditBadge(card0, "NameEdit", nx + nw - 28 - Inner / 2, top - 16, 36, () => { input.Select(); input.ActivateInputField(); });
            if (tried != null)
            {
                var tn = Ui.Label(card0, "TryName", Lang.T(tried.Name), Theme.BodyBold, L.Small, Theme.Hex("#ffe9b8"), TextAnchor.MiddleCenter);
                tn.rectTransform.At(nx, top - 70, nw, 28, 0, 1);
                Win.Need(card0, NeedOf(System.Array.IndexOf(Catalog.Frames, tried)), true, nx + nw / 2, top - 96, nw, L.Min, Win.Bright);
            }
            else
            {
                var hint = Ui.Label(card0, "Hint", Lang.T("2–18 characters"), Theme.Name, L.Min, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleCenter);
                hint.rectTransform.At(nx, top - 76, nw, 28, 0, 1);
            }
            y -= cardH + 12;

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
            var card = Win.Panel(c, "Rank", Pad, y, Inner, 140);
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
            y -= 140 + 18;

            y = Road(c, Pad, y, Inner);
            var reset = Ui.Button(c, "Reset", Lang.Upper(Lang.T("Reset profile")), Ui.ButtonKind.Quiet, () => app.Confirm(Lang.T("Delete this profile and start again?"), Lang.T("Reset"), () => CloudSync.ResetProfile(app)), L.Min);
            reset.GetComponent<RectTransform>().At(0, y - 10, 300, L.Touch, 0.5f, 1);
            return y - 90;
        }

        // ───────── statistics ─────────
        float UprightStats(RectTransform c, float y)
        {
            const float gap = 12;
            RecordPanel(c, Pad, y, Inner, 192); y -= 192 + gap;
            RatingPanel(c, Pad, y, Inner, 186); y -= 186 + gap;
            PointsPanel(c, Pad, y, Inner, 168); y -= 168 + gap;
            AwardPanel(c, Pad, y, Inner, 146); y -= 146 + gap;

            // the history: result, opponent and points, then the day and the kind of game
            var games = draft.history.Take(30).ToList();
            const float rowH = 74, pad = 22, iw = Inner - 2 * pad;
            var p = Win.Panel(c, "History", Pad, y, Inner, 56 + (games.Count == 0 ? 140 : games.Count * rowH));
            Win.PanelTitle(p, Lang.T("Match history"), pad, -14, iw, CapSize);
            if (games.Count == 0) p.sizeDelta = new Vector2(Inner, 56 + NoHistory(p, pad, -56, iw));
            for (int i = 0; i < games.Count; i++)
            {
                var g = games[i];
                float ry = -52 - i * rowH;
                var line = Ui.Image(p, "Line", Win.LineSoft);
                line.rectTransform.At(pad, ry, iw, 1, 0, 1);
                var (res, color) = ResultOf(g);
                void Cell(string text, Font font, int size, Color ink, float x, float dy, float w, TextAnchor align = TextAnchor.MiddleLeft)
                    => Ui.Label(p, "Cell", text, font, size, ink, align).rectTransform.At(pad + x, ry - dy, w, 30, 0, 1);
                Cell(res, Theme.BodyBold, 21, color, 0, 7, 190);
                Cell(DayOf(g), Theme.Name, L.Min, Win.Muted, 0, 37, 190);
                Cell(OpponentOf(g), Theme.Name, 20, Win.Ivory, 200, 7, iw - 200 - 76);
                Cell(ModeName(g), Theme.Name, L.Min, Win.Muted, 200, 37, iw - 200);
                Cell(PointsOf(g), Theme.BodyBold, 20, Theme.Hex("#f0d08a"), iw - 72, 7, 72, TextAnchor.MiddleRight);
            }
            return y - p.sizeDelta.y - 4;
        }

        // ───────── collection ─────────
        /// <summary>Everything on one screen: the tiles take the height that is left under the stage.</summary>
        float UprightCollection(RectTransform c, float y, float room)
        {
            const float headH = 32, gap = 9;
            float free = room + y - 8, tileH = Mathf.Clamp((free - 206 - 14 - 4 * headH - 4 * gap) / 4, 92, 136);
            float stage = Mathf.Clamp(free - 14 - 4 * (headH + tileH + gap), 206, 260), sw = Mathf.Min(stage + 24, 264);
            Stage(c, Pad, y, sw, stage);
            float x = Pad + sw + 16, w = Inner - sw - 16;
            StageSwitch(c, x, y, w, 60);
            CivBox(c, x, y - 60 - (stage - 60 - 130) / 2, w, 62);
            y -= stage + 14;
            CollectionRows(c, Pad, y, Inner, headH, tileH, gap);
            return y - 4 * (headH + tileH + gap) + gap;
        }

        // ───────── achievements ─────────
        float UprightAchievements(RectTransform c, float y)
        {
            var p = draft.progress;
            int done = Achievements.All.Count(a => ProgressEngine.State(p, a).Complete);
            y = Say(c, Lang.F("{0} of {1} achievements won", done, Achievements.All.Length), Lang.F("{0} achievement points", p.achievementPoints), Pad, y, Inner);
            y = Families(c, Pad, y, Inner);
            foreach (var a in Achievements.All.Where(a => a.Family == family)) y -= Medal(c, a, Pad, y, Inner) + 10;
            return y;
        }

        // ───────── your army ─────────
        float UprightArmy(RectTransform c, float y)
        {
            var def = Catalog.Get(draft.Civ);
            Win.Plate(c, "ToCollection", Lang.T("Collection"), false, () => Go(Mode.Appearance), L.Min).GetComponent<RectTransform>().At(Pad, y, Inner, 60, 0, 1);
            y -= 70;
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
