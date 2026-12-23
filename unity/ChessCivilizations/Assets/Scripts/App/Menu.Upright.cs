// Main menu, upright phone form (unity/PHONE-LAYOUT.md), on the portrait canvas:
//   top bar: pawn mark, PLAY / RANKED tabs; at the right the player's name, the civilization selector and the portrait;
//   the menu painting behind two cloth banners (the Hall of Champions: Ranked and Achievement);
//   standing free on the painting, only a soft shade behind them: the five modes in one strip (Ranked: the record), the gold
//   PLAY plate with the chosen mode under its name, Profile · Shop · Settings · Sound as four equal plates, and the friends bar:
//   the own status (a tap opens Online / Busy / Offline), Friends (a tap opens the list as a sheet), how many are here.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        const float UW = Boot.PortraitW, UBar = 104, UPad = 18, UModeH = 74, UMainH = 112, URowH = 68, UFriendsH = 72;

        void BuildUpright(Profile p)
        {
            float H = Boot.Canvas.y;
            // from the bottom: friends, the four plates, PLAY, the modes
            float rowY = 8 + UFriendsH + 8, mainY = rowY + URowH + 14, modesY = mainY + UMainH + 12, blockH = modesY + UModeH;

            // the two banners between the bar and the buttons; on a tall phone the painting shows under them
            float hallTop = UBar + 6, hallH = Mathf.Max(220, Mathf.Min(H - blockH - hallTop - 8, UW - 36));
            UprightBay(true, hallTop, hallH);
            UprightBay(false, hallTop, hallH);

            // a soft shade under the buttons, down to the screen's edge (no Bleed: its copy would darken a see-through shade twice)
            var shade = Ui.Image(root, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0.04f, 0.03f, 0.05f, 0), new Color(0.04f, 0.03f, 0.05f, 0.5f), new Color(0.04f, 0.03f, 0.05f, 0.7f), new Color(0.04f, 0.03f, 0.05f, 0.85f)));
            shade.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, -Boot.Inset.y), new Vector2(2 * Boot.Inset.x, blockH + 120 + Boot.Inset.y));

            RectTransform Band(string name, float y, float h) => Ui.Rect(name, root).Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, y), new Vector2(-2 * UPad, h));
            var strip = Ui.Image(root, "Modes", Color.white, StripSprite, true);
            strip.type = Image.Type.Sliced;
            strip.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, modesY), new Vector2(-2 * UPad, UModeH));
            modesBody = Ui.Rect("Body", strip.transform);
            modesBody.Fill();
            mainSlot = Band("Main", mainY, UMainH);
            var cols = Columns(Band("Row", rowY, URowH), new[] { 0.25f, 0.25f, 0.25f, 0.25f }, 8);
            UprightPlate(cols[0], Lang.T("Profile"), "user", () => app.Show(ScreenId.Profile));
            UprightPlate(cols[1], Lang.T("Shop"), "shop", () => app.OpenShop(ScreenId.Menu));
            UprightPlate(cols[2], Lang.T("Settings"), "settings", () => app.Show(ScreenId.Settings));
            Image soundIcon = null;
            soundIcon = UprightPlate(cols[3], Lang.T("Sound"), SoundIcon, () => ToggleSound(soundIcon));
            var friends = PlateIn(Band("Friends", 8, UFriendsH), false, 13);
            Press(friends, OpenFriends);
            friendsPlate = friends.rectTransform;
            friendsFace = Ui.Rect("Face", friends.transform).Fill();
            PaintFriendsBar();

            UprightBar(p);   // last: the civilization list opens over the banners
            PaintTab();
            RefreshBoards(true);
            if (WithFriends) OpenFriends();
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

            // the portrait (opens the profile), the name above the civilization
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
            markName = f => SocialUi.Mark(name, f, 28);
            markName(Social.Me?.Fair);
            var nb = name.gameObject.AddComponent<Button>();
            name.raycastTarget = true; nb.targetGraphic = name;
            nb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            var sel = Ui.Image(bar.transform, "Civilization", new Color(0, 0, 0, 0));
            sel.rectTransform.At(-textR, -19, blockW, 48, 1, 0.5f);
            var rim0 = Ui.Image(sel.transform, "PillEdge", Theme.Hex("#8a6a34"), Theme.Rounded);
            rim0.rectTransform.Fill(0, 5, 0, 5);
            var pill = Ui.Image(sel.transform, "Pill", Theme.Hex("#1a1310"), Theme.Rounded);
            pill.rectTransform.Fill(1.5f, 6.5f, 1.5f, 6.5f);
            var em = Ui.Picture(sel.transform, "Emblem", Theme.Emblem(p.Civ));
            em.rectTransform.At(9, 0, 26, 26, 0, 0.5f);
            var civName = Ui.Label(sel.transform, "Name", Lang.T(Catalog.Get(p.Civ).Name), Theme.Name, L.Min, Theme.Hex("#e6d2a8"), TextAnchor.MiddleCenter);
            civName.rectTransform.At(12, 0, blockW - 60, 30, 0.5f, 0.5f);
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

        /// <summary>One of the four equal plates: icon and name. The icon is returned, so it can change.</summary>
        Image UprightPlate(RectTransform slot, string label, string iconName, UnityEngine.Events.UnityAction act)
        {
            var plate = PlateIn(slot, false, 13);
            Press(plate, act);
            return IconName(plate.transform, iconName, label, L.Min, 24, 8, 112, PlateText);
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
        void PaintFriendsBar()
        {
            if (friendsFace == null) return;
            Ui.Clear(friendsFace);
            IconLabel(friendsFace, "users", Lang.T("Friends"), Theme.Display, 21, 0.12f, 28, 12, PlateText, WGold, false);
            SocialUi.CountDot(friendsPlate, Social.Requests.Count, Social.Requests.Count > 0, true);
            if (Social.State != Social.Load.Ready) return;   // a guest, or no connection: the sheet says what to do

            var chip = Ui.Image(friendsFace, "OwnStatus", new Color(0, 0, 0, 0.001f), null, true);
            chip.rectTransform.At(4, 0, 170, UFriendsH, 0, 0.5f);
            var b = chip.gameObject.AddComponent<Button>();
            b.transition = Selectable.Transition.None;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); OpenStatus(); });
            var pill = Ui.Image(chip.transform, "Pill", Color.white, ChipSprite);
            pill.type = Image.Type.Sliced;
            pill.rectTransform.At(10, 0, 150, 44, 0, 0.5f);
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
            edge.rectTransform.At(UPad + Boot.Inset.x, 8 + UFriendsH + 4 + Boot.Inset.y, W, SocialUi.OwnStates.Length * ItemH + 16, 0, 0);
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
            eye.rectTransform.At(0, 0.165f * height, 24, 24, 0.5f, 0);   // on the tail, clear of the title and the places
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

        /// <summary>The five modes of the strip: the short name on it, and the line under PLAY.</summary>
        static readonly (string name, string sub)[] UprightModes =
        {
            ("Computer", "vs Computer"), ("Local", "Local Match"), ("Friend", "With a friend"), ("Lessons", "Lessons"), ("Custom", "Custom Position"),
        };

        /// <summary>The modes side by side on the strip. A tap chooses one, PLAY starts it (as does a second tap within 0.4 s).</summary>
        void PaintModesUpright()
        {
            float w = (UW - 2 * UPad) / Modes.Length;
            for (int i = 0; i < Modes.Length; i++)
            {
                int idx = i;
                bool sel = i == playMode;
                var cell = Ui.Image(modesBody, "Mode" + i, sel ? new Color(0.89f, 0.76f, 0.53f, 0.16f) : new Color(0, 0, 0, 0.001f), null, true);
                cell.rectTransform.At(i * w + 3, 0, w - 6, UModeH - 6, 0, 0.5f);
                var ic = Ui.Picture(cell.transform, "Icon", Theme.Icon(Modes[i].icon));
                ic.color = sel ? WGoldHi : WGold;
                ic.rectTransform.At(0, 13, 26, 26);
                var t = Ui.Label(cell.transform, "Label", Lang.T(UprightModes[i].name), Theme.Name, L.Min, sel ? Theme.Hex("#ffe3a0") : PlateText, TextAnchor.MiddleCenter);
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
        string RankedRecordUpright(RectTransform body)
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
            float cw = (UW - 2 * UPad) / heads.Length;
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
    }
}
