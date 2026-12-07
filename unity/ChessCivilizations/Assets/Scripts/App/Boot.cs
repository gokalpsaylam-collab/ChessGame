// Entry point: put this on one GameObject in the scene (the editor setup does it for you).
// It creates the camera, the canvas, the event system and the screen manager.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;

namespace ChessCiv.App
{
    public enum ScreenId { Onboarding, Menu, MatchSetup, Game, Profile, Settings, Lessons }

    /// <summary>How a match is played: against the computer, two people on one device, a lesson, or from a custom position (training, no rewards).</summary>
    public enum MatchMode { Single, Hotseat, Lesson, Training }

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
        public MatchMode Mode = MatchMode.Single;
        /// <summary>Same-device clock: 0 none, 1 = 5+0, 2 = 10+5.</summary>
        public int HotseatClock;
        public static readonly (int minutes, int increment)[] Clocks = { (0, 0), (5, 0), (10, 5) };
        public string LessonId;
        /// <summary>Training: the start position and the moves replayed from it (UCI).</summary>
        public string StartFen;
        public System.Collections.Generic.List<string> StartMoves = new System.Collections.Generic.List<string>();
        /// <summary>The text typed in the custom-position field (kept between visits).</summary>
        public string TrainingText = "";

        void Awake()
        {
            Application.targetFrameRate = 60;
            Theme.Load();
            Store.Load();
            Lang.Set(Store.Settings.language);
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
                ScreenId.Lessons => new LessonsScreen(),
                _ => (ScreenBase)new SettingsScreen(),
            };
            var root = Ui.Rect(id.ToString(), ScreenLayer).Fill();
            current.Attach(this, root);
            SetBackground(MenuArt, id != ScreenId.Menu && id != ScreenId.Onboarding);
            current.Build();
        }

        /// <summary>The painting of the player's menu theme.</summary>
        public static string MenuArt => Looks.Theme(Looks.EffectiveTheme(Store.Profile.menuThemeId, Store.Profile.progress)).Art;

        /// <summary>The menu theme's painting behind every screen: the painting on the menu, a soft dark copy elsewhere.</summary>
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
            var shade = Ui.Image(ModalLayer, "Shade", new Color(0.02f, 0.015f, 0.01f, 0.72f), null, true);
            shade.rectTransform.Fill();
            // the window material: brown panel, gold edge along the bottom
            var panel = Ui.Image(shade.transform, "Dialog", Win.WinBg, null, true);
            panel.rectTransform.At(0, 0, width, height);
            var tex = Win.Tiled(panel.transform, "Texture", Win.PanelTile, new Color(1, 1, 1, 0.55f));
            tex.rectTransform.Fill();
            var rim = panel.gameObject.AddComponent<UnityEngine.UI.Outline>();
            rim.effectColor = Theme.Hex("#55432f"); rim.effectDistance = new Vector2(1.5f, -1.5f);
            var edge = Ui.Image(panel.transform, "GoldEdge", Color.white, Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#d8b46c"), new Color(0.49f, 0.36f, 0.15f, 0)));
            edge.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 3));
            return panel.rectTransform;
        }

        public void CloseModal() => Ui.Clear(ModalLayer);

        public void Confirm(string message, string yes, System.Action onYes)
        {
            var d = OpenModal(640, 290);
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Confirm")), 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -34, 400, 24, 0.5f, 1);
            var t = Ui.Label(d, "Message", message, Theme.Name, 26, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.Fill(36, 60, 36, 110);
            var no = Win.Plate(d, "No", Lang.T("Cancel"), false, CloseModal);
            no.GetComponent<RectTransform>().At(-120, 40, 210, 62, 0.5f, 0);
            var ok = Win.Plate(d, "Yes", yes, true, () => { CloseModal(); onYes(); });
            ok.GetComponent<RectTransform>().At(120, 40, 210, 62, 0.5f, 0);
        }

        public void Toast(string message)
        {
            // in the game's own type: ivory serif on dark leather in a thin gold frame
            var p = Ui.Panel(CanvasRoot, "Toast", Theme.Hex("#241a14", 0.98f));
            float h = message.Length > 80 ? 92 : 60;
            p.rectTransform.At(0, 40, 760, h, 0.5f, 0);
            var o = p.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = Theme.Hex("#8a6a3c"); o.effectDistance = new Vector2(1, -1);
            var t = Ui.Label(p.transform, "Text", message, Theme.Name, 20, Theme.Hex("#efe1c3"), TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.Fill(24, 8, 24, 8);
            Destroy(p.gameObject, 2.4f);
        }
    }
}
