// Theme (colours, fonts, art lookup) and small factory helpers that build uGUI from code.
// Everything is created at runtime, so the project needs no prefabs or hand-made scenes.
using System;
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.Events;

namespace ChessCiv.App
{
    public static class Theme
    {
        public static readonly Color Bg = Hex("#0e1013");
        public static readonly Color Panel = Hex("#1b1e23", 0.92f);
        public static readonly Color PanelSoft = Hex("#24282e", 0.9f);
        public static readonly Color Line = Hex("#c6cbd2", 0.14f);
        public static readonly Color LineStrong = Hex("#c6cbd2", 0.3f);
        public static readonly Color Text = Hex("#e8e4dc");
        public static readonly Color TextDim = Hex("#a7a9ad");
        public static readonly Color White = Hex("#f6f2ea");
        public static readonly Color Gold = Hex("#c9a35a");
        public static readonly Color GoldDark = Hex("#8a6a2e");
        public static readonly Color Selected = Hex("#b9995f");
        public static readonly Color Steel = Hex("#3a4048");
        public static readonly Color SteelLight = Hex("#4b525b");
        public static readonly Color Danger = Hex("#ff8a80");

        public static Font Display, Name, Body, BodyBold;

        public static void Load()
        {
            // one typeface everywhere (same as the web game): Spectral, full Turkish + English letters
            Display = Resources.Load<Font>("Fonts/Spectral-SemiBold");
            Name = Resources.Load<Font>("Fonts/Spectral-Medium");
            Body = Resources.Load<Font>("Fonts/Spectral-Regular");
            BodyBold = Resources.Load<Font>("Fonts/Spectral-SemiBold");
            Font fallback = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (Display == null) Display = fallback;
            if (Name == null) Name = fallback;
            if (Body == null) Body = fallback;
            if (BodyBold == null) BodyBold = Body;
        }

        public static Color Hex(string hex, float alpha = 1f)
        {
            ColorUtility.TryParseHtmlString(hex, out var c);
            c.a = alpha;
            return c;
        }

        static readonly Dictionary<string, Sprite> sprites = new Dictionary<string, Sprite>();
        /// <summary>Art stays loaded once a screen has shown it: loading it again at every screen change was a visible stutter, and
        /// all of it together is about 36 MB on a phone. Only when the system runs out of memory is it forgotten (Boot then unloads
        /// what no screen shows; Resources.Load returns the same asset while it is in use).</summary>
        public static void ClearCache() => sprites.Clear();

        /// <summary>Loads the art of the other screens in the background, one picture at a time (Boot, once the first screen
        /// stands): the list in Resources/art-preload.txt, then the player's own board and pieces.</summary>
        public static System.Collections.IEnumerator Preload(Look look)
        {
            Application.backgroundLoadingPriority = ThreadPriority.Low;   // at most 2 ms of a frame
            var list = new List<string>((Resources.Load<TextAsset>("art-preload")?.text ?? "").Split(new[] { '\n', '\r' }, System.StringSplitOptions.RemoveEmptyEntries));
            if (look.board != Looks.Classic) list.Add("Boards/" + look.board);
            foreach (var side in new[] { "white", "black" })
                foreach (var role in Catalog.RoleNames) list.Add($"Pieces/{Looks.PieceSet(look)}/{side}/{role}");
            foreach (var path in list)
            {
                if (sprites.ContainsKey(path)) continue;
                var r = Resources.LoadAsync<Sprite>("Art/" + path);
                yield return r;
                if (r.asset is Sprite s) sprites[path] = s;
            }
        }

        public static Sprite Art(string path)
        {
            if (sprites.TryGetValue(path, out var s)) return s;
            s = Resources.Load<Sprite>("Art/" + path);
            if (s == null)
            {
                var tex = Resources.Load<Texture2D>("Art/" + path);   // imported before the sprite postprocessor ran
                if (tex != null) s = Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f);
            }
            if (s == null) Debug.LogWarning("[Chess Civilizations] missing art: " + path);
            sprites[path] = s;
            return s;
        }

