using ChessCiv.Core;
using System.IO;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Video;

namespace ChessCiv.App
{
    /// <summary>
    /// The opening film: plays once per launch over the whole window while the first screen is built
    /// underneath, with its sound (a button turns it off and on). Skip (button, Esc, Enter or Space) or the end of the film fades it away; a film that
    /// fails or never starts closes on its own so the game is never held behind it.
    /// The film is never cropped; what it leaves free (most of an upright phone) is filled by its own light: the picture mirrored
    /// at its edges, small, soft and dimmed (web: .intro-glow).
    /// The file is StreamingAssets/intro.mp4 (the same 720p film the web build plays).
    /// </summary>
    public class Intro : MonoBehaviour
    {
        public static bool Playing { get; private set; }

        const float StallSeconds = 6f, FadeSeconds = 0.6f;

        VideoPlayer player;
        RenderTexture texture, light;
        RawImage glow;
        FilmImage film;
        float lightAt;
        CanvasGroup group;
        float opened;
        bool leaving, muted;
        RectTransform bar;
        Vector2 barFor;

        public static void Play(RectTransform canvasRoot)
        {
            if (!Store.Settings.introVideo) return;
            var root = Ui.Rect("Intro", canvasRoot).Fill();
            root.SetAsLastSibling();
            root.gameObject.AddComponent<Intro>().Build(root);
        }

        void Build(RectTransform root)
        {
            Playing = true;
            opened = Time.unscaledTime;
            group = root.gameObject.AddComponent<CanvasGroup>();
            var black = Ui.Image(root, "Black", Color.black, null, true);   // also blocks clicks to the game
            black.rectTransform.Fill();
            var tap = black.gameObject.AddComponent<Button>();   // a tap on the film brings a silenced sound back
            tap.transition = Selectable.Transition.None;
            tap.onClick.AddListener(() => { if (muted) Mute(false); });

            texture = new RenderTexture(1280, 720, 0);
            light = new RenderTexture(160, 90, 0) { wrapMode = TextureWrapMode.Mirror, filterMode = FilterMode.Bilinear };
            var glowRect = Ui.Rect("Glow", root);
            glowRect.Fill();
            glow = glowRect.gameObject.AddComponent<RawImage>();
            glow.texture = light;
            glow.color = new Color(0.72f, 0.72f, 0.72f, 1);
            glow.raycastTarget = false;
            glow.enabled = false;   // until the film has a picture
            var shade = Ui.Image(root, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.8f), new Color(0, 0, 0, 0.1f), new Color(0, 0, 0, 0), new Color(0, 0, 0, 0.1f), new Color(0, 0, 0, 0.8f)));
            shade.rectTransform.Fill();
            var view = Ui.Rect("Film", root);
            view.Fill();
            film = view.gameObject.AddComponent<FilmImage>();
            film.texture = texture;
            film.raycastTarget = false;
            var fit = view.gameObject.AddComponent<AspectRatioFitter>();
            fit.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
            fit.aspectRatio = 16f / 9f;

            bar = Ui.Rect("Bar", root).Fill();
            Buttons();

