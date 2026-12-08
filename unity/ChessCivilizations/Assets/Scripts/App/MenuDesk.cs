// The main menu on desktop and tablets, built to the web game's panoramic menu (src/styles.css, .mm3):
// a 64-unit top bar (pawn mark, brand, PLAY / RANKED tabs, player, exit), the menu theme's painting
// across the screen, and a 328-unit stone dock with a crown crest on its top edge. On the Play tab the
// dock holds five equal mode cards (one is selected; PLAY starts it, a double click starts a card);
// on the Ranked tab it shows the rating and the rated record and PLAY becomes Find Match.
// Below: PLAY in the centre, Profile at the left, the civilization selector over Settings at the right.
// Sizes are the web game's at 1920 × 1080; the canvas is 1080 units high, so the layout matches at 16:9
// and the dock stretches with the width on wider screens.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        // the web menu's colours (--w-*)
        static readonly Color WIvory = Theme.Hex("#efe4cf"), WMuted = Theme.Hex("#a3927b"), WGold = Theme.Hex("#c99a4e"),
            WGoldHi = Theme.Hex("#e3c287"), Brand = Theme.Hex("#ead7ad"), Desc = Theme.Hex("#d9cbb2"), PlateInk = Theme.Hex("#2f1f0b");
        const float TopH = 64, DockHeight = 328, Pad = 56, CardH = 132, CardGap = 22;

        /// <summary>The selected mode card (kept while the game runs, as the web game keeps it).</summary>
        static int playMode;
        static bool rankedTab;
        RectTransform dockBody, mainSlot;
        Text tabPlay, tabRanked;
        float lastClick = -1; int lastClickMode = -1;

        void BuildRegular(Profile p)
        {
            // the dock's shadow on the painting (web: 0 -24px 40px rgba(0,0,0,0.55))
            var shade = Ui.Image(root, "DockShadow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), new Color(0, 0, 0, 0.55f)));
            shade.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, DockHeight), new Vector2(0, 64));
            DeskTopBar(p);
            DeskDock(p);
            PaintTab();
        }

        // ───────── top bar ─────────
        void DeskTopBar(Profile p)
        {
            var bar = Win.Tiled(root, "TopBar", Win.StoneTile, Theme.Hex("#6b6470"));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, TopH));
            bar.raycastTarget = true;
            var tint = Ui.Image(bar.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(0.078f, 0.063f, 0.051f, 0.97f), new Color(0.051f, 0.043f, 0.035f, 0.97f)));
            tint.rectTransform.Fill();
            var below = Ui.Image(bar.transform, "Shadow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.5f), new Color(0, 0, 0, 0)));
            below.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 22));
            var rule = Ui.Image(bar.transform, "Rule", new Color(0.79f, 0.6f, 0.31f, 0.35f));
            rule.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 1));
            bar.Bleed();

            var mark = Ui.Picture(bar.transform, "Mark", Theme.Art("Ui/pawn-mark"));
            mark.rectTransform.At(48, 0, 52, 52, 0, 0.5f);
            var brand = Ui.Label(bar.transform, "Brand", Ui.Spaced("CHESS CIVILIZATIONS", 1), Theme.Display, 24, Brand, TextAnchor.MiddleLeft);
            brand.horizontalOverflow = HorizontalWrapMode.Overflow;
            brand.rectTransform.At(116, 0, 400, 40, 0, 0.5f);
            Shade(brand, 0.8f, 2);

            // the tabs start 64 units after the brand
            float tabX = 116 + brand.preferredWidth + 64 - 16;
            tabPlay = DeskTab(bar.rectTransform, "TabPlay", Lang.T("Play"), ref tabX, () => { rankedTab = false; PaintTab(); });
            tabRanked = DeskTab(bar.rectTransform, "TabRanked", Lang.T("Ranked"), ref tabX, () => { rankedTab = true; PaintTab(); });

            // exit at the right edge, the player 64 units before it (avatar, then the name)
            float right = 40;
            if (HasQuit)
            {
                var quit = Ui.Image(bar.transform, "Exit", new Color(0, 0, 0, 0.001f), null, true);
                quit.rectTransform.At(-right, 0, 38, 38, 1, 0.5f);
                var qi = Ui.Picture(quit.transform, "Icon", Theme.Icon("exit"));
                qi.color = WMuted;
                qi.rectTransform.At(0, 0, 18, 18);
                var qb = quit.gameObject.AddComponent<Button>();
                qb.targetGraphic = qi;
                Hover(qb, WMuted, WIvory);
                qb.onClick.AddListener(() =>
                {
                    Sfx.Play(SoundName.Select);
                    if (Application.platform == RuntimePlatform.WebGLPlayer) app.Toast(Lang.T("To leave the game, close this browser tab."));
                    else app.Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
                });
                right += 38 + 64;
            }
            var player = Ui.Image(bar.transform, "Player", new Color(0, 0, 0, 0.001f), null, true);
            var name = Ui.Label(player.transform, "Name", p.DisplayName, Theme.Name, 18, WIvory, TextAnchor.MiddleLeft);
            name.horizontalOverflow = HorizontalWrapMode.Overflow;
            float nameW = Mathf.Min(220, name.preferredWidth), w = 4 + 50 + 14 + nameW + 6;
            player.rectTransform.At(-right, 0, w, 58, 1, 0.5f);
            Medallion(player.transform, "Avatar", Theme.Avatar(p.Civ, p.avatar), 50).At(4, 0, 50, 50, 0, 0.5f);
            name.rectTransform.At(4 + 50 + 14, 0, nameW, 30, 0, 0.5f);
            var pb = player.gameObject.AddComponent<Button>();
            pb.targetGraphic = name;
            Hover(pb, WIvory, WGoldHi);
            pb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });
        }

        Text DeskTab(RectTransform bar, string name, string text, ref float x, UnityEngine.Events.UnityAction act)
        {
            var t = Ui.Label(bar, name, Ui.Track(Lang.Upper(text), 0.2f), Theme.Name, 16, WMuted, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            float w = t.preferredWidth + 32;
            t.rectTransform.At(x, 0, w, TopH, 0, 0.5f);
            x += w + 40;
            var under = Ui.Image(t.transform, "Underline", Color.white, Theme.Gradient(false, 0, new Color(0.61f, 0.46f, 0.2f, 0), Theme.Hex("#9c7634"), Theme.Hex("#e3c287"), Theme.Hex("#9c7634"), new Color(0.61f, 0.46f, 0.2f, 0)));
            under.rectTransform.Place(new Vector2(0.12f, 0), new Vector2(0.88f, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 2));
            t.raycastTarget = true;
            var b = t.gameObject.AddComponent<Button>();
            b.transition = Selectable.Transition.None;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return t;
        }

        // ───────── the stone dock ─────────
        void DeskDock(Profile p)
        {
            var dock = Win.Tiled(root, "Dock", Win.StoneTile, Theme.Hex("#6b6470"), true);
            dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, DockHeight));
            var tint = Ui.Image(dock.transform, "Tint", Color.white, Theme.Gradient(true, 0,
                new Color(0.086f, 0.075f, 0.063f, 0.9f), new Color(0.047f, 0.04f, 0.035f, 0.97f), new Color(0.047f, 0.04f, 0.035f, 0.97f)));
            tint.rectTransform.Fill();
            // the top edge: a gold line, a dark band and a fainter gold line above it
            Line(dock.rectTransform, "EdgeGold", new Color(0.79f, 0.6f, 0.31f, 0.7f), 0, 1);
            Line(dock.rectTransform, "EdgeDark", new Color(0.04f, 0.03f, 0.027f, 0.85f), 1, 4);
            Line(dock.rectTransform, "EdgeFaint", new Color(0.79f, 0.6f, 0.31f, 0.28f), 5, 1);
            // the inner hairline 10 units down, open in the middle under the crest
            var hairGold = new Color(0.79f, 0.6f, 0.31f, 0.35f);
            var clear = new Color(0.79f, 0.6f, 0.31f, 0);
            var left = Ui.Image(dock.transform, "HairLeft", Color.white, Theme.Gradient(false, 0, clear, hairGold, hairGold, hairGold, clear));
            left.rectTransform.Place(new Vector2(0, 1), new Vector2(0.46f, 1), new Vector2(0.5f, 1), new Vector2(Pad / 2, -10), new Vector2(-Pad, 1));
            var rightLine = Ui.Image(dock.transform, "HairRight", Color.white, Theme.Gradient(false, 0, clear, hairGold, hairGold, hairGold, clear));
            rightLine.rectTransform.Place(new Vector2(0.54f, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(-Pad / 2, -10), new Vector2(-Pad, 1));
            dock.Bleed();

            // the crown crest: a trapezoid tab astride the top edge
            var crest = Ui.Image(dock.transform, "Crest", Color.white, CrestSprite);
            crest.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0, 46 * 0.62f), new Vector2(136, 46));
            var crown = Ui.Picture(crest.transform, "Crown", Theme.Art("Ui/crown"));
            crown.rectTransform.At(0, -1.5f, 40, 34);

            // the panel body: the cards (Play) or the ranked record
            dockBody = Ui.Rect("Body", dock.transform);
            dockBody.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -40), new Vector2(-2 * Pad, CardH));

            // the action band: Profile · PLAY · civilization over Settings
            var band = Ui.Rect("Band", dock.transform);
            band.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 24), new Vector2(-2 * Pad, 102));
            mainSlot = Ui.Rect("Main", band);
            mainSlot.At(0, 0, 400, 72);
            Link(band, "Profile", "user", Lang.T("Profile"), true, () => app.Show(ScreenId.Profile));
            Link(band, "Settings", "settings", Lang.T("Settings"), false, () => app.Show(ScreenId.Settings));
            CivSelector(band, p);
        }

        void Line(RectTransform dock, string name, Color c, float above, float h)
        {
            var l = Ui.Image(dock, name, c);
            l.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0), new Vector2(0, above), new Vector2(0, h));
        }

        /// <summary>Fills the dock for the open tab; the dock frame and the band stay.</summary>
        void PaintTab()
        {
            if (dockBody == null) return;
            tabPlay.color = rankedTab ? WMuted : WGoldHi;
            tabRanked.color = rankedTab ? WGoldHi : WMuted;
            tabPlay.transform.Find("Underline").gameObject.SetActive(!rankedTab);
            tabRanked.transform.Find("Underline").gameObject.SetActive(rankedTab);
            Ui.Clear(dockBody);
            Ui.Clear(mainSlot);
            if (rankedTab)
            {
                RankedRecord(dockBody);
                MainPlate(Lang.T("Find Match"), "swords", () => { LobbyScreen.Kind = LobbyKind.Queue; LobbyScreen.AutoSearch = true; app.Show(ScreenId.Lobby); });
            }
            else
            {
                PaintCards();
                MainPlate(Lang.T("Play"), "play", () => OpenMode(playMode));
            }
        }

        void PaintCards()
        {
            Ui.Clear(dockBody);
            for (int i = 0; i < Modes.Length; i++) DeskCard(dockBody, i);
        }

        void DeskCard(RectTransform parent, int i)
        {
            var m = Modes[i];
            bool sel = i == playMode;
            // five equal cards across the width, 22 units apart: anchors at i/5, offsets share out the gaps
            int n = Modes.Length;
            var slot = Ui.Rect("Mode" + i, parent);
            slot.anchorMin = new Vector2(i / (float)n, 0); slot.anchorMax = new Vector2((i + 1) / (float)n, 1);
            slot.pivot = new Vector2(0.5f, 0.5f);
            slot.offsetMin = new Vector2(i * CardGap / n, 0);
            slot.offsetMax = new Vector2((i - n + 1) * CardGap / n, 0);
            // drop shadow, the gold glow of the selected card, the 1-unit gold ring, then the carved plate
            var shadow = Ui.Image(slot, "Shadow", new Color(0, 0, 0, 0.45f), GlowSprite);
            shadow.type = Image.Type.Sliced;
            shadow.rectTransform.Fill(-14, -6, -14, -22);
            if (sel)
            {
                var glow = Ui.Image(slot, "Glow", new Color(0.91f, 0.71f, 0.35f, 0.4f), GlowSprite);
                glow.type = Image.Type.Sliced;
                glow.rectTransform.Fill(-22, -22, -22, -22);
            }
            var ring = Ui.Image(slot, "Ring", sel ? Theme.Hex("#f0d08e") : new Color(0.79f, 0.6f, 0.31f, 0.5f));
            ring.rectTransform.Fill(-1, -1, -1, -1);
            var plate = Ui.Image(slot, "Plate", Color.white, sel ? Win.PlateGold : Win.PlateDark, true);
            plate.type = Image.Type.Sliced;
            plate.pixelsPerUnitMultiplier = 1.6f;   // the web draws the 16 px slice as a 10 px border
            plate.rectTransform.Fill();

            var iconInk = sel ? Theme.Hex("#3a250c") : WGoldHi;
            var icon = Ui.Picture(plate.transform, "Icon", Theme.Icon(m.icon));
            icon.color = iconInk;
            icon.rectTransform.At(0, -19, 34, 34, 0.5f, 1);   // web column: icon 34, gap 12, title, gap 8, line
            var title = Ui.Label(plate.transform, "Title", Ui.Spaced(Lang.Upper(Lang.T(m.title)), 1), Theme.Display, 18, sel ? Theme.Hex("#2a1a08") : WIvory, TextAnchor.MiddleCenter);
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -75), new Vector2(-16, 24));
            title.resizeTextForBestFit = true; title.resizeTextMinSize = 11; title.resizeTextMaxSize = 18;
            if (sel) Shade(title, 0.5f, 1, new Color(1, 0.9f, 0.69f)); else Shade(title, 0.8f, 2);
            var sub = Ui.Label(plate.transform, "Sub", Lang.T(m.sub), Theme.Name, 15, sel ? Theme.Hex("#3a2810") : Desc, TextAnchor.MiddleCenter);
            sub.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -103), new Vector2(-16, 20));
            sub.resizeTextForBestFit = true; sub.resizeTextMinSize = 11; sub.resizeTextMaxSize = 15;

            var b = plate.gameObject.AddComponent<Button>();
            b.targetGraphic = plate;
            var c = b.colors; c.highlightedColor = new Color(1.15f, 1.15f, 1.15f); c.pressedColor = new Color(0.9f, 0.9f, 0.9f); c.colorMultiplier = 1.2f; c.fadeDuration = 0.12f; b.colors = c;
            int idx = i;
            b.onClick.AddListener(() =>
            {
                // one click selects the mode, a second within 0.4 s (a double click or tap) starts it
                bool twice = lastClickMode == idx && Time.unscaledTime - lastClick < 0.4f;
                lastClick = Time.unscaledTime; lastClickMode = idx;
                Sfx.Play(SoundName.Select);
                if (twice) { OpenMode(idx); return; }
                if (playMode == idx) return;
                playMode = idx;
                PaintCards();
            });
        }

        /// <summary>The gold plate in the centre of the band: PLAY or Find Match.</summary>
        void MainPlate(string label, string iconName, UnityEngine.Events.UnityAction act)
        {
            var plate = Ui.Image(mainSlot, "Plate", Color.white, Win.PlateGold, true);
            plate.type = Image.Type.Sliced;
            plate.pixelsPerUnitMultiplier = 16f / 13f;
            plate.rectTransform.Fill();
            var text = Ui.Label(plate.transform, "Label", Ui.Track(Lang.Upper(label), 0.2f), Theme.Display, 26, PlateInk, TextAnchor.MiddleLeft);
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            Shade(text, 0.45f, 1, new Color(1, 0.89f, 0.67f));
            float iconSize = 18, gap = 14, tw = Mathf.Min(320, text.preferredWidth), total = iconSize + gap + tw;
            var icon = Ui.Picture(plate.transform, "Icon", Theme.Icon(iconName));
            icon.color = PlateInk;
            icon.rectTransform.At(-total / 2 + iconSize / 2, 0, iconSize, iconSize);
            text.rectTransform.At(-total / 2 + iconSize + gap + tw / 2, 0, tw, 40);
            var b = plate.gameObject.AddComponent<Button>();
            b.targetGraphic = plate;
            var c = b.colors; c.highlightedColor = new Color(1.14f, 1.14f, 1.14f); c.pressedColor = new Color(0.95f, 0.95f, 0.95f); c.colorMultiplier = 1.2f; c.fadeDuration = 0.12f; b.colors = c;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
        }

        /// <summary>Profile (bottom left) and Settings (bottom right): a gold icon and spaced capitals, no plate.</summary>
        void Link(RectTransform band, string name, string iconName, string label, bool leftSide, UnityEngine.Events.UnityAction act)
        {
            var hit = Ui.Image(band, name, new Color(0, 0, 0, 0.001f), null, true);
            var text = Ui.Label(hit.transform, "Label", Ui.Spaced(Lang.Upper(label), 1), Theme.Display, 15, WIvory, TextAnchor.MiddleLeft);
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            float tw = text.preferredWidth, w = 8 + 18 + 12 + tw + 8;
            hit.rectTransform.At(leftSide ? -8 : 8, 0, w, 40, leftSide ? 0 : 1, 0);
            var icon = Ui.Picture(hit.transform, "Icon", Theme.Icon(iconName));
            icon.color = WGold;
            icon.rectTransform.At(8, 0, 18, 18, 0, 0.5f);
            text.rectTransform.At(8 + 18 + 12, 0, tw + 4, 30, 0, 0.5f);
            var b = hit.gameObject.AddComponent<Button>();
            b.targetGraphic = text;
            Hover(b, WIvory, WGoldHi);
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
        }

        /// <summary>The civilization selector over Settings: a pill with the emblem, name, "Change civilization" and a chevron.</summary>
        void CivSelector(RectTransform band, Profile p)
        {
            var ring = Ui.Image(band, "Civilization", new Color(0.79f, 0.6f, 0.31f, 0.45f), Theme.Gradient(true, 33, Color.white), true);
            ring.type = Image.Type.Sliced;
            ring.rectTransform.At(0, 4, 320, 66, 1, 1);
            var shadow = ring.gameObject.AddComponent<Shadow>();
            shadow.effectColor = new Color(0, 0, 0, 0.45f); shadow.effectDistance = new Vector2(0, -6);
            var fill = Ui.Image(ring.transform, "Fill", Color.white, Theme.Gradient(true, 32, new Color(0.133f, 0.11f, 0.09f, 0.97f), new Color(0.063f, 0.051f, 0.043f, 0.98f)));
            fill.type = Image.Type.Sliced;
            fill.rectTransform.Fill(1, 1, 1, 1);
            Medallion(ring.transform, "Emblem", Theme.Emblem(p.Civ), 52).At(7, 0, 52, 52, 0, 0.5f);
            var name = Ui.Label(ring.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(Catalog.Get(p.Civ).Name)), 1), Theme.Display, 17, WIvory, TextAnchor.MiddleLeft);
            name.rectTransform.At(73, 10, 200, 24, 0, 0.5f);
            name.resizeTextForBestFit = true; name.resizeTextMinSize = 12; name.resizeTextMaxSize = 17;
            var small = Ui.Label(ring.transform, "Change", Lang.T("Change civilization"), Theme.Name, 15, WMuted, TextAnchor.MiddleLeft);
            small.rectTransform.At(73, -12, 200, 22, 0, 0.5f);
            var chevron = Ui.Picture(ring.transform, "Chevron", Theme.Icon("next"));
            chevron.color = WGold;
            chevron.rectTransform.At(-16, 0, 16, 16, 1, 0.5f);
            var b = ring.gameObject.AddComponent<Button>();
            b.targetGraphic = fill;
            var c = b.colors; c.highlightedColor = new Color(1.1f, 1.1f, 1.1f); c.colorMultiplier = 1.2f; b.colors = c;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ProfileScreen.OpenOnAppearance = true; app.Show(ScreenId.Profile); });
        }

        // ───────── ranked record ─────────
        void RankedRecord(RectTransform body)
        {
            var p = Store.Profile;
            // the server's numbers when connected, else the last known record
            int mmr = 0, wins = 0, losses = 0, draws = 0, games = 0;
            bool has = false, record = false;
            if (Net.Rating != null) { var r = Net.Rating; mmr = r.Mmr; games = r.Games; record = r.HasRecord; wins = r.Wins; losses = r.Losses; draws = r.Draws; has = true; }
            else if (p.progress.hasRating) { var r = p.progress.rating; mmr = r.mmr; games = r.games; record = r.hasRecord; wins = r.wins; losses = r.losses; draws = r.draws; has = true; }
            bool live = Net.Configured && Net.Rating != null, loading = Net.Configured && Net.Rating == null && !has;
            string dash = "—";
            string note = loading ? Lang.T("Loading your ranked record…")
                : !live && !has ? Lang.T("The ranked server cannot be reached right now.")
                : games == 0 ? Lang.T("No ranked games yet – Find Match starts your first rated game.")
                : !live ? Lang.T("Offline – showing your last known record.") : "";

            // three blocks centred as a group: crest · rating · stats well
            float crestW = 120, ratingW = 260, statsW = 560, gapW = 44, total = crestW + ratingW + statsW + 2 * gapW, x = -total / 2;
            var crest = Ui.Picture(body, "Crest", Theme.Art($"Civ/{Catalog.Get(p.Civ).Key}/symbol"));
            crest.rectTransform.At(x + crestW / 2, 0, crestW, CardH * 0.92f, 0.5f, 0.5f);
            var cs = crest.gameObject.AddComponent<Shadow>(); cs.effectColor = new Color(0, 0, 0, 0.7f); cs.effectDistance = new Vector2(0, -4);
            x += crestW + gapW;
            var label = Ui.Label(body, "RatingLabel", Ui.Spaced(Lang.Upper(Lang.T("Rating")), 1), Theme.Display, 11, WMuted, TextAnchor.MiddleCenter);
            label.rectTransform.At(x + ratingW / 2, 30, ratingW, 18, 0.5f, 0.5f);
            var value = Ui.Label(body, "Rating", loading ? "…" : has ? mmr.ToString() : dash, Theme.Name, 54, WGoldHi, TextAnchor.MiddleCenter);
            value.horizontalOverflow = HorizontalWrapMode.Overflow;
            value.rectTransform.At(x + ratingW / 2, -12, ratingW, 64, 0.5f, 0.5f);
            Shade(value, 0.5f, 2);
            float vw = Mathf.Max(60, value.preferredWidth);
            foreach (int side in new[] { -1, 1 })
            {
                var l = Ui.Image(body, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.85f, 0.71f, 0.42f, 0), Theme.Hex("#d8b46c")));
                l.rectTransform.At(x + ratingW / 2 + side * (vw / 2 + 12 + 22), -12, 44, 2, 0.5f, 0.5f);
                if (side > 0) l.rectTransform.localScale = new Vector3(-1, 1, 1);
            }
            x += ratingW + gapW;
            var well = Win.Well(body, "Stats");
            well.rectTransform.At(x + statsW / 2, 8, statsW, 86, 0.5f, 0.5f);
            bool showRecord = has && record;
            string[] heads = { Lang.T("Wins"), Lang.T("Losses"), Lang.T("Win Rate") };
            int played = wins + losses + draws;
            string rate = played > 0 ? Mathf.RoundToInt(100f * wins / played) + "%" : dash;
            string[] vals = { showRecord ? wins.ToString() : loading || !has ? dash : "0", showRecord ? losses.ToString() : loading || !has ? dash : "0", showRecord ? rate : dash };
            for (int i = 0; i < 3; i++)
            {
                float cx = (i - 1) * statsW / 3f;
                var h = Ui.Label(well.transform, "Head" + i, Ui.Spaced(Lang.Upper(heads[i]), 1), Theme.Display, 11, WMuted, TextAnchor.MiddleCenter);
                h.rectTransform.At(cx, 16, statsW / 3f - 12, 18);
                var v = Ui.Label(well.transform, "Value" + i, vals[i], Theme.Display, 28, WIvory, TextAnchor.MiddleCenter);
                v.rectTransform.At(cx, -14, statsW / 3f - 12, 36);
                if (i > 0)
                {
                    var sep = Ui.Image(well.transform, "Sep" + i, new Color(0.59f, 0.46f, 0.33f, 0.28f));
                    sep.rectTransform.At(cx - statsW / 6f, 0, 1, 60);
                }
            }
            if (!string.IsNullOrEmpty(note))
            {
                var n = Ui.Label(body, "Note", note, Theme.Name, 14, WMuted, TextAnchor.MiddleCenter);
                n.rectTransform.At(crestW / 2 + gapW / 2, -58, ratingW + statsW + gapW, 20, 0.5f, 0.5f);
            }
        }

        // ───────── small parts ─────────
        static void Shade(Text t, float alpha, float drop, Color? color = null)
        {
            var c = color ?? Color.black;
            var s = t.gameObject.AddComponent<Shadow>();
            s.effectColor = new Color(c.r, c.g, c.b, alpha);
            s.effectDistance = new Vector2(0, -drop / 2);
        }

        static Sprite crestSprite, glowSprite;

        /// <summary>The crest under the crown: a trapezoid (narrow at the top) in dark wood with a gold edge along
        /// the top and the slanted sides (web: .mm-crest and its ::before).</summary>
        static Sprite CrestSprite
        {
            get
            {
                if (crestSprite != null) return crestSprite;
                const int W = 272, H = 92, S = 4;
                var tex = new Texture2D(W, H, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
                var top = Theme.Hex("#2a231c"); var bottom = Theme.Hex("#14110e");
                var goldEdge = Theme.Hex("#7c5d26"); var goldMid = Theme.Hex("#e3c287");
                float edge = 2.2f;   // the gold border, in texture pixels (about 1 unit)
                for (int y = 0; y < H; y++)
                    for (int x = 0; x < W; x++)
                    {
                        int inside = 0, inner = 0;
                        for (int sy = 0; sy < S; sy++)
                            for (int sx = 0; sx < S; sx++)
                            {
                                float px = x + (sx + 0.5f) / S, py = y + (sy + 0.5f) / S;   // py from the bottom
                                float t = 1 - py / H;                                       // 0 bottom … 1 top
                                float l = 0.14f * W * t, r = W - 0.14f * W * t;
                                if (px < l || px > r || py > H) continue;
                                inside++;
                                // distance to the slanted sides and the top, measured across
                                float slope = 0.14f * W / H;
                                float dl = (px - l) / Mathf.Sqrt(1 + slope * slope), dr = (r - px) / Mathf.Sqrt(1 + slope * slope), dt = H - py;
                                if (dl > edge && dr > edge && dt > edge) inner++;
                            }
                        float a = inside / (float)(S * S);
                        float fy = 1 - y / (float)(H - 1);
                        var wood = Color.Lerp(bottom, top, 1 - fy);
                        float gx = Mathf.Abs(x / (float)(W - 1) - 0.5f) * 2;
                        var gold = Color.Lerp(goldMid, goldEdge, gx);
                        float innerShare = inside > 0 ? inner / (float)inside : 0;
                        var c = Color.Lerp(gold, wood, innerShare);
                        c.a = a;
                        tex.SetPixel(x, y, c);
                    }
                tex.Apply();
                crestSprite = Sprite.Create(tex, new Rect(0, 0, W, H), new Vector2(0.5f, 0.5f), 200f);
                return crestSprite;
            }
        }

        /// <summary>A soft rectangle that fades out over its 24-pixel border (9-sliced): drop shadows and glows.</summary>
        static Sprite GlowSprite
        {
            get
            {
                if (glowSprite != null) return glowSprite;
                const int N = 64, B = 24;
                var tex = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
                for (int y = 0; y < N; y++)
                    for (int x = 0; x < N; x++)
                    {
                        float dx = Mathf.Max(0, Mathf.Max(B - x - 0.5f, x + 0.5f - (N - B)));
                        float dy = Mathf.Max(0, Mathf.Max(B - y - 0.5f, y + 0.5f - (N - B)));
                        float d = Mathf.Sqrt(dx * dx + dy * dy) / B;
                        float a = Mathf.Clamp01(1 - d);
                        tex.SetPixel(x, y, new Color(1, 1, 1, a * a));
                    }
                tex.Apply();
                glowSprite = Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(B, B, B, B));
                return glowSprite;
            }
        }
    }
}
