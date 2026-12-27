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
    /// The file is StreamingAssets/intro.mp4 (the same 720p film the web build plays).
    /// </summary>
    public class Intro : MonoBehaviour
    {
        public static bool Playing { get; private set; }

        const float StallSeconds = 6f, FadeSeconds = 0.6f;

        VideoPlayer player;
        RenderTexture texture;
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
            var view = Ui.Rect("Film", root);
            view.Fill();
            var raw = view.gameObject.AddComponent<RawImage>();
            raw.texture = texture;
            raw.raycastTarget = false;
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
        }
    }
}
