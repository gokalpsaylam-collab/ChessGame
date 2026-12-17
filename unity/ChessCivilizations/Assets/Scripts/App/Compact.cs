// Building blocks of the phone layout (unity/PHONE-LAYOUT.md): its size rules, an icon button with a
// thumb-sized hit area whose name shows on a long press, and a bottom sheet (tap outside or swipe
// down to close).
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Events;
using UnityEngine.UI;

namespace ChessCiv.App
{
    /// <summary>Phone layout sizes in compact canvas units (the upright canvas is 600 units wide: 1 unit ≈ 0.65 pt on a 393 pt iPhone).</summary>
    public static class L
    {
        /// <summary>Minimum touch target (≈ 47 pt).</summary>
        public const float Touch = 72;
        public const int Body = 24, Small = 20, Title = 30, Min = 18;
        public const float Gutter = 12;
    }

    public static class Phone
    {
        /// <summary>An icon-only button: a transparent hit area of at least L.Touch, the icon drawn smaller,
        /// a long press shows its name.</summary>
        public static Button IconButton(Transform parent, string name, string icon, string label, UnityAction onClick, float size = L.Touch)
        {
            var hit = Ui.Image(parent, name, Theme.Hex("#1c1612", 0.88f), Theme.Rounded, true);
            hit.rectTransform.sizeDelta = new Vector2(Mathf.Max(size, L.Touch), Mathf.Max(size, L.Touch));
            var o = hit.gameObject.AddComponent<Outline>();
            o.effectColor = Theme.Hex("#c99a4e", 0.45f); o.effectDistance = new Vector2(1, -1);
            var pic = Ui.Picture(hit.transform, "Icon", Theme.Icon(icon));
            pic.color = Win.GoldHi;
            pic.rectTransform.At(0, 0, 34, 34);
            var b = hit.gameObject.AddComponent<Button>();
            b.targetGraphic = hit;
            var c = b.colors; c.highlightedColor = new Color(1.2f, 1.15f, 1.05f); c.pressedColor = new Color(0.8f, 0.8f, 0.8f); c.disabledColor = new Color(1, 1, 1, 0.35f); c.colorMultiplier = 1.2f; b.colors = c;
            var lp = hit.gameObject.AddComponent<LongPress>();
            lp.Label = label;
            b.onClick.AddListener(() => { if (lp.Fired) { lp.Fired = false; return; } Sfx.Play(SoundName.Select); onClick(); });
            return b;
        }

        /// <summary>A sheet rising from the bottom of <paramref name="root"/> over a scrim; returns its content area.
        /// Closed by a tap on the scrim, a swipe down, or <see cref="Close"/>.</summary>
        public static RectTransform Sheet(RectTransform root, string title, float height, System.Action onClose = null)
        {
            var scrim = Ui.Image(root, "SheetScrim", new Color(0.02f, 0.015f, 0.01f, 0.6f), null, true);
            scrim.rectTransform.Fill();
            scrim.Bleed();
            var close = scrim.gameObject.AddComponent<Button>();
            close.transition = Selectable.Transition.None;
            close.onClick.AddListener(() => { Object.Destroy(scrim.gameObject); onClose?.Invoke(); });
            var panel = Ui.Image(scrim.transform, "Sheet", Win.WinBg, Theme.Rounded, true);
            panel.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, -10), new Vector2(-2 * L.Gutter, height + 10));
            var tex = Win.Tiled(panel.transform, "Texture", Win.PanelTile, new Color(1, 1, 1, 0.5f));
            tex.rectTransform.Fill();
            var edge = Ui.Image(panel.transform, "GoldEdge", Win.Gold);
            edge.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 2));
            var grip = Ui.Image(panel.transform, "Grip", Theme.Hex("#e4d9c3", 0.35f), Theme.Rounded);
            grip.rectTransform.At(0, -10, 64, 6, 0.5f, 1);
            var t = Ui.Label(panel.transform, "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, L.Body, Win.GoldHi, TextAnchor.MiddleLeft);
            t.rectTransform.At(24, -40, 600, 36, 0, 1);
            var x = IconButton(panel.transform, "Close", "exit", Lang.T("Close"), () => { Object.Destroy(scrim.gameObject); onClose?.Invoke(); });
            x.GetComponent<RectTransform>().At(-12, -44, L.Touch, L.Touch, 1, 1);
            var swipe = panel.gameObject.AddComponent<SwipeDown>();
            swipe.OnSwipe = () => { Object.Destroy(scrim.gameObject); onClose?.Invoke(); };
            var body = Ui.Rect("Body", panel.transform);
            body.Fill(L.Gutter + 12, 84, L.Gutter + 12, 20);
            return body;
        }
    }

    /// <summary>Shows a button's name after a long press (icon-only buttons on phones) and swallows the click that follows.</summary>
    public class LongPress : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
    {
        public string Label;
        /// <summary>The name was shown: the click that ends this press is not a tap.</summary>
        public bool Fired;
        float downAt = -1;

        public void OnPointerDown(PointerEventData e) { downAt = Time.unscaledTime; Fired = false; }
        public void OnPointerUp(PointerEventData e) { downAt = -1; }
        public void OnPointerExit(PointerEventData e) { downAt = -1; }

        void Update()
        {
            if (downAt < 0 || Fired || Time.unscaledTime - downAt < 0.5f) return;
            Fired = true;
            if (!string.IsNullOrEmpty(Label)) FindFirstObjectByType<Boot>()?.Toast(Label);
        }

    }

    /// <summary>Calls OnSwipe when the user drags downwards by more than 60 units.</summary>
    public class SwipeDown : MonoBehaviour, IBeginDragHandler, IDragHandler, IEndDragHandler
    {
        public System.Action OnSwipe;
        Vector2 start;
        public void OnBeginDrag(PointerEventData e) => start = e.position;
        public void OnDrag(PointerEventData e) { }
        public void OnEndDrag(PointerEventData e)
        {
            var canvas = GetComponentInParent<Canvas>();
            float scale = canvas != null ? canvas.scaleFactor : 1;
            if ((start.y - e.position.y) / scale > 60) OnSwipe?.Invoke();
        }
    }
}
