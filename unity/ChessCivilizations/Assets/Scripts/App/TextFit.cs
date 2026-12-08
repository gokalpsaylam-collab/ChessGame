// One pass over every label, so that text is drawn the way the web game draws it.
// Spectral's line is 1.52 em tall (ascent 1059 + descent 463 per 1000). Labels laid out with a
// browser's tighter line in mind were shorter than that, and Unity then hid the text (Truncate),
// shrank it (best fit) or, with letters spaced by blanks (Ui.Spaced), broke a one-line title over
// two lines ("PLA / Y"). For each new label:
//  * a one-line label (its box is lower than two lines) gets a box at least one line tall, centred
//    on the old one, does not wrap, and shrinks its font only when it is wider than its box;
//    it is refitted whenever its text or width changes;
//  * a bold style on a font without a bold face becomes the SemiBold face (no synthetic bold);
//  * text fields and multi-line paragraphs keep their wrapping.
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static class TextFit
    {
        /// <summary>Line height of the game's typeface in em.</summary>
        public const float Line = 1.52f;
        /// <summary>A label never shrinks below this share of its size to fit its width (it then overflows).</summary>
        public const float MinScale = 0.62f;

        static readonly List<Text> pending = new List<Text>();

        /// <summary>Called by Ui.Label: the label is fitted once its box is set (Boot's LateUpdate).</summary>
        public static void Queue(Text t) => pending.Add(t);

        public static void Process()
        {
            if (pending.Count == 0) return;
            var batch = pending.ToArray();
            pending.Clear();
            foreach (var t in batch) Prepare(t);
        }

        static void Prepare(Text t)
        {
            if (t == null) return;
            // the SemiBold face instead of a synthetic bold
            if ((t.fontStyle == FontStyle.Bold || t.fontStyle == FontStyle.BoldAndItalic) && Theme.BodyBold != null)
            {
                t.font = Theme.BodyBold;
                t.fontStyle = t.fontStyle == FontStyle.Bold ? FontStyle.Normal : FontStyle.Italic;
            }
            if (t.GetComponentInParent<InputField>() != null) return;   // a text field's own text and placeholder
            var rt = t.rectTransform;
            float h = rt.rect.height;
            int size = t.resizeTextForBestFit ? Mathf.Max(t.resizeTextMaxSize, t.fontSize) : t.fontSize;
            if (h <= 0 || size <= 0) return;
            bool oneLine = h < 2 * Line * size * 0.92f;
            if (!oneLine)
            {
                // a paragraph wraps as laid out; a spaced-capitals title in a tall box must not
                // break between its letters ("APPEARAN / CE"): it stays on one line and shrinks
                if (t.resizeTextForBestFit) return;
                var tall = t.GetComponent<FitLine>() ?? t.gameObject.AddComponent<FitLine>();
                tall.Init(t, true);
                return;
            }
            // at least one line tall, centred on the old box (not when a layout group sizes it)
            float need = Line * size;
            bool laidOut = rt.parent != null && rt.parent.GetComponent<LayoutGroup>() != null;
            if (h < need && !laidOut)
            {
                float d = (need - h) / 2;
                rt.offsetMin -= new Vector2(0, d);
                rt.offsetMax += new Vector2(0, d);
            }
            t.verticalOverflow = VerticalWrapMode.Overflow;
            if (t.resizeTextForBestFit && FitLine.Spaced(t.text))
            {
                // spaced capitals never wrap between their letters: one line, shrunk to the width
                t.fontSize = t.resizeTextMaxSize;
                t.resizeTextForBestFit = false;
            }
            if (t.resizeTextForBestFit)
            {
                // best fit now only shrinks for the width (the box holds one line at full size)
                t.horizontalOverflow = HorizontalWrapMode.Wrap;
                return;
            }
            var fit = t.GetComponent<FitLine>() ?? t.gameObject.AddComponent<FitLine>();
            fit.Init(t);
        }
    }

    /// <summary>Keeps a one-line label on one line: it shrinks (down to 62 %) when its text is wider than its box.</summary>
    [DisallowMultipleComponent]
    public class FitLine : MonoBehaviour
    {
        Text text;
        int baseSize;
        string lastText;
        float lastWidth = -1;
        bool paragraph;

        /// <summary>paragraph: the box holds several lines; only spaced capitals are kept on one line.</summary>
        public void Init(Text t, bool paragraph = false)
        {
            text = t;
            baseSize = t.fontSize;
            this.paragraph = paragraph;
            if (!paragraph) text.horizontalOverflow = HorizontalWrapMode.Overflow;
            Refit();
        }

        void LateUpdate()
        {
            if (text == null) return;
            if (!ReferenceEquals(text.text, lastText) && text.text != lastText) Refit();
            else if (Mathf.Abs(text.rectTransform.rect.width - lastWidth) > 0.5f) Refit();
        }

        void Refit()
        {
            lastText = text.text;
            float w = lastWidth = text.rectTransform.rect.width;
            text.fontSize = baseSize;
            if (paragraph)
            {
                bool spaced = Spaced(lastText ?? "");
                text.horizontalOverflow = spaced ? HorizontalWrapMode.Overflow : HorizontalWrapMode.Wrap;
                if (!spaced) return;
            }
            else text.horizontalOverflow = HorizontalWrapMode.Overflow;
            if (w <= 1 || string.IsNullOrEmpty(lastText)) return;
            float pw = text.preferredWidth;
            if (pw <= w) return;
            // a sentence far wider than its box is a short paragraph: it wraps (spaced capitals never do)
            if (!paragraph && !Spaced(lastText) && pw > w / TextFit.MinScale)
            {
                text.horizontalOverflow = HorizontalWrapMode.Wrap;
                return;
            }
            int minSize = Mathf.RoundToInt(baseSize * TextFit.MinScale);
            // spaced capitals too long even at the smallest size: their letters close up to hair spaces first
            if (Spaced(lastText) && lastText.IndexOf(Ui.Thin) >= 0 && pw * TextFit.MinScale > w)
            {
                text.text = lastText = lastText.Replace(Ui.Thin, Ui.Hair);
                pw = text.preferredWidth;
                if (pw <= w) return;
            }
            int size = Mathf.FloorToInt(baseSize * w / pw);
            text.fontSize = Mathf.Max(minSize, size);
        }

        /// <summary>Text from Ui.Spaced / Ui.Track: letters split by thin or hair spaces.</summary>
        public static bool Spaced(string s) => s != null && (s.IndexOf(Ui.Thin) >= 0 || s.IndexOf(Ui.Hair) >= 0);
    }
}
