// The main menu on desktop and tablets, built to the web game's menu (src/styles.css, .mm3, v25–v29):
//  · a 64-unit top bar: pawn mark, brand, PLAY / RANKED tabs, the nameplate (avatar, name, and under it the
//    civilization selector that opens a short list of the four civilizations), a hairline, exit;
//  · a bronze cornice right under the bar with a star in the middle;
//  · two arched bays hanging from it (left 8–36 %, right 64–92 % of the width, bottom edge at 44 % of the height),
//    each holding a leaderboard (Ranked: MMR, Achievement: points) filled from the server, with a pennant outside;
//  · the bottom menu in the windows' foot-bar language: a stone strip with the gold rule and its diamond, a sunken
//    well with the five modes as carved plates (the chosen one is the gold plate), and under it Profile · PLAY ·
//    Settings as window plates (1 : 1.2 : 1). On the Ranked tab the well shows MMR and the rated record and PLAY
//    becomes Find Match.
// Sizes are the web game's at 1920 × 1080; the canvas is 1080 units high, so the layout matches at 16:9 and
// stretches with the width on wider screens.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        // the web menu's colours (--w-*)
        static readonly Color WIvory = Theme.Hex("#efe4cf"), WMuted = Theme.Hex("#a3927b"), WGold = Theme.Hex("#c99a4e"),
            WGoldHi = Theme.Hex("#e3c287"), Brand = Theme.Hex("#ead7ad"), PlateInk = Theme.Hex("#2f1f0b"), PlateText = Theme.Hex("#e8dfcf"),
            BoardGold = Theme.Hex("#f2cf86"), Amber = Theme.Hex("#ffd08a");
        const float TopH = 64, CorniceH = 14, BayTop = TopH + CorniceH, DockH = 175, DockPad = 27, ModesH = 64, BandH = 73;
        /// <summary>The bays end at 44 % of the height (web: --bh = 44vh − bar − cornice).</summary>
        static float BayH => 0.44f * Boot.RefH - TopH - CorniceH;

        /// <summary>The selected mode (kept while the game runs, as the web game keeps it).</summary>
        static int playMode;
        static bool rankedTab;
        RectTransform modesBody, mainSlot, civMenu;
        Text tabPlay, tabRanked;
        float lastClick = -1; int lastClickMode = -1;

        void BuildRegular(Profile p)
        {
            Cornice();
            Bay(true);
            Bay(false);
            DeskDock();
            DeskTopBar(p);   // last: its civilization list opens over the bays
            PaintTab();
            RefreshBoards(true);
        }

        // ───────── top bar ─────────
        void DeskTopBar(Profile p)
        {
            var bar = Win.Tiled(root, "TopBar", Win.StoneTile, Theme.Hex("#6b6470"));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, TopH));
            bar.raycastTarget = true;
            var tint = Ui.Image(bar.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(0.078f, 0.063f, 0.051f, 0.97f), new Color(0.051f, 0.043f, 0.035f, 0.97f)));
            tint.rectTransform.Fill();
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

            // exit at the right edge, a hairline 64 units before it, the nameplate 82 units before the hairline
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
                var sep = Ui.Image(bar.transform, "Sep", Color.white, Theme.Gradient(true, 0, new Color(0.79f, 0.6f, 0.31f, 0), new Color(0.79f, 0.6f, 0.31f, 0.6f), new Color(0.79f, 0.6f, 0.31f, 0)));
                sep.rectTransform.At(-right, 0, 1, 29, 1, 0.5f);
                right += 1 + 82;
            }
            Nameplate(bar.rectTransform, p, right);
        }

        /// <summary>The avatar in a thin gold ring; beside it, on one left edge, the name and the civilization selector.</summary>
        void Nameplate(RectTransform bar, Profile p, float right)
        {
            const float Av = 48, Gap = 14;
            var who = Ui.Rect("Who", bar);
            var name = Ui.Label(who, "Name", p.DisplayName, Theme.BodyBold, 17, WIvory, TextAnchor.MiddleLeft);
            name.horizontalOverflow = HorizontalWrapMode.Overflow;
            float nameW = Mathf.Min(220, name.preferredWidth + 2);
            var civName = Ui.Label(who, "CivName", Lang.T(Catalog.Get(p.Civ).Name), Theme.Name, 14, Theme.Hex("#d9c39a"), TextAnchor.MiddleLeft);
            civName.horizontalOverflow = HorizontalWrapMode.Overflow;
            float civNameW = Mathf.Min(180, civName.preferredWidth + 2), civW = 18 + 6 + civNameW + 5 + 10 + 4;
            float textW = Mathf.Max(nameW, civW), whoW = Av + Gap + textW;
            who.At(-right, 0, whoW, Av, 1, 0.5f);

            var avatar = Ui.Image(who, "Avatar", new Color(0, 0, 0, 0.001f), null, true);
            avatar.rectTransform.At(0, 0, Av, Av, 0, 0.5f);
            Medallion(avatar.transform, "Ring", Theme.Avatar(p.Civ, p.avatar), Av).Fill();
            var ab = avatar.gameObject.AddComponent<Button>();
            ab.transition = Selectable.Transition.None;
            ab.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            name.raycastTarget = true;
            name.rectTransform.At(Av + Gap, 11.5f, nameW, 22, 0, 0.5f);
            var nb = name.gameObject.AddComponent<Button>();
            nb.targetGraphic = name;
            Hover(nb, WIvory, WGoldHi);
            nb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            // the selector: flag (the civilization's emblem tile), name and a small chevron
            var sel = Ui.Image(who, "CivSelect", new Color(0, 0, 0, 0.001f), null, true);
            sel.rectTransform.At(Av + Gap - 2, -11.5f, civW, 22, 0, 0.5f);
            var flag = Ui.Picture(sel.transform, "Flag", Theme.Emblem(p.Civ));
            flag.rectTransform.At(2, 0, 18, 18, 0, 0.5f);
            civName.transform.SetParent(sel.transform, false);
            civName.raycastTarget = false;
            civName.rectTransform.At(2 + 18 + 6, 0, civNameW, 20, 0, 0.5f);
            var chev = Ui.Image(sel.transform, "Chevron", WGold, Chevron(false));
            chev.rectTransform.At(2 + 18 + 6 + civNameW + 5, -0.5f, 10, 10, 0, 0.5f);
            var sb = sel.gameObject.AddComponent<Button>();
            sb.targetGraphic = civName;
            Hover(sb, Theme.Hex("#d9c39a"), WGoldHi);
            sb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ToggleCivMenu(); });

            // the list opens right under the selector, its right edge 6 units past the selector's
            float selRight = right + whoW - (Av + Gap - 2 + civW);
            CivMenu(p, selRight - 6, chev);
        }

        /// <summary>The four civilizations under the selector: flag, name, a tick on the current one. A click outside or
        /// Esc closes it; choosing saves at once (as the profile does) and rebuilds the menu.</summary>
        void CivMenu(Profile p, float right, Image chevron)
        {
            var layer = Ui.Rect("CivMenuLayer", root);
            layer.Fill();
            var catcher = Ui.Image(layer, "Outside", new Color(0, 0, 0, 0.001f), null, true);
            catcher.rectTransform.Fill();
            var cb = catcher.gameObject.AddComponent<Button>();
            cb.transition = Selectable.Transition.None;
            cb.onClick.AddListener(() => ToggleCivMenu(false));

            const float W = 210, Row = 38, Pad = 7;
            int n = Catalog.Civs.Length;
            var panel = Ui.Image(layer, "List", Theme.Hex("#2c241e"), Theme.Rounded, true);
            panel.rectTransform.At(-right, -TopH, W, Pad * 2 + n * Row + (n - 1) * 0.5f, 1, 1);
            var tex = Win.Tiled(panel.transform, "Texture", Win.PanelTile, new Color(1, 1, 1, 0.35f));
            tex.rectTransform.Fill(2, 2, 2, 2);
            var rim = panel.gameObject.AddComponent<Outline>();
            rim.effectColor = Theme.Hex("#c99a4e", 0.55f); rim.effectDistance = new Vector2(1, -1);
            var drop = panel.gameObject.AddComponent<Shadow>();
            drop.effectColor = new Color(0, 0, 0, 0.6f); drop.effectDistance = new Vector2(0, -10);
            for (int i = 0; i < n; i++)
                CivRow(panel.transform, Catalog.Civs[i], p, 1).At(0, -Pad - i * (Row + 0.5f), W - 2 * Pad, Row, 0.5f, 1);
            civMenu = layer;
            civChevron = chevron;
            layer.gameObject.SetActive(false);
        }

        Image civChevron;

        /// <summary>One civilization in the list: flag, name, a tick on the current one; <paramref name="k"/> scales it (phones).</summary>
        RectTransform CivRow(Transform parent, CivDef def, Profile p, float k)
        {
            bool cur = def.Id == p.Civ;
            var row = Ui.Image(parent, "Civ" + def.Key, new Color(1, 1, 1, 0), Theme.Rounded, true);
            var fl = Ui.Picture(row.transform, "Flag", Theme.Emblem(def.Id));
            fl.rectTransform.At(10 * k, 0, 22 * k, 22 * k, 0, 0.5f);
            var nm = Ui.Label(row.transform, "Name", Lang.T(def.Name), Theme.BodyBold, Mathf.RoundToInt(14 * k), cur ? WGoldHi : WIvory, TextAnchor.MiddleLeft);
            nm.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0.5f), new Vector2(39 * k, 0), new Vector2(-(39 + 30) * k, 22 * k + 6));
            if (cur)
            {
                var tick = Ui.Picture(row.transform, "Check", Theme.Icon("check"));
                tick.color = WGoldHi;
                tick.rectTransform.At(-10 * k, 0, 15 * k, 15 * k, 1, 0.5f);
            }
            var b = row.gameObject.AddComponent<Button>();
            b.targetGraphic = row;
            var c = b.colors; c.normalColor = new Color(1, 1, 1, 0); c.highlightedColor = new Color(1, 0.86f, 0.6f, 0.1f); c.selectedColor = new Color(1, 0.86f, 0.6f, 0.1f);
            c.pressedColor = new Color(1, 0.86f, 0.6f, 0.16f); c.colorMultiplier = 1; c.fadeDuration = 0.08f; b.colors = c;
            var civ = def.Id;
            b.onClick.AddListener(() => ChooseCiv(civ));
            return row.rectTransform;
        }

        /// <summary>The phone form's list: the four civilizations in one row of touch-size tiles over the civilization chip
        /// (a column of four does not fit the short screen).</summary>
        void CivMenuCompact(Profile p, RectTransform chip)
        {
            var layer = Ui.Rect("CivMenuLayer", root);
            layer.Fill();
            var catcher = Ui.Image(layer, "Outside", new Color(0, 0, 0, 0.35f), null, true);
            catcher.rectTransform.Fill();
            catcher.Bleed();
            var cb = catcher.gameObject.AddComponent<Button>();
            cb.transition = Selectable.Transition.None;
            cb.onClick.AddListener(() => ToggleCivMenu(false));
            const float Pad = 8, Row = L.Touch, Cell = 236;
            int n = Catalog.Civs.Length;
            float w = Pad * 2 + n * Cell + (n - 1) * 6, h = Pad * 2 + Row;
            var panel = Ui.Image(layer, "List", Theme.Hex("#2c241e"), Theme.Rounded, true);
            // just above the chip, right-aligned with it
            var pos = chip.anchoredPosition;
            panel.rectTransform.At(pos.x, pos.y + chip.sizeDelta.y + 10, w, h, 1, 0);
            var tex = Win.Tiled(panel.transform, "Texture", Win.PanelTile, new Color(1, 1, 1, 0.35f));
            tex.rectTransform.Fill(2, 2, 2, 2);
            var rim = panel.gameObject.AddComponent<Outline>();
            rim.effectColor = Theme.Hex("#c99a4e", 0.55f); rim.effectDistance = new Vector2(1, -1);
            for (int i = 0; i < n; i++)
                CivRow(panel.transform, Catalog.Civs[i], p, 1.6f).At(Pad + i * (Cell + 6), 0, Cell, Row, 0, 0.5f);
            civMenu = layer;
            civChevron = null;
            layer.gameObject.SetActive(false);
        }

        void ToggleCivMenu(bool? open = null)
        {
            if (civMenu == null) return;
            bool show = open ?? !civMenu.gameObject.activeSelf;
            civMenu.gameObject.SetActive(show);
            if (civChevron != null) civChevron.sprite = Chevron(show);
        }

        public override bool OnEscape()
        {
            if (civMenu == null || !civMenu.gameObject.activeSelf) return false;
            ToggleCivMenu(false);
            return true;
        }

        /// <summary>Saves another civilization straight from the menu, with the profile's rules: a photo avatar becomes the
        /// new civilization's first photo, the old civilization's items fall back to the free ones.</summary>
        void ChooseCiv(Civ civ)
        {
            ToggleCivMenu(false);
            var p = Store.Profile;
            if (civ == p.Civ) return;
            var oldCiv = p.Civ;
            var oldLook = JsonUtility.ToJson(p.look);
            p.Civ = civ;
            if (p.avatar > 0) p.avatar = 1;   // photos belong to their civilization
            p.Normalize();
            bool lookReset = JsonUtility.ToJson(p.look) != oldLook;
            Store.SaveProfile();
            Sfx.Play(SoundName.Select);
            app.Show(ScreenId.Menu);
            string prev = Lang.T(Catalog.Get(oldCiv).Name), next = Lang.T(Catalog.Get(civ).Name);
            app.Toast(lookReset
                ? Lang.F("{0} items stay with {0}. Your look now uses the free items; the {1} collection is shown.", prev, next)
                : Lang.F("You now play {0}.", next));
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

        // ───────── the cornice and the two bays ─────────
        void Cornice()
        {
            var cor = Ui.Rect("Cornice", root);
            cor.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -TopH), new Vector2(0, CorniceH));
            var shadow = Ui.Image(cor, "Shadow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.6f), new Color(0, 0, 0, 0)));
            shadow.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 12));
            // bands from the top: a light line, bronze, a dark groove, a bright bead, deep bronze, shadow
            (float from, float to, string hex)[] bands = { (0, 1, "#f0cd8c"), (1, 0.22f * CorniceH, "#b07c40"), (0.22f * CorniceH, 0.3f * CorniceH, "#6f4a22"),
                (0.3f * CorniceH, 0.34f * CorniceH, "#c18c4c"), (0.34f * CorniceH, 0.7f * CorniceH, "#57391b"), (0.7f * CorniceH, CorniceH, "#2b1c0e") };
            foreach (var (from, to, hex) in bands)
            {
                var b = Ui.Image(cor, "Band", Theme.Hex(hex));
                b.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -from), new Vector2(0, to - from));
            }
            var star = Ui.Image(cor, "Star", Color.white, Star);
            star.rectTransform.At(0, CorniceH / 2 - 44 * 0.12f, 44, 44, 0.5f, 1);
            star.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            star.rectTransform.anchoredPosition = new Vector2(0, -CorniceH / 2 - 44 * 0.12f);
        }

        // per board: the rows' cells, filled by PaintBoards
        class BoardCells
        {
            public Text[] Name = new Text[Boards.Rows], CivName = new Text[Boards.Rows], Score = new Text[Boards.Rows];
            public Image[] Flag = new Image[Boards.Rows], You = new Image[Boards.Rows];
            public Text Note;
            public RectTransform Body;
        }
        readonly BoardCells[] cells = new BoardCells[2];

        void Bay(bool ranked)
        {
            float a0 = ranked ? 0.08f : 0.64f, a1 = a0 + 0.28f;
            float width = Mathf.Max(Boot.RefW, root.rect.width > 0 ? root.rect.width : Boot.RefW) * 0.28f;
            const float Col = 12, Plinth = 20, Arch = 62;
            var bay = Ui.Rect(ranked ? "RankedBoard" : "AchievementBoard", root);
            bay.Place(new Vector2(a0, 1), new Vector2(a1, 1), new Vector2(0.5f, 1), new Vector2(0, -BayTop), new Vector2(0, BayH));

            var drop = Ui.Image(bay, "Shadow", new Color(0, 0, 0, 0.55f), GlowSprite);
            drop.type = Image.Type.Sliced;
            drop.rectTransform.Fill(-16, -4, -16, -28);
            var stone = Win.Tiled(bay, "Stone", Win.StoneTile, Theme.Hex("#6b6470"));
            stone.rectTransform.Fill();
            var dim = Ui.Image(bay, "Dim", Color.white, Theme.Gradient(true, 0, new Color(0.165f, 0.149f, 0.133f, 0.55f), new Color(0.063f, 0.055f, 0.047f, 0.72f)));
            dim.rectTransform.Fill();
            // the plinth along the bottom, a light edge on its top
            var plinth = Ui.Image(bay, "Plinth", Color.white, Theme.Gradient(true, 0, Theme.Hex("#8c6032"), Theme.Hex("#4a3119"), Theme.Hex("#24180c")));
            plinth.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, Plinth));
            var lip = Ui.Image(plinth.transform, "Lip", Theme.Hex("#e7bf7c"));
            lip.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 1));

            // the arched niche between the columns
            var niche = Ui.Image(bay, "Niche", Color.white, NicheSprite(Mathf.RoundToInt(width - 2 * Col), Arch));
            niche.type = Image.Type.Sliced;
            niche.pixelsPerUnitMultiplier = 2;
            niche.rectTransform.Fill(Col, 3, Col, Plinth);
            // thin bronze columns on both sides, standing on the plinth
            foreach (bool left in new[] { true, false })
            {
                var col = Ui.Image(bay, left ? "ColumnLeft" : "ColumnRight", Color.white, Theme.Gradient(false, 0,
                    Theme.Hex("#3a2410"), Theme.Hex("#a8733a"), Theme.Hex("#f1cf8a"), Theme.Hex("#c38d4b"), Theme.Hex("#6d4520"), Theme.Hex("#2e1c0c")));
                col.rectTransform.Place(new Vector2(left ? 0 : 1, 0), new Vector2(left ? 0 : 1, 1), new Vector2(left ? 0 : 1, 0.5f), new Vector2(0, Plinth / 2), new Vector2(Col, -Plinth));
                var o = col.gameObject.AddComponent<Outline>();
                o.effectColor = new Color(0, 0, 0, 0.55f); o.effectDistance = new Vector2(1, -1);
                foreach (bool top in new[] { true, false })
                {
                    var cap = Ui.Image(col.transform, "Cap", Theme.Hex("#f2d08e"));
                    cap.rectTransform.Place(new Vector2(0, top ? 1 : 0), new Vector2(1, top ? 1 : 0), new Vector2(0.5f, top ? 1 : 0), Vector2.zero, new Vector2(0, 3));
                    var ring = Ui.Image(col.transform, "Ring", Theme.Hex("#7a5228"));
                    ring.rectTransform.Place(new Vector2(0, top ? 1 : 0), new Vector2(1, top ? 1 : 0), new Vector2(0.5f, top ? 1 : 0), new Vector2(0, top ? -3 : 3), new Vector2(0, 3));
                }
            }
            // the keystone gem at the top of the arch
            var key = Ui.Image(bay, "Key", Color.white, Gem);
            key.rectTransform.At(0, 3 + 24 * 0.4f, 24, 24, 0.5f, 1);

            // the pennant hangs from the cornice outside the column
            float pw = Mathf.Clamp(0.054f * Mathf.Max(Boot.RefW, root.rect.width), 46, 104);
            var pennant = Ui.Picture(bay, "Pennant", Theme.Art(ranked ? "Ui/banner-ranked" : "Ui/banner-achievement"));
            pennant.rectTransform.Place(new Vector2(ranked ? 0 : 1, 1), new Vector2(ranked ? 0 : 1, 1), new Vector2(ranked ? 1 : 0, 1), new Vector2(ranked ? -2 : 2, -5), new Vector2(pw, pw * 930f / 342f));
            var ps = pennant.gameObject.AddComponent<Shadow>();
            ps.effectColor = new Color(0, 0, 0, 0.55f); ps.effectDistance = new Vector2(0, -12);

            // inside: the title over a diamond rule, the column names, ten rows; a note in the middle when it is empty
            var body = Ui.Rect("Table", niche.transform);
            body.Fill(21, Arch * 0.42f, 21, 8);
            var c = cells[ranked ? 0 : 1] = new BoardCells { Body = body };
            var title = Ui.Label(body, "Title", Ui.Track(Lang.Upper(Lang.T(ranked ? "Ranked" : "Achievement")), 0.22f), Theme.Display, 23, BoardGold, TextAnchor.MiddleCenter);
            title.horizontalOverflow = HorizontalWrapMode.Overflow;
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 28));
            Shade(title, 0.85f, 3);
            var glow = title.gameObject.AddComponent<Outline>();
            glow.effectColor = new Color(0.95f, 0.7f, 0.35f, 0.18f); glow.effectDistance = new Vector2(1.5f, -1.5f);
            var rule = Ui.Image(body, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.87f, 0.71f, 0.44f, 0), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0)));
            rule.rectTransform.Place(new Vector2(0.21f, 1), new Vector2(0.79f, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -33), new Vector2(0, 1));
            var dia = Ui.Image(body, "Diamond", Theme.Hex("#ecc67e"), Diamond);
            dia.rectTransform.At(0, -33, 8, 8, 0.5f, 1);
            dia.rectTransform.pivot = new Vector2(0.5f, 0.5f);

            // columns: # 9 %, player 43 %, civilization 33 %, score 15 % (right-aligned)
            float[] cut = { 0, 0.09f, 0.52f, 0.85f, 1 };
            string[] heads = { "#", Lang.T("Player"), Lang.T("Civ"), Lang.T(ranked ? "MMR" : "Pts") };
            const float HeadY = -47, HeadH = 18;
            for (int k = 0; k < 4; k++)
            {
                var h = Ui.Label(body, "Head" + k, Ui.Track(Lang.Upper(heads[k]), 0.16f), Theme.Display, 12, k == 0 ? new Color(0.95f, 0.81f, 0.53f, 0.9f) : new Color(0.93f, 0.86f, 0.73f, 0.82f), k == 3 ? TextAnchor.MiddleRight : TextAnchor.MiddleLeft);
                h.horizontalOverflow = HorizontalWrapMode.Overflow;
                h.rectTransform.Place(new Vector2(cut[k], 1), new Vector2(cut[k + 1], 1), new Vector2(0.5f, 1), new Vector2(0, HeadY), new Vector2(k == 3 ? 0 : -4, HeadH));
            }
            var headLine = Ui.Image(body, "HeadRule", new Color(0.85f, 0.68f, 0.42f, 0.4f));
            headLine.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, HeadY - HeadH - 4), new Vector2(0, 1));
            float rowsTop = -HeadY + HeadH + 5, rowH = (BayH - 3 - Plinth - Arch * 0.42f - 8 - rowsTop) / Boards.Rows;
            for (int r = 0; r < Boards.Rows; r++)
            {
                var row = Ui.Rect("Row" + r, body);
                row.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -rowsTop - r * rowH), new Vector2(0, rowH));
                var you = Ui.Image(row, "You", Color.white, Theme.Gradient(true, 0, new Color(1, 0.82f, 0.51f, 0.17f), new Color(0.9f, 0.67f, 0.31f, 0.1f)));
                you.rectTransform.Fill(-3, 0, -3, 0);
                var yo = you.gameObject.AddComponent<Outline>();
                yo.effectColor = new Color(1, 0.77f, 0.43f, 0.75f); yo.effectDistance = new Vector2(1, -1);
                you.enabled = false;
                c.You[r] = you;
                if (r < Boards.Rows - 1)
                {
                    var sep = Ui.Image(row, "Line", new Color(0.75f, 0.8f, 0.89f, 0.1f));
                    sep.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 1));
                }
                var rank = Ui.Label(row, "Rank", (r + 1).ToString(), Theme.Name, 16, new Color(0.95f, 0.81f, 0.53f, 0.9f), TextAnchor.MiddleLeft);
                rank.rectTransform.Place(new Vector2(cut[0], 0), new Vector2(cut[1], 1), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
                Shade(rank, 0.85f, 2);
                var nm = Ui.Label(row, "Name", "", Theme.Name, 16, WIvory, TextAnchor.MiddleLeft);
                nm.horizontalOverflow = HorizontalWrapMode.Wrap; nm.verticalOverflow = VerticalWrapMode.Truncate;
                nm.rectTransform.Place(new Vector2(cut[1], 0), new Vector2(cut[2], 1), new Vector2(0.5f, 0.5f), new Vector2(-4, 0), new Vector2(-8, 0));
                Shade(nm, 0.85f, 2);
                c.Name[r] = nm;
                var cell = Ui.Rect("Civ", row);
                cell.Place(new Vector2(cut[2], 0), new Vector2(cut[3], 1), new Vector2(0.5f, 0.5f), new Vector2(-3, 0), new Vector2(-6, 0));
                var fl = Ui.Picture(cell, "Flag", null);
                fl.rectTransform.At(0, 0, 20, 20, 0, 0.5f);
                fl.enabled = false;
                c.Flag[r] = fl;
                var cn = Ui.Label(cell, "Name", "", Theme.Name, 15, Theme.Hex("#e6d8bd"), TextAnchor.MiddleLeft);
                cn.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 0.5f), new Vector2(27, 0), new Vector2(-27, 0));
                Shade(cn, 0.85f, 2);
                c.CivName[r] = cn;
                var sc = Ui.Label(row, "Score", "", Theme.Name, 16, WIvory, TextAnchor.MiddleRight);
                sc.rectTransform.Place(new Vector2(cut[3], 0), new Vector2(cut[4], 1), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
                Shade(sc, 0.85f, 2);
                c.Score[r] = sc;
            }
            var note = Ui.Label(niche.transform, "Note", "", Theme.Name, 15, new Color(0.91f, 0.84f, 0.69f, 0.8f), TextAnchor.MiddleCenter, FontStyle.Italic);
            note.rectTransform.Place(new Vector2(0, 0.42f), new Vector2(1, 0.42f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(-36, 44));
            c.Note = note;
        }

        // ───────── the leaderboards' data ─────────
        /// <summary>The last boards the server sent (kept across menu visits, as the web game keeps them).</summary>
        static Boards boards;
        static int menuBuild;
        float nextBoards;
        const float BoardRefresh = 20f;

        async void RefreshBoards(bool first = false)
        {
            nextBoards = Time.unscaledTime + BoardRefresh;
            int build = first ? ++menuBuild : menuBuild;
            if (!Net.Configured) { PaintBoards("offline"); return; }
            if (first && boards == null) PaintBoards("loading");
            else if (first) PaintBoards("ready");
            await Net.Client.ReportAchievementPoints(Store.Profile.progress.achievementPoints);
            var b = await Net.Client.Leaderboard();
            if (build != menuBuild || root == null || cells[0] == null) return;
            if (b != null) boards = b;
            PaintBoards(b != null ? "ready" : "offline");
        }

        public override void Tick()
        {
            if (!Compact && cells[0] != null && Time.unscaledTime >= nextBoards) RefreshBoards();
        }

        /// <summary>Writes the rows (the server's order, ten at most); an unknown civilization leaves its cell empty.</summary>
        void PaintBoards(string state)
        {
            for (int k = 0; k < 2; k++)
            {
                var c = cells[k];
                if (c == null) continue;
                var rows = boards == null ? new List<BoardRow>() : k == 0 ? boards.Ranked : boards.Achievement;
                for (int r = 0; r < Boards.Rows; r++)
                {
                    var row = r < rows.Count ? rows[r] : null;
                    var civ = row == null ? null : System.Array.Find(Catalog.Civs, d => d.Key == row.Civ);
                    c.Name[r].text = row == null ? "" : Clean(row.Name);
                    c.Score[r].text = row == null ? "" : row.Score.ToString(System.Globalization.CultureInfo.InvariantCulture);
                    c.CivName[r].text = civ == null ? "" : Lang.T(civ.Name);
                    c.Flag[r].sprite = civ == null ? null : Theme.Emblem(civ.Id);
                    c.Flag[r].enabled = civ != null;
                    c.You[r].enabled = k == 0 && row != null && row.You;
                }
                c.Note.text = rows.Count > 0 ? "" : Lang.T(state == "loading" ? "Loading the leaderboard…" : state == "offline" ? "The leaderboard cannot be reached right now." : "No players on this board yet.");
                float fade = state == "loading" ? 0.5f : 1;
                for (int r = 0; r < Boards.Rows; r++) foreach (Graphic g in new Graphic[] { c.Name[r], c.Score[r], c.CivName[r], c.Flag[r] }) { var col = g.color; col.a = fade; g.color = col; }
            }
        }

        /// <summary>A board name as the web shows it: control characters out, spaces folded, at most 18 letters.</summary>
        static string Clean(string s)
        {
            var sb = new System.Text.StringBuilder();
            bool space = false;
            foreach (var ch in s ?? "")
            {
                if (char.IsControl(ch)) continue;
                if (char.IsWhiteSpace(ch)) { space = sb.Length > 0; continue; }
                if (space) { sb.Append(' '); space = false; }
                sb.Append(ch);
            }
            var t = sb.ToString();
            return t.Length > 18 ? t.Substring(0, 18) : t;
        }

        // ───────── the bottom menu ─────────
        void DeskDock()
        {
            var dock = Win.Tiled(root, "Dock", Win.StoneTile, Theme.Hex("#8a8290"), true);
            dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, DockH));
            var lift = Ui.Image(root, "DockShadow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), new Color(0, 0, 0, 0.45f)));
            lift.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, DockH), new Vector2(0, 26));
            lift.transform.SetSiblingIndex(dock.transform.GetSiblingIndex());
            var tint = Ui.Image(dock.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(1, 0.94f, 0.82f, 0.05f), new Color(0, 0, 0, 0.25f)));
            tint.rectTransform.Fill();
            var edge = Ui.Image(dock.transform, "Edge", Theme.Hex("#1c1612"));
            edge.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 1));
            var gold = Ui.Image(dock.transform, "GoldRule", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#d8b46c"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0)));
            gold.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 2));
            dock.Bleed();
            var gem = Ui.Image(dock.transform, "Gem", Color.white, Diamond);
            gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(16, 16));

            // row 1: the sunken well holding the modes (or the ranked record)
            var well = Win.Well(dock.transform, "Modes");
            well.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -16), new Vector2(-2 * DockPad, ModesH));
            modesBody = Ui.Rect("Body", well.transform);
            modesBody.Fill(6, 6, 6, 6);

            // row 2: Profile · PLAY · Settings
            var band = Ui.Rect("Band", dock.transform);
            band.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 12), new Vector2(-2 * DockPad, BandH));
            float[] f = { 1 / 3.2f, 1.2f / 3.2f, 1 / 3.2f };
            var slots = Columns(band, f, 34);
            BandPlate(slots[0], Lang.T("Profile"), "user", false, () => app.Show(ScreenId.Profile));
            mainSlot = slots[1];
            BandPlate(slots[2], Lang.T("Settings"), "settings", false, () => app.Show(ScreenId.Settings));
        }

        /// <summary>Slots across a row with the given width shares and an even gap between them.</summary>
        static RectTransform[] Columns(RectTransform parent, float[] share, float gap)
        {
            var slots = new RectTransform[share.Length];
            float total = (share.Length - 1) * gap, cum = 0;
            for (int i = 0; i < share.Length; i++)
            {
                var s = Ui.Rect("Slot" + i, parent);
                s.anchorMin = new Vector2(cum, 0); s.anchorMax = new Vector2(cum + share[i], 1);
                s.pivot = new Vector2(0.5f, 0.5f);
                s.offsetMin = new Vector2(i * gap - cum * total, 0);
                s.offsetMax = new Vector2(i * gap - (cum + share[i]) * total, 0);
                cum += share[i];
                slots[i] = s;
            }
            return slots;
        }

        /// <summary>A window plate (stone, or brushed gold) filling its slot; the border is drawn at `edge` units.</summary>
        static Image PlateIn(RectTransform slot, bool gold, float edge)
        {
            var plate = Ui.Image(slot, "Plate", Color.white, gold ? Win.PlateGold : Win.PlateDark, true);
            plate.type = Image.Type.Sliced;
            plate.pixelsPerUnitMultiplier = 16f / edge;
            plate.rectTransform.Fill();
            return plate;
        }

        static Button Press(Image plate, UnityEngine.Events.UnityAction act)
        {
            var b = plate.gameObject.AddComponent<Button>();
            b.targetGraphic = plate;
            var c = b.colors; c.highlightedColor = new Color(1.14f, 1.14f, 1.14f); c.pressedColor = new Color(0.92f, 0.92f, 0.92f); c.colorMultiplier = 1.2f; c.fadeDuration = 0.12f; b.colors = c;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return b;
        }

        /// <summary>An icon and spaced capitals centred together on a plate.</summary>
        static void IconLabel(Transform plate, string iconName, string label, Font font, int size, float track, float iconSize, float gap, Color ink, Color iconInk, bool gold)
        {
            var text = Ui.Label(plate, "Label", Ui.Track(Lang.Upper(label), track), font, size, ink, TextAnchor.MiddleLeft);
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            if (gold) Shade(text, 0.45f, 1, new Color(1, 0.89f, 0.67f)); else Shade(text, 0.8f, 2);
            float tw = text.preferredWidth, total = iconSize + gap + tw;
            var icon = Ui.Picture(plate, "Icon", Theme.Icon(iconName));
            icon.color = iconInk;
            icon.rectTransform.At(-total / 2 + iconSize / 2, 0, iconSize, iconSize);
            text.rectTransform.At(-total / 2 + iconSize + gap + tw / 2, 0, tw + 4, size * 1.6f);
        }

        void BandPlate(RectTransform slot, string label, string iconName, bool gold, UnityEngine.Events.UnityAction act)
        {
            var plate = PlateIn(slot, gold, 13);
            Press(plate, act);
            IconLabel(plate.transform, iconName, label, Theme.Display, 16, 0.18f, 17, 12, PlateText, WGold, false);
        }

        /// <summary>Fills the well for the open tab and sets the gold plate; the dock frame and the band stay.</summary>
        void PaintTab()
        {
            if (modesBody == null) return;
            tabPlay.color = rankedTab ? WMuted : WGoldHi;
            tabRanked.color = rankedTab ? WGoldHi : WMuted;
            tabPlay.transform.Find("Underline").gameObject.SetActive(!rankedTab);
            tabRanked.transform.Find("Underline").gameObject.SetActive(rankedTab);
            Ui.Clear(modesBody);
            Ui.Clear(mainSlot);
            if (rankedTab)
            {
                RankedRecord(modesBody);
                MainPlate(Lang.T("Find Match"), () => { LobbyScreen.Kind = LobbyKind.Queue; LobbyScreen.AutoSearch = true; app.Show(ScreenId.Lobby); });
            }
            else
            {
                PaintModes();
                MainPlate(Lang.T("Play"), () => OpenMode(playMode));
            }
        }

        void PaintModes()
        {
            Ui.Clear(modesBody);
            var share = new float[Modes.Length];
            for (int i = 0; i < share.Length; i++) share[i] = 1f / share.Length;
            var slots = Columns(modesBody, share, 8);
            for (int i = 0; i < Modes.Length; i++) ModePlate(slots[i], i);
        }

        void ModePlate(RectTransform slot, int i)
        {
            var m = Modes[i];
            bool sel = i == playMode;
            var plate = PlateIn(slot, sel, 12);
            IconLabel(plate.transform, m.icon, Lang.T(m.title), Theme.Display, 14, 0.16f, 22, 10, sel ? PlateInk : PlateText, sel ? Theme.Hex("#3a250c") : WGold, sel);
            int idx = i;
            Press(plate, () =>
            {
                // one click selects the mode, a second within 0.4 s (a double click or tap) starts it
                bool twice = lastClickMode == idx && Time.unscaledTime - lastClick < 0.4f;
                lastClick = Time.unscaledTime; lastClickMode = idx;
                if (twice) { OpenMode(idx); return; }
                if (playMode == idx) return;
                playMode = idx;
                PaintModes();
            });
        }

        /// <summary>The gold plate in the middle of the band: PLAY or Find Match, with a soft glow around it.</summary>
        void MainPlate(string label, UnityEngine.Events.UnityAction act)
        {
            var glow = Ui.Image(mainSlot, "Glow", new Color(0.91f, 0.71f, 0.35f, 0.35f), GlowSprite);
            glow.type = Image.Type.Sliced;
            glow.rectTransform.Fill(-14, -14, -14, -14);
            var plate = PlateIn(mainSlot, true, 13);
            Press(plate, act);
            IconLabel(plate.transform, "play", label, Theme.Display, 32, 0.22f, 18, 22, PlateInk, PlateInk, true);
        }

        // ───────── ranked record ─────────
        /// <summary>The Ranked tab in the well, on one line: MMR · Wins | Losses | Win rate · a note when needed.</summary>
        void RankedRecord(RectTransform body)
        {
            var p = Store.Profile;
            // the server's numbers when connected, else the last known record
            int mmr = 0, wins = 0, losses = 0, draws = 0, games = 0;
            bool has = false, record = false;
            if (Net.Rating != null) { var r = Net.Rating; mmr = r.Mmr; games = r.Games; record = r.HasRecord; wins = r.Wins; losses = r.Losses; draws = r.Draws; has = true; }
            else if (p.progress.hasRating) { var r = p.progress.rating; mmr = r.mmr; games = r.games; record = r.hasRecord; wins = r.wins; losses = r.losses; draws = r.draws; has = true; }
            bool live = Net.Configured && Net.Rating != null, loading = Net.Configured && Net.Rating == null && !has;
            const string dash = "–";
            string note = loading ? Lang.T("Loading your ranked record…")
                : !live && !has ? Lang.T("The ranked server cannot be reached right now.")
                : games == 0 ? Lang.T("No ranked games yet – Find Match starts your first rated game.")
                : !live ? Lang.T("Offline – showing your last known record.") : "";
            bool showRecord = has && record && games > 0;
            int played = wins + losses + draws;
            string rate = played > 0 ? (System.Math.Round(1000.0 * wins / played) / 10).ToString(System.Globalization.CultureInfo.InvariantCulture) + "%" : dash;
            string[] heads = { Lang.T("Wins"), Lang.T("Losses"), Lang.T("Win Rate") };
            string[] vals = { showRecord ? wins.ToString() : loading || !has ? dash : "0", showRecord ? losses.ToString() : loading || !has ? dash : "0", showRecord ? rate : dash };

            var group = Ui.Rect("Ranked", body);
            // MMR: a small label and the number
            var lab = Ui.Label(group, "RatingLabel", Ui.Track(Lang.Upper(Lang.T("MMR")), 0.18f), Theme.Display, 11, Theme.Hex("#e9d9b8"), TextAnchor.MiddleLeft);
            lab.horizontalOverflow = HorizontalWrapMode.Overflow;
            var val = Ui.Label(group, "Rating", loading ? "…" : has ? mmr.ToString() : dash, Theme.Name, 32, Amber, TextAnchor.MiddleLeft);
            val.horizontalOverflow = HorizontalWrapMode.Overflow;
            Shade(val, 0.5f, 2);
            float labW = lab.preferredWidth + 2, valW = val.preferredWidth + 4, ratingW = labW + 12 + valW;
            // the record: three cells with hairlines between them
            const float StatsW = 520, CellW = StatsW / 3;
            var noteText = Ui.Label(group, "Note", note, Theme.Name, 14, Theme.Hex("#f1e2c2"), TextAnchor.MiddleLeft);
            noteText.horizontalOverflow = HorizontalWrapMode.Overflow;
            float noteW = note.Length > 0 ? Mathf.Min(560, noteText.preferredWidth + 4) : 0, gap = 36;
            float total = ratingW + gap + StatsW + (noteW > 0 ? gap + noteW : 0), x = -total / 2;
            lab.rectTransform.At(x + labW / 2, -3, labW, 16);
            val.rectTransform.At(x + labW + 12 + valW / 2, 0, valW, 40);
            x += ratingW + gap;
            for (int i = 0; i < 3; i++)
            {
                var h = Ui.Label(group, "Head" + i, Ui.Track(Lang.Upper(heads[i]), 0.18f), Theme.Display, 11, Theme.Hex("#e3d2b0"), TextAnchor.MiddleLeft);
                h.horizontalOverflow = HorizontalWrapMode.Overflow;
                var v = Ui.Label(group, "Value" + i, vals[i], Theme.Display, 21, WIvory, TextAnchor.MiddleLeft);
                v.horizontalOverflow = HorizontalWrapMode.Overflow;
                float hw = h.preferredWidth + 2, vw = v.preferredWidth + 2, cw = hw + 10 + vw, cx = x + i * CellW + (CellW - cw) / 2;
                h.rectTransform.At(cx + hw / 2, -1, hw, 16);
                v.rectTransform.At(cx + hw + 10 + vw / 2, 0, vw, 28);
                if (i > 0)
                {
                    var sep = Ui.Image(group, "Sep" + i, new Color(1, 0.82f, 0.54f, 0.35f));
                    sep.rectTransform.At(x + i * CellW, 0, 1, 22);
                }
            }
            x += StatsW + gap;
            noteText.rectTransform.At(x + noteW / 2, 0, noteW, 24);
            noteText.enabled = noteW > 0;
        }

        // ───────── small parts ─────────
        static void Shade(Text t, float alpha, float drop, Color? color = null)
        {
            var c = color ?? Color.black;
            var s = t.gameObject.AddComponent<Shadow>();
            s.effectColor = new Color(c.r, c.g, c.b, alpha);
            s.effectDistance = new Vector2(0, -drop / 2);
        }

        static Sprite glowSprite, starSprite, diamondSprite, gemSprite, chevronDown, chevronUp;
        static readonly Dictionary<string, Sprite> niches = new Dictionary<string, Sprite>();

        /// <summary>A texture drawn per pixel with S × S samples: `shade(x, y)` gives the colour at a point (y from the top).</summary>
        static Sprite Draw(int w, int h, System.Func<float, float, Color> shade, float ppu = 100, Vector4 border = default, int S = 4)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            var px = new Color[w * h];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    float r = 0, g = 0, b = 0, a = 0;
                    for (int sy = 0; sy < S; sy++)
                        for (int sx = 0; sx < S; sx++)
                        {
                            var c = shade(x + (sx + 0.5f) / S, y + (sy + 0.5f) / S);
                            r += c.r * c.a; g += c.g * c.a; b += c.b * c.a; a += c.a;
                        }
                    px[(h - 1 - y) * w + x] = a > 0 ? new Color(r / a, g / a, b / a, a / (S * S)) : new Color(0, 0, 0, 0);
                }
            tex.SetPixels(px);
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), ppu, 0, SpriteMeshType.FullRect, border);
        }

        /// <summary>The bay's niche: a low elliptical arch over slate blue, a bronze rim, a dark band, a gold hairline, a fainter
        /// hairline 10 units in (open at the bottom) and soft shading inside. Drawn at twice the size; sliced so only the
        /// straight middle stretches with the height.</summary>
        static Sprite NicheSprite(int width, float arch)
        {
            string key = width + "x" + arch;
            if (niches.TryGetValue(key, out var cached) && cached != null) return cached;
            const float K = 2;   // texture pixels per unit
            float W = width, top = arch + 30, bottom = 16, H = top + bottom + 4;
            var fillTop = new Color(0.118f, 0.18f, 0.267f, 0.86f); var fillMid = new Color(0.078f, 0.122f, 0.188f, 0.88f);
            // the arch shape shrunk by d on every side: its top edge at x, and whether a point is inside it
            float TopY(float x, float d)
            {
                float rx = W / 2 - d, ry = arch - d, u = (x - W / 2) / rx;
                if (x < d || x > W - d || u * u > 1) return float.MaxValue;
                return d + ry - ry * Mathf.Sqrt(1 - u * u);
            }
            bool Inside(float x, float y, float d) => y >= TopY(x, d) && y <= H - d;
            var gold = new Color(0.886f, 0.729f, 0.455f, 1);
            var s = Draw(Mathf.RoundToInt(W * K), Mathf.RoundToInt(H * K), (px, py) =>
            {
                float x = px / K, y = py / K;
                if (!Inside(x, y, 0)) return new Color(0, 0, 0, 0);
                if (!Inside(x, y, 2)) return Theme.Hex("#c08a48");
                if (!Inside(x, y, 6)) return Theme.Hex("#2b2219");
                var fill = Color.Lerp(fillTop, fillMid, Mathf.Clamp01(y / (top + 20)));
                // inner shading from the top edge (16 deep, 24 soft) and from the bottom (6 deep, 12 soft)
                float dTop = y - TopY(x, 7), dBottom = H - 7 - y;
                float shade = Mathf.Max(0.42f * Mathf.Clamp01(1 - (dTop - 16) / 24f), 0.3f * Mathf.Clamp01(1 - (dBottom - 6) / 12f));
                fill = Color.Lerp(fill, new Color(0, 0, 0, fill.a), shade * 0.85f);
                if (!Inside(x, y, 7)) return Color.Lerp(fill, gold, 0.55f);
                // the fainter hairline 10 units in, open at the bottom
                if (!Inside(x, y, 11) && y < H - 11) return Color.Lerp(fill, gold, 0.22f);
                return fill;
            }, 100, new Vector4(0, bottom * K, 0, top * K), 2);
            niches[key] = s;
            return s;
        }

        /// <summary>The cornice star: four long rays and a soft warm glow.</summary>
        static Sprite Star => starSprite != null ? starSprite : starSprite = Draw(88, 88, (x, y) =>
        {
            float dx = (x - 44) / 44, dy = (y - 44) / 44, r = Mathf.Sqrt(dx * dx + dy * dy);
            float ray = Mathf.Max(Mathf.Clamp01(1 - Mathf.Abs(dx) / (0.16f * (1 - Mathf.Abs(dy)) + 0.001f)) * (1 - Mathf.Abs(dy)),
                Mathf.Clamp01(1 - Mathf.Abs(dy) / (0.16f * (1 - Mathf.Abs(dx)) + 0.001f)) * (1 - Mathf.Abs(dx)));
            float glow = Mathf.Clamp01(1 - r / 0.55f);
            float a = Mathf.Clamp01(Mathf.Max(ray * 1.4f, glow * glow * 0.9f));
            var c = Color.Lerp(Theme.Hex("#f3c47a"), Theme.Hex("#fff6d8"), Mathf.Clamp01(1 - r * 2.2f));
            c.a = a;
            return c;
        });

        /// <summary>The windows' diamond (w-gem): a small gold lozenge with a glow.</summary>
        static Sprite Diamond => diamondSprite != null ? diamondSprite : diamondSprite = Draw(32, 32, (x, y) =>
        {
            float dx = Mathf.Abs(x - 16) / 16, dy = Mathf.Abs(y - 16) / 16, d = dx + dy;
            if (d > 1) return new Color(0.94f, 0.77f, 0.38f, Mathf.Clamp01(1.25f - d) * 0.6f);
            float t = Mathf.Clamp01(((x - 16) + (y - 16)) / 32 + 0.5f);
            var c = t < 0.6f ? Color.Lerp(Theme.Hex("#fff0bf"), Theme.Hex("#c3923d"), t / 0.6f) : Color.Lerp(Theme.Hex("#c3923d"), Theme.Hex("#7d5a1c"), (t - 0.6f) / 0.4f);
            c.a = Mathf.Clamp01((1 - d) * 16);
            return c;
        });

        /// <summary>The keystone: a round gold gem with a bright core.</summary>
        static Sprite Gem => gemSprite != null ? gemSprite : gemSprite = Draw(48, 48, (x, y) =>
        {
            float r = Mathf.Sqrt((x - 24) * (x - 24) + (y - 24) * (y - 24)) / 24;
            if (r > 1) return new Color(0, 0, 0, 0);
            var c = r < 0.14f ? Theme.Hex("#fff3cc") : r < 0.6f ? Color.Lerp(Theme.Hex("#fff3cc"), Theme.Hex("#e6b562"), (r - 0.14f) / 0.46f) : Color.Lerp(Theme.Hex("#e6b562"), Theme.Hex("#8a5a22"), (r - 0.6f) / 0.4f);
            c.a = Mathf.Clamp01((1 - r) * 12);
            return c;
        });

        /// <summary>A small chevron (open: pointing up).</summary>
        static Sprite Chevron(bool up)
        {
            if (up && chevronUp != null) return chevronUp;
            if (!up && chevronDown != null) return chevronDown;
            var s = Draw(32, 32, (x, y) =>
            {
                float yy = up ? 32 - y : y;   // down: a V
                float cx = Mathf.Abs(x - 16);   // the V's arms rise 0.75 per unit out
                float d = Mathf.Abs(yy - (24 - cx * 0.75f - 2));
                bool arm = cx <= 12 && d <= 2.2f;
                return new Color(1, 1, 1, arm ? 1 : 0);
            });
            if (up) chevronUp = s; else chevronDown = s;
            return s;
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
