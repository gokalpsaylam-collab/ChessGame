// Entry point: put this on one GameObject in the scene (the editor setup does it for you).
// It creates the camera, the canvas, the event system and the screen manager.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;

namespace ChessCiv.App
{
    public enum ScreenId { Onboarding, Menu, MatchSetup, Game, Profile, Settings }

    /// <summary>A screen builds itself under the root it is given.</summary>
    public abstract class ScreenBase
    {
        protected Boot app;
        protected RectTransform root;
        public void Attach(Boot app, RectTransform root) { this.app = app; this.root = root; }
        public abstract void Build();
        public virtual void Tick() { }
        public virtual void Leave() { }
        public virtual bool OnEscape() => false;
    }

    public class Boot : MonoBehaviour
    {
        public RectTransform CanvasRoot { get; private set; }
        public RectTransform ScreenLayer { get; private set; }
        public RectTransform ModalLayer { get; private set; }
        ScreenBase current;
        UnityEngine.UI.Image background;
        string backgroundId;

        /// <summary>Settings for the next match (kept between screens).</summary>
        public Civ MatchPlayerCiv, MatchAiCiv;
        public Side MatchPlayerSide = Side.White;
        public Difficulty MatchDifficulty = Difficulty.Normal;

        void Awake()
        {
            Application.targetFrameRate = 60;
            Theme.Load();
            Store.Load();
            Sfx.Init(gameObject);

            if (Camera.main == null)
            {
                var cam = new GameObject("Main Camera").AddComponent<Camera>();
                cam.tag = "MainCamera";
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = Theme.Bg;
                cam.orthographic = true;
            }
            if (FindFirstObjectByType<EventSystem>() == null)
            {
                var es = new GameObject("EventSystem");
                es.AddComponent<EventSystem>();
                es.AddComponent<StandaloneInputModule>();
            }

            var canvasGo = new GameObject("Canvas", typeof(RectTransform));
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvasGo.AddComponent<UnityEngine.UI.CanvasScaler>();
            scaler.uiScaleMode = UnityEngine.UI.CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.screenMatchMode = UnityEngine.UI.CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 0.5f;
            canvasGo.AddComponent<UnityEngine.UI.GraphicRaycaster>();
            CanvasRoot = (RectTransform)canvasGo.transform;

            var bgHolder = Ui.Rect("Background", CanvasRoot).Fill();
            bgHolder.gameObject.AddComponent<UnityEngine.UI.RectMask2D>();
            background = Ui.Image(bgHolder, "Hall", Color.white);
            background.rectTransform.Fill();
            ScreenLayer = Ui.Rect("Screen", CanvasRoot).Fill();
            ModalLayer = Ui.Rect("Modal", CanvasRoot).Fill();

            MatchPlayerCiv = Store.Profile.Civ;
            MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
        }

        void Start() => Show(Store.Profile.onboarded ? ScreenId.Menu : ScreenId.Onboarding);

        void Update()
        {
            current?.Tick();
            if (Input.GetKeyDown(KeyCode.Escape))
            {
                if (ModalLayer.childCount > 0) { CloseModal(); return; }
                if (current != null && !current.OnEscape() && !(current is MenuScreen) && !(current is OnboardingScreen)) Show(ScreenId.Menu);
            }
        }

        public void Show(ScreenId id)
        {
            current?.Leave();
            CloseModal();
            Ui.Clear(ScreenLayer);
            current = id switch
            {
                ScreenId.Onboarding => new OnboardingScreen(),
                ScreenId.Menu => new MenuScreen(),
                ScreenId.MatchSetup => new MatchSetupScreen(),
                ScreenId.Game => new GameScreen(),
                ScreenId.Profile => new ProfileScreen(),
                _ => (ScreenBase)new SettingsScreen(),
            };
            var root = Ui.Rect(id.ToString(), ScreenLayer).Fill();
            current.Attach(this, root);
            SetBackground(Store.Profile.hallId, id != ScreenId.Menu && id != ScreenId.Onboarding);
            current.Build();
        }

        /// <summary>The player's hall behind every screen: the painting on the menu, a soft dark copy elsewhere.</summary>
        public void SetBackground(string hallId, bool dim)
        {
            string key = hallId + (dim ? "-soft" : "");
            if (key == backgroundId) return;
            backgroundId = key;
            var sprite = Theme.Hall(hallId, dim);
            background.sprite = sprite;
            background.color = dim ? new Color(0.75f, 0.75f, 0.75f) : Color.white;
            var fit = background.GetComponent<UnityEngine.UI.AspectRatioFitter>();
            if (fit == null) fit = background.gameObject.AddComponent<UnityEngine.UI.AspectRatioFitter>();
            fit.aspectMode = UnityEngine.UI.AspectRatioFitter.AspectMode.EnvelopeParent;
            if (sprite != null) fit.aspectRatio = sprite.rect.width / sprite.rect.height;
        }

        // ───────── modal dialogs ─────────
        public RectTransform OpenModal(float width, float height)
        {
            CloseModal();
            var shade = Ui.Image(ModalLayer, "Shade", new Color(0, 0, 0, 0.62f), null, true);
            shade.rectTransform.Fill();
            var panel = Ui.Panel(shade.transform, "Dialog");
            panel.rectTransform.At(0, 0, width, height);
            return panel.rectTransform;
        }

        public void CloseModal() => Ui.Clear(ModalLayer);

        public void Confirm(string message, string yes, System.Action onYes)
        {
            var d = OpenModal(620, 260);
            var t = Ui.Label(d, "Message", message, Theme.Body, 24, Theme.Text, TextAnchor.MiddleCenter);
            t.rectTransform.Fill(30, 30, 30, 100);
            var no = Ui.Button(d, "No", "Cancel", Ui.ButtonKind.Ghost, CloseModal);
            no.GetComponent<RectTransform>().At(-110, 30, 190, 56, 0.5f, 0);
            var ok = Ui.Button(d, "Yes", yes, Ui.ButtonKind.Primary, () => { CloseModal(); onYes(); });
            ok.GetComponent<RectTransform>().At(110, 30, 190, 56, 0.5f, 0);
        }

        public void Toast(string message)
        {
            var p = Ui.Panel(CanvasRoot, "Toast", Theme.Hex("#1f2328", 0.96f));
            p.rectTransform.At(0, 40, 640, 56, 0.5f, 0);
            var t = Ui.Label(p.transform, "Text", message, Theme.Body, 20, Theme.Text, TextAnchor.MiddleCenter);
            t.rectTransform.Fill(16, 0, 16, 0);
            Destroy(p.gameObject, 2.4f);
        }
    }
}
