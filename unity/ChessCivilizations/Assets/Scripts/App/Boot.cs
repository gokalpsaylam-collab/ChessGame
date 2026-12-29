// Entry point: put this on one GameObject in the scene (the editor setup does it for you).
// It creates the camera, the canvas, the event system and the screen manager.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;

namespace ChessCiv.App
{
    public enum ScreenId { Welcome, Onboarding, Menu, MatchSetup, Game, Profile, Settings, Lessons, Lobby, Account, Shop, Friends }

    /// <summary>How a match is played: against the computer, two people on one device, a lesson, from a custom position
    /// (training, no rewards), or online against another player (the server's match, Net.Live).</summary>
    public enum MatchMode { Single, Hotseat, Lesson, Training, Online }

    /// <summary>A screen builds itself under the root it is given.</summary>
    public abstract class ScreenBase
    {
        protected Boot app;
        protected RectTransform root;
        public void Attach(Boot app, RectTransform root) { this.app = app; this.root = root; }
        public abstract void Build();

        /// <summary>The language filter's message for a name (English key, shown through Lang.T), or null when it may be used.</summary>
        public static string NameError(string name) => NameFilter.Check(name) switch
        {
            NameProblem.Offensive => "This name can’t be used: it contains an inappropriate word.",
            NameProblem.Reserved => "This name is reserved for the game’s staff. Pick another one.",
            _ => null,
        };
        public virtual void Tick() { }
        public virtual void Leave() { }
        /// <summary>The app goes to the background or quits.</summary>
        public virtual void OnPause() { }
        public virtual bool OnEscape() => false;
        /// <summary>The screen has a phone layout (unity/PHONE-LAYOUT.md): every screen has its upright form.</summary>
        public virtual bool SupportsCompact => true;
        /// <summary>This screen was built in the upright phone layout (its canvas is the portrait reference box, Boot.PortraitW wide).</summary>
        public bool Compact;
    }

    public class Boot : MonoBehaviour
    {
        public RectTransform CanvasRoot { get; private set; }
        public RectTransform ScreenLayer { get; private set; }
        public RectTransform ModalLayer { get; private set; }
        /// <summary>Notices (toasts), kept in the safe area above the dialogs.</summary>
        public RectTransform ToastLayer { get; private set; }
        /// <summary>Space outside the safe area (notch, rounded corners, home indicator) in canvas units:
        /// x = each side (the larger of left and right, so a rotation does not matter), y = bottom, z = top.
        /// Screen backgrounds that run to the edge extend by it; their content stays inside the safe area.</summary>
        public static Vector3 Inset;
        /// <summary>The canvas area the layout is made for: every screen fits in it at the largest scale.</summary>
        public const float RefW = 1920, RefH = 1080;
        /// <summary>The upright phone layout's width (canvas units): 600 units across the phone, about 0.65 pt per unit
        /// on a 393 pt wide iPhone. Its height follows the screen (at least PortraitMinH).</summary>
        public const float PortraitW = 600, PortraitMinH = 1000;
        /// <summary>The device is a phone (iPhone, or an Android screen under 600 dp across), or the setting forces the
        /// phone layout: the app runs upright and every screen uses its portrait form.</summary>
        public static bool Compact { get; private set; }
        /// <summary>The current screen was built in the phone layout.</summary>
        public static bool ScreenCompact => screenCompact;
        /// <summary>The current screen's canvas size (regular box, or the portrait box: PortraitW × the screen's height).</summary>
        public static Vector2 Canvas => screenCompact ? new Vector2(PortraitW, portraitH) : new Vector2(RefW, RefH);
        static bool screenCompact;
        static float portraitH = 1300;
        /// <summary>The canvas height the current upright screen was built for; when it changes, the screen is built again.</summary>
        float builtH;
        bool rebuildPending;
        ScreenId currentId;
        UnityEngine.UI.CanvasScaler scaler;
        Rect lastSafe;
        Vector2Int lastSize;
        ScreenBase current;
        UnityEngine.UI.Image background;
        string backgroundId;
        HallMotion hallMotion;
        HallFx hallFx;

