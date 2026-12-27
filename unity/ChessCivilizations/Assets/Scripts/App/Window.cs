// Window kit – the framed "player space" look shared by every menu screen (profile, appearance,
// settings, battle setup, first steps, dialogs), the same design as the web game:
//   app bar      brand · section · main-menu link
//   window       brown panel texture, engraved head (gold kicker + title + optional aside)
//   plates       carved stone buttons and brushed-gold buttons (9-sliced from the menu artwork)
//   wells        stone trays that hold plates
//   foot bar     stone strip with a gold edge and a diamond: status on the left, actions on the right
// All sizes are in the 1920×1080 reference canvas.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;
using ChessCiv.Core;

namespace ChessCiv.App
{
    public static partial class Win
    {
        public static readonly Color Page = Theme.Hex("#17110d", 0.9f);
        public static readonly Color WinBg = Theme.Hex("#2c241e");
        public static readonly Color Line = Theme.Hex("#4a3a2c");
        public static readonly Color LineSoft = Theme.Hex("#967654", 0.28f);
        public static readonly Color Gold = Theme.Hex("#c99a4e");
        public static readonly Color GoldHi = Theme.Hex("#e3c287");
        public static readonly Color Ivory = Theme.Hex("#efe4cf");
        public static readonly Color Text = Theme.Hex("#d8cab2");
        public static readonly Color Muted = Theme.Hex("#a3927b");
        public static readonly Color WellTint = Theme.Hex("#36313a");
        public static readonly Color Ink = Theme.Hex("#2f1f0b");

        public const float BarH = 92, HeadH = 132, FootH = 104, Bottom = 54;

        static readonly Dictionary<string, Sprite> sliced = new Dictionary<string, Sprite>();

        /// <summary>A texture from Resources/Art as a 9-slice sprite with an even border (pixels).</summary>
        static Sprite Sliced(string path, int border)
        {
            if (sliced.TryGetValue(path, out var s) && s != null) return s;
            var tex = Resources.Load<Texture2D>("Art/" + path);
            if (tex == null) { Debug.LogWarning("[Chess Civilizations] missing art: " + path); return Theme.Rounded; }
            s = Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(border, border, border, border));
            sliced[path] = s;
            return s;
        }

        public static Sprite PlateDark => Sliced("Ui/plate-dark-ui", 16);
        public static Sprite PlateGold => Sliced("Ui/plate-gold-ui", 16);
        public static Sprite StoneTile => Theme.Art("Ui/stone-tile");
        public static Sprite PanelTile => Theme.Art("Ui/panel-tile");

        /// <summary>A tiled texture fill (stone or brown panel) with an optional tint.</summary>
        public static Image Tiled(Transform parent, string name, Sprite tile, Color tint, bool raycast = false)
        {
            var img = Ui.Image(parent, name, tint, tile, raycast);
            img.type = Image.Type.Tiled;
            img.pixelsPerUnitMultiplier = 1.4f;
            return img;
        }

        static void Edge(Transform parent, string name, Color c, float y, float h, bool top)
        {
            var e = Ui.Image(parent, name, c);
            e.rectTransform.Place(new Vector2(0, top ? 1 : 0), new Vector2(1, top ? 1 : 0), new Vector2(0.5f, top ? 1 : 0), new Vector2(0, y), new Vector2(0, h));
        }

        public class Frame
        {
            public RectTransform Window, Head, Body, Foot, Aside;
            /// <summary>A low foot bar on a phone: the buttons only, no status words.</summary>
            public bool Slim;
        }

