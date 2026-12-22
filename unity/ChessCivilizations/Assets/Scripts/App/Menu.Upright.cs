// Main menu, upright phone form (unity/PHONE-LAYOUT.md), on the portrait canvas:
//   top bar: pawn mark, PLAY / RANKED tabs; at the right the player's name, the civilization selector and the portrait;
//   the menu painting behind two cloth banners (the Hall of Champions: Ranked and Achievement);
//   the stone dock: the modes as plates in two columns (Ranked: the record), the gold PLAY plate, Profile · Settings.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        const float UW = Boot.PortraitW, UBar = 104, UPad = 18, UModeH = 72, UMainH = 92, URowH = 72;

        void BuildUpright(Profile p)
        {
            float H = Boot.Canvas.y;
            int modeRows = (Modes.Length + 1) / 2;
            float wellH = modeRows * UModeH + (modeRows - 1) * 8 + 16;
            float dockH = 18 + wellH + 16 + UMainH + 14 + URowH + 16;

            // the two banners between the bar and the dock
            float hallTop = UBar + 6, hallH = Mathf.Max(220, H - dockH - hallTop - 8);
            UprightBay(true, hallTop, hallH);
            UprightBay(false, hallTop, hallH);

            // the dock
            var dock = Win.Tiled(root, "Dock", Win.StoneTile, Theme.Hex("#8a8290"), true);
            dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, dockH));
            var tint = Ui.Image(dock.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(1, 0.94f, 0.82f, 0.05f), new Color(0, 0, 0, 0.25f)));
            tint.rectTransform.Fill();
            var gold = Ui.Image(dock.transform, "GoldRule", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#d8b46c"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0)));
            gold.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 2));
            dock.Bleed();
            var gem = Ui.Image(dock.transform, "Gem", Color.white, Diamond);
            gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(16, 16));

            var well = Win.Well(dock.transform, "Modes");
            well.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -18), new Vector2(-2 * UPad, wellH));
            modesBody = Ui.Rect("Body", well.transform);
            modesBody.Fill(8, 8, 8, 8);
            mainSlot = Ui.Rect("Main", dock.transform);
            mainSlot.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -18 - wellH - 16), new Vector2(-2 * UPad - 16, UMainH));
            var row = Ui.Rect("Row", dock.transform);
            row.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 16), new Vector2(-2 * UPad, URowH));
            // Profile, Settings, the sound switch (an icon plate) and, where an app can quit, the exit plate
            var cols = Columns(row, HasQuit ? new[] { 0.35f, 0.35f, 0.15f, 0.15f } : new[] { 0.4f, 0.4f, 0.2f }, 12);
            UprightPlate(cols[0], Lang.T("Profile"), "user", () => app.Show(ScreenId.Profile));
            UprightPlate(cols[1], Lang.T("Settings"), "settings", () => app.Show(ScreenId.Settings));
            Image soundIcon = null;
            soundIcon = UprightPlate(cols[2], "", SoundIcon, () => ToggleSound(soundIcon));
            if (HasQuit) UprightPlate(cols[3], "", "exit", () =>
            {
                if (Application.platform == RuntimePlatform.WebGLPlayer) app.Toast(Lang.T("To leave the game, close this browser tab."));
                else app.Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
            });

            UprightBar(p);   // last: the civilization list opens over the banners
            PaintTab();
            RefreshBoards(true);
        }

        void UprightBar(Profile p)
        {
            var bar = Win.Tiled(root, "TopBar", Win.StoneTile, Theme.Hex("#6b6470"));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, UBar));
            bar.raycastTarget = true;
            var tint = Ui.Image(bar.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(0.078f, 0.063f, 0.051f, 0.97f), new Color(0.051f, 0.043f, 0.035f, 0.97f)));
            tint.rectTransform.Fill();
            var line = Ui.Image(bar.transform, "GoldRule", Theme.Hex("#c99a4e", 0.45f));
            line.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 1.5f));
            bar.Bleed();

            var mark = Ui.Picture(bar.transform, "Mark", Theme.Art("Ui/pawn-mark"));
            mark.rectTransform.At(UPad, 0, 48, 48, 0, 0.5f);
            float x = UPad + 56;
            tabPlay = UprightTab(bar.rectTransform, "TabPlay", Lang.T("Play"), ref x, () => { rankedTab = false; PaintTab(); });
            tabRanked = UprightTab(bar.rectTransform, "TabRanked", Lang.T("Ranked"), ref x, () => { rankedTab = true; PaintTab(); });

            // the portrait (opens the profile), the name above the civilization selector
            const float Av = 84;
            var avatar = Ui.Image(bar.transform, "Avatar", new Color(0, 0, 0, 0.001f), null, true);
            avatar.rectTransform.At(-UPad, 0, Av, Av, 1, 0.5f);
            PlayerFrame.Round(avatar.transform, "Ring", Theme.Avatar(p.Civ, p.avatar), Av, PlayerFrame.GoldHi, PlayerFrame.GoldLo, Theme.Hex(Catalog.Get(p.Civ).Primary)).Fill();
            var ab = avatar.gameObject.AddComponent<Button>();
            ab.targetGraphic = avatar;
            ab.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });
            // one block beside the portrait: the name centred over the civilization's pill
            float textR = UPad + Av + 12, blockW = Mathf.Min(UW - textR - x - 4, 190);
            var name = Ui.Label(bar.transform, "Name", p.DisplayName, Theme.Name, L.Small, WIvory, TextAnchor.MiddleCenter, FontStyle.Bold);
            name.rectTransform.At(-textR, 21, blockW, 32, 1, 0.5f);
            var nb = name.gameObject.AddComponent<Button>();
            name.raycastTarget = true; nb.targetGraphic = name;
            nb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            var sel = Ui.Image(bar.transform, "Civilization", new Color(0, 0, 0, 0.001f), null, true);
            sel.rectTransform.At(-textR, -19, blockW, 48, 1, 0.5f);
            var rim0 = Ui.Image(sel.transform, "PillEdge", Theme.Hex("#8a6a34"), Theme.Rounded);
            rim0.rectTransform.Fill(0, 5, 0, 5);
            var pill = Ui.Image(sel.transform, "Pill", Theme.Hex("#1a1310"), Theme.Rounded);
            pill.rectTransform.Fill(1.5f, 6.5f, 1.5f, 6.5f);
            var em = Ui.Picture(sel.transform, "Emblem", Theme.Emblem(p.Civ));
            em.rectTransform.At(9, 0, 26, 26, 0, 0.5f);
            var civName = Ui.Label(sel.transform, "Name", Lang.T(Catalog.Get(p.Civ).Name), Theme.Name, L.Min, Theme.Hex("#e6d2a8"), TextAnchor.MiddleCenter);
            civName.rectTransform.At(0, 0, blockW - 80, 30, 0.5f, 0.5f);
            var chevron = Ui.Picture(sel.transform, "Chevron", Chevron(false));
            chevron.color = WGoldHi;
            chevron.rectTransform.At(-14, 0, 16, 16, 1, 0.5f);
            var sb = sel.gameObject.AddComponent<Button>();
            sb.targetGraphic = sel;
            sb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ToggleCivMenu(); });

            // the list: the four civilizations, thumb-sized rows under the bar at the right
            var layer = Ui.Rect("CivMenuLayer", root);
            layer.Fill();
            var catcher = Ui.Image(layer, "Outside", new Color(0, 0, 0, 0.35f), null, true);
            catcher.rectTransform.Fill();
            catcher.Bleed();
            var cb = catcher.gameObject.AddComponent<Button>();
            cb.transition = Selectable.Transition.None;
            cb.onClick.AddListener(() => ToggleCivMenu(false));
            const float Pad = 8, Row = L.Touch, W = 340;
            int n = Catalog.Civs.Length;
            var panel = Ui.Image(layer, "List", Theme.Hex("#2c241e"), Theme.Rounded, true);
            panel.rectTransform.At(-UPad, -UBar + 4, W, Pad * 2 + n * Row + (n - 1) * 4, 1, 1);
            var tex = Win.Tiled(panel.transform, "Texture", Win.PanelTile, new Color(1, 1, 1, 0.35f));
            tex.rectTransform.Fill(2, 2, 2, 2);
            var rim = panel.gameObject.AddComponent<Outline>();
            rim.effectColor = Theme.Hex("#c99a4e", 0.55f); rim.effectDistance = new Vector2(1, -1);
            for (int i = 0; i < n; i++)
                CivRow(panel.transform, Catalog.Civs[i], p, 1.5f).At(0, -Pad - i * (Row + 4), W - 2 * Pad, Row, 0.5f, 1);
            civMenu = layer;
            civChevron = chevron;
            layer.gameObject.SetActive(false);
        }

        Text UprightTab(RectTransform bar, string name, string text, ref float x, UnityEngine.Events.UnityAction act)
        {
            var t = Ui.Label(bar, name, Ui.Track(Lang.Upper(text), 0.16f), Theme.Display, L.Min, WMuted, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            float w = t.preferredWidth + 24;
            t.rectTransform.At(x, 0, w, L.Touch, 0, 0.5f);
            x += w + 4;
            var under = Ui.Image(t.transform, "Underline", Color.white, Theme.Gradient(false, 0, new Color(0.61f, 0.46f, 0.2f, 0), Theme.Hex("#9c7634"), Theme.Hex("#e3c287"), Theme.Hex("#9c7634"), new Color(0.61f, 0.46f, 0.2f, 0)));
            under.rectTransform.Place(new Vector2(0.1f, 0), new Vector2(0.9f, 0), new Vector2(0.5f, 0), new Vector2(0, 12), new Vector2(0, 3));
            t.raycastTarget = true;
            var b = t.gameObject.AddComponent<Button>();
            b.transition = Selectable.Transition.None;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return t;
        }

        /// <summary>A dock plate: icon and label, or the icon alone (returned, so it can change).</summary>
        Image UprightPlate(RectTransform slot, string label, string iconName, UnityEngine.Events.UnityAction act)
        {
            var plate = PlateIn(slot, false, 13);
            Press(plate, act);
            if (label.Length == 0)
            {
                var ic = Ui.Picture(plate.transform, "Icon", Theme.Icon(iconName));
                ic.color = WGold; ic.rectTransform.At(0, 0, 28, 28);
                return ic;
            }
            IconLabel(plate.transform, iconName, label, Theme.Display, L.Min, 0.16f, 24, 12, PlateText, WGold, false);
            return null;
        }

        /// <summary>A cloth banner of the Hall of Champions, half the width, hanging from the top bar.</summary>
        void UprightBay(bool ranked, float top, float height)
        {
            float width = (UW - 3 * 12) / 2;
            var bay = Ui.Rect(ranked ? "RankedBoard" : "AchievementBoard", root);
            bay.At(ranked ? 12 : -12, -top, width, height, ranked ? 0 : 1, 1);
            var cloth = Ui.Picture(bay, "Cloth", Theme.Art(ranked ? "Ui/banner-cloth-ranked" : "Ui/banner-cloth-achievement"));
            cloth.preserveAspect = false;
            cloth.rectTransform.Fill();
            cloth.gameObject.AddComponent<ClothSway>();
            float u = Mathf.Min(width / 40f, height / 58f);
            var hall = Ui.Rect("HallArea", bay);
            hall.Fill(3.2f * u, 2.6f * u, 3.2f * u, 7.6f * u);
            BuildHall(hall, ranked, width - 6.4f * u, height - 10.2f * u, u);
            // half the width is small to read: a tap opens the board across the whole screen
            cloth.raycastTarget = true;
            var tap = bay.gameObject.AddComponent<Button>();
            tap.targetGraphic = cloth;
            tap.transition = Selectable.Transition.None;
            tap.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ZoomBoard(ranked); });
            var eye = Ui.Picture(bay, "Enlarge", Theme.Icon("eye"));
            eye.color = new Color(0.94f, 0.84f, 0.63f, 0.8f);
            eye.raycastTarget = false;
            eye.rectTransform.At(-3.4f * u - 4, -2.4f * u - 2, 22, 22, 1, 1);
        }

        /// <summary>One board enlarged over the menu (full width, larger type); a tap anywhere closes it.</summary>
        void ZoomBoard(bool ranked)
        {
            app.CloseModal();
            var shade = Ui.Image(app.ModalLayer, "Shade", new Color(0.02f, 0.015f, 0.01f, 0.78f), null, true);
            shade.rectTransform.Fill();
            var close = shade.gameObject.AddComponent<Button>();
            close.transition = Selectable.Transition.None;
            close.onClick.AddListener(app.CloseModal);
            float width = UW - 24, height = Mathf.Min(Boot.Canvas.y - 140, width * 58f / 40f);
            var bay = Ui.Rect("ZoomBoard", shade.transform);
            bay.At(0, 10, width, height);
            var cloth = Ui.Picture(bay, "Cloth", Theme.Art(ranked ? "Ui/banner-cloth-ranked" : "Ui/banner-cloth-achievement"));
            cloth.preserveAspect = false;
            cloth.raycastTarget = false;
            cloth.rectTransform.Fill();
            float u = Mathf.Min(width / 40f, height / 58f);
            var hall = Ui.Rect("HallArea", bay);
            hall.Fill(3.2f * u, 2.6f * u, 3.2f * u, 7.6f * u);
            BuildHall(hall, ranked, width - 6.4f * u, height - 10.2f * u, u, 2, 1.45f);
            var hint = Ui.Label(shade.transform, "Hint", Lang.T("Tap to close"), Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
            hint.rectTransform.At(0, 24, width, 30, 0.5f, 0);
            PaintBoards(boardState);
        }

        /// <summary>The five modes as plates in two columns (the last one across both); one tap starts a mode.</summary>
        void PaintModesUpright()
        {
            float w = (UW - 2 * UPad - 16 - 8) / 2;
            for (int i = 0; i < Modes.Length; i++)
            {
                var m = Modes[i];
                int idx = i;
                bool wide = i == Modes.Length - 1 && Modes.Length % 2 == 1;
                var slot = Ui.Rect("Mode" + i, modesBody);
                slot.At((i % 2) * (w + 8), -(i / 2) * (UModeH + 8), wide ? 2 * w + 8 : w, UModeH, 0, 1);
                bool sel = i == playMode;
                var plate = PlateIn(slot, sel, 12);
                IconLabel(plate.transform, m.icon, Lang.T(m.title), Theme.Display, L.Min, 0.1f, 24, 10, sel ? PlateInk : PlateText, sel ? Theme.Hex("#3a250c") : WGold, sel);
                var label = plate.transform.Find("Label") as RectTransform;
                if (label != null)
                {
                    // a long name ("Play vs Computer", "Özel Pozisyon") shrinks to the plate rather than running out of it
                    var t = label.GetComponent<Text>();
                    float room = (wide ? 2 * w + 8 : w) - 24 - 10 - 24;
                    if (t.preferredWidth > room) { t.horizontalOverflow = HorizontalWrapMode.Wrap; t.resizeTextForBestFit = true; t.resizeTextMinSize = 12; t.resizeTextMaxSize = 15; label.sizeDelta = new Vector2(room, label.sizeDelta.y); label.anchoredPosition = new Vector2(17, 0); plate.transform.Find("Icon").GetComponent<RectTransform>().anchoredPosition = new Vector2(-room / 2 - 5, 0); }
                }
                Press(plate, () =>
                {
                    playMode = idx;
                    OpenMode(idx);
                });
            }
        }

        /// <summary>The ranked record in the dock's well: MMR large, then wins · losses · win rate, then a note.</summary>
        void RankedRecordUpright(RectTransform body)
        {
            var p = Store.Profile;
            int mmr = 0, wins = 0, losses = 0, draws = 0, games = 0;
            bool has = false, record = false;
            if (Net.Rating != null) { var r = Net.Rating; mmr = r.Mmr; games = r.Games; record = r.HasRecord; wins = r.Wins; losses = r.Losses; draws = r.Draws; has = true; }
            else if (p.progress.hasRating) { var r = p.progress.rating; mmr = r.mmr; games = r.games; record = r.hasRecord; wins = r.wins; losses = r.losses; draws = r.draws; has = true; }
            bool live = Net.Configured && Net.Rating != null, loading = Net.Configured && Net.Rating == null && !has;
            const string dash = "–";
            string note = loading ? Lang.T("Loading your ranked record…")
                : !live && !has ? Lang.T("The ranked server cannot be reached right now.")
                : live && Net.Client.Account == null ? Lang.T("Ranked requires sign-in. Guests can play a friend.")
                : games == 0 ? Lang.T("No ranked games yet – Find Match starts your first rated game.")
                : !live ? Lang.T("Offline – showing your last known record.") : "";
            bool showRecord = has && record && games > 0;
            int played = wins + losses + draws;
            string rate = played > 0 ? (System.Math.Round(1000.0 * wins / played) / 10).ToString(System.Globalization.CultureInfo.InvariantCulture) + "%" : dash;

            // the rating on the middle axis, the record in three equal columns under it, the note below; the block sits in
            // the middle of the well whether or not there is a note
            float bw = UW - 2 * UPad - 16, bh = (Modes.Length + 1) / 2 * (UModeH + 8) - 8;
            float noteH = note.Length > 0 ? 58 : 0;
            float top = -Mathf.Max(4, (bh - (28 + 54 + 14 + 26 + 40 + noteH)) / 2);
            var lab = Ui.Label(body, "RatingLabel", Ui.Track(Lang.Upper(Lang.T("MMR")), 0.18f), Theme.Display, L.Min, Theme.Hex("#e9d9b8"), TextAnchor.MiddleCenter);
            lab.rectTransform.At(0, top, 160, 28, 0.5f, 1);
            var val = Ui.Label(body, "Rating", loading ? "…" : has ? mmr.ToString() : dash, Theme.Name, 46, Amber, TextAnchor.MiddleCenter);
            val.rectTransform.At(0, top - 24, 260, 58, 0.5f, 1);
            Shade(val, 0.5f, 2);
            foreach (int s in new[] { -1, 1 })
            {
                var g0 = Theme.Hex("#c99a4e", 0); var g1 = Theme.Hex("#c99a4e", 0.7f);
                var wing = Ui.Image(body, s < 0 ? "WingL" : "WingR", Color.white, s < 0 ? Theme.Gradient(false, 0, g0, g1) : Theme.Gradient(false, 0, g1, g0));
                wing.rectTransform.At(s * 170, top - 54, 150, 1.5f, 0.5f, 1);
            }
            string[] heads = { Lang.T("Wins"), Lang.T("Losses"), Lang.T("Win Rate") };
            string[] vals = { showRecord ? wins.ToString() : loading || !has ? dash : "0", showRecord ? losses.ToString() : loading || !has ? dash : "0", showRecord ? rate : dash };
            float cw = bw / 3, y3 = top - 28 - 54 - 14;
            for (int i = 0; i < 3; i++)
            {
                var h = Ui.Label(body, "Head" + i, Ui.Track(Lang.Upper(heads[i]), 0.04f), Theme.Display, 16, Theme.Hex("#e3d2b0"), TextAnchor.MiddleCenter);
                h.rectTransform.At(i * cw + 4, y3, cw - 8, 26, 0, 1);
                var v = Ui.Label(body, "Value" + i, vals[i], Theme.Display, 30, WIvory, TextAnchor.MiddleCenter);
                v.rectTransform.At(i * cw + 4, y3 - 24, cw - 8, 40, 0, 1);
                if (i > 0)
                {
                    var split = Ui.Image(body, "Split" + i, Theme.Hex("#c99a4e", 0.35f));
                    split.rectTransform.At(i * cw - 0.75f, y3 - 6, 1.5f, 54, 0, 1);
                }
            }
            if (note.Length > 0)
            {
                var n = Ui.Label(body, "Note", note, Theme.Name, L.Min, Theme.Hex("#f1e2c2"), TextAnchor.MiddleCenter);
                n.horizontalOverflow = HorizontalWrapMode.Wrap;
                n.rectTransform.At(0, y3 - 68, bw - 32, 56, 0.5f, 1);
            }
        }
    }
}