        /// <summary>Settings for the next match (kept between screens).</summary>
        public Civ MatchPlayerCiv, MatchAiCiv;
        public Side MatchPlayerSide = Side.White;
        /// <summary>The computer's level 1–8 (AiLevels); the tier (Easy/Normal/Hard) follows from it. Kept between starts.</summary>
        public int MatchLevel = AiLevels.Default;
        public Difficulty MatchDifficulty => AiLevels.Tier(MatchLevel);
        /// <summary>Clock against the computer (index into Clocks). Kept between starts.</summary>
        public int AiClock;
        /// <summary>An unfinished game to pick up on the next Game screen (set by the resume offer).</summary>
        public SavedGame Resume;
        public MatchMode Mode = MatchMode.Single;
        /// <summary>Same-device clock: 0 none, 1 = 5+0, 2 = 10+5.</summary>
        public int HotseatClock;
        public static readonly (int minutes, int increment)[] Clocks = { (0, 0), (5, 0), (10, 5) };
        public string LessonId;
        /// <summary>A puzzle to play (Lesson mode with LessonId null).</summary>
        public string PuzzleId;
        /// <summary>The day number while PuzzleId is opened as that day's puzzle of the day (-1 otherwise).</summary>
        public int PuzzleDaily = -1;
        /// <summary>The Tutorial window's open tab: 0 lessons, 1 puzzles.</summary>
        public int TutorialTab;
        /// <summary>Training: the start position and the moves replayed from it (UCI).</summary>
        public string StartFen;
        public System.Collections.Generic.List<string> StartMoves = new System.Collections.Generic.List<string>();
        /// <summary>The text typed in the custom-position field (kept between visits).</summary>
        public string TrainingText = "";

        /// <summary>Safety net: Play in any scene starts the game. Without a Boot object in the open scene (an empty
        /// or sample scene, or Main.unity not created yet) one is made here.</summary>
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void EnsureBoot()
        {
            if (FindFirstObjectByType<Boot>() != null) return;
            new GameObject("Boot").AddComponent<Boot>();
        }

        void Awake()
        {
            Application.targetFrameRate = 60;
            QualitySettings.vSyncCount = 0;   // targetFrameRate rules (desktop); phones and tablets sync to the display anyway
            Theme.Load();
            Store.Load();
            Lang.Set(Store.Settings.language);
            Sfx.Init(gameObject);
            Music.Init(gameObject);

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
            // the scale is set by Fit(): the 1920 × 1080 layout fills the safe area as large as it fits, on any aspect
            // (wide phones get room at the sides, 4:3 tablets and 16:10 screens room above and below)
            scaler = canvasGo.AddComponent<UnityEngine.UI.CanvasScaler>();
            scaler.uiScaleMode = UnityEngine.UI.CanvasScaler.ScaleMode.ConstantPixelSize;
            canvasGo.AddComponent<UnityEngine.UI.GraphicRaycaster>();
            CanvasRoot = (RectTransform)canvasGo.transform;

            var bgHolder = Ui.Rect("Background", CanvasRoot).Fill();
            bgHolder.gameObject.AddComponent<Canvas>();   // it moves in every frame: on its own canvas the screens over it are not batched again each time
            bgHolder.gameObject.AddComponent<UnityEngine.UI.RectMask2D>();
            // the painting hangs on a slow camera dolly (web: .hall-cam); HallMotion keeps it still when dimmed or with animations off
            var hallCam = Ui.Rect("HallCam", bgHolder).Fill();
            hallMotion = hallCam.gameObject.AddComponent<HallMotion>();
            background = Ui.Image(hallCam, "Hall", Color.white);
            background.rectTransform.Fill();
            ScreenLayer = Ui.Rect("Screen", CanvasRoot).Fill();
            ModalLayer = Ui.Rect("Modal", CanvasRoot).Fill();
            ToastLayer = Ui.Rect("Toasts", CanvasRoot).Fill();
            gameObject.AddComponent<FocusRing>().Init(this);
            if (Application.platform == RuntimePlatform.Android) gameObject.AddComponent<SystemBars>();
            Compact = DetectCompact();
            ApplyOrientation();
            Fit();

            MatchPlayerCiv = Store.Profile.Civ;
            MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            (MatchLevel, AiClock) = Store.AiSetup();
        }

        void OnApplicationPause(bool paused) { if (paused) current?.OnPause(); CloudSync.OnPause(paused); }
        void OnApplicationQuit() => current?.OnPause();