            player = gameObject.AddComponent<VideoPlayer>();
            player.playOnAwake = false;
            player.isLooping = false;
            player.source = VideoSource.Url;
            player.url = Path.Combine(Application.streamingAssetsPath, "intro.mp4");
            player.renderMode = VideoRenderMode.RenderTexture;
            player.targetTexture = texture;
            player.audioOutputMode = VideoAudioOutputMode.Direct;
            player.SetDirectAudioVolume(0, Store.Settings.EffectsVolume);
            player.loopPointReached += _ => Close();
            player.errorReceived += (_, __) => Finish();
            player.prepareCompleted += p => { p.SetDirectAudioMute(0, muted); p.Play(); };
            player.Prepare();
        }

        void Mute(bool on)
        {
            muted = on;
            if (player != null) player.SetDirectAudioMute(0, on);
            Buttons();
        }

        /// <summary>Sound and Skip as the game's own plates, large enough for a thumb (web: .intro-bar in src/styles.css): on an
        /// upright screen side by side just under the film, on the black; else in the film's lower right corner.</summary>
        void Buttons()
        {
            Ui.Clear(bar);
            float w = bar.rect.width, h = bar.rect.height;
            barFor = new Vector2(w, h);
            if (w <= 0 || h <= 0) return;
            Around(w / h);
            bool upright = h > w, sound = Store.Settings.EffectsVolume > 0;   // effects off in Settings: nothing to turn on
            // one unit of the web layout: the screen's width in points
            float u = w / (Boot.Compact ? 390 : upright ? 820 : Application.isMobilePlatform ? 1180 : 1440);
            float gap = 14 * u, bh = 58 * u, bw = 156 * u;
            if (upright)
            {
                float total = Mathf.Min(420 * u, w - 40 * u);
                bw = sound ? (total - gap) / 2 : total / 2;
                float y = Mathf.Max(-w * 9 / 32 - 28 * u - bh / 2, -h / 2 + 42 * u + Boot.Inset.y + bh / 2);
                if (sound) SoundPlate(-(bw + gap) / 2, y, bw, bh, u, 0.5f);
                Plate("Skip", Lang.T("Skip"), false, Close, "next", true, sound ? (bw + gap) / 2 : 0, y, bw, bh, u, 0.5f);
                return;
            }
            float right = 24 * u + Boot.Inset.x, bottom = 24 * u + Boot.Inset.y;
            Plate("Skip", Lang.T("Skip"), false, Close, "next", true, -right, bottom, bw, bh, u, 1);
            if (sound) SoundPlate(-right - bw - gap, bottom, bw + 16 * u, bh, u, 1);
        }

        /// <summary>Fits the light and the film's melting edges to the window's shape (web: glow() in src/ui/intro.ts).</summary>
        void Around(float window)
        {
            const float shape = 16f / 9f;
            float tall = Mathf.Max(1, shape / window), wide = Mathf.Max(1, window / shape);   // the window, measured in films
            glow.uvRect = new Rect(0.5f - wide / 2, 0.5f - tall / 2, wide, tall);
            film.Melt = tall > 1.03f ? new Vector2(0, 0.08f) : wide > 1.03f ? new Vector2(0.05f, 0) : Vector2.zero;
        }

        /// <summary>The film's picture halved down to 20 × 11 and back up: soft without a shader of its own.</summary>
        void Light()
        {
            RenderTexture from = texture;
            foreach (int w in new[] { 640, 320, 160, 80, 40, 20, 40, 80 })
            {
                var to = RenderTexture.GetTemporary(w, w * 9 / 16, 0);
                to.filterMode = FilterMode.Bilinear;
                to.wrapMode = TextureWrapMode.Clamp;
                Graphics.Blit(from, to);
                if (from != texture) RenderTexture.ReleaseTemporary(from);
                from = to;
            }
            Graphics.Blit(from, light);
            RenderTexture.ReleaseTemporary(from);
            glow.enabled = true;
        }

        // gold while there is no sound, stone once it plays (what a press does; the table's "Sound on" names a state)
        void SoundPlate(float x, float y, float w, float h, float u, float anchor) =>
            Plate("Sound", Lang.Tr ? (muted ? "Sesi aç" : "Sesi kapat") : muted ? "Sound on" : "Sound off", muted, () => Mute(!muted), muted ? "sound" : "sound-off", false, x, y, w, h, u, anchor);

        /// <summary>A plate cut to round corners, with a gold hairline (anchor 1: from the lower right corner, 0.5: from the middle).</summary>
        void Plate(string name, string label, bool gold, UnityEngine.Events.UnityAction act, string icon, bool iconRight, float x, float y, float w, float h, float u, float anchor)
        {
            var ring = Ui.Image(bar, name, Theme.Hex("#94794c"), Theme.Rounded);
            ring.pixelsPerUnitMultiplier = 10 / (13 * u);
            ring.rectTransform.At(x, y, w, h, anchor, anchor < 1 ? 0.5f : 0);
            var cut = Ui.Image(ring.transform, "Cut", Color.white, Theme.Rounded);
            cut.pixelsPerUnitMultiplier = 10 / (12 * u);
            cut.rectTransform.Fill(1.5f * u, 1.5f * u, 1.5f * u, 1.5f * u);
            cut.gameObject.AddComponent<Mask>().showMaskGraphic = false;
            var b = Win.Plate(cut.transform, "Plate", label, gold, act, Mathf.RoundToInt(15 * u), icon, iconRight);
            b.GetComponent<RectTransform>().Fill(-3 * u, -3 * u, -3 * u, -3 * u);   // the art's stone corners stay outside
        }

        void Update()
        {
            if (bar.rect.size != barFor) Buttons();   // turned, or the window changed
            if (player.isPlaying && player.frame > 0 && Time.unscaledTime >= lightAt) { lightAt = Time.unscaledTime + 1 / 15f; Light(); }
            if (leaving)
            {
                group.alpha = Mathf.Max(0, group.alpha - Time.unscaledDeltaTime / FadeSeconds);
                if (group.alpha <= 0) Finish();
                return;
            }
            if (Input.GetKeyDown(KeyCode.Escape) || Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter) || Input.GetKeyDown(KeyCode.Space))
                Close();
            else if (!player.isPlaying && player.time <= 0 && Time.unscaledTime - opened > StallSeconds)
                Finish();   // never started (missing file, no decoder): open the game
        }

        void Close()
        {
            if (leaving) return;
            leaving = true;
            group.blocksRaycasts = false;
            if (player != null) player.Pause();
        }

        void Finish()
        {
            if (this == null) return;
            Destroy(gameObject);
        }

        void OnDestroy()
        {
            Playing = false;
            if (player != null) player.Stop();
            if (texture != null) { texture.Release(); Destroy(texture); }
            if (light != null) { light.Release(); Destroy(light); }
        }
    }

    /// <summary>The film with edges that melt into the light around it.</summary>
    public class FilmImage : RawImage
    {
        Vector2 melt;
        /// <summary>The part of the width and the height that fades at each edge (0: a hard edge).</summary>
        public Vector2 Melt { set { if (melt == value) return; melt = value; SetVerticesDirty(); } }

        protected override void OnPopulateMesh(VertexHelper vh)
        {
            vh.Clear();
            var r = GetPixelAdjustedRect();
            float[] xs = { 0, melt.x, 1 - melt.x, 1 }, ys = { 0, melt.y, 1 - melt.y, 1 };
            for (int j = 0; j < 4; j++)
            for (int i = 0; i < 4; i++)
            {
                bool edge = melt.x > 0 && (i == 0 || i == 3) || melt.y > 0 && (j == 0 || j == 3);
                Color c = color;
                if (edge) c.a = 0;
                vh.AddVert(new Vector3(r.x + r.width * xs[i], r.y + r.height * ys[j]), c, new Vector2(xs[i], ys[j]));
            }
            for (int j = 0; j < 3; j++)
            for (int i = 0; i < 3; i++)
            {
                int v = j * 4 + i;
                vh.AddTriangle(v, v + 4, v + 5);
                vh.AddTriangle(v, v + 5, v + 1);
            }
        }
    }
}
