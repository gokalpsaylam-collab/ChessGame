// The living details of the Endless Observatory painting (web: src/ui/hall.ts, the "celestial" fx and
// styles.css .hall-fx / .hall-fog): twinkling stars, the moon's halo, the light beam and glow around the
// floating king, three orbiting gold rings, sparks drifting down to the pedestal, the shimmering waterfall,
// flickering braziers, a sheen sweeping the marble floor and two fog banks drifting in front.
// Every position is in the painting's own pixels (1672 × 941), so the details stay on their spots
// however the painting is cover-fitted. Still with animations off, hidden behind other screens.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class HallFx : MonoBehaviour
    {
        public const float W = 1672, H = 941;
        const float Kx = 846, Ky = 196;   // the floating king

        RectTransform root, painting;
        readonly List<System.Action<float>> anims = new List<System.Action<float>>();
        float clock;
        bool built;

        /// <summary>The Endless Observatory painting (the menu theme with the fx in the web game).</summary>
        public static bool HasFx(string art) => art == "throne-hall";

        public static HallFx Attach(RectTransform painting)
        {
            var fx = Ui.Rect("HallFx", painting);
            fx.anchorMin = fx.anchorMax = fx.pivot = new Vector2(0, 1);
            fx.sizeDelta = new Vector2(W, H);
            var c = fx.gameObject.AddComponent<HallFx>();
            c.root = fx; c.painting = painting;
            return c;
        }

        public void Show(bool on)
        {
            if (on && !built) Build();
            gameObject.SetActive(on);
        }

        void LateUpdate()
        {
            var size = painting.rect.size;
            if (size.x <= 0) return;
            root.localScale = new Vector3(size.x / W, size.y / H, 1);
            root.anchoredPosition = Vector2.zero;
            // with animations off every detail holds its first frame
            if (Store.Settings.animations) clock += Time.unscaledDeltaTime;
            foreach (var a in anims) a(clock);
        }

        // ───────── building ─────────
        Image Put(string name, Sprite s, Color c, float x, float y, float w, float h, Transform parent = null)
        {
            var img = Ui.Image(parent ?? root, name, c, s);
            img.raycastTarget = false;
            var rt = img.rectTransform;
            rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = new Vector2(x, -y);
            rt.sizeDelta = new Vector2(w, h);
            return img;
        }

        static float Ease(float t) => t * t * (3 - 2 * t);
        /// <summary>0 → 1 → 0 over the period (CSS "alternate"), eased.</summary>
        static float Alt(float time, float period, float delay = 0) => Ease(Mathf.PingPong((time - delay) / period, 1f));
        /// <summary>CSS steps(n): the value holds n times per period.</summary>
        static float Steps(float t, int n) => Mathf.Floor(t * n) / n;
        static void Alpha(Graphic g, float a) { var c = g.color; c.a = a; g.color = c; }

        void Build()
        {
            built = true;
            var fire = Radial(64, new Color(1f, 0.76f, 0.48f, 0.75f), new Color(1f, 0.6f, 0.27f, 0.3f), new Color(1f, 0.48f, 0.13f, 0));
            var king = Radial(64, new Color(1f, 0.95f, 0.82f, 0.8f), new Color(1f, 0.83f, 0.54f, 0.35f), new Color(1f, 0.7f, 0.28f, 0));
            var moon = Radial(64, new Color(0.87f, 0.91f, 1f, 0.5f), new Color(0.87f, 0.91f, 1f, 0.5f), new Color(0.62f, 0.7f, 1f, 0), 0.35f);
            var dot = Radial(16, Color.white, new Color(1, 1, 1, 0.9f), new Color(1, 1, 1, 0), 0.6f);

            // stars (seeded as on the web, so they sit in the same places)
            var stars = Ui.Rect("Stars", root);
            int seed = 42;
            float Rnd() { seed = (int)((seed * 16807L) % 2147483647); return seed / 2147483647f; }
            foreach (var z in new[] { new Rect(1040, 10, 600, 250), new Rect(440, 30, 250, 200) })
                for (int i = 0; i < 26; i++)
                {
                    float x = z.x + Rnd() * z.width, y = z.y + Rnd() * z.height, r = 0.8f + Rnd() * 1.6f;
                    float delay = -Rnd() * 5, dur = 2.5f + Rnd() * 3;
                    var s = Put("Star", dot, new Color(0.93f, 0.95f, 1f, 0.25f), x, y, r * 2.6f, r * 2.6f, stars);
                    anims.Add(t => Alpha(s, Mathf.Lerp(0.25f, 1f, Ease(Mathf.PingPong(2 * (t - delay) / dur, 1f)))));
                }

            // moon halo
            var halo = Put("MoonHalo", moon, Color.white, 1306, 86, 240, 240);
            anims.Add(t => { float k = Alt(t, 9); Alpha(halo, Mathf.Lerp(0.55f, 0.9f, k)); halo.rectTransform.localScale = Vector3.one * Mathf.Lerp(0.96f, 1.06f, k); });

            // light beam from the king down to its pedestal: brightest under the king, gone at the pedestal, soft at the sides
            var ray = Make(32, 128, (u, v) =>
            {
                float side = Mathf.Sin(Mathf.PI * u);
                return new Color(1f, 0.89f, 0.66f, 0.55f * v * side * side * Ease(Mathf.Clamp01((1 - v) / 0.1f)));
            });
            var beam = Put("Beam", ray, Color.white, Kx, Ky + 70 + 165, 52, 330);
            anims.Add(t => Alpha(beam, Mathf.Lerp(0.25f, 0.7f, Alt(t, 5))));

            // glow around the king
            var glow = Put("KingGlow", king, Color.white, Kx, Ky, 300, 300);
            anims.Add(t => { float k = Alt(t, 4.5f); Alpha(glow, Mathf.Lerp(0.55f, 0.95f, k)); glow.rectTransform.localScale = Vector3.one * Mathf.Lerp(0.92f, 1.08f, k); });

            // three orbiting rings: r1 and r2 turn in their plane and breathe in height, r3 is a narrow ellipse turning round
            var gold = new Color(0.91f, 0.76f, 0.48f, 0.55f);
            Ring("Ring1", 300, 96, 2.2f, new[] { 520f, 260, 140, 300 }, Ky + 10, gold, t => { float p = t / 38f % 1f; return (-8 + 360 * p, 1f - 0.18f * Mathf.Sin(p * Mathf.PI), 1f); });
            Ring("Ring2", 236, 74, 1.6f, new[] { 300f, 200, 80, 160 }, Ky + 20, gold, t => { float p = t / 27f % 1f; return (-(-8 + 360 * p), 1f - 0.18f * Mathf.Sin(p * Mathf.PI), 1f); });
            Ring("Ring3", 170, 170, 1.2f, new[] { 120f, 90, 40, 180 }, Ky, gold, t => (360 * (t / 21f % 1f), 1f, 0.45f));

            // golden sparks drifting down from the king
            var sparks = Ui.Rect("Sparks", root);
            for (int i = 0; i < 14; i++)
            {
                float r = 1.2f + (i % 3) * 0.5f, x = Kx - 14 + (i % 5) * 7, delay = -i * 0.45f;
                var s = Put("Spark", dot, new Color(1f, 0.9f, 0.7f, 0), x, Ky + 90, r * 3, r * 3, sparks);
                anims.Add(t =>
                {
                    float p = ((t - delay) / 6.3f % 1f + 1f) % 1f;
                    s.rectTransform.anchoredPosition = new Vector2(x, -(Ky + 90 + 300 * p));
                    Alpha(s, p < 0.15f ? p / 0.15f : p < 0.85f ? Mathf.Lerp(1f, 0.8f, (p - 0.15f) / 0.7f) : Mathf.Lerp(0.8f, 0f, (p - 0.85f) / 0.15f));
                });
            }

            // the waterfall's shimmer: a bright band scrolling down the two falls
            var water = WaterTexture();
            foreach (var f in new[] { new Rect(1194, 419, 56, 147), new Rect(1266, 439, 40, 121) })
            {
                var raw = new GameObject("Falls", typeof(RectTransform), typeof(RawImage)).GetComponent<RawImage>();
                raw.transform.SetParent(root, false);
                raw.texture = water; raw.raycastTarget = false; raw.color = new Color(1, 1, 1, 0.55f);
                var rt = raw.rectTransform;
                rt.anchorMin = rt.anchorMax = new Vector2(0, 1); rt.pivot = new Vector2(0, 1);
                rt.anchoredPosition = new Vector2(f.x, -f.y); rt.sizeDelta = new Vector2(f.width, f.height);
                float reps = f.height / 60f;
                anims.Add(t => raw.uvRect = new Rect(0, (t / 1.2f) % 1f, 1, reps));
            }

            // braziers
            foreach (var (x, y, r, delay) in new[] { (88f, 470f, 120f, 0f), (1590f, 478f, 120f, -0.7f), (516f, 560f, 60f, -1.3f), (588f, 596f, 48f, -0.4f), (1112f, 566f, 52f, -1.1f), (1480f, 676f, 70f, -0.9f) })
            {
                var g = Put("Fire", fire, Color.white, x, y, r * 2, r * 2);
                anims.Add(t =>
                {
                    float p = Steps(Mathf.PingPong((t - delay) / 1.9f, 1f), 7);
                    // 0 → .4 → .7 → 1 of the web's keyframes
                    float a = p < 0.4f ? Mathf.Lerp(0.6f, 1f, p / 0.4f) : p < 0.7f ? Mathf.Lerp(1f, 0.75f, (p - 0.4f) / 0.3f) : Mathf.Lerp(0.75f, 0.9f, (p - 0.7f) / 0.3f);
                    float sc = p < 0.4f ? Mathf.Lerp(0.94f, 1.05f, p / 0.4f) : Mathf.Lerp(1.05f, 0.98f, (p - 0.4f) / 0.6f);
                    Alpha(g, a); g.rectTransform.localScale = Vector3.one * sc;
                });
            }

            // a sheen sweeping over the marble floor, every 11 s
            var floor = Ui.Rect("Floor", root);
            floor.anchorMin = floor.anchorMax = floor.pivot = new Vector2(0, 1);
            floor.anchoredPosition = new Vector2(0, -600); floor.sizeDelta = new Vector2(W, H - 600);
            floor.gameObject.AddComponent<RectMask2D>();
            var sheen = Put("Sheen", SheenSprite(), Color.white, 0, (H - 600) / 2, 420 + (H - 600) * 0.53f, H - 600, floor);
            anims.Add(t =>
            {
                float p = t / 11f % 1f;
                float k = p < 0.2f ? 0 : Ease((p - 0.2f) / 0.8f);
                sheen.rectTransform.anchoredPosition = new Vector2(-500 + 210 + 2600 * k, -(H - 600) / 2);
            });

            // fog banks in front of the floor, drifting at their own speeds (and a deeper parallax)
            Fog("Fog1", 0.04f, 0.30f, 0.32f, new Color(0.75f, 0.8f, 0.92f), new[] { (0.2f, 0.6f, 0.30f, 0.45f, 0.55f), (0.55f, 0.55f, 0.28f, 0.40f, 0.45f), (0.85f, 0.65f, 0.30f, 0.50f, 0.5f) }, 46, false);
            Fog("Fog2", 0.22f, 0.22f, 0.22f, new Color(0.86f, 0.82f, 0.75f), new[] { (0.3f, 0.5f, 0.25f, 0.45f, 0.5f), (0.7f, 0.55f, 0.25f, 0.40f, 0.45f) }, 64, true);
        }

        void Ring(string name, float rx, float ry, float stroke, float[] dash, float cy, Color c, System.Func<float, (float rot, float sy, float sx)> at)
        {
            var holder = Ui.Rect(name, root);
            holder.anchorMin = holder.anchorMax = new Vector2(0, 1);
            holder.pivot = new Vector2(0.5f, 0.5f);
            holder.anchoredPosition = new Vector2(Kx, -cy);
            holder.sizeDelta = new Vector2(rx * 2, ry * 2);
            var img = Ui.Image(holder, "Line", c, RingSprite(rx, ry, stroke, dash));
            img.raycastTarget = false;
            img.rectTransform.Fill();
            img.gameObject.AddComponent<Shadow>().effectColor = new Color(1f, 0.82f, 0.55f, 0.35f);
            // CSS "rotate(a) scale(s)": the ellipse is scaled first, then turned
            anims.Add(t => { var (rot, sy, sx) = at(t); holder.localRotation = Quaternion.Euler(0, 0, -rot); img.rectTransform.localScale = new Vector3(sx, sy, 1); });
        }

        void Fog(string name, float bottom, float height, float opacity, Color tint, (float cx, float cy, float rx, float ry, float a)[] blobs, float period, bool reverse)
        {
            var tex = new Texture2D(256, 64, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            var px = new Color[256 * 64];
            for (int y = 0; y < 64; y++)
                for (int x = 0; x < 256; x++)
                {
                    float u = (x + 0.5f) / 256, v = 1 - (y + 0.5f) / 64, a = 0;
                    foreach (var b in blobs)
                    {
                        float dx = (u - b.cx) / b.rx, dy = (v - b.cy) / b.ry, d = Mathf.Sqrt(dx * dx + dy * dy);
                        a = Mathf.Max(a, b.a * Mathf.Clamp01(1 - d / 0.7f));
                    }
                    px[y * 256 + x] = new Color(tint.r, tint.g, tint.b, a);
                }
            tex.SetPixels(px); tex.Apply();
            var raw = new GameObject(name, typeof(RectTransform), typeof(RawImage)).GetComponent<RawImage>();
            raw.transform.SetParent(root, false);
            raw.texture = tex; raw.raycastTarget = false; raw.color = new Color(1, 1, 1, opacity);
            var rt = raw.rectTransform;
            // anchored to the painting's top-left corner, hanging from its bottom centre
            rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
            rt.pivot = new Vector2(0.5f, 0);
            rt.sizeDelta = new Vector2(W * 1.6f, H * height);
            float y0 = -H + H * bottom;
            anims.Add(t =>
            {
                float k = Alt(t, period);
                if (reverse) k = 1 - k;
                rt.anchoredPosition = new Vector2(W / 2 + Mathf.Lerp(-0.06f, 0.06f, k) * W * 1.6f, y0) + Parallax * 0.9f;
            });
        }

        /// <summary>The pointer's offset from the screen's centre (−0.5 … 0.5), smoothed; zero on touch screens.</summary>
        public static Vector2 Pointer { get; private set; }
        static Vector2 target;
        /// <summary>The fog's extra parallax shift (painting pixels).</summary>
        Vector2 Parallax => new Vector2(-Pointer.x * 26, Pointer.y * 12) * (0.9f - 0.35f);

        public static void TrackPointer()
        {
            if (Input.touchSupported && Input.touchCount > 0) return;
            if (!Input.mousePresent || Screen.width <= 0) return;
            var m = Input.mousePosition;
            if (m.x < 0 || m.y < 0 || m.x > Screen.width || m.y > Screen.height) return;
            target = new Vector2(m.x / Screen.width - 0.5f, 0.5f - m.y / Screen.height);
            Pointer = Vector2.Lerp(Pointer, target, 1 - Mathf.Exp(-Time.unscaledDeltaTime * 6));
        }

        // ───────── procedural textures ─────────
        static Sprite Make(int w, int h, System.Func<float, float, Color> shade, Vector4 border = default)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            var px = new Color[w * h];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) px[y * w + x] = shade((x + 0.5f) / w, (y + 0.5f) / h);
            tex.SetPixels(px); tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), 100, 0, SpriteMeshType.FullRect, border);
        }

        /// <summary>A radial gradient: inner colour at the centre, mid at <paramref name="midAt"/>, outer at the edge.</summary>
        static Sprite Radial(int size, Color inner, Color mid, Color outer, float midAt = 0.35f) => Make(size, size, (u, v) =>
        {
            float d = Mathf.Min(1, 2 * Mathf.Sqrt((u - 0.5f) * (u - 0.5f) + (v - 0.5f) * (v - 0.5f)));
            return d < midAt ? Color.Lerp(inner, mid, d / midAt) : Color.Lerp(mid, outer, (d - midAt) / (1 - midAt));
        });

        /// <summary>A dashed ellipse outline (dash lengths in painting pixels along the outline, as SVG stroke-dasharray).</summary>
        static Sprite RingSprite(float rx, float ry, float stroke, float[] dash)
        {
            int w = Mathf.CeilToInt(rx * 2 + 8), h = Mathf.CeilToInt(ry * 2 + 8);
            // arc length from the angle, sampled once
            const int N = 720;
            var arc = new float[N + 1];
            for (int i = 1; i <= N; i++)
            {
                float a0 = (i - 1) * 2 * Mathf.PI / N, a1 = i * 2 * Mathf.PI / N;
                arc[i] = arc[i - 1] + Vector2.Distance(new Vector2(rx * Mathf.Cos(a0), ry * Mathf.Sin(a0)), new Vector2(rx * Mathf.Cos(a1), ry * Mathf.Sin(a1)));
            }
            float cycle = 0; foreach (var d in dash) cycle += d;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            var px = new Color[w * h];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    float dx = x + 0.5f - w / 2f, dy = y + 0.5f - h / 2f;
                    // distance to the ellipse, approximated by the gradient-normalised implicit function
                    float f = dx * dx / (rx * rx) + dy * dy / (ry * ry) - 1;
                    float gx = 2 * dx / (rx * rx), gy = 2 * dy / (ry * ry);
                    float dist = Mathf.Abs(f) / Mathf.Max(1e-4f, Mathf.Sqrt(gx * gx + gy * gy));
                    float a = Mathf.Clamp01(stroke / 2 + 0.6f - dist);
                    if (a > 0)
                    {
                        float ang = Mathf.Atan2(dy / ry, dx / rx); if (ang < 0) ang += 2 * Mathf.PI;
                        float s = arc[Mathf.Clamp(Mathf.RoundToInt(ang / (2 * Mathf.PI) * N), 0, N)] % cycle;
                        bool on = true; float acc = 0;
                        for (int k = 0; k < dash.Length; k++) { acc += dash[k]; if (s < acc) { on = k % 2 == 0; break; } }
                        if (!on) a = 0;
                    }
                    px[y * w + x] = new Color(1, 1, 1, a);
                }
            tex.SetPixels(px); tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), 100, 0, SpriteMeshType.FullRect);
        }

        /// <summary>The floor sheen: a soft white band skewed by 28°, fading in from the top of the floor.</summary>
        static Sprite SheenSprite()
        {
            const float band = 420, height = 341;
            float slant = Mathf.Tan(28 * Mathf.Deg2Rad) * height;
            int w = 128, h = 64;
            return Make(w, h, (u, v) =>
            {
                float x = u * (band + slant), y = (1 - v) * height;         // y from the top
                float across = (x - (slant - Mathf.Tan(28 * Mathf.Deg2Rad) * y)) / band;   // 0 … 1 across the band
                if (across < 0 || across > 1) return new Color(1, 1, 1, 0);
                float a = 0.22f * (1 - Mathf.Abs(across * 2 - 1));
                float fade = Mathf.Clamp01(y / (height * 0.25f));
                return new Color(1f, 0.96f, 0.86f, a * fade);
            });
        }

        /// <summary>One 60-pixel repeat of the waterfall's shimmer (transparent · pale blue · transparent).</summary>
        static Texture2D WaterTexture()
        {
            var tex = new Texture2D(4, 32, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Repeat };
            var px = new Color[4 * 32];
            for (int y = 0; y < 32; y++)
            {
                float v = (y + 0.5f) / 32, a = 0.55f * (1 - Mathf.Abs(v * 2 - 1));
                for (int x = 0; x < 4; x++) px[y * 4 + x] = new Color(0.91f, 0.95f, 1f, a);
            }
            tex.SetPixels(px); tex.Apply();
            return tex;
        }
    }
}