        System.Collections.IEnumerator Start()
        {
            // a phone that starts lying sideways turns upright in a moment: wait for it (at most 1.5 s), so the
            // first screen is built for the upright canvas, not the landscape one
            float until = Time.realtimeSinceStartup + 1.5f;
            while (Compact && Application.isMobilePlatform && Screen.width > Screen.height && Time.realtimeSinceStartup < until)
                yield return null;
            Speech.Warm();   // the voice list loads in the background, ready by the first check
            Sfx.Warm();
            Application.lowMemory += () => StartCoroutine(ReleaseArt());
            Show(Store.Profile.onboarded ? ScreenId.Menu : FirstScreen);
            if (Store.Profile.onboarded) OfferResume();
            Intro.Play(CanvasRoot);   // the opening film covers the first screen while it settles
            yield return new WaitForSecondsRealtime(1);
            yield return Theme.Preload(Store.Profile.look);
        }

        // new labels are fitted once their boxes are set, before the frame is drawn
        void LateUpdate() => TextFit.Process();

        void Update()
        {
            Fit();
            // after a height change; an open dialog belongs to the old screen, so it waits until that is closed
            if (rebuildPending && ModalLayer.childCount == 0 && !Intro.Playing) { rebuildPending = false; Show(currentId); }
            Pace();
            current?.Tick();
            Social.Tick(this, currentId);
            // Esc, and the Android back button (Unity reports it as Escape)
            if (Input.GetKeyDown(KeyCode.Escape) && !Intro.Playing)
            {
                if (ModalLayer.childCount > 0) { CloseModal(); return; }
                var board = BoardView.Focused;
                if (board != null && board.CancelSelection()) return;
                if (current != null && current.OnEscape()) return;
                if (current != null && !(current is MenuScreen) && !(current is OnboardingScreen) && !(current is WelcomeScreen)) Show(ScreenId.Menu);
                else if (current is MenuScreen && Application.platform == RuntimePlatform.Android)
                    Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
            }
        }

        /// <summary>Scale and safe area: the screens and notices sit in Screen.safeArea, the background runs to the edges.</summary>
        void Fit()
        {
            var size = new Vector2Int(Screen.width, Screen.height);
            var sa = Screen.safeArea;
            if (sa == lastSafe && size == lastSize) return;
            lastSafe = sa; lastSize = size;
            if (size.x <= 0 || size.y <= 0) return;
            if (sa.width <= 0 || sa.height <= 0) sa = new Rect(0, 0, size.x, size.y);
            screenCompact = current != null && current.Compact;
            float scale;
            if (screenCompact)
            {
                // upright phone: the 600-unit width fills the safe area across; the height is what remains. On a wide
                // window (the setting forced on a desktop) a phone-shaped column stands in the middle.
                scale = Mathf.Max(0.01f, Mathf.Min(sa.width / PortraitW, sa.height / PortraitMinH));
                portraitH = sa.height / scale;
                float colW = PortraitW * scale;
                if (sa.width > colW + 1) sa = new Rect(sa.x + (sa.width - colW) / 2, sa.y, colW, sa.height);
            }
            else scale = Mathf.Max(0.01f, Mathf.Min(sa.width / RefW, sa.height / RefH));
            scaler.scaleFactor = scale;
            var min = new Vector2(sa.xMin / size.x, sa.yMin / size.y);
            var max = new Vector2(sa.xMax / size.x, sa.yMax / size.y);
            foreach (var layer in new[] { ScreenLayer, ToastLayer })
            {
                layer.anchorMin = min; layer.anchorMax = max;
                layer.offsetMin = layer.offsetMax = Vector2.zero;
            }
            Inset = new Vector3(Mathf.Max(sa.xMin, size.x - sa.xMax), sa.yMin, size.y - sa.yMax) / scale;
            // the upright canvas got taller or shorter (the phone turned upright after the start, the safe area
            // changed): the screen is built again for the new height. Not a match: that would reset the game,
            // and a match never starts before the first upright screen.
            if (screenCompact && current != null && Mathf.Abs(portraitH - builtH) > 2)
            {
                if (current is GameScreen) builtH = portraitH;
                else rebuildPending = true;
            }
        }