        /// <summary>A piece of a set: a starter set id or a civilization key (folders under Resources/Art/Pieces).</summary>
        public static Sprite Piece(string set, Side side, PieceType t, string variant = "")
            => Art($"Pieces/{set}/{(side == Side.White ? "white" : "black")}/{variant}{Catalog.RoleNames[Catalog.RoleIndex(t)]}");
        public static Sprite Piece(Civ civ, Side side, PieceType t, string variant = "") => Piece(Catalog.Get(civ).Key, side, t, variant);
        public static Sprite Emblem(Civ civ) => Art($"Civ/{Catalog.Get(civ).Key}/emblem");
        public static Sprite Banner(Civ civ) => Art($"Civ/{Catalog.Get(civ).Key}/banner-cloth");
        public static Sprite Avatar(Civ civ, int i) => i <= 0 ? Emblem(civ) : Art($"Avatars/{Catalog.Get(civ).Key}/avatar-{i}");
        public static Sprite Hall(string id, bool soft = false) => Art($"Halls/{id}{(soft ? "-soft" : "")}");
        /// <summary>The painting in a small clear copy, for the collection's tiles and stage.</summary>
        public static Sprite HallView(string id) => Art($"Halls/{id}-view");
        /// <summary>Thumbnail of a board choice (the classic board is drawn, so it has none).</summary>
        public static Sprite LookBoardThumb(string id) => id == Looks.Classic ? ClassicBoardThumb : BoardThumb(id);
        static Sprite classicThumb;
        public static Sprite ClassicBoardThumb
        {
            get
            {
                if (classicThumb != null) return classicThumb;
                const int n = 64, fr = 4;
                var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { filterMode = FilterMode.Point };
                var frame = Hex("#5a3d28"); var a = Hex("#f0dcb4"); var b = Hex("#b5865c");
                for (int y = 0; y < n; y++) for (int x = 0; x < n; x++)
                {
                    bool edge = x < fr || y < fr || x >= n - fr || y >= n - fr;
                    int cx = (x - fr) * 8 / (n - 2 * fr), cy = (y - fr) * 8 / (n - 2 * fr);
                    tex.SetPixel(x, y, edge ? frame : ((cx + cy) % 2 == 0 ? b : a));
                }
                tex.Apply();
                classicThumb = Sprite.Create(tex, new Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), 100f);
                return classicThumb;
            }
        }
        public static Sprite Board(string id) => Art($"Boards/{id}");
        public static Sprite BoardThumb(string id) => Art($"Boards/{id}-thumb");
        public static Sprite BoardEmblem(string id) => Art($"Boards/{id}-emblem");

        static Sprite rounded, circle;
        /// <summary>9-sliced rounded rectangle (white) for panels and buttons.</summary>
        public static Sprite Rounded
        {
            get
            {
                if (rounded != null) return rounded;
                const int size = 32, r = 10;
                var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
                for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    float dx = Mathf.Max(0, Mathf.Max(r - x - 0.5f, x + 0.5f - (size - r)));
                    float dy = Mathf.Max(0, Mathf.Max(r - y - 0.5f, y + 0.5f - (size - r)));
                    float d = Mathf.Sqrt(dx * dx + dy * dy);
                    tex.SetPixel(x, y, new Color(1, 1, 1, Mathf.Clamp01(r - d + 0.5f)));
                }
                tex.Apply();
                rounded = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(r, r, r, r));
                return rounded;
            }
        }

        static readonly System.Collections.Generic.Dictionary<string, Sprite> gradients = new System.Collections.Generic.Dictionary<string, Sprite>();

        /// <summary>A gradient sprite: vertical (top colour first) or horizontal (left colour first), evenly spaced stops.
        /// With a corner radius it is also a rounded 9-slice plate.</summary>
        public static Sprite Gradient(bool vertical, int radius, params Color[] stops)
        {
            string key = (vertical ? "v" : "h") + radius + string.Join("|", System.Array.ConvertAll(stops, c => ColorUtility.ToHtmlStringRGBA(c)));
            if (gradients.TryGetValue(key, out var cached) && cached != null) return cached;
            int w = vertical ? Mathf.Max(32, radius * 2 + 4) : 256, h = vertical ? 128 : Mathf.Max(8, radius * 2 + 4);
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                float t = vertical ? 1f - y / (float)(h - 1) : x / (float)(w - 1);
                float f = t * (stops.Length - 1);
                int i = Mathf.Min(stops.Length - 2, Mathf.FloorToInt(f));
                var c = stops.Length == 1 ? stops[0] : Color.Lerp(stops[i], stops[i + 1], f - i);
                if (radius > 0)
                {
                    float dx = Mathf.Max(0, Mathf.Max(radius - x - 0.5f, x + 0.5f - (w - radius)));
                    float dy = Mathf.Max(0, Mathf.Max(radius - y - 0.5f, y + 0.5f - (h - radius)));
                    c.a *= Mathf.Clamp01(radius - Mathf.Sqrt(dx * dx + dy * dy) + 0.5f);
                }
                tex.SetPixel(x, y, c);
            }
            tex.Apply();
            var border = radius > 0 ? new Vector4(radius, radius, radius, radius) : Vector4.zero;
            var sprite = Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, border);
            gradients[key] = sprite;
            return sprite;
        }

        public static Sprite Icon(string name) => Art("Ui/icon-" + name);

        /// <summary>Anti-aliased filled circle.</summary>
        public static Sprite Circle
        {
            get
            {
                if (circle != null) return circle;
                // large enough for the portraits, with smaller steps for the small dots
                const int size = 256;
                var tex = new Texture2D(size, size, TextureFormat.RGBA32, true) { filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Clamp };
                float c = (size - 1) / 2f;
                var px = new Color32[size * size];
                for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    float d = Mathf.Sqrt((x - c) * (x - c) + (y - c) * (y - c));
                    px[y * size + x] = new Color32(255, 255, 255, (byte)(255 * Mathf.Clamp01(c - d + 0.5f)));
                }
                tex.SetPixels32(px);
                tex.Apply(true);
                circle = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
                return circle;
            }
        }
    }

    public static class Ui
    {
        public static RectTransform Rect(string name, Transform parent)
        {
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            return (RectTransform)go.transform;
        }

        /// <summary>Anchors + pivot + position + size in one call.</summary>
        public static RectTransform Place(this RectTransform rt, Vector2 anchorMin, Vector2 anchorMax, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            rt.anchorMin = anchorMin; rt.anchorMax = anchorMax; rt.pivot = pivot;
            rt.anchoredPosition = pos; rt.sizeDelta = size;
            return rt;
        }

        public static RectTransform Fill(this RectTransform rt, float left = 0, float top = 0, float right = 0, float bottom = 0)
        {
            rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one; rt.pivot = new Vector2(0.5f, 0.5f);
            rt.offsetMin = new Vector2(left, bottom); rt.offsetMax = new Vector2(-right, -top);
            return rt;
        }

        public static RectTransform At(this RectTransform rt, float x, float y, float w, float h, float ax = 0.5f, float ay = 0.5f)
            => rt.Place(new Vector2(ax, ay), new Vector2(ax, ay), new Vector2(ax, ay), new Vector2(x, y), new Vector2(w, h));

        public static UnityEngine.UI.Image Image(Transform parent, string name, Color color, Sprite sprite = null, bool raycast = false)
        {
            var rt = Rect(name, parent);
            var img = rt.gameObject.AddComponent<UnityEngine.UI.Image>();
            img.color = color;
            img.sprite = sprite;
            img.raycastTarget = raycast;
            if (sprite == Theme.Rounded) img.type = UnityEngine.UI.Image.Type.Sliced;
            return img;
        }

        public static UnityEngine.UI.Image Panel(Transform parent, string name, Color? color = null, bool outline = true)
        {
            var img = Image(parent, name, color ?? Theme.Panel, Theme.Rounded, true);
            if (outline)
            {
                var o = img.gameObject.AddComponent<UnityEngine.UI.Outline>();
                o.effectColor = Theme.Line; o.effectDistance = new Vector2(1, -1);
            }
            return img;
        }

        /// <summary>A sprite that keeps its proportions inside its rect.</summary>
        public static UnityEngine.UI.Image Picture(Transform parent, string name, Sprite sprite)
        {
            var img = Image(parent, name, Color.white, sprite);
            img.preserveAspect = true;
            return img;
        }

        /// <summary>A full-bleed background that covers its parent (crops instead of stretching).</summary>
        public static UnityEngine.UI.Image Cover(Transform parent, string name, Sprite sprite, Color tint)
        {
            var img = Image(parent, name, tint, sprite);
            img.rectTransform.Fill();
            if (sprite != null)
            {
                var fit = img.gameObject.AddComponent<UnityEngine.UI.AspectRatioFitter>();
                fit.aspectMode = UnityEngine.UI.AspectRatioFitter.AspectMode.EnvelopeParent;
                fit.aspectRatio = sprite.rect.width / sprite.rect.height;
            }
            return img;
        }

        public static UnityEngine.UI.Text Label(Transform parent, string name, string text, Font font, int size, Color color, TextAnchor align = TextAnchor.MiddleLeft, FontStyle style = FontStyle.Normal)
        {
            var rt = Rect(name, parent);
            var t = rt.gameObject.AddComponent<UnityEngine.UI.Text>();
            t.text = TightenTitle(text, size); t.font = font; t.fontSize = size; t.color = color; t.alignment = align; t.fontStyle = style;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            t.supportRichText = true;
            TextFit.Queue(t);
            return t;
        }

        public enum ButtonKind { Primary, Secondary, Ghost, Quiet }

        public static UnityEngine.UI.Button Button(Transform parent, string name, string label, ButtonKind kind, UnityAction onClick, int fontSize = 22)
        {
            Color bg = kind == ButtonKind.Primary ? Theme.Gold : kind == ButtonKind.Secondary ? Theme.Steel : kind == ButtonKind.Ghost ? Theme.Hex("#2a2e34", 0.85f) : new Color(0, 0, 0, 0);
            var img = Image(parent, name, bg, kind == ButtonKind.Quiet ? null : Theme.Rounded, true);
            if (kind != ButtonKind.Quiet && kind != ButtonKind.Primary)
            {
                var o = img.gameObject.AddComponent<UnityEngine.UI.Outline>();
                o.effectColor = Theme.LineStrong; o.effectDistance = new Vector2(1, -1);
            }
            var b = img.gameObject.AddComponent<UnityEngine.UI.Button>();
            var cb = b.colors;
            cb.normalColor = Color.white; cb.highlightedColor = new Color(1.12f, 1.12f, 1.12f, 1); cb.pressedColor = new Color(0.85f, 0.85f, 0.85f, 1);
            cb.selectedColor = Color.white; cb.disabledColor = new Color(1, 1, 1, 0.4f); cb.colorMultiplier = 1.2f; cb.fadeDuration = 0.08f;
            b.colors = cb;
            b.targetGraphic = img;
            if (onClick != null) b.onClick.AddListener(onClick);
            b.onClick.AddListener(() => Sfx.Play(SoundName.Select));
            var text = Label(img.transform, "Label", label, kind == ButtonKind.Primary ? Theme.BodyBold : Theme.BodyBold, fontSize,
                kind == ButtonKind.Primary ? Theme.Hex("#241a06") : kind == ButtonKind.Quiet ? Theme.TextDim : Theme.Text, TextAnchor.MiddleCenter);
            text.rectTransform.Fill(10, 0, 10, 0);
            if (kind == ButtonKind.Primary) { text.text = label.ToUpperInvariant(); }
            return b;
        }

        public static void SetLabel(this UnityEngine.UI.Button b, string text)
        {
            var t = b.GetComponentInChildren<UnityEngine.UI.Text>();
            if (t != null) t.text = text;
        }

        /// <summary>A selectable card (image + caption) used in choosers.</summary>
        public static UnityEngine.UI.Button Card(Transform parent, string name, Sprite art, string title, string sub, bool selected, UnityAction onClick, bool artFill = false)
        {
            var bg = Panel(parent, name, selected ? Theme.Hex("#2e2a20", 0.95f) : Theme.PanelSoft);
            var o = bg.GetComponent<UnityEngine.UI.Outline>();
            if (selected) { o.effectColor = Theme.Selected; o.effectDistance = new Vector2(2, -2); }
            var b = bg.gameObject.AddComponent<UnityEngine.UI.Button>();
            b.targetGraphic = bg;
            if (onClick != null) b.onClick.AddListener(onClick);
            b.onClick.AddListener(() => Sfx.Play(SoundName.Select));
            if (art != null)
            {
                var pic = Picture(bg.transform, "Art", art);
                pic.rectTransform.Fill(10, 10, 10, sub != null ? 64 : 40);
                if (artFill) pic.preserveAspect = false;
            }
            var t = Label(bg.transform, "Title", title, Theme.BodyBold, 20, Theme.White, TextAnchor.LowerCenter);
            t.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, sub != null ? 32 : 10), new Vector2(-12, 28));
            if (sub != null)
            {
                var s = Label(bg.transform, "Sub", sub, Theme.Body, 15, Theme.TextDim, TextAnchor.LowerCenter);
                s.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 10), new Vector2(-12, 22));
            }
            if (selected)
            {
                var check = Image(bg.transform, "Check", Theme.Gold, Theme.Circle);
                check.rectTransform.At(-10, -10, 22, 22, 1, 1);
                var tick = Picture(check.transform, "Tick", Theme.Icon("check"));
                tick.color = Theme.Hex("#241a06");
                tick.rectTransform.Fill(4, 4, 4, 4);
            }
            return b;
        }

        /// <summary>Letter-spaced capitals for legacy Text, which has no letter-spacing: thin (1/8 em) and
        /// hair (1/40 em) spaces of the game's typeface between the letters, as the web's CSS letter-spacing.
        /// <paramref name="gap"/> 1 is the labels' 0.15 em; a label of 26 pt or more (a title) is tightened to
        /// the web titles' 0.075 em by <see cref="Label"/>.</summary>
        public static string Spaced(string s, int gap) => Track(s, 0.15f * gap);

        public const char Thin = '\u2009', Hair = '\u200A';

        /// <summary>Letters of <paramref name="s"/> spread by about <paramref name="em"/> (in steps of 1/40 em).</summary>
        public static string Track(string s, float em)
        {
            int steps = Mathf.Max(0, Mathf.RoundToInt(em / 0.025f));
            string letterGap = new string(Thin, steps / 5) + new string(Hair, steps % 5);
            string wordGap = " " + letterGap;
            var words = s.Split(' ');
            for (int i = 0; i < words.Length; i++) words[i] = string.Join(letterGap, words[i].ToCharArray());
            return string.Join(wordGap, words);
        }

        /// <summary>Spaced capitals of a large title: the web's titles are tracked 0.08 em, its labels 0.12–0.2 em.</summary>
        static string TightenTitle(string s, int size)
        {
            if (size < 26 || s == null || s.IndexOf(Thin) < 0) return s;
            return System.Text.RegularExpressions.Regex.Replace(s, "\u2009\u200A(?!\u200A)", "\u200A\u200A\u200A");
        }

        /// <summary>A background that touches a screen edge runs on past the safe area (behind a notch or the home
        /// indicator): a copy of the image is laid under it, extended on the edges it touches, and the original turns
        /// transparent (it keeps its children, layout and clicks inside the safe area).</summary>
        public static UnityEngine.UI.Image Bleed(this UnityEngine.UI.Image img)
        {
            var inset = Boot.Inset;
            if (inset == Vector3.zero) return img;
            var rt = img.rectTransform;
            var copy = Image(rt.parent, img.name + "Bleed", img.color, img.sprite);
            copy.type = img.type;
            copy.transform.SetSiblingIndex(rt.GetSiblingIndex());
            var c = copy.rectTransform;
            c.anchorMin = rt.anchorMin; c.anchorMax = rt.anchorMax; c.pivot = rt.pivot;
            c.offsetMin = rt.offsetMin; c.offsetMax = rt.offsetMax;
            const float eps = 0.5f;
            var min = c.offsetMin; var max = c.offsetMax;
            if (rt.anchorMin.x <= 0 && Mathf.Abs(rt.offsetMin.x) < eps) min.x -= inset.x;
            if (rt.anchorMax.x >= 1 && Mathf.Abs(rt.offsetMax.x) < eps) max.x += inset.x;
            if (rt.anchorMin.y <= 0 && Mathf.Abs(rt.offsetMin.y) < eps) min.y -= inset.y;
            if (rt.anchorMax.y >= 1 && Mathf.Abs(rt.offsetMax.y) < eps) max.y += inset.z;
            c.offsetMin = min; c.offsetMax = max;
            img.color = new Color(1, 1, 1, 0);
            return img;
        }

        public static void Clear(Transform t)
        {
            for (int i = t.childCount - 1; i >= 0; i--) UnityEngine.Object.Destroy(t.GetChild(i).gameObject);
        }

        /// <summary>Horizontal row of equally sized children.</summary>
        public static void Row(IList<RectTransform> items, float width, float height, float gap, float y = 0)
        {
            float total = items.Count * width + (items.Count - 1) * gap;
            for (int i = 0; i < items.Count; i++)
                items[i].At(-total / 2 + width / 2 + i * (width + gap), y, width, height);
        }
    }
}