        /// <summary>Page shade, app bar, window with head, body and (optionally) a foot bar.</summary>
        public static Frame Build(Transform root, string section, string kicker, string title, UnityAction home, float width = 1680, bool foot = true, string tagline = "One identity. A world of civilizations.", float headH = HeadH, string barTitle = null, bool slim = false)
        {
            if (Boot.ScreenCompact) return BuildUpright(root, kicker, title, home, foot, barTitle, slim);
            tagline = tagline != null ? Lang.T(tagline) : null;
            var page = Ui.Image(root, "Page", Page, null, true);
            page.rectTransform.Fill();
            page.Bleed();

            // app bar
            var bar = Ui.Rect("AppBar", root);
            bar.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(width, BarH));
            // the web's brand: a line crown, then the name in spaced capitals (0.12 em)
            var brand = Link(bar, "Brand", Ui.Track("CHESS CIVILIZATIONS", 0.12f), 24, GoldHi, home, true);
            brand.GetComponent<RectTransform>().At(36, 0, 440, 50, 0, 0.5f);
            var crown = Ui.Picture(brand.transform, "Crown", Theme.Icon("crown"));
            crown.color = GoldHi;
            crown.rectTransform.At(-36, 1, 24, 24, 0, 0.5f);
            var sec = Ui.Label(bar, "Section", Ui.Spaced(Lang.Upper(section), 1), Theme.Display, barTitle == null ? 15 : 13, barTitle == null ? Muted : Gold, TextAnchor.MiddleCenter);
            sec.rectTransform.At(0, barTitle == null ? 0 : 15, 600, 24);
            if (barTitle != null)
            {
                // section kicker over the window's title, centred in the app bar
                var bt = Ui.Label(bar, "SectionTitle", Ui.Spaced(Lang.Upper(barTitle), 1), Theme.Display, 26, Ivory, TextAnchor.MiddleCenter);
                bt.rectTransform.At(0, section.Length > 0 ? -13 : 0, 700, 34);
            }
            if (home != null)
            {
                var back = Link(bar, "Home", "‹   " + Ui.Spaced(Lang.Upper(Lang.T("Main menu")), 1), 15, Muted, home, false);
                back.GetComponent<RectTransform>().At(0, 0, 260, 40, 1, 0.5f);
                ((Text)back.targetGraphic).alignment = TextAnchor.MiddleRight;
            }