        /// <summary>Phone or not, decided once per start (and when the setting changes), never by the orientation:
        /// iPhones and iPods by their model; Android by the screen's short side under 600 dp (tablets are 600 dp and up).</summary>
        static bool DetectCompact()
        {
            int mode = Store.Settings?.phoneLayout ?? 0;
            if (mode == 1) return true;
            if (mode == 2) return false;
            if (!Application.isMobilePlatform) return false;
            if (Application.platform == RuntimePlatform.IPhonePlayer)
            {
                var model = SystemInfo.deviceModel ?? "";
                if (model.StartsWith("iPhone") || model.StartsWith("iPod")) return true;
                if (model.StartsWith("iPad")) return false;
            }
            float shortPx = Mathf.Min(Screen.width, Screen.height), dpi = Screen.dpi;
            if (dpi <= 0) return shortPx < 1300;
            return shortPx / (dpi / 160f) < 600;
        }

        /// <summary>Phones are held upright, tablets in landscape (either way up). Only on phones and tablets.</summary>
        static void ApplyOrientation()
        {
            if (!Application.isMobilePlatform) return;
            if (Compact)
            {
                Screen.autorotateToPortrait = true;
                Screen.autorotateToPortraitUpsideDown = false;
                Screen.autorotateToLandscapeLeft = Screen.autorotateToLandscapeRight = false;
                Screen.orientation = ScreenOrientation.Portrait;
            }
            else
            {
                Screen.autorotateToPortrait = Screen.autorotateToPortraitUpsideDown = false;
                Screen.autorotateToLandscapeLeft = Screen.autorotateToLandscapeRight = true;
                Screen.orientation = ScreenOrientation.AutoRotation;
            }
        }

        /// <summary>Re-applies the layout (after the phone-layout setting changed): the current screen is rebuilt.</summary>
        public void Relayout()
        {
            Compact = DetectCompact();
            ApplyOrientation();
            lastSize = Vector2Int.zero;
            Show(currentId);
        }

        // ───────── frame pacing (phones and tablets) ─────────
        static float awakeUntil;
        /// <summary>Keeps the full frame rate for a while (moves, animations, the AI's reply).</summary>
        public static void KeepAwake(float seconds = 1.5f) => awakeUntil = Mathf.Max(awakeUntil, Time.unscaledTime + seconds);

        /// <summary>On phones and tablets the game drops to 30 frames per second while nothing moves, to save battery.</summary>
        static void Pace()
        {
            if (!Application.isMobilePlatform) return;
            if (Input.touchCount > 0 || Input.anyKeyDown) KeepAwake();
            int want = Time.unscaledTime < awakeUntil ? 60 : 30;
            if (Application.targetFrameRate != want) Application.targetFrameRate = want;
        }

        /// <summary>The profile changed under the screen (the account's progress came in): the menu and the
        /// profile window are drawn again; other screens show it the next time they open.</summary>
        public void Refresh()
        {
            if (current is ProfileScreen profile) profile.TakeRemote();   // an open edit stays
            else if (currentId == ScreenId.Menu) Show(currentId);
        }

        /// <summary>Where a player without a profile starts: how to enter (account or guest), then the profile. Straight
        /// to the profile where online play cannot be used, or when the device is already signed in (a profile reset).</summary>
        public static ScreenId FirstScreen => Net.Configured && Net.Client.Account == null ? ScreenId.Welcome : ScreenId.Onboarding;

        public void Show(ScreenId id)
        {
            // on phones the friends are a sheet over the main menu, which stays open when the menu is built again
            MenuScreen.WithFriends = Compact && id == ScreenId.Friends || id == ScreenId.Menu && current is MenuScreen open && open.FriendsOpen;
            if (MenuScreen.WithFriends) id = ScreenId.Menu;
            current?.Leave();
            CloseModal();
            Ui.Clear(ScreenLayer);
            // a new screen starts at its top; the same one, or the lesson list after a lesson, where the player left it
            if (id != currentId && id != ScreenId.Game && !(id == ScreenId.Lessons && currentId == ScreenId.Game)) Win.ForgetScrolls();
            current = id switch
            {
                ScreenId.Welcome => new WelcomeScreen(),
                ScreenId.Onboarding => new OnboardingScreen(),
                ScreenId.Menu => new MenuScreen(),
                ScreenId.MatchSetup => new MatchSetupScreen(),
                ScreenId.Game => new GameScreen(),
                ScreenId.Profile => new ProfileScreen(),
                ScreenId.Lessons => new LessonsScreen(),
                ScreenId.Lobby => new LobbyScreen(),
                ScreenId.Account => new AccountScreen(),
                ScreenId.Shop => new ShopScreen(),
                ScreenId.Friends => new FriendsScreen(),
                _ => (ScreenBase)new SettingsScreen(),
            };
            var root = Ui.Rect(id.ToString(), ScreenLayer).Fill();
            current.Attach(this, root);
            currentId = id;
            current.Compact = Compact && current.SupportsCompact;
            lastSize = Vector2Int.zero;   // the canvas follows the screen's form
            Fit();
            builtH = portraitH;
            rebuildPending = false;
            SetBackground(MenuArt, id != ScreenId.Menu && id != ScreenId.Onboarding && id != ScreenId.Welcome);
            // the screen stays on during a match (a clock may run); elsewhere the system setting applies
            Screen.sleepTimeout = id == ScreenId.Game ? SleepTimeout.NeverSleep : SleepTimeout.SystemSetting;
            current.Build();
            Music.Follow(id);
            KeepAwake();
        }

