// Main menu, first-time profile setup and match setup.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class MenuScreen : ScreenBase
    {
        // The panoramic menu (same layout as the web menu): a thin top bar (pawn mark, Play tab, player,
        // exit), the hall painting across the upper two thirds, and a stone dock below with a crown cap,
        // five mode cards, PLAY in the centre, Profile on the left and the civilization chip above Settings.
        static readonly Color Ivory = Theme.Hex("#f1e8d6"), Parchment = Theme.Hex("#e4d9c3"), GoldHi = Theme.Hex("#e6c98d");
        internal static readonly Dictionary<Civ, string> Born = new Dictionary<Civ, string>
        {
            { Civ.Turkish, "Born of the Steppe." }, { Civ.Japanese, "Born of the Rising Sun." },
            { Civ.Egyptian, "Born of the Nile." }, { Civ.Roman, "Born of the Seven Hills." },
        };

        const float BarH = 64, DockH = 372;

        // the five modes, in the order of the web menu; playing a friend needs the game server (Settings → Online server)
        static readonly (string title, string sub, string icon, bool open)[] Modes =
        {
            ("Play vs Computer", "Challenge the computer", "play", true),
            ("Local Match", "Two players on one device", "swap", true),
            ("Play a Friend", "Invite a friend to a private match", "user", true),
            ("Lessons", "Learn the rules, starting with castling", "bulb", true),
            ("Custom Position", "Set up the board and play without rewards", "edit", true),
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
            if (Compact) BuildCompact(p);
            else BuildRegular(p);
            // online: refresh the rating; a game still running on the server can be resumed
            if (Net.Configured)
            {
                Net.Client.Welcome += OnWelcome;
                Net.Connect();
            }
        }

        void BuildRegular(Profile p)
        {
            var low = Ui.Image(root, "LowShade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), new Color(0.047f, 0.04f, 0.04f, 0.55f)));
            low.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, DockH - 40), new Vector2(0, 220));
            BuildTopBar(p);
            BuildDock(p);
        }

        // ───────── phone layout (unity/PHONE-LAYOUT.md): 72-tall bar, large mode cards, PLAY above them ─────────
        void BuildCompact(Profile p)
        {
            const float W = Boot.CompactW, Bar = L.Touch;
            var bar = Ui.Image(root, "TopBar", Color.white, Theme.Gradient(true, 0, Theme.Hex("#0b0c10", 0.92f), Theme.Hex("#14151b", 0.86f)));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, Bar));
            bar.Bleed();
            var mark = Ui.Picture(bar.transform, "Mark", Theme.Art("Ui/pawn-mark"));
            mark.preserveAspect = true;
            mark.rectTransform.At(L.Gutter, 0, 56, 56, 0, 0.5f);
            Tab(bar.rectTransform, "TabPlay", Lang.T("Play"), 80, true, null);
            Tab(bar.rectTransform, "TabRanked", Lang.T("Ranked"), 240, false, () => { LobbyScreen.Kind = LobbyKind.Queue; app.Show(ScreenId.Lobby); });

            // player chip (opens the profile), settings, exit
            float right = -L.Gutter;
            if (HasQuit)
            {
                var quit = Phone.IconButton(bar.transform, "Exit", "exit", Lang.T("Quit"), () =>
                {
                    if (Application.platform == RuntimePlatform.WebGLPlayer) app.Toast(Lang.T("To leave the game, close this browser tab."));
                    else app.Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
                }, 64);
                quit.GetComponent<RectTransform>().At(right, 0, 64, 64, 1, 0.5f);
                right -= 76;
            }
            var set = Phone.IconButton(bar.transform, "Settings", "settings", Lang.T("Settings"), () => app.Show(ScreenId.Settings), 64);
            set.GetComponent<RectTransform>().At(right, 0, 64, 64, 1, 0.5f);
            right -= 80;
            var chip = Ui.Image(bar.transform, "Player", new Color(0, 0, 0, 0.001f), null, true);
            chip.rectTransform.At(right, 0, 380, 64, 1, 0.5f);
            Medallion(chip.transform, "Avatar", Theme.Avatar(p.Civ, p.avatar), 56).At(-4, 0, 56, 56, 1, 0.5f);
            var pn = Ui.Label(chip.transform, "Name", p.DisplayName, Theme.Name, L.Body, Ivory, TextAnchor.MiddleRight, FontStyle.Bold);
            pn.rectTransform.At(-72, 12, 300, 30, 1, 0.5f);
            var lv = Ui.Label(chip.transform, "Level", Lang.F("Level {0}", p.Level), Theme.Name, L.Min, GoldHi, TextAnchor.MiddleRight);
            lv.rectTransform.At(-72, -16, 300, 24, 1, 0.5f);
            var cb = chip.gameObject.AddComponent<UnityEngine.UI.Button>();
            cb.targetGraphic = chip;
            cb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            // the dock: a row of five large mode cards, PLAY and Profile above them
            const float DockH = 300;
            var dock = Ui.Image(root, "Dock", Color.white, Theme.Gradient(true, 0, Theme.Hex("#2a2622", 0.9f), Theme.Hex("#16130f", 0.97f)), true);
            dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, DockH));
            dock.Bleed();
            var edge = Ui.Image(dock.transform, "Edge", Theme.Hex("#c9a35a", 0.55f));
            edge.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 2));
            float gap = 14, cw = (W - 2 * L.Gutter - (Modes.Length - 1) * gap) / Modes.Length, ch = 156;
            for (int i = 0; i < Modes.Length; i++)
            {
                var m = Modes[i];
                int idx = i;
                PhoneCard(dock.rectTransform, m.title, m.icon, m.open, i == 0, () => OpenMode(idx)).At(L.Gutter + i * (cw + gap), L.Gutter, cw, ch, 0, 0);
            }
            DockButton(dock.rectTransform, Lang.T("Play"), "play", true, () => OpenMode(0)).At(0, L.Gutter + ch + 16, 380, 96, 0.5f, 0);
            DockButton(dock.rectTransform, Lang.T("Profile"), "user", false, () => app.Show(ScreenId.Profile)).At(L.Gutter, L.Gutter + ch + 22, 300, 84, 0, 0);
            CivChip(dock.rectTransform, p).At(-L.Gutter, L.Gutter + ch + 30, 320, 72, 1, 0);
        }

        void Tab(RectTransform bar, string name, string text, float x, bool on, UnityEngine.Events.UnityAction act)
        {
            var t = Ui.Label(bar, name, Ui.Spaced(Lang.Upper(text), 1), Theme.Display, L.Body, on ? GoldHi : Theme.Hex("#e4d9c3", 0.75f), TextAnchor.MiddleCenter);
            t.rectTransform.At(x, 0, 150, L.Touch, 0, 0.5f);
            if (on)
            {
                var under = Ui.Image(t.transform, "Underline", Theme.Gold);
                under.rectTransform.Place(new Vector2(0.15f, 0), new Vector2(0.85f, 0), new Vector2(0.5f, 0), new Vector2(0, 4), new Vector2(0, 3));
            }
            if (act == null) return;
            t.raycastTarget = true;
            var b = t.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = t;
            Hover(b, Theme.Hex("#e4d9c3", 0.75f), GoldHi);
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
        }

        /// <summary>A phone mode card: a large icon and the title (no subtitle).</summary>
        RectTransform PhoneCard(RectTransform parent, string title, string iconName, bool open, bool selected, UnityEngine.Events.UnityAction act)
        {
            var card = Ui.Image(parent, title, selected ? Theme.Hex("#3a2d17") : Theme.Hex("#221f1b"), Theme.Rounded, true);
            var line = card.gameObject.AddComponent<UnityEngine.UI.Outline>();
            line.effectColor = selected ? Theme.Gold : Theme.Hex("#e4d9c3", 0.16f);
            line.effectDistance = selected ? new Vector2(2, -2) : new Vector2(1, -1);
            var ink = selected ? GoldHi : open ? Parchment : Theme.Hex("#e4d9c3", 0.45f);
            var icon = Ui.Picture(card.transform, "Icon", Theme.Icon(open ? iconName : "lock"));
            icon.color = ink;
            icon.rectTransform.At(0, -24, 48, 48, 0.5f, 1);
            var t = Ui.Label(card.transform, "Title", Lang.Upper(Lang.T(title)), Theme.Display, L.Small, ink, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, 18, 0, 64, 0.5f, 0);
            t.rectTransform.sizeDelta = new Vector2(-16, 64);
            t.rectTransform.anchorMin = new Vector2(0, 0); t.rectTransform.anchorMax = new Vector2(1, 0);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.resizeTextForBestFit = true; t.resizeTextMinSize = L.Min; t.resizeTextMaxSize = L.Small;
            var b = card.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = card;
            b.interactable = open;
            if (open) b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return card.rectTransform;
        }

        public override void Leave() { if (Net.Configured) Net.Client.Welcome -= OnWelcome; }

        void OnWelcome(PlayerInfo me, MatchView m, string queued, OnlineRating rating)
        {
            if (m == null || !m.Active || root == null) return;
            app.Confirm(Lang.T("Your online game is still running."), Lang.T("Return to match"), () => { Net.Live = m; app.Mode = MatchMode.Online; app.Show(ScreenId.Game); });
        }

        // ───────── top bar ─────────
        static bool HasQuit => Application.platform != RuntimePlatform.IPhonePlayer;

        void BuildTopBar(Profile p)
        {
            var bar = Ui.Image(root, "TopBar", Color.white, Theme.Gradient(true, 0, Theme.Hex("#0b0c10", 0.92f), Theme.Hex("#14151b", 0.86f)));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, BarH));
            bar.Bleed();
            var rule = Ui.Image(bar.transform, "Rule", Theme.Hex("#c9a35a", 0.35f));
            rule.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 1.5f));

            // the game's pawn mark (transparent surround, no frame) and name
            var mark = Ui.Picture(bar.transform, "Mark", Theme.Art("Ui/pawn-mark"));
            mark.preserveAspect = true;
            mark.rectTransform.At(28, 0, 52, 52, 0, 0.5f);
            var name = Ui.Label(bar.transform, "Brand", Ui.Spaced("CHESS CIVILIZATIONS", 1), Theme.Display, 20, Ivory, TextAnchor.MiddleLeft);
            name.rectTransform.At(92, 0, 360, 40, 0, 0.5f);

            // the Play tab with its gold underline; Ranked opens the rated lobby (rating, record, Find opponent)
            var tab = Ui.Label(bar.transform, "TabPlay", Ui.Spaced(Lang.Upper(Lang.T("Play")), 1), Theme.Display, 18, GoldHi, TextAnchor.MiddleCenter);
            tab.rectTransform.At(470, 0, 120, BarH, 0, 0.5f);
            var under = Ui.Image(tab.transform, "Underline", Theme.Gold);
            under.rectTransform.Place(new Vector2(0.15f, 0), new Vector2(0.85f, 0), new Vector2(0.5f, 0), new Vector2(0, 2), new Vector2(0, 3));
            var ranked = Ui.Label(bar.transform, "TabRanked", Ui.Spaced(Lang.Upper(Lang.T("Ranked")), 1), Theme.Display, 18, Theme.Hex("#e4d9c3", 0.75f), TextAnchor.MiddleCenter);
            ranked.rectTransform.At(600, 0, 150, BarH, 0, 0.5f);
            ranked.raycastTarget = true;
            var rb = ranked.gameObject.AddComponent<UnityEngine.UI.Button>();
            rb.targetGraphic = ranked;
            Hover(rb, Theme.Hex("#e4d9c3", 0.75f), GoldHi);
            rb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); LobbyScreen.Kind = LobbyKind.Queue; app.Show(ScreenId.Lobby); });

            // player: avatar + name (opens the profile), then exit
            var player = Ui.Rect("Player", bar.transform);
            player.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(HasQuit ? -84 : -28, 0), new Vector2(320, 52));
            var hit = Ui.Image(player, "Hit", new Color(0, 0, 0, 0), null, true);
            hit.rectTransform.Fill();
            Medallion(player, "Avatar", Theme.Avatar(p.Civ, p.avatar), 46).At(-2, 0, 46, 46, 1, 0.5f);
            var pn = Ui.Label(player, "Name", p.DisplayName, Theme.Name, 22, Ivory, TextAnchor.MiddleRight, FontStyle.Bold);
            pn.rectTransform.At(-62, 9, 250, 30, 1, 0.5f);
            // level and game points (the shared progress)
            int lv = p.Level, from = Balance.PointsForLevel(lv), to = Balance.PointsForLevel(lv + 1);
            var lvl = Ui.Label(player, "Level", Lang.F("Level {0}", lv) + "  ·  " + Lang.F("{0} / {1} pts", p.Points - from, to - from), Theme.Name, 15, GoldHi, TextAnchor.MiddleRight);
            lvl.rectTransform.At(-62, -14, 250, 22, 1, 0.5f);
            pn.verticalOverflow = VerticalWrapMode.Truncate;
            var pb = player.gameObject.AddComponent<UnityEngine.UI.Button>();
            pb.targetGraphic = pn;
            Hover(pb, Ivory, GoldHi);
            pb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            // iOS apps have no quit button (Apple's guidelines): the system closes them
            if (!HasQuit) return;
            var quit = Ui.Button(bar.transform, "Exit", "", Ui.ButtonKind.Quiet, () =>
            {
                if (Application.platform == RuntimePlatform.WebGLPlayer) app.Toast(Lang.T("To leave the game, close this browser tab."));
                else app.Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
            });
            quit.GetComponent<RectTransform>().Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-24, 0), new Vector2(44, 44));
            var qi = Ui.Picture(quit.transform, "Icon", Theme.Icon("exit"));
            qi.color = Theme.Hex("#e4d9c3", 0.8f);
            qi.rectTransform.At(0, 0, 24, 24);
        }

        // ───────── the stone dock ─────────
        void BuildDock(Profile p)
        {
            var dock = Ui.Image(root, "Dock", Color.white, Theme.Gradient(true, 0, Theme.Hex("#2a2622", 0.97f), Theme.Hex("#16130f", 0.99f)), true);
            dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, DockH));
            dock.Bleed();
            var edge = Ui.Image(dock.transform, "Edge", Theme.Hex("#c9a35a", 0.55f));
            edge.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 2));

            // crown cap over the centre of the dock's top edge
            var cap = Ui.Image(dock.transform, "Cap", Theme.Hex("#1d1915"), Theme.Rounded);
            cap.rectTransform.At(0, 4, 92, 56, 0.5f, 1);
            var capLine = cap.gameObject.AddComponent<UnityEngine.UI.Outline>();
            capLine.effectColor = Theme.Hex("#c9a35a", 0.7f);
            capLine.effectDistance = new Vector2(1.5f, -1.5f);
            var crown = Ui.Picture(cap.transform, "Crown", Theme.Art("Ui/crown"));
            crown.preserveAspect = true;
            crown.rectTransform.At(0, 2, 40, 40);

            // five mode cards (vs Computer highlighted)
            const float cardW = 300, cardH = 132, gap = 22;
            float x0 = -(Modes.Length * cardW + (Modes.Length - 1) * gap) / 2 + cardW / 2;
            for (int i = 0; i < Modes.Length; i++)
            {
                var m = Modes[i];
                int idx = i;
                ModeCard(dock.rectTransform, m.title, m.sub, m.icon, m.open, i == 0, () => OpenMode(idx)).At(x0 + i * (cardW + gap), -54 - cardH / 2, cardW, cardH, 0.5f, 1);
            }

            // bottom row: Profile | PLAY | (civilization chip over) Settings
            DockButton(dock.rectTransform, Lang.T("Profile"), "user", false, () => app.Show(ScreenId.Profile)).At(130, 70, 300, 74, 0, 0);
            DockButton(dock.rectTransform, Lang.T("Play"), "play", true, () => OpenMode(0)).At(0, 66, 420, 96, 0.5f, 0);
            DockButton(dock.rectTransform, Lang.T("Settings"), "settings", false, () => app.Show(ScreenId.Settings)).At(-130, 52, 300, 64, 1, 0);
            CivChip(dock.rectTransform, p).At(-130, 126, 300, 50, 1, 0);
        }

        RectTransform ModeCard(RectTransform parent, string title, string sub, string iconName, bool open, bool selected, UnityEngine.Events.UnityAction act)
        {
            var card = Ui.Image(parent, title, selected ? Theme.Hex("#3a2d17") : Theme.Hex("#221f1b"), Theme.Rounded, true);
            var line = card.gameObject.AddComponent<UnityEngine.UI.Outline>();
            line.effectColor = selected ? Theme.Gold : Theme.Hex("#e4d9c3", 0.16f);
            line.effectDistance = selected ? new Vector2(2, -2) : new Vector2(1, -1);
            var ink = selected ? GoldHi : open ? Parchment : Theme.Hex("#e4d9c3", 0.45f);
            var icon = Ui.Picture(card.transform, "Icon", Theme.Icon(open ? iconName : "lock"));
            icon.color = ink;
            icon.rectTransform.At(0, -36, 34, 34, 0.5f, 1);
            var t = Ui.Label(card.transform, "Title", Lang.Upper(Lang.T(title)), Theme.Display, 17, ink, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, -78, 280, 26, 0.5f, 1);
            var s = Ui.Label(card.transform, "Sub", Lang.T(sub), Theme.Name, 15, Theme.Hex("#e4d9c3", open ? 0.7f : 0.4f), TextAnchor.MiddleCenter);
            s.rectTransform.At(0, -110, 280, 34, 0.5f, 1);
            s.horizontalOverflow = HorizontalWrapMode.Wrap; s.resizeTextForBestFit = true; s.resizeTextMinSize = 11; s.resizeTextMaxSize = 15;
            var b = card.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = card;
            b.interactable = open;
            if (open) b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return card.rectTransform;
        }

        RectTransform DockButton(RectTransform parent, string label, string iconName, bool primary, UnityEngine.Events.UnityAction act)
        {
            var plate = Ui.Image(parent, label, Color.white, primary
                ? Theme.Gradient(true, 10, Theme.Hex("#f0d595"), Theme.Hex("#c9a35a"), Theme.Hex("#9c7a3a"))
                : Theme.Gradient(true, 10, Theme.Hex("#3a3530"), Theme.Hex("#26221e")), true);
            var o = plate.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = primary ? Theme.Hex("#5a4218") : Theme.Hex("#c9a35a", 0.45f);
            o.effectDistance = new Vector2(1.5f, -1.5f);
            var ink = primary ? Theme.Hex("#2c1c09") : Theme.Hex("#ebe4d6");
            var text = Ui.Label(plate.transform, "Label", Ui.Spaced(label.ToUpperInvariant(), 1), Theme.Display, primary ? 38 : 22, ink, TextAnchor.MiddleLeft, primary ? FontStyle.Bold : FontStyle.Normal);
            float iconSize = primary ? 36 : 28, gap = primary ? 22 : 16;
            float tw = text.preferredWidth, total = iconSize + gap + tw;
            var icon = Ui.Picture(plate.transform, "Icon", Theme.Icon(iconName));
            icon.color = ink;
            icon.rectTransform.At(-total / 2 + iconSize / 2, 0, iconSize, iconSize);
            text.rectTransform.At(-total / 2 + iconSize + gap + tw / 2, 0, tw + 8, 60);
            var b = plate.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = plate;
            var c = b.colors;
            c.highlightedColor = new Color(1.1f, 1.08f, 1.02f);
            c.pressedColor = new Color(0.85f, 0.85f, 0.85f);
            c.colorMultiplier = 1.2f;
            c.fadeDuration = 0.12f;
            b.colors = c;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return plate.rectTransform;
        }

        /// <summary>The active civilization above Settings: emblem, name and a swap icon (opens Appearance).</summary>
        RectTransform CivChip(RectTransform parent, Profile p)
        {
            var chip = Ui.Image(parent, "Civilization", Theme.Hex("#1c1915", 0.95f), Theme.Rounded, true);
            var o = chip.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = Theme.Hex("#e4d9c3", 0.2f);
            o.effectDistance = new Vector2(1, -1);
            var emblem = Ui.Picture(chip.transform, "Emblem", Theme.Emblem(p.Civ));
            emblem.preserveAspect = true;
            emblem.rectTransform.At(12, 0, 36, 36, 0, 0.5f);
            var n = Ui.Label(chip.transform, "Name", Lang.Upper(Lang.T(Catalog.Get(p.Civ).Name)), Theme.Display, 17, Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(58, 0, 190, 30, 0, 0.5f);
            var swap = Ui.Picture(chip.transform, "Swap", Theme.Icon("swap"));
            swap.color = Parchment;
            swap.rectTransform.At(-14, 0, 22, 22, 1, 0.5f);
            var b = chip.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = chip;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); ProfileScreen.OpenOnAppearance = true; app.Show(ScreenId.Profile); });
            return chip.rectTransform;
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
            var f = Win.Build(root, Lang.T("First steps"), Lang.T("Create your profile") + "  ·  " + Lang.F("Step {0} of {1}", step + 1, 2), Lang.T(step == 0 ? "Choose your civilization" : "Create your identity"), null, tagline: Lang.T("One identity. A world of civilizations."));
            Stepper(f.Aside);
            if (step == 0) CivStep(f); else IdentityStep(f);
        }

        void Stepper(RectTransform aside)
        {
            string[] names = { Lang.T("Civilization"), Lang.T("Identity") };
            for (int i = 0; i < 2; i++)
            {
                bool on = i == step, done = i < step;
                float x = -250 + i * 250;
                var dot = Ui.Image(aside, "Step" + i, on || done ? Win.GoldHi : Theme.Hex("#2a2330"), Theme.Circle);
                dot.rectTransform.At(x - 90, 0, 30, 30, 1, 0.5f);
                if (done) { var tk = Ui.Picture(dot.transform, "Tick", Theme.Icon("check")); tk.color = Win.Ink; tk.rectTransform.Fill(6, 6, 6, 6); }
                else { var n = Ui.Label(dot.transform, "No", (i + 1).ToString(), Theme.BodyBold, 15, on ? Win.Ink : Win.Muted, TextAnchor.MiddleCenter); n.rectTransform.Fill(); }
                var l = Ui.Label(aside, "StepName" + i, Ui.Spaced(Lang.Upper(names[i]), 1), Theme.BodyBold, 14, on ? Win.Ivory : Win.Muted, TextAnchor.MiddleLeft);
                l.rectTransform.At(x + 40, 0, 170, 26, 1, 0.5f);
            }
            var line = Ui.Image(aside, "Line", Win.Line);
            line.rectTransform.At(-268, 0, 40, 1.5f, 1, 0.5f);
        }

        void CivStep(Win.Frame f)
        {
            var help = Ui.Label(f.Body, "Help", Lang.T("Civilizations change the look, never the rules. You can switch civilization later in your profile."), Theme.Name, 21, Theme.Hex("#cdbb9c"), TextAnchor.MiddleCenter);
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
                var n = Ui.Label(card.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(c.Name)), 1), Theme.Display, 24, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, 52, cw - 20, 32, 0.5f, 0);
                var tg = Ui.Label(card.transform, "Tag", Lang.T(c.Tag), Theme.Name, 17, Win.Muted, TextAnchor.MiddleCenter);
                tg.rectTransform.At(0, 24, cw - 20, 24, 0.5f, 0);
                if (sel) Win.Check(card.transform);
            }
            // the chosen civilization's real pieces
            var well = Win.Well(f.Body, "Pieces");
            well.rectTransform.At(44, -380, 1680 - 88, 210, 0, 1);
            var def = Catalog.Get(civ);
            var nm = Ui.Label(well.transform, "Civ", Ui.Spaced(Lang.Upper(Lang.T(def.Name)), 1), Theme.Display, 30, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(30, -28, 400, 40, 0, 1);
            var tag = Ui.Label(well.transform, "Tag", Lang.T(def.Tag) + "  ·  " + Lang.T(MenuScreen.Born[civ]), Theme.Name, 19, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft);
            tag.rectTransform.At(30, -66, 400, 26, 0, 1);
            Win.Caption(well.transform, "PiecesLabel", Lang.T("Civilization pieces"), 30, -110, 300);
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
            Win.Status(f, Lang.T("Create your profile"), Lang.T("Choose the army you will lead. You can change it later."));
            Win.Actions(f, (Lang.T("Continue"), true, () => { step = 1; Paint(); }));
        }

        void IdentityStep(Win.Frame f)
        {
            Win.Caption(f.Body, "NameLabel", Lang.T("Username"), 44, -34, 400);
            var input = Win.Field(f.Body, "NameField", username, Lang.T("Commander name"));
            input.GetComponent<RectTransform>().At(44, -62, 620, 64, 0, 1);
            var msg = Ui.Label(f.Body, "Msg", error.Length > 0 ? Lang.T(error) : Lang.T("2–18 characters. Shown on your profile and in matches."), Theme.Name, 17, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleLeft);
            msg.rectTransform.At(44, -134, 700, 24, 0, 1);

            Win.Caption(f.Body, "AvatarLabel", Lang.T("Avatar"), 44, -184, 400);
            var c = Catalog.Get(civ);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = avatar == idx;
                var card = Win.Choice(f.Body, "Avatar" + idx, sel, () => { avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(44 + i * 196, -214, 180, 230, 0, 1);
                var pic = Ui.Picture(card.transform, "Art", Theme.Avatar(civ, idx));
                pic.rectTransform.At(0, -14, 140, 140, 0.5f, 1);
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
            var later = Ui.Label(prev.transform, "Later", Lang.T("You can change your name, civilization and avatar later in your profile."), Theme.Name, 16, Win.Muted, TextAnchor.MiddleCenter);
            later.rectTransform.At(0, 26, 480, 44, 0.5f, 0);

            Win.Status(f, Lang.T("Create your profile"), Lang.T("Your name and portrait appear in every match."));
            Win.Actions(f, (Lang.T("Back"), false, () => { step = 0; error = ""; Paint(); }), (Lang.T("Create profile"), true, Create));
        }

        void Create()
        {
            var name = Profile.CleanName(username);
            if (name.Length < 2) { error = "Enter a name of 2–18 characters."; Paint(); return; }
            var p = Store.Profile;
            p.username = name; p.Civ = civ; p.avatar = avatar; p.onboarded = true;
            // a new profile starts with the classic look (board, hall) and the Ivory & Ebony pieces
            p.look = new Look();
            Store.SaveProfile();
            app.MatchPlayerCiv = civ;
            app.MatchAiCiv = civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.Show(ScreenId.Menu);
        }
    }

    /// <summary>Prepare for battle: both civilizations, side and difficulty (same device: the clock instead;
    /// custom position: a FEN or PGN start), in the window design.</summary>
    public class MatchSetupScreen : ScreenBase
    {
        string positionError = "";

        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            bool hotseat = app.Mode == MatchMode.Hotseat, training = app.Mode == MatchMode.Training;
            if (!hotseat && !training) app.Mode = MatchMode.Single;
            var f = Win.Build(root, Lang.T("Battle setup"),
                Lang.T(training ? "Training ground" : hotseat ? "Local Match" : "Two armies. One board."),
                Lang.T(training ? "Training Game" : hotseat ? "Two players on one device" : "Prepare for battle"), () => app.Show(ScreenId.Menu));

            var aiSide = Piece.Other(app.MatchPlayerSide);
            string set = Looks.PieceSet(Store.Profile.look);
            if (training) { PositionField(f.Aside); Stockfish.Warm(); }
            else
            {
                // face-off in the head: the two kings, right to left: [king][name]  VS  [name][king]
                FaceOff(f.Aside, set, app.MatchPlayerCiv, app.MatchPlayerSide, -565, -350, false, hotseat ? Lang.T("Profile") : null);
                FaceOff(f.Aside, set, app.MatchAiCiv, aiSide, -35, -80, true, hotseat ? Lang.T("Guest") : null);
                var vs = Ui.Label(f.Aside, "VS", "VS", Theme.Display, 34, Win.Gold, TextAnchor.MiddleCenter);
                vs.rectTransform.At(-260, 0, 80, 50, 1, 0.5f);
            }

            float aw = (1680 - 88 - 40) / 2f;
            Army(f.Body, Lang.T("Your civilization"), 44, aw, app.MatchPlayerCiv, app.MatchPlayerSide, c => { app.MatchPlayerCiv = c; Paint(); });
            Army(f.Body, Lang.T(hotseat ? "Guest's civilization" : "Opponent"), 44 + aw + 40, aw, app.MatchAiCiv, aiSide, c => { app.MatchAiCiv = c; Paint(); });
            var vsGem = Ui.Image(f.Body, "VsGem", Theme.Hex("#3a2d1f"));
            vsGem.rectTransform.At(44 + aw + 20, -26 - ArmyH / 2, 40, 40, 0, 1);
            vsGem.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            vsGem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            var gemO = vsGem.gameObject.AddComponent<UnityEngine.UI.Outline>(); gemO.effectColor = Win.Gold;
            var vsText = Ui.Label(vsGem.transform, "VS", "VS", Theme.Display, 15, Win.Gold, TextAnchor.MiddleCenter);
            vsText.rectTransform.Fill();
            vsText.rectTransform.localRotation = Quaternion.Euler(0, 0, -45);

            // side + difficulty (same device: the clock) share one well, split by a rule with a diamond
            var opts = Win.Well(f.Body, "Options");
            opts.rectTransform.At(44, -26 - ArmyH - 14, 1680 - 88, 172, 0, 1);
            Win.Caption(opts.transform, "SideLabel", Lang.T("Your side"), 26, -24, 300);
            Segment(opts.transform, new[] { Lang.T("White"), Lang.T("Black") }, new[] { "", "" }, app.MatchPlayerSide == Side.White ? 0 : 1, 26, aw - 30, i => { app.MatchPlayerSide = i == 0 ? Side.White : Side.Black; Paint(); });
            var rule = Ui.Image(opts.transform, "Rule", Win.Line);
            rule.rectTransform.At(aw + 20, -18, 1.5f, 136, 0, 1);
            if (hotseat)
            {
                Win.Caption(opts.transform, "ClockLabel", Lang.T("Clock"), aw + 50, -24, 300);
                var labels = new string[Boot.Clocks.Length]; var subs = new string[Boot.Clocks.Length];
                for (int i = 0; i < labels.Length; i++)
                {
                    var c = Boot.Clocks[i];
                    labels[i] = c.minutes == 0 ? Lang.T("No clock") : $"{c.minutes}+{c.increment}";
                    subs[i] = c.minutes == 0 ? Lang.T("Take-backs allowed") : Lang.F("{0} min · +{1} s per move", c.minutes, c.increment);
                }
                Segment(opts.transform, labels, subs, app.HotseatClock, aw + 50, aw - 30, i => { app.HotseatClock = i; Paint(); });
            }
            else
            {
                Win.Caption(opts.transform, "DiffLabel", Lang.T("AI difficulty"), aw + 50, -24, 300);
                Segment(opts.transform, new[] { Lang.T("Easy"), Lang.T("Normal"), Lang.T("Hard") }, new[] { Lang.T("Relaxed play"), Lang.T("A worthy rival"), Lang.T("Grandmaster strength") }, (int)app.MatchDifficulty, aw + 50, aw - 30, i => { app.MatchDifficulty = (Difficulty)i; Paint(); });
            }

            var pc = Catalog.Get(app.MatchPlayerCiv); var ac = Catalog.Get(app.MatchAiCiv);
            string side = Lang.T(app.MatchPlayerSide == Side.White ? "White" : "Black");
            string note = hotseat ? Lang.F("Rewards go to your profile's side ({0}) only.", side)
                : training ? Lang.T("Position games give no rewards.") + "   ·   " + Stockfish.Line()
                : Lang.F("You play {0} · {1} AI. Different civilizations, the same rules.", side, Lang.T(app.MatchDifficulty.ToString()));
            Win.Status(f, Lang.F("{0} vs {1}", Lang.T(pc.Name), Lang.T(ac.Name)), note);
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)), (Lang.T("Begin battle"), true, Begin));
        }

        /// <summary>Training: the start position (empty = standard; or a FEN / PGN), in the window head.</summary>
        void PositionField(RectTransform aside)
        {
            var cap = Ui.Label(aside, "PosLabel", Ui.Spaced(Lang.Upper(Lang.T("Start position")), 1), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            cap.rectTransform.At(-720, 40, 700, 22, 1, 0.5f);
            var input = Win.Field(aside, "Position", app.TrainingText, Lang.T("Empty = standard position. Or paste a FEN or a PGN."), 8000);
            input.GetComponent<RectTransform>().At(0, 2, 720, 52, 1, 0.5f);
            input.lineType = UnityEngine.UI.InputField.LineType.MultiLineNewline;
            input.textComponent.fontSize = 18;
            ((UnityEngine.UI.Text)input.placeholder).fontSize = 17;
            input.onValueChanged.AddListener(v => app.TrainingText = v);
            var err = Ui.Label(aside, "PosError", positionError.Length > 0 ? Lang.T(PositionMessage(positionError)) : "", Theme.Name, 16, Theme.Danger, TextAnchor.MiddleLeft);
            err.rectTransform.At(-720, -40, 700, 22, 1, 0.5f);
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
                var row = Win.Choice(well.transform, "Row" + c.Key, sel, () => pick(id));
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
                var l = Ui.Label(b.transform, "Label", Ui.Spaced(Lang.Upper(labels[i]), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleCenter);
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
