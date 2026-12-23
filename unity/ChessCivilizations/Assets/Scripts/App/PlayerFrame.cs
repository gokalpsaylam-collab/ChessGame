// The player's portrait frame (profile, menu bar, match strips) and the speech bubble that comes out of it.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static class PlayerFrame
    {
        /// <summary>The ring's gold where no profile frame is shown.</summary>
        public static readonly Color GoldHi = Theme.Hex("#f0cf86"), GoldLo = Theme.Hex("#5a3d14");

        /// <summary>A round portrait in an engraved metal ring: dark rim, the metal, a band in the civilization's
        /// colour behind the engraving, a bright lip, the picture. Returns its (square) box.</summary>
        public static RectTransform Round(Transform parent, string name, Sprite art, float size, Color hi, Color lo, Color band)
        {
            var box = Ui.Rect(name, parent);
            box.sizeDelta = new Vector2(size, size);
            Disc(box, "Shadow", new Color(0, 0, 0, 0.55f), -size * 0.02f).anchoredPosition = new Vector2(0, -size * 0.03f);
            Disc(box, "Rim", lo, 0);
            Disc(box, "Metal", hi, size * 0.014f);
            Disc(box, "Band", Color.Lerp(band, Color.black, 0.35f), size * 0.034f);
            var ring = Ui.Image(box, "Engraving", hi, Theme.Art("Ui/frame-ring"));
            ring.rectTransform.Fill();
            Disc(box, "Lip", hi, size * 0.092f);
            Disc(box, "LipShade", lo, size * 0.106f);
            var mask = Disc(box, "Mask", Theme.Hex("#241614"), size * 0.118f);
            mask.gameObject.AddComponent<Mask>().showMaskGraphic = true;
            var pic = Ui.Image(mask, "Art", Color.white, art);
            pic.rectTransform.Fill();
            return box;
        }

        /// <summary>The same portrait in a profile frame: a metal ring, or one of the two finest, whose rendered laurel or crown stands
        /// around the ring and larger than it. With <paramref name="fit"/> those step back a little, for places cut to the ring's size.
        /// No frame gives the common gold ring.</summary>
        public static RectTransform Round(Transform parent, string name, Sprite art, float size, FrameDef frame, Color band, bool fit = false)
        {
            if (frame?.Art == null) return Round(parent, name, art, size, frame == null ? GoldHi : Theme.Hex(frame.Hi), frame == null ? GoldLo : Theme.Hex(frame.Lo), band);
            var outer = Ui.Rect(name, parent);
            outer.sizeDelta = new Vector2(size, size);
            var box = Ui.Rect("Ringed", outer).Fill();
            bool crown = frame.Id == "crown";
            if (fit) box.localScale = Vector3.one * (crown ? 0.78f : 0.84f);
            var glow = Ui.Image(box, "Glow", crown ? Theme.Hex("#a9c3ff", 0.42f) : Theme.Hex("#ffc45c", 0.4f), Theme.Art("Ui/soft-light"));
            float g = size * (frame.Scale * 1.22f - 1), a = size * (frame.Scale - 1);
            glow.rectTransform.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(g, g));
            Disc(box, "Band", Color.Lerp(band, Color.black, 0.26f), size * 0.03f);
            Disc(box, "Lip", Theme.Hex(frame.Hi), size * 0.092f);
            Disc(box, "LipShade", Theme.Hex(frame.Lo), size * 0.106f);
            var mask = Disc(box, "Mask", Theme.Hex("#241614"), size * 0.118f);
            mask.gameObject.AddComponent<Mask>().showMaskGraphic = true;
            Ui.Image(mask, "Art", Color.white, art).rectTransform.Fill();
            var metal = Ui.Image(box, "Metal", Color.white, Theme.Art("Ui/" + frame.Art));
            metal.rectTransform.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(a, a));
            return outer;
        }

        static RectTransform Disc(Transform parent, string name, Color c, float inset)
        {
            var d = Ui.Image(parent, name, c, Theme.Circle);
            d.rectTransform.Fill(inset, inset, inset, inset);
            return d.rectTransform;
        }

        /// <summary>A crisp gold-edged plate: gold edge, stone-dark face, a hairline inside it, the civilization's colour
        /// coming in from the left (or from both sides). Returns the gold edge (tint it to light the frame up).</summary>
        public static Image Plate(RectTransform box, Color civ, bool both = false)
        {
            var edge = Ui.Image(box, "Edge", Theme.Hex("#a67c3a"), Theme.Rounded);
            edge.rectTransform.Fill();
            var face = Ui.Image(box, "FaceFill", Theme.Hex("#17110e"), Theme.Rounded);
            face.rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);
            var c0 = Color.Lerp(civ, Color.black, 0.25f); c0.a = 0.8f;
            var c1 = c0; c1.a = 0.18f; var c2 = c0; c2.a = 0;
            var tint = Ui.Image(box, "CivTint", Color.white, both ? Theme.Gradient(false, 0, c0, c1, c1, c0) : Theme.Gradient(false, 0, c0, c1, c2));
            tint.rectTransform.Fill(5, 5, 5, 5);
            foreach (bool top in new[] { true, false })
            {
                var line = Ui.Image(box, top ? "LineTop" : "LineFoot", Color.white, Theme.Gradient(false, 0, new Color(0.89f, 0.76f, 0.53f, 0), new Color(0.89f, 0.76f, 0.53f, 0.5f), new Color(0.89f, 0.76f, 0.53f, 0)));
                float ay = top ? 1 : 0;
                line.rectTransform.Place(new Vector2(0, ay), new Vector2(1, ay), new Vector2(0.5f, ay), new Vector2(0, top ? -7 : 7), new Vector2(-36, 1.2f));
            }
            return edge;
        }

        /// <summary>A parchment speech bubble with a bronze edge; its tail points left or up, to the portrait that speaks.</summary>
        public static RectTransform Bubble(Transform parent, bool tailUp, int size, out Text label)
        {
            var b = Ui.Rect("Bubble", parent);
            var shadow = Ui.Image(b, "Shadow", new Color(0, 0, 0, 0.45f), Theme.Rounded);
            shadow.rectTransform.Fill(-1, 6, -1, -5);
            var edge = Ui.Image(b, "Edge", Theme.Hex("#8a6328"), Theme.Rounded);
            edge.rectTransform.Fill();
            var fill = Ui.Image(b, "Paper", Color.white, Theme.Gradient(true, 8, Theme.Hex("#fff6df"), Theme.Hex("#f9eccb"), Theme.Hex("#ecd6a4")));
            fill.rectTransform.Fill(2, 2, 2, 2);
            var tail = Ui.Image(b, "Tail", Color.white, Theme.Art(tailUp ? "Ui/bubble-tail-up" : "Ui/bubble-tail"));
            if (tailUp) tail.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0), new Vector2(0, -3), new Vector2(34, 26));
            else tail.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(3, 0), new Vector2(26, 34));
            label = Ui.Label(b, "Text", "", Theme.Name, size, Theme.Hex("#2a1a06"), TextAnchor.MiddleCenter, FontStyle.Bold);
            label.rectTransform.Fill(16, 4, 16, 4);
            label.horizontalOverflow = HorizontalWrapMode.Overflow;
            return b;
        }
    }
}