        /// <summary>The shop, with its way back to the screen it was opened from.</summary>
        public void OpenShop(ScreenId from)
        {
            ShopScreen.BackTo = from;
            Show(ScreenId.Shop);
        }

        /// <summary>The system runs out of memory: drop the art the open screen does not show.</summary>
        System.Collections.IEnumerator ReleaseArt()
        {
            Theme.ClearCache();
            yield return Resources.UnloadUnusedAssets();
        }

        /// <summary>The painting of the player's menu theme.</summary>
        public static string MenuArt => Looks.Theme(Looks.EffectiveTheme(Store.Profile.menuThemeId, Store.Profile.progress)).Art;

        /// <summary>The menu theme's painting behind every screen: the painting on the menu, a soft dark copy elsewhere.</summary>
        public void SetBackground(string hallId, bool dim) => SetBackdrop(Theme.Hall(hallId, dim), hallId + (dim ? "-soft" : ""), dim);

        /// <summary>Any picture behind the screen, cover-fit to the whole display (also outside the safe area).</summary>
        public void SetBackdrop(Sprite sprite, string key, bool dim = false)
        {
            if (key == backgroundId) return;
            backgroundId = key;
            hallMotion.Still = dim;
            // the Endless Observatory's living details, only on the painting itself (not its soft copy or a match backdrop)
            bool fx = !dim && HallFx.HasFx(key);
            if (fx && hallFx == null) hallFx = HallFx.Attach(background.rectTransform);
            hallFx?.Show(fx);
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
            // the phone layout's canvas is smaller: a dialog made for the regular one is scaled to fit
            float fit = Mathf.Min(1f, (Canvas.y - 24) / height, (Canvas.x - 24) / width);
            if (fit < 1f) panel.rectTransform.localScale = new Vector3(fit, fit, 1);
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
            if (ScreenCompact)
            {
                var pd = PDialog.Open(this);
                float y = PDialog.Kicker(pd, Lang.T("Confirm"), -26);
                y = PDialog.Text(pd, "Message", message, y - 4, 26, Win.Ivory);
                y = PDialog.Row(pd, y - 12, (Lang.T("Cancel"), false, CloseModal), (yes, true, () => { CloseModal(); onYes(); }));
                PDialog.Finish(pd, y);
                return;
            }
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

        /// <summary>An unfinished local game from the last start: Continue picks it up, "Let it go" forgets it
        /// (closing the dialog keeps it for the next start).</summary>
        public void OfferResume()
        {
            var g = Store.LoadGame();
            if (g == null) return;
            string civ(int c) => Lang.T(Catalog.Get((Civ)c).Name);
            string what = g.mode == "hotseat" ? Lang.F("{0} vs {1} · two players on this device", civ(g.playerCiv), civ(g.aiCiv))
                : Lang.F("{0} vs {1} · against the computer, level {2}", civ(g.playerCiv), civ(g.aiCiv), g.level);
            string sub = Lang.F("Stopped after move {0}", g.FullMoves);
            if (g.clock > 0) sub += " · " + Lang.F("{0} min · +{1} s per move", Clocks[g.clock].minutes, Clocks[g.clock].increment);
            if (ScreenCompact)
            {
                var pd = PDialog.Open(this);
                float y = PDialog.Kicker(pd, Lang.T("Unfinished game"), -26);
                y = PDialog.Text(pd, "Message", what, y - 4, 26, Win.Ivory);
                y = PDialog.Text(pd, "Sub", sub, y, L.Small, Win.Muted);
                y = PDialog.Row(pd, y - 12, (Lang.T("Let it go"), false, () => { Store.ClearGame(); CloseModal(); }), (Lang.T("Continue"), true, () => { CloseModal(); ResumeGame(g); }));
                PDialog.Finish(pd, y);
                return;
            }
            var d = OpenModal(700, 320);
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Unfinished game")), 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -34, 500, 24, 0.5f, 1);
            var t = Ui.Label(d, "Message", what, Theme.Name, 26, Win.Ivory, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.At(0, -96, 620, 70, 0.5f, 1);
            var st = Ui.Label(d, "Sub", sub, Theme.Name, 20, Win.Muted, TextAnchor.MiddleCenter);
            st.rectTransform.At(0, -150, 620, 30, 0.5f, 1);
            var no = Win.Plate(d, "Discard", Lang.T("Let it go"), false, () => { Store.ClearGame(); CloseModal(); });
            no.GetComponent<RectTransform>().At(-130, 40, 230, 62, 0.5f, 0);
            var ok = Win.Plate(d, "Continue", Lang.T("Continue"), true, () => { CloseModal(); ResumeGame(g); });
            ok.GetComponent<RectTransform>().At(130, 40, 230, 62, 0.5f, 0);
        }

        void ResumeGame(SavedGame g)
        {
            Mode = g.mode == "hotseat" ? MatchMode.Hotseat : g.mode == "training" ? MatchMode.Training : MatchMode.Single;
            MatchPlayerCiv = (Civ)g.playerCiv; MatchAiCiv = (Civ)g.aiCiv; MatchPlayerSide = (Side)g.playerSide;
            MatchLevel = g.level;
            if (Mode == MatchMode.Hotseat) HotseatClock = g.clock; else AiClock = g.clock;
            StartFen = string.IsNullOrEmpty(g.startFen) ? null : g.startFen;
            StartMoves = new System.Collections.Generic.List<string>(g.startMoves);
            Resume = g;
            Show(ScreenId.Game);
        }

        /// <summary>Opens the privacy policy or the terms of use in the system browser.</summary>
        public void OpenLegal(LegalPage page)
        {
            var url = Legal.Url(page, Store.Settings.onlineServer);
            if (url == null) { Toast(Lang.T("Set the online server's address in Settings to open this page.")); return; }
            Application.OpenURL(url);
        }

        public ScreenId OpenScreen => currentId;

        /// <summary>A short message; with <paramref name="act"/> it stays longer and carries a button.</summary>
        public void Toast(string message, string label = null, System.Action act = null)
        {
            // in the game's own type: ivory serif on dark leather in a thin gold frame
            var p = Ui.Panel(ToastLayer, "Toast", Theme.Hex("#241a14", 0.98f));
            float h = message.Length > 80 ? 92 : 60;
            if (screenCompact) { h = message.Length > 40 ? 110 : 72; p.rectTransform.At(0, -16, PortraitW - 32, h, 0.5f, 1); }   // phones: top, full width, larger type
            else p.rectTransform.At(0, 40, 760, h, 0.5f, 0);
            var o = p.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = Theme.Hex("#8a6a3c"); o.effectDistance = new Vector2(1, -1);
            var t = Ui.Label(p.transform, "Text", message, Theme.Name, screenCompact ? 22 : 20, Theme.Hex("#efe1c3"), TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.Fill(24, 8, 24, 8);
            if (act != null)
            {
                const float Side = 130;
                p.rectTransform.sizeDelta = new Vector2(p.rectTransform.sizeDelta.x, Mathf.Max(h, L.Touch));
                t.rectTransform.Fill(24, 8, Side + 8, 8);
                var hit = Ui.Image(p.transform, "Act", new Color(0, 0, 0, 0.001f), null, true);
                hit.rectTransform.At(0, 0, Side, L.Touch, 1, 0.5f);
                var word = Ui.Label(hit.transform, "Label", label, Theme.Name, screenCompact ? 22 : 20, Win.GoldHi, TextAnchor.MiddleCenter, FontStyle.Bold);
                word.rectTransform.Fill();
                var rule = Ui.Image(hit.transform, "Rule", Win.GoldHi);
                rule.rectTransform.At(0, -16, Mathf.Min(word.preferredWidth, Side - 12), 1.5f);
                var b = hit.gameObject.AddComponent<UnityEngine.UI.Button>();
                b.targetGraphic = word;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); Destroy(p.gameObject); act(); });
            }
            Destroy(p.gameObject, act != null ? 6 : 2.4f);
        }
    }
}
