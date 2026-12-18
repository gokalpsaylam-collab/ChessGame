using ChessCiv.Core;
using System.IO;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.Video;

namespace ChessCiv.App
{
    /// <summary>
    /// The opening film: plays once per launch over the whole window while the first screen is built
    /// underneath. Skip (button, Esc, Enter or Space) or the end of the film fades it away; a film that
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
        bool leaving;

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
            Ui.Image(root, "Black", Color.black, null, true).rectTransform.Fill();   // also blocks clicks to the game

            texture = new RenderTexture(1280, 720, 0);
            var view = Ui.Rect("Film", root);
            view.Fill();
            var raw = view.gameObject.AddComponent<RawImage>();
            raw.texture = texture;
            raw.raycastTarget = false;
            var fit = view.gameObject.AddComponent<AspectRatioFitter>();
            fit.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
            fit.aspectRatio = 16f / 9f;

            // a small plate sunk into the film (dark well, gold hairline), not a raised button
            var plate = Ui.Image(root, "Skip", Theme.Hex("#0a0806", 0.62f), Theme.Rounded, true);
            plate.rectTransform.At(-20, 20, 104, 32, 1, 0);
            var line = plate.gameObject.AddComponent<Outline>();
            line.effectColor = new Color(0.84f, 0.7f, 0.43f, 0.22f);
            line.effectDistance = new Vector2(1, -1);
            var label = Ui.Label(plate.transform, "Label", Ui.Spaced(Lang.Upper(Lang.T("Skip")), 2) + "  ›", Theme.BodyBold, 13,
                new Color(0.91f, 0.84f, 0.7f, 0.78f), TextAnchor.MiddleCenter);
            label.rectTransform.Fill();
            label.raycastTarget = false;
            plate.gameObject.AddComponent<Button>().onClick.AddListener(Close);
            // the touch area reaches 44 px around the small plate
            Ui.Image(plate.transform, "Hit", new Color(0, 0, 0, 0), null, true).rectTransform.Fill(-4, -7, -4, -7);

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
            player.prepareCompleted += p => p.Play();
            player.Prepare();
        }

        void Update()
        {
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