            var f = new Frame();
            var win = Ui.Image(root, "Window", WinBg, null, true);
            f.Window = win.rectTransform;
            float bottom = tagline != null ? Bottom : 24;
            f.Window.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), new Vector2(0, (bottom - BarH) / 2), new Vector2(width, -(BarH + bottom)));
            var tex = Tiled(f.Window, "Texture", PanelTile, new Color(1, 1, 1, 0.55f));
            tex.rectTransform.Fill();
            var glow = Ui.Image(f.Window, "Glow", Color.white, Theme.Gradient(true, 0, Theme.Hex("#463a2f", 0.55f), Theme.Hex("#1e1814", 0.2f), new Color(0, 0, 0, 0)));
            glow.rectTransform.Fill();
            var rim = win.gameObject.AddComponent<Outline>();
            rim.effectColor = Theme.Hex("#55432f"); rim.effectDistance = new Vector2(1.5f, -1.5f);
            var drop = win.gameObject.AddComponent<Shadow>();
            drop.effectColor = new Color(0, 0, 0, 0.55f); drop.effectDistance = new Vector2(0, -14);

            // head
            f.Head = Ui.Rect("Head", f.Window);
            f.Head.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, headH));
            var headShade = Ui.Image(f.Head, "Shade", Theme.Hex("#463a2f", 0.35f));
            headShade.rectTransform.Fill();
            Edge(f.Head, "Rule", Line, 0, 1.5f, false);
            var k = Ui.Label(f.Head, "Kicker", Ui.Spaced(Lang.Upper(kicker), 1), Theme.BodyBold, 16, Gold, TextAnchor.MiddleLeft);
            k.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0.6f, 0.5f), new Vector2(0, 0.5f), new Vector2(52, 30), new Vector2(-52, 26));
            var tt = Ui.Label(f.Head, "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, 50, Ivory, TextAnchor.MiddleLeft);
            tt.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0.7f, 0.5f), new Vector2(0, 0.5f), new Vector2(50, -14), new Vector2(-50, 62));
            var ts = tt.gameObject.AddComponent<Shadow>();
            ts.effectColor = new Color(0, 0, 0, 0.5f); ts.effectDistance = new Vector2(0, -2);
            f.Aside = Ui.Rect("Aside", f.Head);
            f.Aside.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-48, 0), new Vector2(720, headH - 30));

            // foot
            float footH = foot ? FootH : 0;
            if (foot)
            {
                f.Foot = Tiled(f.Window, "Foot", StoneTile, Theme.Hex("#8a8290")).rectTransform;
                f.Foot.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, footH));
                var line = Ui.Image(f.Foot, "GoldEdge", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#d8b46c"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0)));
                line.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 3));
                var gem = Ui.Image(f.Foot, "Gem", GoldHi);
                gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(13, 13));
                gem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            }

            f.Body = Ui.Rect("Body", f.Window);
            f.Body.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(0, (footH - headH) / 2), new Vector2(0, -(headH + footH)));

            if (tagline != null)
            {
                var tg = Ui.Label(root, "Tagline", tagline, Theme.Name, 20, Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
                tg.rectTransform.At(0, 26, 900, 30, 0.5f, 0);
            }
            return f;
        }

        // ───────── upright phone form (unity/PHONE-LAYOUT.md) ─────────
        // The same window, stacked for a phone held upright (600 canvas units across): app bar (brand · ‹ Menu),
        // head (gold kicker over the title), body, and a taller foot bar (status above a full-width row of plates).
        public const float PBarH = 76, PHeadH = 128, PFootH = 168, PSlimH = 104, PPad = 24;

        static Frame BuildUpright(Transform root, string kicker, string title, UnityAction home, bool foot, string barTitle, bool slim)
        {
            var page = Ui.Image(root, "Page", Page, null, true);
            page.rectTransform.Fill();
            page.Bleed();
            var bar = Ui.Image(root, "AppBar", Color.white, Theme.Gradient(true, 0, Theme.Hex("#0b0c10", 0.92f), Theme.Hex("#14151b", 0.86f)));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, PBarH));
            bar.Bleed();
            var brand = Link(bar.transform, "Brand", Ui.Track("CHESS CIVILIZATIONS", 0.1f), 19, GoldHi, home, true);
            brand.GetComponent<RectTransform>().At(PPad + 30, 0, 330, 50, 0, 0.5f);
            var crown = Ui.Picture(brand.transform, "Crown", Theme.Icon("crown"));
            crown.color = GoldHi;
            crown.rectTransform.At(-30, 1, 22, 22, 0, 0.5f);
            if (barTitle != null)
            {
                // the screen's own name in the brand's place: no second heading under it
                brand.gameObject.SetActive(false);
                var bt = Ui.Label(bar.transform, "SectionTitle", Ui.Spaced(Lang.Upper(barTitle), 1), Theme.Display, L.Title, Ivory, TextAnchor.MiddleLeft);
                bt.rectTransform.At(PPad, 0, 380, 50, 0, 0.5f);
            }
            if (home != null)
            {
                var back = Link(bar.transform, "Home", "‹  " + Ui.Spaced(Lang.Upper(Lang.T("Menu")), 1), L.Small, Text, home, false);
                back.GetComponent<RectTransform>().At(-PPad, 0, 200, L.Touch, 1, 0.5f);
                ((Text)back.targetGraphic).alignment = TextAnchor.MiddleRight;
            }

            var f = new Frame();
            var win = Ui.Image(root, "Window", WinBg, null, true);
            f.Window = win.rectTransform;
            f.Window.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(0, -PBarH / 2), new Vector2(0, -PBarH));
            win.Bleed();
            var tex = Tiled(f.Window, "Texture", PanelTile, new Color(1, 1, 1, 0.55f));
            tex.rectTransform.Fill();
            var glow = Ui.Image(f.Window, "Glow", Color.white, Theme.Gradient(true, 0, Theme.Hex("#463a2f", 0.55f), Theme.Hex("#1e1814", 0.2f), new Color(0, 0, 0, 0)));
            glow.rectTransform.Fill();

            // head: kicker + title (a screen without them uses the head for its own content, e.g. the profile's civilization)
            float headH = string.IsNullOrEmpty(kicker) && string.IsNullOrEmpty(title) ? 0 : PHeadH;
            f.Head = Ui.Rect("Head", f.Window);
            f.Head.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, headH));
            if (headH > 0)
            {
                var headShade = Ui.Image(f.Head, "Shade", Theme.Hex("#463a2f", 0.35f));
                headShade.rectTransform.Fill();
                Edge(f.Head, "Rule", Line, 0, 1.5f, false);
                string k = kicker ?? "", t = title ?? "";
                var kl = Ui.Label(f.Head, "Kicker", Ui.Spaced(Lang.Upper(k), 1), Theme.BodyBold, L.Min, Gold, TextAnchor.MiddleLeft);
                kl.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(PPad, -22), new Vector2(-2 * PPad, 26));
                var tt = Ui.Label(f.Head, "Title", Ui.Spaced(Lang.Upper(t), 1), Theme.Display, 38, Ivory, TextAnchor.MiddleLeft);
                tt.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(PPad, -52), new Vector2(-2 * PPad, 52));
                var ts = tt.gameObject.AddComponent<Shadow>();
                ts.effectColor = new Color(0, 0, 0, 0.5f); ts.effectDistance = new Vector2(0, -2);
            }
            // the aside: a slot under the title at the right (status words); screens put their tabs in the body
            f.Aside = Ui.Rect("Aside", f.Head);
            f.Aside.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 8), new Vector2(-2 * PPad, 30));

            float footH = !foot ? 0 : slim ? PSlimH : PFootH;
            f.Slim = slim;
            if (foot)
            {
                f.Foot = Tiled(f.Window, "Foot", StoneTile, Theme.Hex("#8a8290")).rectTransform;
                f.Foot.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, footH));
                f.Foot.GetComponent<Image>().Bleed();
                var line = Ui.Image(f.Foot, "GoldEdge", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#d8b46c"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0)));
                line.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 3));
                var gem = Ui.Image(f.Foot, "Gem", GoldHi);
                gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(12, 12));
                gem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            }
            f.Body = Ui.Rect("Body", f.Window);
            f.Body.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(0, (footH - headH) / 2), new Vector2(0, -(headH + footH)));
            return f;
        }

        /// <summary>The body's height in the upright form (canvas units), known before the layout pass.</summary>
        public static float BodyHeight(Frame f) => Boot.Canvas.y - PBarH - f.Head.sizeDelta.y - (f.Foot != null ? f.Foot.sizeDelta.y : 0);

        /// <summary>The whole body as one vertical scroll (upright form); fill the content from y = 0 down, then call
        /// <see cref="EndScroll"/> with the lowest y.</summary>
        public static RectTransform BodyScroll(Frame f, out ScrollRect scroll, float top = 0, string part = "")
        {
            float h = BodyHeight(f) - top;
            var content = Scroll(f.Body, "BodyScroll", 0, -top, Boot.PortraitW, h, out scroll, part);
            // the whole width, so the content lines up with the head and the foot; the thin bar lies over the gutter
            content.sizeDelta = new Vector2(0, h);
            scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHide;
            ((RectTransform)scroll.verticalScrollbar.transform).sizeDelta = new Vector2(5, 0);
            return content;
        }

        /// <summary>Closes a list whose lowest line is at <paramref name="y"/>: sets its height and puts it back where the player
        /// had scrolled it before a choice drew the screen again.</summary>
        public static void EndScroll(RectTransform content, float y, float foot = 32)
        {
            content.sizeDelta = new Vector2(content.sizeDelta.x, -y + foot);
            BackInPlace(content);
        }

        static void BackInPlace(RectTransform content)
        {
            var view = (RectTransform)content.parent;
            if (!places.TryGetValue(view.name, out float at)) return;
            float height = view.rect.height, room = Mathf.Max(0, content.sizeDelta.y - height), to = Mathf.Clamp(at, 0, room);
            content.anchoredPosition = new Vector2(content.anchoredPosition.x, to);
            // the choice just tapped stays under the finger, also when something above it got taller or the list shorter
            var (was, now) = Held(content);
            if (now == null) return;
            float off = (was.position.y - now.position.y) / content.lossyScale.y;
            if (Mathf.Abs(off) < 1) return;
            to = Mathf.Max(0, to + off);
            // a list that is now too short to be scrolled that far gets room at its end until it is drawn again
            if (to > room) content.sizeDelta = new Vector2(content.sizeDelta.x, to + height);
            content.anchoredPosition = new Vector2(content.anchoredPosition.x, to);
            places[view.name] = to;
        }

        /// <summary>The control tapped last, in the list being replaced (it is only gone at the end of the frame), and the same one
        /// in the new list. Nulls when it was not in this list or not in sight.</summary>
        static (Transform was, Transform now) Held(RectTransform content)
        {
            var events = UnityEngine.EventSystems.EventSystem.current;
            var was = events != null && events.currentSelectedGameObject != null ? events.currentSelectedGameObject.transform : null;
            var list = was != null ? was.GetComponentInParent<ScrollRect>() : null;
            if (list == null || list.content == content || list.viewport == null || list.viewport.name != content.parent.name) return (null, null);
            if (!list.viewport.rect.Contains((Vector2)list.viewport.InverseTransformPoint(was.position))) return (null, null);
            Transform now = null;
            foreach (var s in content.GetComponentsInChildren<Selectable>())
            {
                if (s.name != was.name) continue;
                if (now != null) return (null, null);   // two of that name: no telling which
                now = s.transform;
            }
            return (was, now);
        }

        /// <summary>A list built by hand (its height already set) keeps its place the same way, under its viewport's name.</summary>
        public static void KeepPlace(ScrollRect scroll)
        {
            var content = scroll.content;
            string key = content.parent.name;
            BackInPlace(content);
            scroll.onValueChanged.AddListener(_ => places[key] = content.anchoredPosition.y);
        }

        /// <summary>How far down each list of the open screen stands (canvas units), by its viewport's name.</summary>
        static readonly Dictionary<string, float> places = new Dictionary<string, float>();

        /// <summary>The next lists start at their top (another screen opens).</summary>
        public static void ForgetScrolls() => places.Clear();

        /// <summary>Plates in a row of equal widths, filling <paramref name="w"/> from x.</summary>
        public static List<Button> PlateRow(Transform parent, float x, float y, float w, float h, int size, params (string label, bool gold, UnityAction act)[] items)
        {
            var list = new List<Button>();
            float gap = 10, pw = (w - (items.Length - 1) * gap) / items.Length, px = x;
            foreach (var it in items)
            {
                var b = Plate(parent, it.label, it.label, it.gold, it.act, size);
                b.GetComponent<RectTransform>().At(px, y, pw, h, 0, 1);
                px += pw + gap;
                list.Add(b);
            }
            return list;
        }

        /// <summary>Spaced gold caption + a hairline under it (upright sections); returns the y below it.</summary>
        public static float PSection(Transform parent, string text, float y, string note = null)
        {
            var k = Ui.Label(parent, "Sec" + text, Ui.Spaced(Lang.Upper(text), 1), Theme.BodyBold, L.Min, Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(PPad, y, Boot.PortraitW - 2 * PPad, 28, 0, 1);
            if (!string.IsNullOrEmpty(note))
            {
                var n = Ui.Label(parent, "SecNote" + text, note, Theme.Name, L.Min, GoldHi, TextAnchor.MiddleRight, FontStyle.Italic);
                n.rectTransform.At(-PPad, y, Boot.PortraitW - 2 * PPad, 28, 1, 1);
            }
            var r = Ui.Image(parent, "SecRule" + text, LineSoft);
            r.rectTransform.At(PPad, y - 32, Boot.PortraitW - 2 * PPad, 1, 0, 1);
            return y - 44;
        }

        /// <summary>A wrapped paragraph at (x, y) of width w (upright form); returns the y below it.</summary>
        public static float Para(Transform parent, string name, string text, float x, float y, float w, int size, Color color, FontStyle style = FontStyle.Normal)
        {
            var l = Ui.Label(parent, name, text, Theme.Name, size, color, TextAnchor.UpperLeft, style);
            l.horizontalOverflow = HorizontalWrapMode.Wrap;
            l.rectTransform.At(x, y, w, 10, 0, 1);
            float h = Mathf.Max(size * TextFit.Line, l.preferredHeight + 4);
            if (h < size * TextFit.Line * 2) h = size * TextFit.Line * 2.05f;   // a one-line box is a paragraph box all the same
            l.rectTransform.sizeDelta = new Vector2(w, h);
            float lines = Mathf.Max(1, Mathf.Ceil((l.preferredHeight + 2) / (size * TextFit.Line)));
            return y - lines * size * TextFit.Line - 6;
        }

        /// <summary>Text-only link (app bar).</summary>
        static Button Link(Transform parent, string name, string label, int size, Color color, UnityAction onClick, bool display)
        {
            var t = Ui.Label(parent, name, label, display ? Theme.Display : Theme.BodyBold, size, color, TextAnchor.MiddleLeft);
            t.raycastTarget = true;
            var b = t.gameObject.AddComponent<Button>();
            b.targetGraphic = t;
            var c = b.colors; c.highlightedColor = new Color(1.25f, 1.2f, 1.1f, 1); c.colorMultiplier = 1.3f; b.colors = c;
            if (onClick != null) b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
            return b;
        }

        /// <summary>Carved stone plate or brushed-gold plate with spaced capitals.</summary>
        public static Button Plate(Transform parent, string name, string label, bool gold, UnityAction onClick, int size = 18, string icon = null, bool iconRight = false)
        {
            var img = Ui.Image(parent, name, Color.white, gold ? PlateGold : PlateDark, true);
            img.type = Image.Type.Sliced;
            var b = img.gameObject.AddComponent<Button>();
            var c = b.colors;
            c.normalColor = Color.white; c.highlightedColor = new Color(1.14f, 1.12f, 1.08f, 1); c.pressedColor = new Color(0.86f, 0.84f, 0.8f, 1);
            c.selectedColor = Color.white; c.disabledColor = new Color(0.62f, 0.6f, 0.58f, 0.8f); c.colorMultiplier = 1.2f; c.fadeDuration = 0.12f;
            b.colors = c;
            b.targetGraphic = img;
            if (onClick != null) b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
            var ink = gold ? Ink : Theme.Hex("#e8dfcf");
            var t = Ui.Label(img.transform, "Label", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, size, ink, TextAnchor.MiddleCenter);
            t.rectTransform.Fill(14, 0, 14, 0);
            var sh = t.gameObject.AddComponent<Shadow>();
            sh.effectColor = gold ? new Color(1, 0.9f, 0.67f, 0.45f) : new Color(0, 0, 0, 0.8f);
            sh.effectDistance = new Vector2(0, -1.2f);
            if (gold) img.gameObject.AddComponent<GoldPlateState>().Init(b, img, t, sh);
            if (icon != null)
            {
                float isz = size + 2;
                var ic = Ui.Picture(img.transform, "Icon", Theme.Icon(icon));
                ic.color = ink;
                ic.rectTransform.At(0, 0, isz, isz);
                float room = 14 + isz + PlateIcon.Gap;
                t.rectTransform.Fill(iconRight ? 14 : room, 0, iconRight ? room : 14, 0);
                img.gameObject.AddComponent<PlateIcon>().Init(t, ic.rectTransform, iconRight);
            }
            return b;
        }

        /// <summary>Stone tray that holds plates.</summary>
        public static Image Well(Transform parent, string name)
        {
            var w = Tiled(parent, name, StoneTile, Theme.Hex("#8f8796"));
            var o = w.gameObject.AddComponent<Outline>();
            o.effectColor = new Color(0, 0, 0, 0.55f); o.effectDistance = new Vector2(1.5f, -1.5f);
            var inner = Ui.Image(w.transform, "InnerShade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.45f), new Color(0, 0, 0, 0), new Color(0, 0, 0, 0)));
            inner.rectTransform.Fill();
            return w;
        }

        /// <summary>Segmented toggle in a well; the active option is a gold plate.</summary>
        public static void Toggle(Transform parent, string[] labels, int active, System.Action<int> pick, float plateW = 200, float plateH = 58)
        {
            var well = Well(parent, "Toggle");
            float w = labels.Length * plateW + (labels.Length - 1) * 8 + 16;
            well.rectTransform.At(0, 0, w, plateH + 16, 1, 0.5f);
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                var p = Plate(well.transform, "Mode" + i, labels[i], i == active, () => pick(idx), 17);
                p.GetComponent<RectTransform>().At(8 + i * (plateW + 8), 0, plateW, plateH, 0, 0.5f);
            }
        }

        /// <summary>Kicker + title + optional note on the right; returns the y below it.</summary>
        public static float SectionHead(Transform parent, string kicker, string title, string note, float y, float pad = 44)
        {
            if (!string.IsNullOrEmpty(kicker))
            {
                var k = Ui.Label(parent, "Kicker", Ui.Spaced(Lang.Upper(kicker), 1), Theme.BodyBold, 15, Gold, TextAnchor.MiddleLeft);
                k.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(pad, y), new Vector2(-2 * pad, 22));
                y -= 26;
            }
            var t = Ui.Label(parent, "Heading", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, 34, Ivory, TextAnchor.MiddleLeft);
            t.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(pad, y), new Vector2(-2 * pad, 44));
            if (!string.IsNullOrEmpty(note))
            {
                var n = Ui.Label(parent, "Note", note, Theme.Name, 20, Theme.Hex("#cdbb9c"), TextAnchor.MiddleRight);
                n.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(1, 1), new Vector2(-pad, y - 8), new Vector2(-2 * pad, 32));
            }
            return y - 58;
        }

        /// <summary>Small spaced label (field captions).</summary>
        public static Text Caption(Transform parent, string name, string text, float x, float y, float w, TextAnchor align = TextAnchor.MiddleLeft)
        {
            var l = Ui.Label(parent, name, Ui.Spaced(Lang.Upper(text), 1), Theme.BodyBold, 14, Muted, align);
            l.rectTransform.At(x, y, w, 22, 0, 1);
            return l;
        }

        /// <summary>Status text in the foot bar (bold line + note).</summary>
        public static void Status(Frame f, string title, string note, Color? titleColor = null)
        {
            if (f.Slim) return;
            if (Boot.ScreenCompact)
            {
                var pt = Ui.Label(f.Foot, "StatusTitle", title, Theme.Name, L.Small, titleColor ?? Ivory, TextAnchor.MiddleCenter, FontStyle.Bold);
                pt.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(PPad, -14), new Vector2(-2 * PPad, 28));
                var pn = Ui.Label(f.Foot, "StatusNote", note, Theme.Name, L.Min, Muted, TextAnchor.MiddleCenter);
                pn.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(PPad, -42), new Vector2(-2 * PPad, 26));
                return;
            }
            var t = Ui.Label(f.Foot, "StatusTitle", title, Theme.Name, 22, titleColor ?? Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            t.rectTransform.At(40, 14, 900, 30, 0, 0.5f);
            var n = Ui.Label(f.Foot, "StatusNote", note, Theme.Name, 18, Muted, TextAnchor.MiddleLeft);
            n.rectTransform.At(40, -16, 900, 26, 0, 0.5f);
        }

        /// <summary>Foot-bar actions, right-aligned, in the given order (left to right).</summary>
        public static List<Button> Actions(Frame f, params (string label, bool gold, UnityAction act)[] items)
        {
            if (Boot.ScreenCompact)
                return PlateRow(f.Foot, PPad, f.Slim ? -17 : -76, Boot.PortraitW - 2 * PPad, L.Touch, L.Min, items);
            var list = new List<Button>();
            float x = -36;
            for (int i = items.Length - 1; i >= 0; i--)
            {
                float w = items[i].gold ? 300 : 210;
                var b = Plate(f.Foot, items[i].label, items[i].label, items[i].gold, items[i].act, 18);
                b.GetComponent<RectTransform>().At(x, 0, w, 64, 1, 0.5f);
                x -= w + 16;
                list.Insert(0, b);
            }
            return list;
        }

        /// <summary>A selectable card in the window palette: brown panel, gold edge when chosen.</summary>
        public static Button Choice(Transform parent, string name, bool selected, UnityAction onClick)
        {
            var bg = Tiled(parent, name, PanelTile, selected ? Theme.Hex("#b08d63") : Theme.Hex("#7d6a5a"), true);
            var o = bg.gameObject.AddComponent<Outline>();
            o.effectColor = selected ? Gold : Theme.Hex("#967654", 0.4f);
            o.effectDistance = selected ? new Vector2(2, -2) : new Vector2(1, -1);
            if (selected)
            {
                var g = Ui.Image(bg.transform, "Glow", Color.white, Theme.Gradient(true, 0, Theme.Hex("#e3c287", 0.22f), Theme.Hex("#78542a", 0.1f)));
                g.rectTransform.Fill();
            }
            var b = bg.gameObject.AddComponent<Button>();
            b.targetGraphic = bg;
            var c = b.colors; c.highlightedColor = new Color(1.15f, 1.12f, 1.08f, 1); c.colorMultiplier = 1.2f; b.colors = c;
            if (onClick != null) b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
            return b;
        }

        /// <summary>Small gold check badge in a corner.</summary>
        /// <summary>A choice that is not open: dimmed, not pressable, a lock where the check would be.</summary>
        public static void Locked(Button b, float x, float y, float size, float anchorY = 1)
        {
            b.interactable = false;
            var g = b.gameObject.AddComponent<CanvasGroup>();
            g.alpha = 0.45f;
            var l = Ui.Picture(b.transform, "Lock", Theme.Icon("lock"));
            l.color = Ivory;
            l.rectTransform.At(x, y, size, size, 1, anchorY);
        }

        public static void Check(Transform parent, float x = -12, float y = -12, float size = 24)
        {
            var c = Ui.Image(parent, "Check", GoldHi, Theme.Circle);
            c.rectTransform.At(x, y, size, size, 1, 1);
            var t = Ui.Picture(c.transform, "Tick", Theme.Icon("check"));
            t.color = Ink;
            t.rectTransform.Fill(size * 0.16f, size * 0.16f, size * 0.16f, size * 0.16f);
        }

        /// <summary>A vertical scroll area (mouse wheel and drag) at (x, y) from the parent's top-left; returns the content to fill
        /// (anchored at the top; close it with <see cref="EndScroll"/>). Its place is kept while the screen is open, however often it
        /// is drawn again; give another <paramref name="part"/> to a list that shows something else (another tab) in the same spot.</summary>
        public static RectTransform Scroll(Transform parent, string name, float x, float y, float w, float h, out ScrollRect scroll, string part = "")
        {
            var view = Ui.Image(parent, part.Length > 0 ? name + "/" + part : name, new Color(0, 0, 0, 0.001f), null, true);
            view.rectTransform.At(x, y, w, h, 0, 1);
            view.gameObject.AddComponent<RectMask2D>();
            var content = Ui.Rect("Content", view.transform);
            content.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(-14, h));
            scroll = view.gameObject.AddComponent<ScrollRect>();
            scroll.content = content; scroll.viewport = view.rectTransform;
            scroll.horizontal = false; scroll.vertical = true;
            scroll.movementType = ScrollRect.MovementType.Clamped;
            scroll.scrollSensitivity = 40;
            // a thin gold scrollbar on the right
            var track = Ui.Image(view.transform, "Scrollbar", Theme.Hex("#0a0705", 0.6f), Theme.Rounded, true);
            track.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(1, 0.5f), Vector2.zero, new Vector2(8, 0));
            var area = Ui.Rect("Sliding Area", track.transform).Fill();
            var handle = Ui.Image(area, "Handle", Gold, Theme.Rounded, true);
            handle.rectTransform.Fill();
            var bar = track.gameObject.AddComponent<Scrollbar>();
            bar.handleRect = handle.rectTransform; bar.targetGraphic = handle;
            bar.direction = Scrollbar.Direction.BottomToTop;
            scroll.verticalScrollbar = bar;
            scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHideAndExpandViewport;
            KeepPlace(scroll);
            return content;
        }

        /// <summary>Dark text field (legacy InputField) in the window palette.</summary>
        public static InputField Field(Transform parent, string name, string value, string placeholder, int limit = 18)
        {
            var bg = Ui.Image(parent, name, Theme.Hex("#0a0705", 0.6f), Theme.Rounded, true);
            var o = bg.gameObject.AddComponent<Outline>();
            o.effectColor = Line; o.effectDistance = new Vector2(1, -1);
            var text = Ui.Label(bg.transform, "Text", "", Theme.Name, 28, Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            text.rectTransform.Fill(18, 0, 18, 0); text.supportRichText = false;
            var ph = Ui.Label(bg.transform, "Placeholder", placeholder, Theme.Name, 24, Muted, TextAnchor.MiddleLeft, FontStyle.Italic);
            ph.rectTransform.Fill(18, 0, 18, 0);
            var input = bg.gameObject.AddComponent<InputField>();
            input.textComponent = text; input.placeholder = ph; input.characterLimit = limit; input.text = value;
            return input;
        }

        /// <summary>The name of an account stays: a lock at the field's end in place of the pencil.</summary>
        public static void FixedField(InputField input, float lockSize)
        {
            input.interactable = false;
            input.transition = Selectable.Transition.None;
            var l = Ui.Picture(input.transform, "Lock", Theme.Icon("lock"));
            l.color = Sand;
            l.rectTransform.At(-14, 0, lockSize, lockSize, 1, 0.5f);
        }
    }

    /// <summary>A gold plate that cannot be pressed turns into the stone plate with muted ivory text (as the web's
    /// .plate.gold:disabled): dark ink on a dimmed gold plate could not be read.</summary>
    public class GoldPlateState : MonoBehaviour
    {
        Button button; Image plate; Text label; Shadow shade; Image icon;
        bool? shown;
        static readonly Color Muted = Theme.Hex("#c9bba3");

        public void Init(Button b, Image img, Text t, Shadow s) { button = b; plate = img; label = t; shade = s; Apply(); }

        void LateUpdate() => Apply();

        void Apply()
        {
            if (button == null) return;
            if (icon == null) { var tr = transform.Find("Icon"); if (tr != null) icon = tr.GetComponent<Image>(); }
            bool on = button.interactable;
            if (shown == on) return;
            shown = on;
            plate.sprite = on ? Win.PlateGold : Win.PlateDark;
            label.color = on ? Win.Ink : Muted;
            if (icon != null) icon.color = on ? Win.Ink : Muted;
            shade.effectColor = on ? new Color(1, 0.9f, 0.67f, 0.45f) : new Color(0, 0, 0, 0.8f);
            // the stone plate is already dark: no extra dimming on top of it
            var c = button.colors; c.disabledColor = on ? c.disabledColor : new Color(0.9f, 0.9f, 0.9f, 1); button.colors = c;
        }
    }

    /// <summary>Keeps a plate's icon right before its label. The label is centred and gets smaller on a narrow plate (FitLine), so
    /// the icon follows the width the text is drawn with, whenever the text, its size or the plate changes.</summary>
    public class PlateIcon : MonoBehaviour
    {
        public const float Gap = 10;
        Text label; RectTransform icon;
        string text; int size; float width = -1;
        bool right;

        public void Init(Text t, RectTransform i, bool after = false) { label = t; icon = i; right = after; Place(); }

        void LateUpdate() => Place();

        void Place()
        {
            if (label == null || icon == null) return;
            float w = label.rectTransform.rect.width;
            if (label.fontSize == size && Mathf.Abs(w - width) < 0.5f && label.text == text) return;
            text = label.text; size = label.fontSize; width = w;
            float drawn = w > 1 ? Mathf.Min(label.preferredWidth, w) : label.preferredWidth, isz = icon.sizeDelta.x;
            // the label's box starts after the icon's place, so its middle lies that much to the right of the plate's
            float x = (isz + Gap) / 2 - drawn / 2 - Gap - isz / 2;
            icon.anchoredPosition = new Vector2(right ? -x : x, 0);
        }
    }
}
