// Main menu, upright phone form (unity/PHONE-LAYOUT.md), on the portrait canvas:
//   top bar: pawn mark, PLAY / RANKED tabs; at the right the player's name, the civilization selector and the portrait;
//   the menu painting behind two cloth banners (the Hall of Champions: Ranked and Achievement);
//   under them the bottom menu (Menu.Bottom.cs); the friend list opens as a sheet over the menu.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        const float UW = Boot.PortraitW, UBar = 104;

        void BuildUpright(Profile p)
        {
            // the two banners between the bar and the buttons; on a tall phone the painting shows under them
            float hallTop = UBar + 6, hallH = Mathf.Max(220, Mathf.Min(Boot.Canvas.y - DockTop - hallTop - 8, UW - 36));
            UprightBay(true, hallTop, hallH);
            UprightBay(false, hallTop, hallH);

            BuildDock();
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
    }
}
