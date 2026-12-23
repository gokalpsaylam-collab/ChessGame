// The material of the profile, statistics, collection, achievements and settings screens (the web's `.px`): everything is cut
// into the window's stone. A group is a recess shaded from its upper edge with a lit lower lip; bars, switches, tabs and the
// grooves that plates lie in are cut deeper into it. Its caption has a rule running out.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static partial class Win
    {
        public static readonly Color Bronze = Theme.Hex("#5d4830"), CardEdge = Theme.Hex("#120c09"), CardFace = Theme.Hex("#17110e"),
            Sand = Theme.Hex("#cdb48c"), Bright = Theme.Hex("#f3d590"), Lit = Theme.Hex("#f0cf86");

        static readonly Dictionary<string, Sprite> cuts = new Dictionary<string, Sprite>();
        static readonly Color None = new Color(0, 0, 0, 0);

        /// <summary>Lays a recess over <paramref name="box"/>: a ground from <paramref name="top"/> to <paramref name="bottom"/>, inside
        /// it the shade that falls from the upper edge (<paramref name="blur"/> wide, <paramref name="drop"/> lower, <paramref name="dark"/>
        /// strong) and under it a lit lip. A box of a known height gives <paramref name="h"/> (drawn as high, stretched sideways);
        /// 0 is for one plain ground of any size.</summary>
        public static Image Cut(Transform box, float h, float radius, Color top, Color bottom, float blur, float drop, float dark, float lip = 0.12f, Color? shade = null)
        {
            const int K = 3;   // pixels per unit, sharp on a phone's display
            const float LipH = 1.3f;
            var sc = shade ?? Color.black;
            string key = $"{h:0.#}|{radius}|{ColorUtility.ToHtmlStringRGBA(top)}|{ColorUtility.ToHtmlStringRGBA(bottom)}|{blur}|{drop}|{dark}|{lip}|{ColorUtility.ToHtmlStringRGB(sc)}";
            if (!cuts.TryGetValue(key, out var sprite) || sprite == null)
            {
                float below = lip > 0 ? LipH : 0, edge = Mathf.Ceil(radius + blur + drop), w = 2 * edge + 2, bh = h > 0 ? h : w;
                float Inside(float x, float y)   // how far inside the rounded box a point is
                {
                    float dx = Mathf.Abs(x - w / 2) - (w / 2 - radius), dy = Mathf.Abs(y - bh / 2) - (bh / 2 - radius);
                    return radius - Mathf.Min(Mathf.Max(dx, dy), 0) - new Vector2(Mathf.Max(dx, 0), Mathf.Max(dy, 0)).magnitude;
                }
                sprite = MenuScreen.Draw(Mathf.RoundToInt(w * K), Mathf.RoundToInt((bh + below) * K), (x, y) =>
                {
                    x /= K; y /= K;
                    float d = Inside(x, y);
                    if (d < 0) return below > 0 && Inside(x, y - below) >= 0 ? new Color(1, 0.92f, 0.78f, lip) : None;
                    var g = Color.Lerp(top, bottom, y / bh);
                    float s = Mathf.Clamp01(0.5f - Inside(x, y - drop) / blur);
                    s = s * s * (3 - 2 * s) * dark;
                    if (d < 1) s = Mathf.Max(s, 0.6f * dark);
                    float a = s + g.a * (1 - s), k = a > 0 ? s / a : 0;
                    return new Color(Mathf.Lerp(g.r, sc.r, k), Mathf.Lerp(g.g, sc.g, k), Mathf.Lerp(g.b, sc.b, k), a);
                }, 100 * K, new Vector4(edge * K, h > 0 ? 0 : (edge + below) * K, edge * K, h > 0 ? 0 : edge * K), 2);
                cuts[key] = sprite;
            }
            var img = Ui.Image(box, "Cut", Color.white, sprite);
            img.type = Image.Type.Sliced;
            img.rectTransform.Fill(0, 0, 0, lip > 0 ? -LipH : 0);
            return img;
        }

        /// <summary>The groove that the plates of one choice lie in.</summary>
        public static RectTransform Groove(Transform parent, string name, float x, float y, float w, float h)
        {
            var r = Ui.Rect(name, parent).At(x, y, w, h, 0, 1);
            Cut(r, 0, 7, new Color(0, 0, 0, 0.42f), new Color(0, 0, 0, 0.42f), 7, 2, 0.9f, 0.1f);
            return r;
        }

        /// <summary>The chosen plate of a groove: pressed in, shaded from its upper edge. A low plate (short phones) has no room for
        /// the shade beside its words.</summary>
        public static void PressIn(Button plate)
        {
            if (plate.GetComponent<RectTransform>().rect.height < 46) return;
            var c = Cut(plate.transform, 0, 6, None, None, 6, 3, 0.5f, 0, Theme.Hex("#281200"));
            c.rectTransform.Fill(4, 4, 4, 4);
            c.transform.SetAsFirstSibling();
        }

        /// <summary>The recess of a group: the window's stone, darker and shaded from above.</summary>
        public static RectTransform Panel(Transform parent, string name, float x, float y, float w, float h)
        {
            var box = Ui.Image(parent, name, Theme.Hex("#1f1b22"), Theme.Rounded, true);
            box.pixelsPerUnitMultiplier = 10f / 8;
            box.rectTransform.At(x, y, w, h, 0, 1);
            Tiled(box.transform, "Stone", StoneTile, Theme.Hex("#8f8796")).rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);   // its square corners stay inside the round ones
            Ui.Image(box.transform, "Dark", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.42f), new Color(0, 0, 0, 0.2f))).rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);
            Cut(box.transform, 0, 8, None, None, 10, 3, 0.85f, 0.09f);
            return box.rectTransform;
        }

        /// <summary>A small dark slot in a list or a grid (the web's achievement cards): <paramref name="edge"/> is its thin edge.</summary>
        public static RectTransform Slot(Transform parent, string name, float x, float y, float w, float h, Color? edge = null)
        {
            var box = Ui.Image(parent, name, edge ?? CardEdge, Theme.Rounded, true);
            box.pixelsPerUnitMultiplier = 2;
            box.rectTransform.At(x, y, w, h, 0, 1);
            var face = Ui.Image(box.transform, "Face", CardFace, Theme.Rounded);
            face.pixelsPerUnitMultiplier = 2;
            face.rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            Cut(box.transform, 0, 5, None, None, 7, 2, 0.8f, 0.1f);
            return box.rectTransform;
        }

        /// <summary>A caption in spaced gold capitals, its rule running out to the right, before the number it counts (if any).</summary>
        public static void PanelTitle(Transform parent, string text, float x, float y, float w, int size, string value = null)
        {
            var k = Ui.Label(parent, "Title" + text, Ui.Spaced(Lang.Upper(text), 1), Theme.Display, size, GoldHi, TextAnchor.MiddleLeft);
            float vw = 0;
            if (!string.IsNullOrEmpty(value))
            {
                var v = Ui.Label(parent, "Count" + text, value, Theme.Display, size + 12, Bright, TextAnchor.MiddleRight);
                vw = v.preferredWidth + 6;
                v.rectTransform.At(x + w - vw, y, vw, 30, 0, 1);
                vw += 14;
            }
            float tw = Mathf.Min(k.preferredWidth + 2, w - vw);
            k.rectTransform.At(x, y, tw, 30, 0, 1);
            float rw = w - vw - tw - 14;
            if (rw < 10) return;
            var r = Ui.Image(parent, "Rule" + text, Color.white, Theme.Gradient(false, 0, Theme.Hex("#c99a4e", 0.55f), Theme.Hex("#c99a4e", 0)));
            r.rectTransform.At(x + tw + 14, y - 15, rw, 1.5f, 0, 1);
        }

        /// <summary>A progress bar: a groove, filled with gold that lies in it.</summary>
        public static void Bar(Transform parent, string name, float x, float y, float w, float h, float share)
        {
            var groove = Ui.Rect(name, parent).At(x, y, w, h, 0, 1);
            Cut(groove, h, Mathf.Min(3, h / 2), Theme.Hex("#0b0706"), Theme.Hex("#0b0706"), 4, 2, 0.9f);
            share = Mathf.Clamp01(share);
            if (share > 0) Fill(groove, 0, Mathf.Max(h, w * share), h, Theme.Hex("#8d6325"), Theme.Hex("#d9ad5e"));
        }

        /// <summary>What lies in a groove <paramref name="h"/> high, from <paramref name="x"/> on.</summary>
        public static Image Fill(Transform groove, float x, float w, float h, Color top, Color bottom)
        {
            var box = Ui.Rect("Fill", groove).At(x, 0, w, h, 0, 0.5f);
            return Cut(box, h, Mathf.Min(3, h / 2), top, bottom, 3, 2, 0.45f, 0);
        }

        /// <summary>A choice as a dark slot with a thin edge: gold when chosen, warmly lit for the finest ones; the picture and the
        /// words are the caller's.</summary>
        public static Button Card(Transform parent, string name, float x, float y, float w, float h, bool selected, UnityAction onClick, bool grand = false, bool tried = false)
        {
            var edge = Ui.Image(parent, name, selected || tried ? Lit : grand ? Theme.Hex("#7f6030") : CardEdge, Theme.Rounded, true);
            edge.pixelsPerUnitMultiplier = 1.4f;
            edge.rectTransform.At(x, y, w, h, 0, 1);
            float b = selected ? 2.5f : 1.5f;
            var face = Ui.Image(edge.transform, "Face", Color.white, selected
                ? Theme.Gradient(true, 6, Theme.Hex("#5a4527"), Theme.Hex("#33261a"), Theme.Hex("#2d2015"))
                : Theme.Gradient(true, 6, CardFace, CardFace));
            face.type = Image.Type.Sliced;
            face.rectTransform.Fill(b, b, b, b);
            if (!selected) Cut(edge.transform, 0, 6, None, None, 7, 2, 0.8f, 0.1f).rectTransform.Fill(b, b, b, 0);
            if (grand && !selected)
            {
                var glow = Ui.Image(edge.transform, "Glow", Theme.Hex("#dea448", 0.32f), Theme.Art("Ui/soft-light"));
                glow.rectTransform.At(0, h * 0.06f, w * 0.96f, h * 0.86f);
            }
            var btn = edge.gameObject.AddComponent<Button>();
            btn.targetGraphic = face;
            var c = btn.colors; c.highlightedColor = new Color(1.2f, 1.15f, 1.05f, 1); c.pressedColor = new Color(0.8f, 0.78f, 0.74f, 1); c.selectedColor = Color.white; c.colorMultiplier = 1.2f; btn.colors = c;
            if (onClick != null) btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
            return btn;
        }

        /// <summary>Words of one or two lines in the middle of a box (a name under a picture).</summary>
        public static Text Words(Transform parent, string name, string text, int size, Color color, float x, float y, float w, float h, TextAnchor align = TextAnchor.MiddleCenter, Font font = null)
        {
            var t = Ui.Label(parent, name, text, font ?? Theme.BodyBold, size, color, align);
            t.lineSpacing = 0.74f;
            t.rectTransform.At(x, y, w, Mathf.Max(h, size * TextFit.Line * 1.9f), 0, 1);
            float extra = t.rectTransform.sizeDelta.y - h;
            if (extra > 0 && align == TextAnchor.MiddleCenter) t.rectTransform.anchoredPosition += new Vector2(0, extra / 2);
            return t;
        }

        /// <summary>A lock before a short condition ("1600 MMR"), both centred.</summary>
        public static void Need(Transform parent, string text, bool locked, float cx, float y, float w, int size, Color color)
        {
            var t = Ui.Label(parent, "Need", text, Theme.BodyBold, size, color, TextAnchor.MiddleCenter);
            float isz = size * 0.86f, room = locked ? isz + 6 : 0, tw = Mathf.Min(t.preferredWidth + 2, w - room);
            t.rectTransform.At(cx - (tw + room) / 2 + room, y, tw, size * 1.52f, 0, 1);
            if (!locked) return;
            var ic = Ui.Picture(parent, "NeedLock", Theme.Icon("lock"));
            ic.color = color;
            ic.rectTransform.At(cx - (tw + room) / 2, y - (size * 1.52f - isz) / 2, isz, isz, 0, 1);
        }

        /// <summary>A switch: a slot with a block lying in it, lit at the right when on, dark at the left when off. The whole
        /// <paramref name="hit"/> (the setting's row) turns it.</summary>
        public static void Switch(RectTransform hit, float h, bool on, UnityAction flip)
        {
            var slot = Ui.Rect("Switch", hit).At(0, 0, h * 2.05f, h, 1, 0.5f);
            Cut(slot, h, 5, Theme.Hex(on ? "#1c1108" : "#0b0706"), Theme.Hex(on ? "#4a2f10" : "#0b0706"), 7, 3, 1, 0.16f);
            const float gap = 3.5f;
            float bh = h - 2 * gap, bw = h * 0.9f;
            if (on)
            {
                var glow = Ui.Image(slot, "Glow", Theme.Hex("#ffb04a", 0.35f), Theme.Art("Ui/soft-light"));
                glow.rectTransform.At(10, 0, bw + 27, bh + 27, 1, 0.5f);
            }
            var block = Ui.Rect("Block", slot).At(on ? -gap : gap, 0, bw, bh, on ? 1 : 0, 0.5f);
            var face = on ? Cut(block, bh, 3.5f, Theme.Hex("#a87331"), Theme.Hex("#ffd98a"), 5, 3, 0.7f, 0, Theme.Hex("#321600"))
                : Cut(block, bh, 3.5f, Theme.Hex("#1d1713"), Theme.Hex("#3a322b"), 5, 2, 0.8f, 0.12f);
            var b = hit.gameObject.AddComponent<Button>();
            b.targetGraphic = face;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); flip(); });
        }

        /// <summary>Two or more words side by side in one recess, the chosen one lit from below (the stage's Match / Main menu).</summary>
        public static void Segments(Transform parent, string name, string[] labels, int active, System.Action<int> pick, float x, float y, float w, float h, int size)
        {
            var edge = Ui.Image(parent, name, Theme.Hex("#120d0a"), Theme.Rounded);
            edge.pixelsPerUnitMultiplier = 2;
            edge.rectTransform.At(x, y, w, h, 0, 1);
            float sw = (w - 3) / labels.Length;
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                bool on = i == active;
                var s = Ui.Image(edge.transform, name + i, Color.white, on ? Theme.Gradient(true, 0, Theme.Hex("#1f1812"), Theme.Hex("#4a3a20")) : Theme.Gradient(true, 0, Theme.Hex("#120d0a"), Theme.Hex("#120d0a")), true);
                s.rectTransform.At(1.5f + i * sw, 0, sw - (i < labels.Length - 1 ? 1 : 0), h - 3, 0, 0.5f);
                if (on)
                {
                    var line = Ui.Image(s.transform, "Lit", GoldHi);
                    line.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 2.5f));
                }
                var t = Ui.Label(s.transform, "Label", labels[i], Theme.BodyBold, size, on ? Theme.Hex("#f8e2ae") : Sand, TextAnchor.MiddleCenter);
                t.rectTransform.Fill(6, 0, 6, 0);
                var b = s.gameObject.AddComponent<Button>();
                b.targetGraphic = s;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); pick(idx); });
            }
            Cut(edge.transform, 0, 5, None, None, 7, 2, 0.8f, 0.1f);
        }

        /// <summary>The tabs of a phone screen in one line: plates as wide as their words ask, in ordinary letters.</summary>
        public static void PhoneTabs(Transform parent, string[] labels, int active, System.Action<int> pick, float y, float h)
        {
            var well = Well(parent, "Tabs");
            float w = Boot.PortraitW - 2 * PPad + 16;
            well.rectTransform.At(PPad - 8, y, w, h, 0, 1);
            var plates = new List<Button>();
            var widths = new List<float>();
            float sum = 0;
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                var p = Plate(well.transform, "Tab" + i, "", i == active, () => pick(idx), L.Small);
                var t = p.transform.Find("Label").GetComponent<Text>();
                t.text = labels[i];
                t.rectTransform.Fill(4, 0, 4, 0);
                widths.Add(t.preferredWidth + 1);
                sum += widths[i];
                plates.Add(p);
            }
            float gap = 4, spare = (w - 12 - gap * (labels.Length - 1) - sum) / labels.Length, x = 6;
            for (int i = 0; i < plates.Count; i++)
            {
                plates[i].GetComponent<RectTransform>().At(x, 0, widths[i] + spare, h - 12, 0, 0.5f);
                x += widths[i] + spare + gap;
            }
        }
    }
}
