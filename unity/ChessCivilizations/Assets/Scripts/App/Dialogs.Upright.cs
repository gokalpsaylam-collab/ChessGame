// Dialogs in the upright phone form (unity/PHONE-LAYOUT.md): the same window material as the regular dialogs, but
// the full width of the portrait canvas, not scaled down, with one column of text and rows of 72-unit plates.
// Build from y = 0 downwards with the helpers, then call Finish with the lowest y: the height follows the content.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static class PDialog
    {
        public const float W = Boot.PortraitW - 24, Pad = 28, Inner = W - 2 * Pad;

        /// <summary>Opens the dialog window (its height is set by <see cref="Finish"/>).</summary>
        public static RectTransform Open(Boot app) => app.OpenModal(W, 400);

        /// <summary>Sets the height to the content (lowest y plus the bottom margin); a window taller than the canvas is drawn
        /// smaller as a whole, so its last buttons stay in reach.</summary>
        public static void Finish(RectTransform d, float y)
        {
            float h = -y + 30, room = Boot.Canvas.y - 24;
            d.sizeDelta = new Vector2(W, h);
            float s = Mathf.Min(1, room / h);
            d.localScale = new Vector3(s, s, 1);
        }

        public static float Kicker(RectTransform d, string text, float y)
        {
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(text), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, y, Inner, 30, 0.5f, 1);
            return y - 38;
        }

        /// <summary>A one-line heading that shrinks to fit the width.</summary>
        public static float Title(RectTransform d, string text, float y, int size, Color color)
        {
            var t = Ui.Label(d, "Title", text, Theme.Display, size, color, TextAnchor.MiddleCenter, FontStyle.Bold);
            t.resizeTextForBestFit = true; t.resizeTextMinSize = Mathf.Min(size, 26); t.resizeTextMaxSize = size;
            float h = size * 1.3f;
            t.rectTransform.At(0, y, Inner, h, 0.5f, 1);
            return y - h - 6;
        }

        /// <summary>Centered wrapped text; returns the y below it.</summary>
        public static float Text(RectTransform d, string name, string text, float y, int size, Color color, FontStyle style = FontStyle.Normal, float lineSpacing = 1f)
        {
            var l = Ui.Label(d, name, text, Theme.Name, size, color, TextAnchor.UpperCenter, style);
            l.horizontalOverflow = HorizontalWrapMode.Wrap;
            l.verticalOverflow = VerticalWrapMode.Overflow;
            l.supportRichText = true;
            l.lineSpacing = lineSpacing;
            l.rectTransform.At(0, y, Inner, 10, 0.5f, 1);
            float h = Mathf.Max(size * 1.3f, l.preferredHeight + 6);
            l.rectTransform.sizeDelta = new Vector2(Inner, h);
            return y - h - 8;
        }

        /// <summary>One row of equal plates across the dialog; returns the y below it.</summary>
        public static float Row(RectTransform d, float y, params (string label, bool gold, UnityAction act)[] items)
        {
            Win.PlateRow(d, Pad, y, Inner, L.Touch, L.Min, items);
            return y - L.Touch - 12;
        }

        /// <summary>The plates of a row, for callers that change one afterwards.</summary>
        public static List<Button> RowButtons(RectTransform d, float y, params (string label, bool gold, UnityAction act)[] items)
            => Win.PlateRow(d, Pad, y, Inner, L.Touch, L.Min, items);
    }
}
