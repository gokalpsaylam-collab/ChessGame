// The bottom of the main menu, one design on every device (web: src/menu-dock.css). It stands free on the painting, only a
// soft shade behind it:
//   the strip: the five modes (a tap selects, PLAY starts), on the Ranked tab the record;
//   PLAY / FIND MATCH, the only gold plate, with what it starts under its name;
//   four equal dark plates: Profile, Shop, Settings, Sound;
//   the friends bar: the own status (a tap opens Online / Busy / Offline), Friends, how many are here.
// Upright phones have them one under the other, desktop and tablets have two plates on each side of PLAY.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        // sizes: upright phone (600 wide) and desktop or tablet (1080 high)
        const float UPad = 18, DeskMaxW = 1240;
        float DockW => Compact ? UW - 2 * UPad : Mathf.Min(DeskMaxW, (root.rect.width > 0 ? root.rect.width : Boot.RefW) - 2 * 27);
        float DockPad => Compact ? 8 : 16;
        float ModeH => 74;
        float MainH => Compact ? 112 : 96;
        float ToolH => Compact ? 68 : 73;
        float FriendsH => Compact ? 72 : 58;

        /// <summary>The selected mode (kept while the game runs, as the web game keeps it).</summary>
        static int playMode;
        static bool rankedTab;
        RectTransform modesBody, mainSlot;
        float lastClick = -1; int lastClickMode = -1;

        /// <summary>From the screen's lower edge: the row of plates (desktop: with PLAY), PLAY, the modes, and where the menu ends.</summary>
        float RowY => DockPad + FriendsH + (Compact ? 8 : 12);
        float MainY => Compact ? RowY + ToolH + 14 : RowY;
        float ModesY => MainY + MainH + 12;
        float DockTop => ModesY + ModeH;

        void BuildDock()
        {
            float w = DockW;

            // a soft shade under the buttons, down to the screen's edge (no Bleed: its copy would darken a see-through shade twice)
            var shade = Ui.Image(root, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0.04f, 0.03f, 0.05f, 0), new Color(0.04f, 0.03f, 0.05f, 0.5f), new Color(0.04f, 0.03f, 0.05f, 0.7f), new Color(0.04f, 0.03f, 0.05f, 0.85f)));
            shade.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, -Boot.Inset.y), new Vector2(2 * Boot.Inset.x, DockTop + 120 + Boot.Inset.y));

            RectTransform Band(string name, float at, float h) => Ui.Rect(name, root).At(0, at, w, h, 0.5f, 0);
            var strip = Ui.Image(root, "Modes", Color.white, StripSprite, true);
            strip.type = Image.Type.Sliced;
            strip.rectTransform.At(0, ModesY, w, ModeH, 0.5f, 0);
            modesBody = Ui.Rect("Body", strip.transform);
            modesBody.Fill();

            RectTransform[] tools;
            if (Compact)
            {
                mainSlot = Band("Main", MainY, MainH);
                tools = Columns(Band("Row", RowY, ToolH), new[] { 0.25f, 0.25f, 0.25f, 0.25f }, 8);
            }
            else
            {
                const float Main = 2.35f, All = 4 + Main;
                var c = Columns(Band("Row", RowY, MainH), new[] { 1 / All, 1 / All, Main / All, 1 / All, 1 / All }, 12);
                mainSlot = c[2];
                tools = new[] { c[0], c[1], c[3], c[4] };
                foreach (var t in tools) { t.offsetMin += new Vector2(0, (MainH - ToolH) / 2); t.offsetMax -= new Vector2(0, (MainH - ToolH) / 2); }
            }
            ToolPlate(tools[0], Lang.T("Profile"), "user", () => app.Show(ScreenId.Profile));
            ToolPlate(tools[1], Lang.T("Shop"), "shop", () => app.OpenShop(ScreenId.Menu));
            ToolPlate(tools[2], Lang.T("Settings"), "settings", () => app.Show(ScreenId.Settings));
            Image soundIcon = null;
            soundIcon = ToolPlate(tools[3], Lang.T("Sound"), SoundIcon, () => ToggleSound(soundIcon));

            var friends = PlateIn(Band("Friends", DockPad, FriendsH), false, 13);
            Press(friends, () => { if (Compact) OpenFriends(); else app.Show(ScreenId.Friends); });
            friendsPlate = friends.rectTransform;
            friendsFace = Ui.Rect("Face", friends.transform).Fill();
            PaintFriends();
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

        /// <summary>Fills the strip and the gold plate for the open tab; everything else stays.</summary>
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
                MainPlate(Lang.T("Find Match"), RankedRecord(modesBody), () => { LobbyScreen.Kind = LobbyKind.Queue; LobbyScreen.AutoSearch = true; app.Show(ScreenId.Lobby); });
            }
            else
            {
                PaintModes();
                MainPlate(Lang.T("Play"), Lang.T(Modes[playMode].line), () => OpenMode(playMode));
            }
        }

        /// <summary>The gold plate: PLAY or Find Match in a warm glow, and under the name what it starts.</summary>
        void MainPlate(string label, string line, UnityEngine.Events.UnityAction act)
        {
            float spread = Compact ? 26 : 22;
            var glow = Ui.Image(mainSlot, "Glow", new Color(1, 0.73f, 0.33f, 0.5f), GlowSprite);
            glow.type = Image.Type.Sliced;
            glow.rectTransform.Fill(-spread, -spread, -spread, -spread);
            var plate = PlateIn(mainSlot, true, 13);
            Press(plate, act);
            var head = Ui.Rect("Head", plate.transform).At(0, Compact ? 15 : 13, 420, 54);
            IconLabel(head, "play", label, Theme.Display, Compact ? 38 : 34, 0.2f, Compact ? 28 : 22, 18, PlateInk, PlateInk, true);
            var what = Ui.Label(plate.transform, "What", line, Theme.Display, Compact ? L.Small : 18, PlateInk, TextAnchor.MiddleCenter);
            what.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0, Compact ? -27 : -24), new Vector2(-48, 31));
        }

        /// <summary>The modes side by side on the strip. A tap chooses one, PLAY starts it (as does a second tap within 0.4 s).</summary>
        void PaintModes()
        {
            float w = DockW / Modes.Length;
            for (int i = 0; i < Modes.Length; i++)
            {
                int idx = i;
                bool sel = i == playMode;
                var cell = Ui.Image(modesBody, "Mode" + i, sel ? new Color(0.89f, 0.76f, 0.53f, 0.16f) : new Color(0, 0, 0, 0.001f), null, true);
                cell.rectTransform.At(i * w + 3, 0, w - 6, ModeH - 6, 0, 0.5f);
                var ic = Ui.Picture(cell.transform, "Icon", Theme.Icon(Modes[i].icon));
                ic.color = sel ? WGoldHi : WGold;
                ic.rectTransform.At(0, 13, 26, 26);
                var t = Ui.Label(cell.transform, "Label", Lang.T(Modes[i].name), Theme.Name, L.Min, sel ? Theme.Hex("#ffe3a0") : PlateText, TextAnchor.MiddleCenter);
                t.rectTransform.At(0, -17, w - 10, 28);
                Shade(t, 0.8f, 2);
                if (sel)
                {
                    var line = Ui.Image(cell.transform, "Chosen", WGoldHi);
                    line.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 3));
                }
                var b = cell.gameObject.AddComponent<Button>();
                b.transition = Selectable.Transition.None;
                b.onClick.AddListener(() =>
                {
                    Sfx.Play(SoundName.Select);
                    bool twice = lastClickMode == idx && Time.unscaledTime - lastClick < 0.4f;
                    lastClick = Time.unscaledTime; lastClickMode = idx;
                    if (twice) { OpenMode(idx); return; }
                    if (playMode == idx) return;
                    playMode = idx;
                    PaintTab();
                });
            }
        }

        /// <summary>The ranked record on the strip, in four equal cells. Returns the line under Find Match: a note about the
        /// connection or the record where there is one.</summary>
        string RankedRecord(RectTransform body)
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
                : live && Net.Client.Account == null ? Lang.T("Sign in to play ranked games.")
                : games == 0 ? Lang.T("Find Match starts your first rated game.")
                : !live ? Lang.T("Offline – showing your last known record.") : "";
            bool showRecord = has && record && games > 0;
            int played = wins + losses + draws;
            string rate = played > 0 ? (System.Math.Round(1000.0 * wins / played) / 10).ToString(System.Globalization.CultureInfo.InvariantCulture) + "%" : dash;

            string[] heads = { Lang.T("MMR"), Lang.T("Wins"), Lang.T("Losses"), Lang.T("Win Rate") };
            string none = loading || !has ? dash : "0";
            string[] vals = { loading ? "…" : has ? mmr.ToString() : dash, showRecord ? wins.ToString() : none, showRecord ? losses.ToString() : none, showRecord ? rate : dash };
            float cw = DockW / heads.Length;
            for (int i = 0; i < heads.Length; i++)
            {
                var h = Ui.Label(body, "Head" + i, heads[i], Theme.Name, L.Min, Theme.Hex("#e3d2b0"), TextAnchor.MiddleCenter);
                h.rectTransform.At(i * cw + 5, 17, cw - 10, 28, 0, 0.5f);
                var v = Ui.Label(body, "Value" + i, vals[i], Theme.Display, 26, i == 0 ? Amber : WIvory, TextAnchor.MiddleCenter);
                v.rectTransform.At(i * cw + 5, -13, cw - 10, 40, 0, 0.5f);
                Shade(v, 0.5f, 2);
                if (i > 0) Ui.Image(body, "Split" + i, Theme.Hex("#c99a4e", 0.35f)).rectTransform.At(i * cw - 0.75f, 0, 1.5f, 46, 0, 0.5f);
            }
            return note.Length > 0 ? note : Lang.T("Ranked game");
        }

        /// <summary>One of the four equal plates: icon and name. The icon is returned, so it can change.</summary>
        Image ToolPlate(RectTransform slot, string label, string iconName, UnityEngine.Events.UnityAction act)
        {
            var plate = PlateIn(slot, false, 13);
            Press(plate, act);
            return IconName(plate.transform, iconName, label, Compact ? L.Min : 19, 24, Compact ? 8 : 11, Compact ? 112 : 160, PlateText);
        }

        /// <summary>An icon and a name centred together, the name shrunk where both would be wider than <paramref name="room"/>.</summary>
        static Image IconName(Transform parent, string iconName, string label, int size, float iconSize, float gap, float room, Color ink)
        {
            var t = Ui.Label(parent, "Label", label, Theme.Name, size, ink, TextAnchor.MiddleLeft);
            Shade(t, 0.8f, 2);
            float tw = Mathf.Min(t.preferredWidth + 2, room - iconSize - gap), left = -(iconSize + gap + tw) / 2;
            t.rectTransform.At(left + iconSize + gap + tw / 2, 0, tw, size * 1.6f);
            var ic = Ui.Picture(parent, "Icon", Theme.Icon(iconName));
            ic.color = WGold;
            ic.rectTransform.At(left + iconSize / 2, 0, iconSize, iconSize);
            return ic;
        }

        // ───────── friends ─────────
        /// <summary>The next menu opens with the friends sheet (Boot.Show sets it).</summary>
        public static bool WithFriends;
        FriendsScreen friendsSheet;
        RectTransform friendsFace, friendsRoot, statusMenu;
        public bool FriendsOpen => friendsSheet != null;

        /// <summary>The friends bar: the own status at the left, Friends in the middle, how many are here at the right.</summary>
        void PaintFriends()
        {
            if (root == null || friendsFace == null) return;
            Ui.Clear(friendsFace);
            IconLabel(friendsFace, "users", Lang.T("Friends"), Theme.Display, 21, 0.12f, 28, 12, PlateText, WGold, false);
            SocialUi.CountDot(friendsPlate, Social.Requests.Count, Social.Requests.Count > 0, true);
            if (Social.State != Social.Load.Ready) return;   // a guest, or no connection: the sheet says what to do

            var chip = Ui.Image(friendsFace, "OwnStatus", new Color(0, 0, 0, 0.001f), null, true);
            chip.rectTransform.At(4, 0, 170, FriendsH, 0, 0.5f);
            var b = chip.gameObject.AddComponent<Button>();
            b.transition = Selectable.Transition.None;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); OpenStatus(); });
            var pill = Ui.Image(chip.transform, "Pill", Color.white, ChipSprite);
            pill.type = Image.Type.Sliced;
            pill.rectTransform.At(10, 0, 150, Compact ? 44 : 38, 0, 0.5f);
            var name = Ui.Label(pill.transform, "Name", SocialUi.StateName(Social.Status), Theme.Name, L.Min, WIvory, TextAnchor.MiddleLeft);
            float tw = Mathf.Min(name.preferredWidth + 2, 94), left = -(13 + 8 + tw + 8 + 12) / 2;
            SocialUi.Light(pill.transform, Social.Status, 13).At(left + 6.5f, 0, 13, 13);
            name.rectTransform.At(left + 21 + tw / 2, 0, tw, 28);
            var arrow = Ui.Image(pill.transform, "Arrow", Theme.Hex("#d9bd85"), Chevron(true));
            arrow.rectTransform.At(left + 21 + tw + 14, 0, 12, 12);

            if (Social.Friends.Count == 0) return;
            int n = Social.OnlineCount;
            var here = Ui.Label(friendsFace, "Here", Lang.F("{0} online", n), Theme.Name, L.Min, n > 0 ? Theme.Hex("#cfe8c9") : WMuted, TextAnchor.MiddleRight);
            float hw = Mathf.Min(here.preferredWidth + 2, 126);
            here.rectTransform.At(-22, 0, hw, 28, 1, 0.5f);
            SocialUi.Light(friendsFace, n > 0 ? FriendState.Online : FriendState.Offline, 11).At(-22 - hw - 8, 0, 11, 11, 1, 0.5f);
        }

        /// <summary>Online, Busy or Offline, each with what it means, over the friends bar; a tap beside it closes it.</summary>
        void OpenStatus()
        {
            CloseStatus();
            const float ItemH = L.Touch, W = 384;
            var shade = Ui.Image(root, "StatusMenu", new Color(0.02f, 0.015f, 0.01f, 0.35f), null, true);
            shade.rectTransform.Fill(-Boot.Inset.x, -Boot.Inset.z, -Boot.Inset.x, -Boot.Inset.y);
            statusMenu = shade.rectTransform;
            var away = shade.gameObject.AddComponent<Button>();
            away.transition = Selectable.Transition.None;
            away.onClick.AddListener(CloseStatus);
            var edge = Ui.Image(shade.transform, "Edge", Theme.Hex("#b98d49"), Theme.Rounded, true);
            edge.rectTransform.At((root.rect.width - DockW) / 2 + Boot.Inset.x, DockPad + FriendsH + 4 + Boot.Inset.y, W, SocialUi.OwnStates.Length * ItemH + 16, 0, 0);
            Ui.Image(edge.transform, "Ground", Theme.Hex("#17110e"), Theme.Rounded).rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            for (int i = 0; i < SocialUi.OwnStates.Length; i++)
            {
                var s = SocialUi.OwnStates[i];
                bool on = s == Social.Status;
                var item = Ui.Image(edge.transform, "Status" + s, on ? Theme.Hex("#3a2d1f") : new Color(0, 0, 0, 0.001f), Theme.Rounded, true);
                item.rectTransform.At(8, -8 - i * ItemH, W - 16, ItemH, 0, 1);
                SocialUi.Light(item.transform, s, 16).At(16, 0, 16, 16, 0, 0.5f);
                var t = Ui.Label(item.transform, "Name", SocialUi.StateName(s), Theme.Name, L.Small, on ? WGoldHi : WIvory, TextAnchor.MiddleLeft);
                t.rectTransform.At(46, 14, W - 74, 31, 0, 0.5f);
                var note = Ui.Label(item.transform, "Note", Lang.T(s == FriendState.Online ? "Friends can invite you" : s == FriendState.Busy ? "Seen online, no invitations" : "Friends see you as offline"), Theme.Name, L.Min, Theme.Hex("#c9b896"), TextAnchor.MiddleLeft);
                note.rectTransform.At(46, -14, W - 74, 28, 0, 0.5f);
                var b = item.gameObject.AddComponent<Button>();
                b.targetGraphic = item;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); CloseStatus(); Social.SetStatus(app, s); });
            }
        }

        void CloseStatus()
        {
            if (statusMenu != null) Object.Destroy(statusMenu.gameObject);
            statusMenu = null;
        }

        /// <summary>The friend list as a sheet over the menu (FriendsScreen, which the desktop shows as a window).</summary>
        void OpenFriends()
        {
            WithFriends = false;
            if (friendsSheet != null) return;
            Win.ForgetScrolls();
            friendsRoot = Ui.Rect("FriendsSheet", root).Fill();
            friendsSheet = new FriendsScreen { Compact = true, Close = CloseFriends };
            friendsSheet.Attach(app, friendsRoot);
            friendsSheet.Build();
        }

        void CloseFriends()
        {
            friendsSheet?.Leave();
            friendsSheet = null;
            if (friendsRoot != null) Object.Destroy(friendsRoot.gameObject);
            friendsRoot = null;
        }

        /// <summary>Back closes what is open over the menu first.</summary>
        public override bool OnEscape()
        {
            if (statusMenu != null) { CloseStatus(); return true; }
            if (friendsSheet != null) { CloseFriends(); return true; }
            return false;
        }

        // ───────── grounds ─────────
        static Sprite stripSprite, chipSprite;
        static Sprite StripSprite => stripSprite != null ? stripSprite : stripSprite = Framed(10, new Color(0.055f, 0.043f, 0.063f, 0.62f), new Color(0.79f, 0.6f, 0.31f, 0.55f));
        static Sprite ChipSprite => chipSprite != null ? chipSprite : chipSprite = Framed(21, Theme.Hex("#15100e"), Theme.Hex("#8a6a34"));

        /// <summary>A rounded plate with a hairline edge, 9-sliced; its fill may be see-through.</summary>
        static Sprite Framed(int radius, Color fill, Color edge)
        {
            const int K = 3;   // pixels per unit, sharp on a phone's display
            int size = 2 * radius + 4, border = (radius + 1) * K;
            float c = size / 2f, half = c - radius;
            return Draw(size * K, size * K, (x, y) =>
            {
                x /= K; y /= K;
                float dx = Mathf.Max(0, Mathf.Abs(x - c) - half), dy = Mathf.Max(0, Mathf.Abs(y - c) - half);
                float inside = radius - Mathf.Sqrt(dx * dx + dy * dy);
                return inside < 0 ? new Color(edge.r, edge.g, edge.b, 0) : inside < 1.2f ? edge : fill;
            }, 100 * K, new Vector4(border, border, border, border));
        }
    }
}
