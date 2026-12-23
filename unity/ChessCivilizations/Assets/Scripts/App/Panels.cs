// The material of the profile, statistics, collection, achievements and settings screens (the web's `.px`): a dark tray
// with a bronze edge and a fine gold line inside, its caption with a rule running out, bars, cards, switches and tabs.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static partial class Win
    {
        public static readonly Color Bronze = Theme.Hex("#5d4830"), CardEdge = Theme.Hex("#4d3b2a"), CardFace = Theme.Hex("#17110e"),
            Sand = Theme.Hex("#cdb48c"), Bright = Theme.Hex("#f3d590"), Lit = Theme.Hex("#f0cf86");

        static Sprite GoldFill => Theme.Gradient(true, 4, Theme.Hex("#f6dd9f"), Theme.Hex("#c4923f"), Theme.Hex("#8d6325"));

        /// <summary>The dark tray of a group.</summary>
        public static RectTransform Panel(Transform parent, string name, float x, float y, float w, float h)
        {
            var edge = Ui.Image(parent, name, Bronze, Theme.Rounded, true);
            edge.rectTransform.At(x, y, w, h, 0, 1);
            edge.pixelsPerUnitMultiplier = 2;
            var face = Ui.Image(edge.transform, "Face", Color.white, Theme.Gradient(true, 6, Theme.Hex("#241b16"), Theme.Hex("#17110d"), Theme.Hex("#120d0a")));
            face.rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            face.type = Image.Type.Sliced;
            Hairline(edge.transform, 5, Theme.Hex("#e3c287", 0.15f));
            return edge.rectTransform;
        }

        /// <summary>A thin rectangle drawn inside a box.</summary>
        static void Hairline(Transform box, float inset, Color c)
        {
            foreach (int side in new[] { 0, 1, 2, 3 })
            {
                var l = Ui.Image(box, "Line" + side, c).rectTransform;
                bool wide = side < 2; float a = side % 2;
                l.Place(wide ? new Vector2(0, a) : new Vector2(a, 0), wide ? new Vector2(1, a) : new Vector2(a, 1), wide ? new Vector2(0.5f, a) : new Vector2(a, 0.5f),
                    wide ? new Vector2(0, a > 0 ? -inset : inset) : new Vector2(a > 0 ? -inset : inset, 0), wide ? new Vector2(-2 * inset, 1) : new Vector2(1, -2 * inset));
            }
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

        /// <summary>A progress bar: a dark groove with a gold line round it, filled with gold.</summary>
        public static void Bar(Transform parent, string name, float x, float y, float w, float h, float share)
        {
            var edge = Ui.Image(parent, name, Theme.Hex("#6b5130"), Theme.Rounded);
            edge.pixelsPerUnitMultiplier = 20 / h;
            edge.rectTransform.At(x, y, w, h, 0, 1);
            var groove = Ui.Image(edge.transform, "Groove", Theme.Hex("#0b0706"), Theme.Rounded);
            groove.pixelsPerUnitMultiplier = 20 / h;
            groove.rectTransform.Fill(1, 1, 1, 1);
            share = Mathf.Clamp01(share);
            if (share <= 0) return;
            var fill = Ui.Image(edge.transform, "Fill", Color.white, GoldFill);
            fill.type = Image.Type.Sliced;
            fill.pixelsPerUnitMultiplier = 8 / h;
            fill.rectTransform.At(1, 0, Mathf.Max(h, (w - 2) * share), h - 2, 0, 0.5f);
        }

        /// <summary>A choice as a dark card with a thin edge: gold when chosen, warmly lit for the finest ones; the picture and the
        /// words are the caller's.</summary>
        public static Button Card(Transform parent, string name, float x, float y, float w, float h, bool selected, UnityAction onClick, bool grand = false, bool tried = false)
        {
            var edge = Ui.Image(parent, name, selected || tried ? Lit : grand ? Theme.Hex("#7f6030") : CardEdge, Theme.Rounded, true);
            edge.pixelsPerUnitMultiplier = 1.4f;
            edge.rectTransform.At(x, y, w, h, 0, 1);
            float b = selected ? 2.5f : 1.5f;
            var face = Ui.Image(edge.transform, "Face", Color.white, selected
                ? Theme.Gradient(true, 6, Theme.Hex("#5a4527"), Theme.Hex("#33261a"), Theme.Hex("#2d2015"))
                : Theme.Gradient(true, 6, Theme.Hex("#221a15"), CardFace, CardFace));
            face.type = Image.Type.Sliced;
            face.rectTransform.Fill(b, b, b, b);
            if (grand && !selected)
            {
                var glow = Ui.Image(edge.transform, "Glow", Theme.Hex("#dea448", 0.32f), Theme.Art("Ui/soft-light"));
                glow.rectTransform.At(0, h * 0.06f, w * 0.96f, h * 0.86f);
            }
            var btn = edge.gameObject.AddComponent<Button>();
            btn.targetGraphic = edge;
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

        /// <summary>A switch: a gold track with a bright block at the right when on, a dark one when off. The whole
        /// <paramref name="hit"/> (the setting's row) turns it.</summary>
        public static void Switch(RectTransform hit, float h, bool on, UnityAction flip)
        {
            float w = h * 2.05f;
            var edge = Ui.Image(hit, "Switch", on ? Gold : Bronze, Theme.Rounded);
            edge.pixelsPerUnitMultiplier = 2;
            edge.rectTransform.At(0, 0, w, h, 1, 0.5f);
            var track = Ui.Image(edge.transform, "Track", Color.white, on ? Theme.Gradient(true, 4, Theme.Hex("#4a2f0b"), Theme.Hex("#8d6325")) : Theme.Gradient(true, 4, Theme.Hex("#0b0706"), Theme.Hex("#1d1612")));
            track.type = Image.Type.Sliced;
            track.rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            var rim = Ui.Image(edge.transform, "BlockEdge", Theme.Hex(on ? "#3a240a" : "#120c08"), Theme.Rounded);
            rim.pixelsPerUnitMultiplier = 2.4f;
            float bh = h - 8, bw = h * 0.9f;
            rim.rectTransform.At(on ? -4 : 4, 0, bw, bh, on ? 1 : 0, 0.5f);
            var block = Ui.Image(rim.transform, "Block", Color.white, on ? Theme.Gradient(true, 4, Theme.Hex("#ffeab5"), Theme.Hex("#d2a04a"), Theme.Hex("#a9762c")) : Theme.Gradient(true, 4, Theme.Hex("#6b6157"), Theme.Hex("#3a332d")));
            block.type = Image.Type.Sliced;
            block.rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            var b = hit.gameObject.AddComponent<Button>();
            b.targetGraphic = edge;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); flip(); });
        }

        /// <summary>Two or more words side by side in one frame, the chosen one lit from below (the stage's Match / Main menu).</summary>
        public static void Segments(Transform parent, string name, string[] labels, int active, System.Action<int> pick, float x, float y, float w, float h, int size)
        {
            var edge = Ui.Image(parent, name, Bronze, Theme.Rounded);
            edge.pixelsPerUnitMultiplier = 2;
            edge.rectTransform.At(x, y, w, h, 0, 1);
            float sw = (w - 3) / labels.Length;
            for (int i = 0; i < labels.Length; i++)
            {
                int idx = i;
                bool on = i == active;
                var s = Ui.Image(edge.transform, name + i, Color.white, on ? Theme.Gradient(true, 0, Theme.Hex("#1f1812"), Theme.Hex("#4a3a20")) : Theme.Gradient(true, 0, Theme.Hex("#120d0a"), Theme.Hex("#15100c")), true);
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
