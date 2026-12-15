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

            var skip = Ui.Button(root, "Skip", Lang.T("Skip") + "  ▶▶", Ui.ButtonKind.Ghost, Close, 20);
            skip.GetComponent<RectTransform>().At(-28, 28, 150, 52, 1, 0);

            player = gameObject.AddComponent<VideoPlayer>();
            player.playOnAwake = false;
            player.isLooping = false;
            player.source = VideoSource.Url;
            player.url = Path.Combine(Application.streamingAssetsPath, "intro.mp4");
            player.renderMode = VideoRenderMode.RenderTexture;
            player.targetTexture = texture;
            player.audioOutputMode = VideoAudioOutputMode.Direct;
            player.SetDirectAudioVolume(0, Store.Settings.sfxVolume);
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
