// Small motion and keyboard helpers shared by every screen: the slow camera dolly over the hall
// painting (web: .hall-cam, @keyframes dolly) with the pointer parallax (the details are in HallFx) and a focus ring for keyboard navigation (web:
// :focus-visible outlines), with Tab / Shift+Tab moving between the controls of the top layer.
using System.Collections.Generic;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace ChessCiv.App
{
    /// <summary>Moves the hall painting slowly back and forth: a 48 s ease-in-out between a light and a closer framing,
    /// drifting sideways. Still when the painting is dimmed (behind other screens) or animations are off.</summary>
    public class HallMotion : MonoBehaviour
    {
        public bool Still;
        const float Period = 48f;
        float amount;   // 0 still … 1 moving, eased so turning motion on or off never jumps

        void Update()
        {
            bool on = !Still && Store.Settings.animations;
            HallFx.TrackPointer();
            amount = Mathf.MoveTowards(amount, on ? 1 : 0, Time.unscaledDeltaTime / 1.5f);
            var rt = (RectTransform)transform;
            // pointer parallax of the painting's layer (web: .hall-layer, depth 0.35)
            var parallax = Still ? Vector2.zero : new Vector2(-HallFx.Pointer.x * 26, HallFx.Pointer.y * 12) * 0.35f;
            if (amount <= 0) { rt.localScale = Vector3.one; rt.anchoredPosition = parallax; return; }
            // ping-pong over the period with an ease-in-out, as the web's "alternate" animation
            float t = Mathf.PingPong(Time.unscaledTime / Period, 1f);
            t = t * t * (3 - 2 * t);
            float scale = Mathf.Lerp(1.02f, 1.09f, t);
            var size = rt.rect.size;
            var shift = new Vector2(Mathf.Lerp(-0.012f, 0.012f, t) * size.x, Mathf.Lerp(-0.004f, 0.006f, t) * size.y);
            rt.localScale = Vector3.one * Mathf.Lerp(1, scale, amount);
            rt.anchoredPosition = shift * amount + parallax;
        }
    }

    /// <summary>A gold ring around the focused control while the keyboard is in use (hidden after a click or touch).
    /// Tab and Shift+Tab move the focus through the controls of the top layer (an open dialog, else the screen).</summary>
    public class FocusRing : MonoBehaviour
    {
        Boot boot;
        RectTransform ring;
        bool keyboard;

        public void Init(Boot b)
        {
            boot = b;
            ring = Ui.Rect("FocusRing", b.ToastLayer);
            const float w = 3;
            var c = Theme.Hex("#f0c66a");
            void Edge(string name, Vector2 min, Vector2 max, Vector2 pos, Vector2 size)
            {
                var e = Ui.Image(ring, name, c);
                e.rectTransform.Place(min, max, new Vector2(0.5f, 0.5f), pos, size);
            }
            Edge("Top", new Vector2(0, 1), new Vector2(1, 1), Vector2.zero, new Vector2(0, w));
            Edge("Bottom", new Vector2(0, 0), new Vector2(1, 0), Vector2.zero, new Vector2(0, w));
            Edge("Left", new Vector2(0, 0), new Vector2(0, 1), Vector2.zero, new Vector2(w, 0));
            Edge("Right", new Vector2(1, 0), new Vector2(1, 1), Vector2.zero, new Vector2(w, 0));
            ring.gameObject.SetActive(false);
        }

        void Update()
        {
            var es = EventSystem.current;
            if (es == null || ring == null) return;
            if (Input.GetMouseButtonDown(0) || Input.touchCount > 0) keyboard = false;
            if (Input.GetKeyDown(KeyCode.Tab))
            {
                keyboard = true;
                Cycle(es, Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift));
            }
            else if (Input.GetKeyDown(KeyCode.UpArrow) || Input.GetKeyDown(KeyCode.DownArrow) || Input.GetKeyDown(KeyCode.LeftArrow) || Input.GetKeyDown(KeyCode.RightArrow))
                keyboard = true;

            var go = es.currentSelectedGameObject;
            var target = go != null && go.activeInHierarchy ? go.GetComponent<RectTransform>() : null;
            var sel = go != null ? go.GetComponent<Selectable>() : null;
            // the board draws its own square cursor
            bool show = keyboard && target != null && sel != null && sel.IsInteractable() && go.GetComponent<BoardView>() == null;
            if (ring.gameObject.activeSelf != show) ring.gameObject.SetActive(show);
            if (!show) return;
            // the target's corners in the ring layer's space (the control may be scaled, e.g. a dialog on a phone)
            var corners = new Vector3[4];
            target.GetWorldCorners(corners);
            var parent = (RectTransform)ring.parent;
            Vector2 a = parent.InverseTransformPoint(corners[0]), b = parent.InverseTransformPoint(corners[2]);
            const float pad = 4;
            ring.anchorMin = ring.anchorMax = new Vector2(0.5f, 0.5f);
            ring.pivot = new Vector2(0.5f, 0.5f);
            ring.anchoredPosition = (a + b) / 2 - parent.rect.center;
            ring.sizeDelta = new Vector2(Mathf.Abs(b.x - a.x) + 2 * pad, Mathf.Abs(b.y - a.y) + 2 * pad);
            ring.SetAsLastSibling();
        }

        /// <summary>Focuses the next (or previous) control in reading order: top to bottom, then left to right.</summary>
        void Cycle(EventSystem es, bool back)
        {
            var layer = boot.ModalLayer.childCount > 0 ? boot.ModalLayer : boot.ScreenLayer;
            var list = new List<(Selectable s, Vector2 p)>();
            foreach (var s in FindObjectsByType<Selectable>(FindObjectsSortMode.None))
            {
                if (s == null || !s.IsInteractable() || !s.isActiveAndEnabled || !s.transform.IsChildOf(layer)) continue;
                var c = new Vector3[4];
                ((RectTransform)s.transform).GetWorldCorners(c);
                list.Add((s, (Vector2)c[1]));   // top left
            }
            if (list.Count == 0) return;
            // rows: controls whose tops are within a few pixels count as one row
            var ordered = list.OrderByDescending(x => Mathf.Round(x.p.y / 8f)).ThenBy(x => x.p.x).Select(x => x.s).ToList();
            int i = ordered.FindIndex(x => x.gameObject == es.currentSelectedGameObject);
            int next = i < 0 ? (back ? ordered.Count - 1 : 0) : (i + (back ? -1 : 1) + ordered.Count) % ordered.Count;
            ordered[next].Select();
        }
    }

    /// <summary>Rises into place and fades in after a delay (web: @keyframes rise-in).</summary>
    public class RiseIn : MonoBehaviour
    {
        public float Delay;
        public float Duration = 0.45f;
        float start;
        Vector2 home;
        CanvasGroup group;

        void Start()
        {
            var rt = (RectTransform)transform;
            home = rt.anchoredPosition;
            group = gameObject.GetComponent<CanvasGroup>() ?? gameObject.AddComponent<CanvasGroup>();
            start = Time.unscaledTime + Delay;
            Step();
        }

        void Update() => Step();

        void Step()
        {
            float t = Mathf.Clamp01((Time.unscaledTime - start) / Duration);
            float e = 1 - (1 - t) * (1 - t) * (1 - t);   // ease-out
            ((RectTransform)transform).anchoredPosition = home + new Vector2(0, -18 * (1 - e));
            group.alpha = e;
            Boot.KeepAwake();
            if (t >= 1) { group.alpha = 1; Destroy(this); }
        }
    }

    /// <summary>A gentle float up and down, for the piece being studied.</summary>
    public class Bob : MonoBehaviour
    {
        Vector2 home;
        void Start() => home = ((RectTransform)transform).anchoredPosition;
        void Update()
        {
            ((RectTransform)transform).anchoredPosition = home + new Vector2(0, Mathf.Sin(Time.unscaledTime * 2.2f) * 6f);
            Boot.KeepAwake(0.2f);
        }
    }
}
