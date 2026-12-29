// Match screen: player vs AI on the civilization board between two commander banners, with a dock below
// (status, clickable move history, captured pieces, material bar, undo / redo / hint / flip, draw claims; PGN and restart in the menu),
// a short reason for a refused move (IllegalMoveExplainer), hint with a one-line reason (check, capture or new attack, HintExplainer), history review (a past position on the board, the match paused for the player, "Return to match"), promotion,
// battle-cry captions on the player's checks and the result dialog.
// Modes (MatchMode): against the computer, two people on one device (optional clock; the profile's side earns the
// rewards), a lesson (only the learner moves; a legal move that is not the answer is refused and counted) and
// training from a custom position (against the computer, no rewards) and online play (GameScreen.Online.cs).
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class GameScreen : ScreenBase
    {
        MoveTimeline timeline;   // the match record: undo / redo and history review
        ChessBoard board;        // the live position (timeline.Board)
        BoardView view;
        Civ playerCiv, aiCiv;
        Side playerSide;
        Difficulty level;
        int aiLevel = AiLevels.Default;   // 1–8 under the tier
        SavedGame resume;                 // an unfinished game being picked up
        GameOverReason overReason = GameOverReason.None;
        Side? winner;
        bool over;
        MatchMode mode;
        Lesson lesson;
        /// <summary>A puzzle (Lesson mode): the solver's moves are checked against its line, the defender's replies play by themselves.</summary>
        Puzzle puzzle;
        bool scripted;
        /// <summary>A lesson or a puzzle: no clock, no take-back, not saved.</summary>
        bool Tutor => lesson != null || puzzle != null;
        List<string> PlayedUci() { var l = new List<string>(); foreach (var m in board.History) l.Add(m.Move.Uci); return l; }
        int lessonMistakes;
        string runId;           // one reward per attempt
        string startFen = ChessBoard.StartFen;
        List<string> startMoves = new List<string>();
        string pieceSet;
        // local clock, on one device or against the computer (seconds left per side; runs from the first move)
        readonly float[] clocks = new float[2];
        float clockInc;
        bool clocked;
        UnityEngine.UI.Text aiClock, playerClock;
        bool Hotseat => mode == MatchMode.Hotseat;
        bool VsAi => mode == MatchMode.Single || mode == MatchMode.Training;
        /// <summary>The side a person moves now: the side to move on one device, else the player's.</summary>
        Side Mover => Hotseat ? board.Turn : playerSide;

        Task<ChessAI.Result> aiTask, hintTask;
        ChessAI aiEngine, hintEngine;
        float aiStartedAt;
        int session;

        UnityEngine.UI.Text status, statusSub, moves, capturedW, capturedB, aiFlag, playerFlag;
        RectTransform capIconsW, capIconsB, matFill, claimRow, aiStrip, playerStrip;
        UnityEngine.UI.Button takeBackBtn, redoBtn, hintBtn, reviewPrev, reviewNext;
        RectTransform moveGrid, reviewBar, hintBar;
        UnityEngine.UI.Text reviewLabel, hintLabel;
        UnityEngine.UI.Image hintIcon;
        string hintText;    // the shown hint's line, restored after a refused-move notice
        int noticeId;
        int posVersion, hintFor = -1;   // the shown position changes → posVersion++; a hint belongs to one position
        RectTransform boardHolder;

        static readonly int[] Value = { 0, 1, 3, 3, 5, 9, 0 };

        RectTransform aiBanner, playerBanner, menuPop;
        const float BoardSize = 760, BoardY = 50, ClothW = 300, ClothH = 752, FlagW = 104, S = ClothW / 416f, FlagGap = 92 * S + 12;   // S: banner art px → canvas (poles span 416 px of the 600 px art); the flag clears the rod ends
        static readonly Color MGold = Theme.Hex("#c9a466");
        /// <summary>Text and seal colours of each civilization's banner (as on the web).</summary>
        struct BannerInk { public Color Name, Meta, Rank, Seal, Ring; public bool Silver, Wreath; }
        static BannerInk InkOf(Civ c) => c switch
        {
            Civ.Egyptian => new BannerInk { Name = Theme.Hex("#f4e5b0"), Meta = Theme.Hex("#ddd2a6"), Rank = Theme.Hex("#f2d58e"), Seal = Theme.Hex("#0f3a3c"), Ring = Theme.Hex("#d8ac58"), Wreath = true },
            Civ.Japanese => new BannerInk { Name = Theme.Hex("#1c2440"), Meta = Theme.Hex("#3d4561"), Rank = Theme.Hex("#22305a"), Seal = Theme.Hex("#ebe1cb"), Ring = Theme.Hex("#d9a94e") },
            Civ.Roman => new BannerInk { Name = Theme.Hex("#f0eeea"), Meta = Theme.Hex("#cfccc6"), Rank = Theme.Hex("#ebe9e5"), Seal = Theme.Hex("#141313"), Ring = Theme.Hex("#c9c6c0"), Silver = true },
            _ => new BannerInk { Name = Theme.Hex("#f6e6c0"), Meta = Theme.Hex("#e3cca4"), Rank = Theme.Hex("#f2d390"), Seal = Theme.Hex("#5a0f12"), Ring = Theme.Hex("#e0b25e") },
        };
        /// <summary>Dock colours follow the player's civilization: (top, bottom, text, muted, metal).</summary>
        static (Color, Color, Color, Color, Color) DockOf(Civ c) => c switch
        {
            Civ.Egyptian => (Theme.Hex("#1d3a37"), Theme.Hex("#0d2220"), Theme.Hex("#f1e2c3"), Theme.Hex("#c9c09a"), Theme.Hex("#d2a650")),
            Civ.Japanese => (Theme.Hex("#3a3027"), Theme.Hex("#211a14"), Theme.Hex("#f1e2c3"), Theme.Hex("#cdb48c"), Theme.Hex("#d2a650")),
            Civ.Roman => (Theme.Hex("#3d3b3a"), Theme.Hex("#1f1e1d"), Theme.Hex("#f0eeea"), Theme.Hex("#c6c3bd"), Theme.Hex("#bdbab5")),
            _ => (Theme.Hex("#4a3123"), Theme.Hex("#2a1b13"), Theme.Hex("#f1e2c3"), Theme.Hex("#cdb48c"), Theme.Hex("#d2a650")),
        };
        static readonly Color SilverTint = Theme.Hex("#d9d7d3");

        /// <summary>The civilization's plain banner as a 9-slice: rod and top above, V point and fringe below stay unstretched.</summary>
        static readonly Dictionary<string, Sprite> bannerArt = new Dictionary<string, Sprite>();
        static Sprite BannerArt(string key)
        {
            if (bannerArt.TryGetValue(key, out var cached) && cached != null) return cached;
            return bannerArt[key] = MakeBannerArt(key);
        }

        static Sprite MakeBannerArt(string key)
        {
            var tex = Resources.Load<Texture2D>($"Art/Civ/{key}/banner-plain");
            if (tex == null) { Debug.LogWarning("[Chess Civilizations] missing art: banner-plain " + key); return Theme.Rounded; }
            // border = left, bottom, right, top (art px)
            return Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(124, 470, 124, 150));
        }
        /// <summary>The computer's rank by its level (1–8).</summary>
        static readonly string[] AiRank = { "recruit", "recruit", "novice", "tactician", "sentinel", "regent", "regent", "sovereign" };

        /// <summary>The rank shown for a side: online the player's own as the server sends it (null: not known, nothing is shown).</summary>
        string RankOf(bool ai, Civ civ)
        {
            if (Online && (ai || Spectating)) return (ai ? ov?.OpponentInfo : ov?.Seat(Side.White))?.Title;
            if (!ai) return Store.Profile.RankOf(civ).titleId;
            return VsAi ? AiRank[AiLevels.Clamp(aiLevel) - 1] : null;
        }

        /// <summary>Online: the side's MMR (0: not known).</summary>
        int MmrOf(bool ai) => !Online ? 0 : ai ? ov?.OpponentInfo?.Mmr ?? 0 : Spectating ? ov?.Seat(Side.White)?.Mmr ?? 0 : ov?.Mine?.Mmr ?? 0;

        public override void Build()
        {
            mode = app.Mode;
            playerCiv = app.MatchPlayerCiv; aiCiv = app.MatchAiCiv; playerSide = app.MatchPlayerSide; level = app.MatchDifficulty; aiLevel = app.MatchLevel;
            resume = app.Resume; app.Resume = null;
            if (mode == MatchMode.Lesson)
            {
                puzzle = app.PuzzleId != null ? Puzzles.Get(app.PuzzleId) : null;
                if (puzzle != null) { startFen = puzzle.Fen; playerSide = puzzle.Side; }
                else
                {
                    lesson = Lessons.Get(app.LessonId) ?? Lessons.All[0];
                    startFen = lesson.Fen; playerSide = lesson.Side;
                }
                playerCiv = Store.Profile.Civ; aiCiv = playerCiv == Civ.Roman ? Civ.Turkish : Civ.Roman;
            }
            else if (mode == MatchMode.Training && !string.IsNullOrEmpty(app.StartFen)) { startFen = app.StartFen; startMoves = new List<string>(app.StartMoves); }
            var clock = Boot.Clocks[ClockIndex];
            clocked = (Hotseat || mode == MatchMode.Single) && clock.minutes > 0;
            clockInc = clock.increment;
            if (mode == MatchMode.Online) OnlineSetup();
            timeline = new MoveTimeline(playerSide, startFen, Hotseat);
            board = timeline.Board;
            var look = Store.Profile.look;
            pieceSet = Looks.PieceSet(look);
            // backdrop: the chosen hall's soft painting; with the classic hall, the smoky hall with two worn warrior cloaks
            // behind the banners, dyed for the host (the profile's player): navy, charcoal, faded bordeaux or teal.
            // It is the app's background (cover-fit to the whole display, also behind a notch).
            var cloak = playerCiv switch { Civ.Japanese => "navy", Civ.Roman => "charcoal", Civ.Egyptian => "teal", _ => "crimson" };
            if (look.hall != Looks.Classic) app.SetBackdrop(Theme.Hall(look.hall, true), "match:" + look.hall);
            else app.SetBackdrop(Theme.Art("Ui/match-backdrop-" + cloak), "match:" + cloak);
            if (Compact) CompactFrame();
            else
            {
                TopBar();
                boardHolder = Ui.Rect("BoardHolder", root).At(0, BoardY, BoardSize, BoardSize);
            }
            view = BoardView.Create(boardHolder, Compact ? CBoard : BoardSize, look.board, pieceSet, playerSide);
            view.ShowLegal = Store.Settings.showLegalMoves;
            view.CanSelect = s => CanMove() && board[s] != 0 && Piece.SideOf(board[s]) == Mover;
            view.Targets = s => board.LegalMovesFrom(s);
            view.OnMoveRequest = RequestMove;
            view.OnIllegal = RefusedMove;
            view.OnSelect = _ => Sfx.Play(SoundName.Select);

            if (Compact) CompactPanel();
            else
            {
                aiBanner = Banner(true);
                playerBanner = Banner(false);
                aiStrip = aiBanner; playerStrip = playerBanner;
                BuildPanel();
                BuildReviewBar();
                BuildHintBar();
            }
            NewGame();
        }

        /// <summary>Centred title (with the crown) between gold rules; the match menu on the right.</summary>
        void TopBar()
        {
            string head = puzzle != null ? (app.PuzzleDaily >= 0 && Puzzles.Daily(app.PuzzleDaily) == puzzle ? Lang.T("Puzzle of the day") : Lang.F("Puzzle {0}", Puzzles.IndexOf(puzzle) + 1)) + " · " + puzzle.KindName
                : mode == MatchMode.Lesson ? Lang.F("Lesson {0} · {1}", System.Array.IndexOf(Lessons.All, lesson) + 1, lesson.Title)
                : mode == MatchMode.Hotseat ? Lang.T("Same device") : mode == MatchMode.Training ? Lang.T("Custom position")
                : Online ? Lang.T(ov?.Kind == "queue" ? "Ranked Online" : "Play a Friend") + (ov != null ? " · " + ov.TcId : "") : null;
            // the brand is a name: invariant capitals, never the Turkish dotted İ
            var brand = Ui.Label(root, "Brand", Ui.Spaced(head == null ? "CHESS CIVILIZATIONS" : Lang.Upper(head), 1), Theme.Display, 30, Win.GoldHi, TextAnchor.MiddleCenter);
            brand.rectTransform.At(16, -38, 760, 44, 0.5f, 1);
            // the opening of a game from the standard start, under the title (ECO code + name)
            openingLabel = Ui.Label(root, "Opening", "", Theme.Name, 19, Theme.Hex("#e6d6b8"), TextAnchor.MiddleCenter, FontStyle.Italic);
            openingLabel.rectTransform.At(16, -72, 900, 26, 0.5f, 1);
            var mark = Ui.Picture(root, "Mark", Theme.Icon("crown"));
            mark.color = Win.GoldHi;
            mark.rectTransform.At(-brand.preferredWidth / 2 - 14, -42, 30, 30, 0.5f, 1);
            for (int i = -1; i <= 1; i += 2)
            {
                var line = Ui.Image(root, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.79f, 0.6f, 0.3f, 0), Theme.Hex("#c99a4e")));
                line.rectTransform.At(i * (brand.preferredWidth / 2 + 90), -38, 110, 1.5f, 0.5f, 1);
                if (i < 0) line.rectTransform.localScale = Vector3.one; else line.rectTransform.localScale = new Vector3(-1, 1, 1);
            }
            var menuBtn = Win.Plate(root, "MatchMenu", "", false, ToggleMatchMenu, 16, null);
            menuBtn.GetComponent<RectTransform>().At(-58, -38, 58, 52, 1, 1);
            var mi = Ui.Picture(menuBtn.transform, "Icon", Theme.Icon("menu"));
            mi.color = Win.GoldHi; mi.rectTransform.At(0, 0, 26, 26);
            menuPop = Ui.Panel(root, "MatchMenuItems", Theme.Hex("#241912", 0.97f)).rectTransform;
            var items = MenuItems();
            menuPop.At(-30, -74, Online && !Spectating ? 330 : 250, items.Length * 60 + 16, 1, 1);
            for (int i = 0; i < items.Length; i++)
            {
                var it = items[i];
                var b = Win.Plate(menuPop, "Item" + i, it.Item1, false, () => { menuPop.gameObject.SetActive(false); it.Item2(); }, 15);
                b.GetComponent<RectTransform>().At(0, -12 - i * 60, Online && !Spectating ? 306 : 226, 54, 0.5f, 1);
                if (it.Item1 == WatchToggleLabel) watchToggleBtn = b;
                if (it.Item1 == MusicLabel) musicBtn = b;
            }
            menuPop.gameObject.SetActive(false);

            // online: quick phrases, left of the menu (a fixed list, never free text); how many watch, left of them
            if (CanTalk)
            {
                if (Online) BuildWatchChip(root, new Vector2(-206, -38));
                var say = Win.Plate(root, "Phrases", "", false, TogglePhrases, 16, null);
                say.GetComponent<RectTransform>().At(-128, -38, 58, 52, 1, 1);
                var si = Ui.Picture(say.transform, "Icon", Theme.Icon("chat"));
                si.color = Win.GoldHi; si.rectTransform.At(0, 0, 26, 26);
                BuildPhrasePop(root, new Vector2(-100, -74), 190, 50, 15, false);
            }
        }

        void Restart()
        {
            if (!over && board.History.Count > startMoves.Count && mode != MatchMode.Lesson) app.Confirm(Lang.T("Restart this match? It will not be counted."), Lang.T("Restart"), NewGame);
            else NewGame();
        }

        /// <summary>A commander's long banner in the civilization's own cloth (its own top, poles, V point and fringe):
        /// symbol, laurel portrait, name, civilization · side, rank, seal in the point. The civilization's small flag hangs outside it.</summary>
        RectTransform Banner(bool ai)
        {
            var civ = ai ? aiCiv : playerCiv;
            var side = ai ? Piece.Other(playerSide) : playerSide;
            var def = Catalog.Get(civ);
            var ink = InkOf(civ);
            var metal = ink.Silver ? SilverTint : Color.white;
            var holder = Ui.Rect(ai ? "AiBanner" : "PlayerBanner", root);
            holder.At(0, BoardY + BoardSize / 2, ClothW + FlagGap + FlagW, ClothH + 10, 0.5f, 0.5f);
            holder.pivot = new Vector2(0.5f, 1);

            // the cloth: an empty box the width of the poles; the art overhangs it by the rod finials and the fringe
            var cloth = Ui.Rect("Cloth", holder).At(0, 0, ClothW, ClothH, 1, 1);
            var art = Ui.Image(cloth, "Banner", Color.white, BannerArt(def.Key));
            art.type = UnityEngine.UI.Image.Type.Sliced;
            art.pixelsPerUnitMultiplier = 1 / S;
            art.rectTransform.Fill(-92 * S, -78 * S, -92 * S, 0);
            var cs = art.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            cs.effectColor = new Color(0, 0, 0, 0.5f); cs.effectDistance = new Vector2(0, -12);
            var flag = Ui.Picture(holder, "Flag", Theme.Banner(civ));
            flag.rectTransform.At(0, -70 * S, FlagW, FlagW * 1.6f, 0, 1);
            var c = cloth.transform;

            // the civilization's symbol, in its own colours
            var sym = Ui.Picture(c, "Symbol", Theme.Art($"Civ/{def.Key}/symbol"));
            sym.rectTransform.At(0, -6, ClothW * 0.5f, 66, 0.5f, 1);
            // the opponent: the civilization's portrait in its laurel oval. Your side: your own picture in the same ring
            // (Art/Ui/portrait-ring, cut from the portrait; face oval 187 × 197 at 27, 26 of 238 × 245) – the avatar you
            // chose when you play your profile's civilization, else that civilization's emblem (as the web)
            var wrap = Ui.Rect("Portrait", c).At(0, -72, 200, 210, 0.5f, 1);
            var info = !Online ? null : ai ? ov?.OpponentInfo : Spectating ? ov?.Seat(Side.White) : ov?.Mine;
            bool shown = (ai || Spectating) && info?.Avatar != null;   // online: the picture the player chose
            if ((ai || Spectating) && !shown)
            {
                var face = Ui.Picture(wrap, "Face", Theme.Art($"Civ/{def.Key}/portrait-{(ai ? "man" : "woman")}"));
                face.rectTransform.Fill();
            }
            else
            {
                var prof = Store.Profile;
                var own = shown ? SocialUi.Face(info) : prof.Civ == civ ? Theme.Avatar(civ, prof.avatar) : Theme.Emblem(civ);
                var worn = WornIn(ai, civ, info);
                if (worn != null) PlayerFrame.Round(wrap, "Worn", own, 176, worn, Theme.Hex(def.Primary), true).At(0, 4, 176, 176);
                else
                {
                    var oval = Ui.Image(wrap, "Oval", Color.white, Theme.Circle);
                    oval.rectTransform.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
                    oval.rectTransform.anchorMin = new Vector2(27f / 238, 1 - (26f + 197) / 245); oval.rectTransform.anchorMax = new Vector2((27f + 187) / 238, 1 - 26f / 245);
                    oval.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = false;
                    var face = Ui.Image(oval.transform, "Face", Color.white, own);
                    face.rectTransform.Fill();
                    var ring = Ui.Image(wrap, "Ring", Color.white, Theme.Art("Ui/portrait-ring"));
                    ring.rectTransform.Fill();
                }
            }
            if (ai && Online && !Spectating && info != null)
            {
                var hit = Ui.Image(wrap, "Card", new Color(0, 0, 0, 0.001f), Theme.Circle, true);
                hit.rectTransform.Fill();
                var tap = hit.gameObject.AddComponent<UnityEngine.UI.Button>();
                tap.targetGraphic = hit;
                tap.onClick.AddListener(() => { Sfx.Play(SoundName.Select); SocialUi.OpenCard(app, info); });
            }
            // the web's turn badge: a dark pill with a gold rim on the ring's lower edge (shown while it has text)
            var pill = Ui.Image(wrap, "Pill", Theme.Hex("#120c08", 0.92f), Theme.Rounded);
            pill.rectTransform.At(0, 0, 128, 24, 0.5f, 0);
            var rim = pill.gameObject.AddComponent<UnityEngine.UI.Outline>();
            rim.effectColor = Theme.Hex("#c99a4e", 0.8f); rim.effectDistance = new Vector2(1, -1);
            var turn = Ui.Label(pill.transform, "Turn", "", Theme.BodyBold, 13, Theme.Hex("#f2d390"), TextAnchor.MiddleCenter);   // gold on every banner: the pill is always dark
            turn.rectTransform.Fill(8, 0, 8, 0);
            pill.enabled = false;
            if (ai) aiFlag = turn; else playerFlag = turn;

            string name = !ai ? BottomName
                : Online ? OpponentName : Hotseat ? Lang.T("Guest") : mode == MatchMode.Lesson ? Lang.T(puzzle != null ? "Defender" : "Lesson") : Lang.T(def.AiNames[(int)level]);
            var n = Ui.Label(c, "Name", Ui.Track(Lang.Upper(name), 0.06f), Theme.Display, 22, ink.Name, TextAnchor.MiddleCenter);
            n.fontStyle = FontStyle.Bold;
            n.rectTransform.At(0, -283, ClothW - (info?.Fair?.Rosette > 0 ? 72 : 40), 32, 0.5f, 1);
            n.horizontalOverflow = HorizontalWrapMode.Wrap; n.resizeTextForBestFit = true; n.resizeTextMinSize = 14; n.resizeTextMaxSize = 22;
            SocialUi.Mark(n, info?.Fair, 28);
            string meta = $"{Lang.T(def.Name)} · {Lang.T(side == Side.White ? "White" : "Black")}";
            if (Hotseat) meta = Lang.T(ai ? "Guest" : "Profile") + " · " + meta;
            else if (ai && VsAi) meta += " · " + Lang.F("Lv {0}", aiLevel);
            if (MmrOf(ai) > 0) meta += $" · {MmrOf(ai)} MMR";
            var m = Ui.Label(c, "Meta", meta, Theme.Name, 17, ink.Meta, TextAnchor.MiddleCenter);
            m.rectTransform.At(0, -312, ClothW - 50, 24, 0.5f, 1);

            var titleId = RankOf(ai, civ) ?? "recruit";
            var title = Catalog.Title(titleId);
            var ins = Ui.Picture(c, "Insignia", Theme.Art("Ranks/" + title.Id));
            ins.color = metal;
            ins.rectTransform.At(0, -338, 74, 74, 0.5f, 1);
            var rn = Ui.Label(c, "Rank", Ui.Spaced(Lang.Upper(Lang.T(title.Name)), 1), Theme.Display, 17, ink.Rank, TextAnchor.MiddleCenter);
            rn.rectTransform.At(0, -414, ClothW - 50, 24, 0.5f, 1);   // above the hem (it starts at -445), as on the web

            // seal in the V point: the symbol on the cloth colour inside a thin ring (Egypt: inside a laurel wreath)
            float sealD = ClothW * 0.27f;
            var seal = Ui.Image(c, "Seal", ink.Ring, Theme.Circle);
            seal.rectTransform.sizeDelta = new Vector2(sealD, sealD);
            seal.rectTransform.anchorMin = seal.rectTransform.anchorMax = seal.rectTransform.pivot = new Vector2(0.5f, 0);
            seal.rectTransform.anchoredPosition = new Vector2(0, 158 * S);
            var sealIn = Ui.Image(seal.transform, "Inner", ink.Seal, Theme.Circle);
            sealIn.rectTransform.Fill(2, 2, 2, 2);
            if (ink.Wreath) { var w = Ui.Picture(seal.transform, "Wreath", Theme.Art("Ui/laurel-ring")); w.rectTransform.Fill(); }
            var sealSym = Ui.Picture(sealIn.transform, "Symbol", Theme.Art($"Civ/{def.Key}/symbol"));
            sealSym.rectTransform.Fill(12, 12, 12, 12);

            // same-device clock under the small flag
            var clk = Ui.Label(holder, "Clock", "", Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
            clk.rectTransform.At(0, -70 * S - FlagW * 1.6f - 30, FlagW + 40, 44, 0, 1);
            clk.gameObject.SetActive(clocked);
            if (ai) aiClock = clk; else playerClock = clk;
            return holder;
        }

        /// <summary>A banner's turn badge shows its pill only while it says something.</summary>
        static void ShowPill(UnityEngine.UI.Text flag)
        {
            if (flag == null || flag.transform.parent == null) return;
            var pill = flag.transform.parent.GetComponent<UnityEngine.UI.Image>();
            if (pill != null && pill.name == "Pill") pill.enabled = flag.text.Length > 0;
        }

        /// <summary>The banner of the side at the top of the board hangs on the left, the bottom side's on the right.</summary>
        void PlaceBanners()
        {
            if (Compact) { PlaceStrips(); return; }
            bool playerBottom = view.Bottom == playerSide;
            PlaceBanner(aiBanner, playerBottom);
            PlaceBanner(playerBanner, !playerBottom);
        }

        /// <summary>Mirrors a banner: the flag always hangs on the outer side, from the same rod as the cloth.</summary>
        static void PlaceBanner(RectTransform b, bool left)
        {
            float w = ClothW + FlagGap + FlagW;
            float x = BoardSize / 2 + 92 * S + 8 + w / 2;   // clear of the rod finials
            b.anchoredPosition = new Vector2(left ? -x : x, BoardY + BoardSize / 2);
            void Pin(string name, float side, float px)
            {
                var r = (RectTransform)b.Find(name);
                r.anchorMin = r.anchorMax = new Vector2(side, 1);
                r.pivot = new Vector2(side, 1);
                r.anchoredPosition = new Vector2(px, r.anchoredPosition.y);
            }
            float outer = left ? 0 : 1, inner = left ? 1 : 0;
            Pin("Cloth", inner, 0);
            Pin("Flag", outer, 0);
            Pin("Clock", outer, left ? -20 : 20);
        }

        /// <summary>The dock under the board: move history (with the status) · captured · undo / hint / flip.</summary>
        void BuildPanel()
        {
            const float W = 1640, H = 128;
            var (dock1, dock2, dockText, dockMuted, metal) = DockOf(playerCiv);
            var panel = Ui.Image(root, "Dock", Color.white, Theme.Gradient(true, 0, dock1, dock2));
            panel.rectTransform.At(0, BoardY - BoardSize / 2 - 30 - H / 2, W, H);
            var tex = Ui.Image(panel.transform, "Glow", Color.white, Theme.Gradient(true, 0, new Color(1, 1, 1, 0.06f), new Color(0, 0, 0, 0)));
            tex.rectTransform.Fill();
            var o = panel.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = new Color(metal.r, metal.g, metal.b, 0.75f); o.effectDistance = new Vector2(1.5f, -1.5f);
            var inner = Ui.Image(panel.transform, "Rule", Color.clear);
            inner.rectTransform.Fill(5, 5, 5, 5);
            var io = inner.gameObject.AddComponent<UnityEngine.UI.Outline>();
            io.effectColor = new Color(metal.r * 0.5f, metal.g * 0.5f, metal.b * 0.5f); io.effectDistance = new Vector2(1, -1);
            var t = panel.transform;
            const float histW = 720, capW = 400;

            DockTitle(t, "MovesTitle", Lang.Upper(Lang.T("Move history")), 28, histW - 40);
            status = Ui.Label(t, "Status", "", Theme.Display, 16, dockText, TextAnchor.MiddleRight);
            status.rectTransform.At(StatusX, -16, 150, 26, 0, 1);
            status.alignment = TextAnchor.MiddleLeft;
            statusSub = Ui.Label(t, "StatusSub", "", Theme.Name, 16, dockMuted, TextAnchor.MiddleLeft, FontStyle.Italic);
            statusSub.rectTransform.At(StatusX + 150, -16, 700 - StatusX - 150, 26, 0, 1);
            moves = Ui.Label(t, "Moves", "", Theme.Name, 18, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
            moves.rectTransform.At(28, -48, histW - 50, 66, 0, 1);
            moves.verticalOverflow = VerticalWrapMode.Truncate;
            moveGrid = Ui.Rect("MoveGrid", t).At(28, -48, histW - 50, 66, 0, 1);   // one button per move: click to review
            claimRow = Ui.Rect("Claims", t).Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(380, -82), new Vector2(histW - 400, 40));

            Divider(t, histW);
            DockTitle(t, "CapturedTitle", Lang.Upper(Lang.T("Captured")), histW + 24, capW - 44);
            capturedW = CapRow(t, Lang.T("White"), histW + 24, -50, capW - 44, out capIconsW);
            capturedB = CapRow(t, Lang.T("Black"), histW + 24, -80, capW - 44, out capIconsB);
            var bar = Ui.Image(t, "MaterialBar", Theme.Hex("#120b08"), Theme.Rounded);
            bar.rectTransform.At(histW + 24, -110, capW - 48, 4, 0, 1);
            matFill = Ui.Image(bar.transform, "White", Theme.Hex("#e6d6b8"), Theme.Rounded).rectTransform;
            matFill.Place(new Vector2(0, 0), new Vector2(0.5f, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            Divider(t, histW + capW);

            float tx = histW + capW + 24, tw = (W - tx - 24 - 3 * 10) / 4;
            // online: Resign and the draw offer in place of Undo and Redo (no take-backs, no engine help)
            takeBackBtn = Spectating ? Win.Plate(t, "LeaveWatch", Lang.T("Leave"), false, LeaveToMenu, 16, "exit")
                : Online ? Win.Plate(t, "Resign", Lang.T("Resign"), false, Resign, 16, "exit") : Win.Plate(t, "TakeBack", Lang.T("Undo"), false, TakeBack, 16, "undo");
            redoBtn = Online ? Win.Plate(t, "Draw", Lang.T("Draw"), false, DrawButton, 16, "swap") : Win.Plate(t, "Redo", Lang.T("Redo"), false, Redo, 16, "undo");
            if (!Online) redoBtn.transform.Find("Icon").localScale = new Vector3(-1, 1, 1);   // the undo arrow, mirrored
            hintBtn = Win.Plate(t, "Hint", Lang.T("Hint"), false, Hint, 16, "bulb");
            var flip = Win.Plate(t, "Flip", Lang.T("Flip"), false, () => { view.SetBottom(Piece.Other(view.Bottom)); PlaceBanners(); }, 16, "flip");
            hintBtn.gameObject.SetActive(!Hotseat && !Online);   // no engine help between two people
            toolRow = Hotseat || Online ? new[] { takeBackBtn, redoBtn, flip } : new[] { takeBackBtn, redoBtn, hintBtn, flip };
            toolW = (W - tx - 24 - (toolRow.Length - 1) * 10) / toolRow.Length;
            doneToolW = tw;
            backBtn = Win.Plate(t, "StepBack", Lang.T("Prev"), false, StepBack, 16, "play");
            backBtn.transform.Find("Icon").localScale = new Vector3(-1, 1, 1);
            onBtn = Win.Plate(t, "StepOn", Lang.T("Next"), false, StepOn, 16, "play");
            resultBtn = Win.Plate(t, "Result", Lang.T("Result"), false, OpenResult, 16, "crown");
            AddDoneTools();
        }

        // ───────── the finished match ─────────
        // Its result window can be closed to look at the board: these tools take the place of the live ones, step through
        // the game and bring the window back. (A finished lesson or puzzle keeps its own window.)
        UnityEngine.UI.Button backBtn, onBtn, resultBtn;
        float doneToolW;
        System.Action openResult;
        bool Done => over && !Tutor;

        void StepBack() => ShowPly((timeline.Reviewing ? timeline.ReviewPly : board.History.Count) - 1);
        void StepOn() { if (timeline.Reviewing) ShowPly(timeline.ReviewPly + 1); }
        void OpenResult() => openResult?.Invoke();

        /// <summary>Opens the result window and keeps how, for the Result tool.</summary>
        void ShowResult(System.Action open)
        {
            if (!over) return;   // a new game was started meanwhile
            openResult = open;
            open();
        }

        void AddDoneTools()
        {
            var row = new List<UnityEngine.UI.Button> { backBtn, onBtn, resultBtn };
            row.AddRange(toolRow);
            toolRow = row.ToArray();
            foreach (var b in new[] { backBtn, onBtn, resultBtn }) b.gameObject.SetActive(false);
            LayoutTools();
        }

        void RefreshDoneTools()
        {
            if (resultBtn.gameObject.activeSelf != Done)
            {
                foreach (var b in new[] { backBtn, onBtn, resultBtn }) b.gameObject.SetActive(Done);
                takeBackBtn.gameObject.SetActive(!Done);
                hintBtn.gameObject.SetActive(!Done && !Hotseat && !Online);
                LayoutTools();
            }
            if (!Done) return;
            backBtn.interactable = (timeline.Reviewing ? timeline.ReviewPly : board.History.Count) > 0;
            onBtn.interactable = timeline.Reviewing;
        }

        UnityEngine.UI.Button[] toolRow;
        float toolW;

        /// <summary>The shown tools, packed against the dock's right edge in a fixed width each.</summary>
        void LayoutTools()
        {
            if (toolRow == null) return;
            if (Compact) { LayoutUprightTools(); return; }
            float x = -24, w = Done ? doneToolW : toolW;
            for (int i = toolRow.Length - 1; i >= 0; i--)
            {
                if (!toolRow[i].gameObject.activeSelf) continue;
                toolRow[i].GetComponent<RectTransform>().At(x, 0, w, 66, 1, 0.5f);
                x -= w + 10;
            }
        }

        /// <summary>The review strip above the board: step back / forward through the record and return to the live match.</summary>
        void BuildReviewBar()
        {
            const float W = 720, H = 44;
            reviewBar = Ui.Panel(root, "Review", Theme.Hex("#241912", 0.95f)).rectTransform;
            reviewBar.At(0, BoardY + BoardSize / 2 + 23, W, H);
            var t = reviewBar.transform;
            reviewPrev = Win.Plate(t, "Prev", "‹", false, () => ShowPly(timeline.ReviewPly - 1), 18);
            reviewPrev.GetComponent<RectTransform>().At(6, 0, 46, 36, 0, 0.5f);
            reviewLabel = Ui.Label(t, "Label", "", Theme.Name, 18, Theme.Hex("#e6d6b8"), TextAnchor.MiddleCenter);
            reviewLabel.rectTransform.At(58, 0, W - 58 - 52 - 250, 36, 0, 0.5f);
            reviewNext = Win.Plate(t, "Next", "›", false, () => ShowPly(timeline.ReviewPly + 1), 18);
            reviewNext.GetComponent<RectTransform>().At(W - 52 - 250, 0, 46, 36, 0, 0.5f);
            var back = Win.Plate(t, "ReturnToMatch", Lang.T("Return to match"), true, ReturnToMatch, 15, "play");
            back.GetComponent<RectTransform>().At(-6, 0, 240, 36, 1, 0.5f);
            reviewBar.gameObject.SetActive(false);
        }

        /// <summary>The hint strip in the board frame's top margin (clear of the title and the opening line over
        /// the board): the suggested move and what it achieves, a lesson's or puzzle's task, a refused move.</summary>
        void BuildHintBar()
        {
            const float W = 700, H = 44;
            hintBar = Ui.Panel(root, "HintCaption", Theme.Hex("#241912", 0.95f)).rectTransform;
            hintBar.At(0, BoardY + BoardSize / 2 - 31, W, H);
            hintIcon = Ui.Picture(hintBar, "Icon", Theme.Icon("bulb"));
            hintIcon.color = Win.GoldHi;
            hintIcon.rectTransform.At(14, 0, 22, 22, 0, 0.5f);
            hintLabel = Ui.Label(hintBar, "Text", "", Theme.Name, 18, Theme.Hex("#e6d6b8"), TextAnchor.MiddleLeft);
            hintLabel.rectTransform.Fill(46, 4, 16, 4);
            hintLabel.resizeTextForBestFit = true; hintLabel.resizeTextMinSize = 13; hintLabel.resizeTextMaxSize = 18;
            hintBar.gameObject.SetActive(false);
        }

        /// <summary>The position on the board changed: the old hint and its sentence no longer apply.</summary>
        void PositionChanged()
        {
            posVersion++;
            hintFor = -1;
            hintText = null;
            noticeId++;
            hintBar.gameObject.SetActive(false);
            if (lesson != null && !over) ShowHintLine($"<b>{lesson.Title}</b>   ·   {lesson.Task}");
            if (puzzle != null && !over) ShowHintLine($"<b>{puzzle.KindName}</b>   ·   {puzzle.Task}");
        }

        /// <summary>A refused move: the board is not touched; the strip above it says why for a few seconds.</summary>
        void RefusedMove(int from, int to)
        {
            Sfx.Play(SoundName.Illegal);
            if (!CanMove()) return;
            var why = IllegalMoveExplainer.Explain(board, from, to);
            if (why.Text == null) return;
            Notice(Lang.T(why.Text));
        }

        /// <summary>A short notice in the strip above the board (a few seconds), then the hint or the lesson task again.</summary>
        void Notice(string text)
        {
            int id = ++noticeId;
            hintIcon.sprite = Theme.Icon("lock");
            hintLabel.text = text;
            hintBar.gameObject.SetActive(true);
            app.StartCoroutine(EndNotice(id));
        }

        System.Collections.IEnumerator EndNotice(int id)
        {
            yield return new WaitForSeconds(Tutor ? 4f : 3f);
            if (id != noticeId || hintBar == null) yield break;
            if (hintText != null) ShowHintLine(hintText);
            else hintBar.gameObject.SetActive(false);
        }

        void ShowHintLine(string text)
        {
            hintText = text;
            hintIcon.sprite = Theme.Icon("bulb");
            hintLabel.text = text;
            hintBar.gameObject.SetActive(true);
        }

        static void DockTitle(Transform t, string name, string text, float x, float w)
        {
            var l = Ui.Label(t, name, Ui.Spaced(text, 1), Theme.Display, 16, Theme.Hex("#e6cf9c"), TextAnchor.MiddleLeft);
            l.rectTransform.At(x, -16, w, 26, 0, 1);
            var rule = Ui.Image(t, name + "Rule", Color.white, Theme.Gradient(false, 0, Theme.Hex("#c99a4e", 0.6f), new Color(0.79f, 0.6f, 0.3f, 0)));
            rule.rectTransform.At(x + l.preferredWidth + 12, -29, 90, 1, 0, 1);
        }

        static void Divider(Transform t, float x)
        {
            var d = Ui.Image(t, "Divider", Theme.Hex("#c99a4e", 0.35f));
            d.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0.5f, 0.5f), new Vector2(x, 0), new Vector2(1, -28));
        }

        UnityEngine.UI.Text CapRow(Transform t, string side, float x, float y, float w, out RectTransform icons)
        {
            var label = Ui.Label(t, "Cap" + side, side, Theme.Name, 16, Theme.Hex("#d8c4a0"), TextAnchor.MiddleLeft);
            label.rectTransform.At(x, y, 60, 28, 0, 1);
            icons = Ui.Rect("Icons" + side, t).At(x + 64, y, w - 120, 28, 0, 1);
            var diff = Ui.Label(t, "Diff" + side, "", Theme.BodyBold, 16, Theme.Hex("#f3e3c0"), TextAnchor.MiddleRight);
            diff.rectTransform.At(x + w - 50, y, 50, 28, 0, 1);
            return diff;
        }

        // ───────── flow ─────────
        void NewGame()
        {
            if (Online) { OnlineRebuild(); return; }
            session++;
            CancelThinking();
            timeline = new MoveTimeline(playerSide, startFen, Hotseat);
            board = timeline.Board;
            foreach (var uci in startMoves) timeline.Play(Sq.Parse(uci.Substring(0, 2)), Sq.Parse(uci.Substring(2, 2)), uci.Length > 4 ? PromoOf(uci[4]) : PieceType.None);
            timeline.ClearRedo();
            over = false; overReason = GameOverReason.None; winner = null; timedOut = false; openResult = null;
            lessonMistakes = 0;
            scripted = false;
            runId = $"{(puzzle != null ? "puzzle" : mode.ToString().ToLowerInvariant())}:{lesson?.Id ?? puzzle?.Id ?? ""}:{System.Guid.NewGuid():N}";
            var clock = Boot.Clocks[ClockIndex];
            clocks[0] = clocks[1] = clock.minutes * 60f;
            clockSince = -1;
            if (resume != null)
            {
                // the unfinished game: its moves on top of the start position, its clocks, its reward id
                foreach (var uci in resume.moves) if (timeline.Play(Sq.Parse(uci.Substring(0, 2)), Sq.Parse(uci.Substring(2, 2)), uci.Length > 4 ? PromoOf(uci[4]) : PieceType.None) == null) break;
                timeline.ClearRedo();
                if (clocked && resume.whiteClock >= 0) { clocks[0] = resume.whiteClock; clocks[1] = resume.blackClock; }
                if (clocked && board.History.Count > startMoves.Count) clockSince = Time.unscaledTime;   // time away from the game is not charged
                if (!string.IsNullOrEmpty(resume.runId)) runId = resume.runId;
                resume = null;
            }
            view.SetBottom(playerSide);
            PlaceBanners();
            view.SetPosition(board);
            view.MarkState(-1, -1, -1);
            Sfx.Play(SoundName.GameStart);
            AfterMove();
        }

        bool PlayerTurn() => !over && board.Turn == Mover && aiTask == null && !scripted && (!Online || ov.Active && !moveInFlight);
        static PieceType PromoOf(char c) => c == 'r' ? PieceType.Rook : c == 'b' ? PieceType.Bishop : c == 'n' ? PieceType.Knight : PieceType.Queen;
        static char PromoChar(PieceType t) => t == PieceType.Rook ? 'r' : t == PieceType.Bishop ? 'b' : t == PieceType.Knight ? 'n' : 'q';
        /// <summary>The player may move: their turn on the live position (not while reviewing the history).</summary>
        bool CanMove() => PlayerTurn() && !timeline.Reviewing;

        void RequestMove(int from, int to)
        {
            if (!CanMove()) return;
            if (board.NeedsPromotion(from, to))
            {
                // a dragged pawn waits on its own square: the dialog can be closed (Esc) without a choice
                view.SetPosition(board);
                PromotionDialog(p => Play(from, to, p));
                return;
            }
            Play(from, to, PieceType.None);
        }

        void Play(int from, int to, PieceType promo)
        {
            if (!CanMove()) return;
            if (lesson != null)
            {
                // a lesson: the move must be legal and the one the task asks for
                string uci = Sq.Name(from) + Sq.Name(to) + (promo != PieceType.None ? PromoChar(promo).ToString() : "");
                if (!lesson.IsAnswer(uci))
                {
                    lessonMistakes++;
                    Sfx.Play(SoundName.Illegal);
                    view.SetPosition(board); MarkLive();
                    Notice($"<b>{Lang.T("Not this move.")}</b>  {lesson.Hint}");
                    return;
                }
            }
            if (puzzle != null)
            {
                // a puzzle: the move must be the line's (or, on a mate's last move, any mate)
                string uci = Sq.Name(from) + Sq.Name(to) + (promo != PieceType.None ? PromoChar(promo).ToString() : "");
                if (board.LegalMoves().Exists(m => m.Uci == uci) && !puzzle.Accepts(PlayedUci(), uci))
                {
                    lessonMistakes++;
                    Sfx.Play(SoundName.Illegal);
                    view.SetPosition(board); MarkLive();
                    Notice($"<b>{Lang.T("Not this move.")}</b>  {Lang.T("Look for a stronger move.")}");
                    return;
                }
            }
            var pm = timeline.Play(from, to, promo);
            if (pm == null) { Sfx.Play(SoundName.Illegal); view.SetPosition(board); MarkLive(); return; }
            if (Online) moveInFlight = true;   // before Applied: the board waits for the server
            Applied(pm, true);
            if (Online) SendMove(pm);
        }

        void Applied(PlayedMove pm, bool byPlayer)
        {
            Boot.KeepAwake();
            PressClock(pm.Side);
            if (Hotseat) byPlayer = pm.Side == playerSide;
            if (!timeline.Reviewing) view.ApplyMove(pm, board);   // while reviewing, the record grows but the board keeps the reviewed position
            Sfx.Play(pm.IsCheck ? SoundName.Check : pm.PromotionType != PieceType.None ? SoundName.Promote : pm.RookFrom >= 0 ? SoundName.Castle : pm.CapturedType != PieceType.None ? SoundName.Capture : byPlayer ? SoundName.Move : SoundName.MoveOpponent);
            // the checking army calls it in its own language (the opponent's army too, when it checks the player)
            if (pm.IsCheck && Store.Settings.battleCries) CallCheck(pm.Side == playerSide ? playerCiv : aiCiv);
            AfterMove();
        }

        void AfterMove()
        {
            PositionChanged();
            SaveLocal();
            if (!timeline.Reviewing) MarkLive();
            if (Online) { Refresh(); return; }   // the server ends the game
            if (lesson != null && board.History.Count > 0) { CompleteLesson(); return; }
            if (puzzle != null)
            {
                var played = PlayedUci();
                if (puzzle.Done(played)) { CompletePuzzle(); return; }
                var reply = puzzle.Reply(played);
                if (reply != null) { scripted = true; app.StartCoroutine(PuzzleReply(reply, session)); }
                Refresh();
                return;
            }
            var end = board.AutomaticEnd();
            if (end != GameOverReason.None) { Finish(end); return; }
            if (VsAi && board.Turn != playerSide) StartAi();
            Refresh();
        }

        /// <summary>The defender's scripted reply, after a short pause so the solver's move lands first.</summary>
        System.Collections.IEnumerator PuzzleReply(string uci, int forSession)
        {
            yield return new WaitForSeconds(0.6f);
            if (forSession != session || this == null || !scripted) yield break;
            scripted = false;
            var pm = timeline.Play(Sq.Parse(uci.Substring(0, 2)), Sq.Parse(uci.Substring(2, 2)), uci.Length > 4 ? PromoOf(uci[4]) : PieceType.None);
            if (pm != null) Applied(pm, false);
        }

        UnityEngine.UI.Text openingLabel;

        /// <summary>The opening line under the title: none for a lesson, a puzzle or a game from a custom position.</summary>
        void RefreshOpening()
        {
            if (openingLabel == null) return;
            Opening o = null;
            if (!Tutor && startFen == ChessBoard.StartFen && startMoves.Count == 0) o = Openings.Of(GameMoves());
            openingLabel.text = o == null ? "" : $"<b>{o.Eco}</b>  {o.Name}";
        }

        void MarkLive()
        {
            var last = board.History.Count > 0 ? board.History[board.History.Count - 1] : null;
            view.MarkState(last?.Move.From ?? -1, last?.Move.To ?? -1, board.InCheck() ? board.KingSquare(board.Turn) : -1);
        }

        // ───────── history review ─────────
        /// <summary>Shows the position after <paramref name="ply"/> moves; the last move is the live match.</summary>
        void ShowPly(int ply)
        {
            if (ply < 0) return;
            if (ply >= board.History.Count) { ReturnToMatch(); return; }
            PositionChanged();
            var pos = timeline.Review(ply);
            view.SetInteractive(false);
            view.SetPosition(pos);
            var pm = ply > 0 ? board.History[ply - 1] : null;
            view.MarkState(pm?.Move.From ?? -1, pm?.Move.To ?? -1, pos.InCheck() ? pos.KingSquare(pos.Turn) : -1);
            Refresh();
        }

        /// <summary>Back to the live position: the board and the list follow the match record again.</summary>
        void ReturnToMatch()
        {
            if (!timeline.Reviewing) return;
            timeline.ReturnToLive();
            PositionChanged();
            view.SetPosition(board);
            MarkLive();
            Refresh();
        }

        void StartAi()
        {
            aiEngine = new ChessAI(0, 17);   // a fresh engine per move: a cancelled search may still be finishing on its thread
            var copy = board.Clone();
            var lvl = aiLevel;
            aiStartedAt = Time.unscaledTime;
            var engine = aiEngine;
            // Kale, the game's own engine; a low clock means a short search
            int cap = clocked && ClockLeft(Piece.Other(playerSide)) < AiLevels.LowClockSeconds ? 250 : 0;
#if UNITY_WEBGL && !UNITY_EDITOR
            // no threads in the browser: a short search on the main thread
            aiTask = Task.FromResult(engine.Choose(copy, lvl, cap > 0 ? cap : WebGLSearchMs));
#else
            aiTask = Task.Run(() => engine.Choose(copy, lvl, cap));
#endif
            view.SetInteractive(false);
        }

        /// <summary>A hint searches this long at full strength (web: HINT_MS).</summary>
        const int HintMs = 700;
#if UNITY_WEBGL && !UNITY_EDITOR
        /// <summary>WebGL has no threads: the engine searches on the main thread for at most this long.</summary>
        const int WebGLSearchMs = 300;
#endif

        void CancelThinking()
        {
            if (aiEngine != null) aiEngine.Cancel = true;
            if (hintEngine != null) hintEngine.Cancel = true;
            aiTask = null; hintTask = null;
        }

        // ───────── an unfinished game, kept after every move ─────────
        /// <summary>The clock choice of this match: the same-device one, or the one against the computer.</summary>
        int ClockIndex => Mathf.Clamp(Hotseat ? app.HotseatClock : mode == MatchMode.Single ? app.AiClock : 0, 0, Boot.Clocks.Length - 1);

        /// <summary>Keeps the local game (vs the computer, a training position, or two on one device) so the next
        /// start can offer it again; nothing is kept before the first move, a lesson or an online game.</summary>
        void SaveLocal()
        {
            if (Online || Tutor || over || (mode != MatchMode.Single && mode != MatchMode.Hotseat && mode != MatchMode.Training)) return;
            if (board.History.Count <= startMoves.Count) { Store.ClearGame(); return; }
            var g = new SavedGame
            {
                mode = Hotseat ? "hotseat" : mode == MatchMode.Training ? "training" : "single",
                playerCiv = (int)playerCiv, aiCiv = (int)aiCiv, playerSide = (int)playerSide, level = aiLevel, clock = clocked ? ClockIndex : 0,
                startFen = startFen == ChessBoard.StartFen ? "" : startFen, startMoves = new List<string>(startMoves), runId = runId,
            };
            for (int i = startMoves.Count; i < board.History.Count; i++) g.moves.Add(board.History[i].Move.Uci);
            if (clocked) { g.whiteClock = ClockLeft(Side.White); g.blackClock = ClockLeft(Side.Black); }
            Store.SaveGame(g);
        }

        // ───────── local clock (one device, or against the computer) ─────────
        float clockSince = -1;   // time the running side's clock started (-1: not running)
        bool timedOut;
        static int Ix(Side s) => s == Side.White ? 0 : 1;

        /// <summary>After a move: charge the mover, add the increment, start the other side (the clock starts with the first move).</summary>
        void PressClock(Side mover)
        {
            if (!clocked || over || Online) return;
            float now = Time.unscaledTime;
            if (clockSince >= 0) { clocks[Ix(mover)] -= now - clockSince; clocks[Ix(mover)] += clockInc; }
            clockSince = now;
        }

        float ClockLeft(Side s) => clocks[Ix(s)] - (clockSince >= 0 && !over && board.Turn == s ? Time.unscaledTime - clockSince : 0);

        static string ClockText(float sec)
        {
            sec = Mathf.Max(0, sec);
            int t = Mathf.CeilToInt(sec);
            return sec < 10 ? $"{(int)sec / 60}:{sec % 60:00.0}" : $"{t / 60}:{t % 60:00}";
        }

        void TickClock()
        {
            if (Online) { TickOnlineClock(); return; }
            if (!clocked) return;
            var guest = Piece.Other(playerSide);
            playerClock.text = ClockText(ClockLeft(playerSide));
            aiClock.text = ClockText(ClockLeft(guest));
            bool run = clockSince >= 0 && !over;
            playerClock.color = run && board.Turn == playerSide ? Win.GoldHi : Win.Ivory;
            aiClock.color = run && board.Turn == guest ? Win.GoldHi : Win.Ivory;
            if (run && ClockLeft(board.Turn) <= 0)
            {
                clocks[Ix(board.Turn)] = 0;
                timedOut = true;
                Finish(GameOverReason.None);
            }
        }

        public override void Tick()
        {
            TickClock();
            // the computer's move shows two seconds after the player's (0.3 s when its own clock is low)
            if (aiTask != null && aiTask.IsCompleted && Time.unscaledTime - aiStartedAt >= AiLevels.ReplyDelay(clocked ? ClockLeft(Piece.Other(playerSide)) : -1))
            {
                var task = aiTask; aiTask = null;
                if (!task.IsFaulted && task.Result.Found && !over)
                {
                    var m = task.Result.Move;
                    var pm = timeline.Play(m.From, m.To, m.Promotion);
                    if (pm != null) Applied(pm, false);
                }
                else Refresh();
            }
            if (hintTask != null && hintTask.IsCompleted)
            {
                var task = hintTask; hintTask = null;
                if (!task.IsFaulted && task.Result.Found && CanMove() && hintFor == posVersion)
                {
                    var m = task.Result.Move;
                    view.ShowHint(m.From, m.To);
                    string suggested = Lang.F("Suggested move: {0}", $"{Sq.Name(m.From)}–{Sq.Name(m.To)}");
                    statusSub.text = suggested;
                    // what the move achieves, read from the live position (a copy: the match does not move)
                    var why = HintExplainer.Explain(board, m.From, m.To, m.Promotion);
                    noticeId++;
                    ShowHintLine(why.Text != null ? $"<b>{Sq.Name(m.From)}–{Sq.Name(m.To)}</b>   ·   {Lang.T(why.Text)}" : $"<b>{suggested}</b>");
                }
                hintBtn.interactable = CanMove();
            }
        }

        /// <summary>Tablet and desktop: where the status starts in the panel, right after the rule of "Move history".</summary>
        const float StatusX = 294;

        void Refresh()
        {
            bool playerTurn = PlayerTurn(), reviewing = timeline.Reviewing, canMove = playerTurn && !reviewing;
            view.SetInteractive(canMove);
            RefreshOpening();
            bool check = board.InCheck();
            string side = Lang.T(board.Turn == Side.White ? "White" : "Black");
            if (over && Tutor) status.text = Lang.T(puzzle != null ? "Puzzle solved" : "Lesson complete");   // a finished task, not a drawn game
            else if (over) { status.text = overReason == GameOverReason.Checkmate ? Lang.T("Checkmate") : winner == null ? Lang.T("Draw") : Lang.T("Game over"); }
            else if (check) { status.text = Lang.T("Check!"); status.color = Theme.Danger; }
            else if (Hotseat) status.text = Lang.F("{0} to move", side);
            else if (Spectating) status.text = !ov.Active ? Lang.T("Game over") : Lang.F("{0} to move", ov.Seat(board.Turn)?.Name ?? side);
            else if (Online) status.text = !ov.Active ? Lang.T("Game over") : board.Turn == playerSide ? Lang.T("Your move") : Lang.T("Opponent's move");
            else { status.text = playerTurn ? Lang.T("Your move") : Lang.T("Opponent thinking…"); }
            if (!check || over) status.color = Theme.Hex("#f3e3c0");
            status.text = Ui.Spaced(Lang.Upper(status.text), 1);
            statusSub.text = over ? ReasonText() : Lang.F("{0} to move · Move {1}", side, board.FullmoveNumber);
            if (over && Tutor) statusSub.text = puzzle != null ? puzzle.KindName : lesson.Title;
            if (lesson != null && !over) statusSub.text = lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : lesson.Title;
            if (puzzle != null && !over) { if (scripted) status.text = Ui.Spaced(Lang.Upper(Lang.T("The opponent answers…")), 1); statusSub.text = lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : puzzle.Task; }
            if (reviewing) { status.text = Ui.Spaced(Lang.Upper(Lang.T("Reviewing")), 1); status.color = Theme.Hex("#e6cf9c"); statusSub.text = Done ? ReviewedMove() : Lang.T("Live:") + " " + statusSub.text; }
            if (!Compact)
            {
                // the line after the status starts where the status ends (Turkish "HAMLE SIRASI SENDE" is twice as long); it keeps
                // room for one line, slightly smaller if need be (FitLine): with less it would wrap over the moves
                float sw = Mathf.Min(status.preferredWidth + 4, 300), sx = StatusX + sw + 14;
                status.rectTransform.sizeDelta = new Vector2(sw, status.rectTransform.sizeDelta.y);
                statusSub.rectTransform.anchoredPosition = new Vector2(sx, statusSub.rectTransform.anchoredPosition.y);
                statusSub.rectTransform.sizeDelta = new Vector2(700 - sx, statusSub.rectTransform.sizeDelta.y);
                if (700 - sx < 140) statusSub.text = "";   // watching a player with a long name: the status already says whose turn it is
            }
            var guestSide = Piece.Other(playerSide);
            aiFlag.text = over ? "" : Hotseat || Online ? (board.Turn == guestSide ? Lang.Upper(Lang.T("To move")) : "") : !playerTurn && VsAi ? Lang.Upper(Lang.T("Thinking…")) : "";
            if (Online && !over && !oppOnline) aiFlag.text = Lang.Upper(Lang.T("Offline"));
            playerFlag.text = !over && (playerTurn || Online) && board.Turn == playerSide ? Lang.Upper(Lang.T("To move")) : "";
            ShowPill(aiFlag); ShowPill(playerFlag);
            if (Compact) LightFrames(!over && board.Turn == guestSide, !over && board.Turn == playerSide);
            bool tools = !clocked && !Tutor;   // no take-backs in lessons or clocked games
            takeBackBtn.interactable = tools && !over && timeline.CanTakeBack;
            redoBtn.interactable = tools && !over && aiTask == null && timeline.CanRedo;
            if (Spectating) takeBackBtn.interactable = true;   // Leave
            else if (Online)
            {
                takeBackBtn.interactable = !over && ov.Active;
                redoBtn.interactable = !over && ov.Active && !OfferedByMe;
                // one word: the plate is a quarter of the row and the icon says what it is about
                redoBtn.SetLabel(Ui.Spaced(Lang.Upper(Lang.T(OfferedToMe ? "Accept" : OfferedByMe ? "Offered" : "Draw")), 1));
            }
            hintBtn.interactable = canMove && hintTask == null;
            // Redo only shows while there is a move to bring back (as the web); online it is the draw offer and stays
            bool showRedo = !Done && !Spectating && (Online || redoBtn.interactable);
            if (redoBtn.gameObject.activeSelf != showRedo) { redoBtn.gameObject.SetActive(showRedo); LayoutTools(); }
            RefreshDoneTools();

            // claims
            Ui.Clear(claimRow);
            bool claims = false;
            if (canMove && Online)
            {
                // the server says which claims it accepts now
                float x = 0;
                foreach (var c in OnlineClaims())
                {
                    var claim = c;
                    var b = Ui.Button(claimRow, claim, Lang.T(claim == "fifty_moves" ? "Claim draw (50 moves)" : "Claim draw (threefold)"), Ui.ButtonKind.Secondary, () => Claim(claim), 17);
                    b.GetComponent<RectTransform>().Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(x, 0), new Vector2(200, 40));
                    x += 210; claims = true;
                }
            }
            else if (canMove)
            {
                claims = board.CanClaimThreefold || board.CanClaimFifty;
                float x = 0;
                if (board.CanClaimThreefold) { var b = Ui.Button(claimRow, "Threefold", Lang.T("Claim draw (threefold)"), Ui.ButtonKind.Secondary, () => Finish(GameOverReason.ThreefoldRepetition), 17); b.GetComponent<RectTransform>().Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(x, 0), new Vector2(200, 40)); x += 210; }
                if (board.CanClaimFifty) { var b = Ui.Button(claimRow, "Fifty", Lang.T("Claim draw (50 moves)"), Ui.ButtonKind.Secondary, () => Finish(GameOverReason.FiftyMoves), 17); b.GetComponent<RectTransform>().Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(x, 0), new Vector2(200, 40)); }
            }

            FillMoves(claims);
            if (Compact) PeekMoves();
            ReviewBar();

            // captured + material of the position on the board: the live match, or the reviewed move
            var h = board.History;
            int upto = timeline.Reviewing ? Mathf.Min(timeline.ReviewPly, h.Count) : h.Count;
            var pos = upto < h.Count ? timeline.PositionAt(upto) : board;
            var takenBy = new Dictionary<Side, List<PieceType>> { [Side.White] = new List<PieceType>(), [Side.Black] = new List<PieceType>() };
            for (int i = 0; i < upto; i++) if (h[i].CapturedType != PieceType.None) takenBy[h[i].Side].Add(h[i].CapturedType);
            int matW = 0, matB = 0;
            for (int s = 0; s < 64; s++) { int p = pos[s]; if (p == 0) continue; if (Piece.SideOf(p) == Side.White) matW += Value[(int)Piece.Type(p)]; else matB += Value[(int)Piece.Type(p)]; }
            FillCaptured(capIconsW, takenBy[Side.White], Side.Black);
            FillCaptured(capIconsB, takenBy[Side.Black], Side.White);
            capturedW.text = matW > matB ? "+" + (matW - matB) : "";
            capturedB.text = matB > matW ? "+" + (matB - matW) : "";
            matFill.anchorMax = new Vector2(matW / (float)Mathf.Max(1, matW + matB), 1);
        }

        const float CellH = 30, LineGap = 33;

        /// <summary>The move list: numbered rows of clickable moves, four per line, two lines (two rows fewer beside the claim buttons).
        /// Live, it shows the latest moves; while reviewing, the rows around the reviewed move.</summary>
        void FillMoves(bool claims)
        {
            if (moveGrid == null) return;   // phones: the history sheet is closed
            Ui.Clear(moveGrid);
            var h = board.History;
            moves.text = h.Count == 0 ? $"<i><color=#bfa983>{Lang.T("No moves yet")}</color></i>" : "";
            if (h.Count == 0) return;
            int rows = (h.Count + 1) / 2, slots = Compact ? 20 : claims ? 6 : 8;   // 4 per line: 2 lines on the dock; 2 per line, 10 lines in the phone sheet
            int perLine = Compact ? 2 : 4;
            int shown = timeline.Reviewing ? timeline.ReviewPly : h.Count;   // moves on the board
            int first = timeline.Reviewing ? Mathf.Clamp((Mathf.Max(shown, 1) - 1) / 2 - slots / 2, 0, Mathf.Max(0, rows - slots)) : Mathf.Max(0, rows - slots);
            float colW = moveGrid.rect.width > 0 ? moveGrid.rect.width / perLine : Compact ? 270 : 167, numW = Compact ? 56 : 38, mw = (colW - numW - 8) / 2;
            for (int k = 0; k < slots && first + k < rows; k++)
            {
                int r = first + k, line = k / perLine, col = k % perLine;
                float x = col * colW, y = -line * MoveGap;
                var num = Ui.Label(moveGrid, "N" + (r + 1), (r + 1) + ".", Theme.Name, Compact ? L.Small : 18, Theme.Hex("#a08865"), TextAnchor.MiddleLeft);
                num.rectTransform.At(x, y, numW, MoveCellH, 0, 1);
                for (int j = 0; j < 2; j++)
                {
                    int i = r * 2 + j;
                    if (i >= h.Count) break;
                    MoveCell(i, h[i].San, x + numW + j * mw, y, mw - 2, i == shown - 1);
                }
            }
        }

        /// <summary>One move of the list: a button that shows the position after it.</summary>
        void MoveCell(int index, string san, float x, float y, float w, bool current)
        {
            var img = Ui.Image(moveGrid, "Ply" + (index + 1), Color.white, Theme.Rounded, true);
            img.rectTransform.At(x, y, w, MoveCellH, 0, 1);
            var b = img.gameObject.AddComponent<UnityEngine.UI.Button>();
            var c = b.colors;
            var gold = Theme.Hex("#c99a4e");
            c.normalColor = current ? new Color(gold.r, gold.g, gold.b, timeline.Reviewing ? 0.34f : 0.16f) : new Color(1, 1, 1, 0);
            c.highlightedColor = new Color(gold.r, gold.g, gold.b, current ? 0.42f : 0.22f);
            c.pressedColor = new Color(gold.r, gold.g, gold.b, 0.5f);
            c.selectedColor = c.normalColor; c.colorMultiplier = 1; c.fadeDuration = 0.08f;
            b.colors = c;
            b.targetGraphic = img;
            int ply = index + 1;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); if (Compact) CloseMovesSheet(); ShowPly(ply); });
            var l = Ui.Label(img.transform, "San", current ? $"<b>{san}</b>" : san, Theme.Name, Compact ? L.Body : 18, current ? Theme.Hex("#fff3d6") : Theme.Hex("#e6d6b8"), TextAnchor.MiddleLeft);
            l.rectTransform.Fill(6, 0, 2, 0);
            l.horizontalOverflow = HorizontalWrapMode.Overflow;
            l.resizeTextForBestFit = true; l.resizeTextMinSize = Compact ? L.Min : 12; l.resizeTextMaxSize = Compact ? L.Body : 18;
        }

        /// <summary>What a step through the finished match shows.</summary>
        string ReviewedMove() => timeline.ReviewPly == 0 ? Lang.T("Start position") : Lang.F("After {0}", ReviewedSan(timeline.ReviewPly));

        string ReviewedSan(int ply) => $"{(ply + 1) / 2}.{(board.History[ply - 1].Side == Side.Black ? ".." : "")} {board.History[ply - 1].San}";

        void ReviewBar()
        {
            bool on = timeline.Reviewing && !Done;   // a finished match steps with its own tools
            reviewBar.gameObject.SetActive(on);
            if (!on) return;
            int ply = timeline.ReviewPly;
            reviewLabel.text = ply == 0 ? Lang.T("Reviewing · start position")
                : Lang.F("Reviewing · after {0}", ReviewedSan(ply));
            reviewPrev.interactable = ply > 0;
            reviewNext.interactable = true;   // the last step returns to the match
        }

        void FillCaptured(RectTransform holder, List<PieceType> taken, Side victimSide)
        {
            Ui.Clear(holder);
            taken.Sort((a, b) => Value[(int)b].CompareTo(Value[(int)a]));
            for (int i = 0; i < taken.Count; i++)
            {
                var img = Ui.Picture(holder, "C" + i, Theme.Piece(pieceSet, victimSide, taken[i], "mini/"));
                img.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(i * 20, 0), new Vector2(28, 28));
            }
        }

        void TakeBack()
        {
            if (over || !timeline.CanTakeBack || clocked || Tutor) return;
            CancelThinking();
            timeline.TakeBack();   // the removed moves stay in the record's redo list
            view.SetPosition(board);
            Sfx.Play(SoundName.MoveOpponent);
            AfterMove();
        }

        /// <summary>Plays back the undone moves: the player's move and the AI's recorded reply.</summary>
        void Redo()
        {
            if (over || aiTask != null || !timeline.CanRedo || clocked || Tutor) return;
            CancelThinking();
            var done = timeline.Redo();
            if (done.Count == 0) { Refresh(); return; }
            view.SetPosition(board);
            var last = done[done.Count - 1];
            Sfx.Play(last.IsCheck ? SoundName.Check : last.CapturedType != PieceType.None ? SoundName.Capture : SoundName.Move);
            AfterMove();
        }

        void Hint()
        {
            if (puzzle != null)
            {
                // puzzles: point at the line's move; a hint costs the clean solve
                if (!CanMove()) return;
                int ply = board.History.Count;
                if (ply >= puzzle.Line.Length) return;
                var a = puzzle.Line[ply];
                lessonMistakes = Mathf.Max(1, lessonMistakes);
                view.ShowHint(Sq.Parse(a.Substring(0, 2)), Sq.Parse(a.Substring(2, 2)));
                Notice(Lang.T("This piece makes the move. (A hint costs the clean solve.)"));
                return;
            }
            if (lesson != null)
            {
                // lessons: point at the piece to move and say what to do
                if (!CanMove()) return;
                var a = lesson.Answers[0];
                view.ShowHint(Sq.Parse(a.Substring(0, 2)), Sq.Parse(a.Substring(2, 2)));
                Notice(lesson.Hint);
                return;
            }
            if (Hotseat || !CanMove() || hintTask != null) return;
            hintEngine = new ChessAI(0, 17);
            hintFor = posVersion;
            var copy = board.Clone();
            statusSub.text = Lang.T("Looking for the best move…");
            hintBtn.interactable = false;
            var engine = hintEngine;
#if UNITY_WEBGL && !UNITY_EDITOR
            hintTask = Task.FromResult(engine.Think(copy, 64, WebGLSearchMs));
#else
            hintTask = Task.Run(() => engine.Think(copy, 64, HintMs));   // full strength for a moment (web: HINT_MS)
#endif
        }

        void CopyPgn()
        {
            string me = Spectating ? BottomName : Store.Profile.DisplayName.Length > 0 ? Store.Profile.DisplayName : "You";
            string ai = Online ? OpponentName : Hotseat ? "Guest" : puzzle != null ? "Defender" : lesson != null ? "Coach" : Catalog.Get(aiCiv).AiNames[(int)level];
            string result = Online && ov.Finished && !string.IsNullOrEmpty(ov.Result) ? ov.Result : !over ? "*" : winner == Side.White ? "1-0" : winner == Side.Black ? "0-1" : "1/2-1/2";
            var headers = new Dictionary<string, string>
            {
                ["Event"] = "Chess Civilizations", ["Site"] = "Chess Civilizations", ["Date"] = System.DateTime.Now.ToString("yyyy.MM.dd"),
                ["White"] = playerSide == Side.White ? me : ai, ["Black"] = playerSide == Side.White ? ai : me, ["Result"] = result,
            };
            if (startFen != ChessBoard.StartFen) { headers["SetUp"] = "1"; headers["FEN"] = startFen; }
            GUIUtility.systemCopyBuffer = board.Pgn(headers, result);
            app.Toast(Lang.T("PGN copied to the clipboard"));
        }

        void LeaveToMenu()
        {
            if (Spectating) { app.Show(ScreenId.Menu); return; }   // the server is told in Leave
            if (Online)
            {
                // leaving the board does not end an online game: the clock keeps running
                if (!over && ov.Active) app.Confirm(Lang.T("Leave the board? The game goes on and your clock keeps running."), Lang.T("Leave"), () => app.Show(ScreenId.Menu));
                else app.Show(ScreenId.Menu);
                return;
            }
            var to = Tutor ? ScreenId.Lessons : ScreenId.Menu;
            if (!over && board.History.Count > startMoves.Count && !Tutor) app.Confirm(Lang.T("Leave this match? It will not be counted."), Lang.T("Leave"), () => { CancelThinking(); Store.ClearGame(); app.Show(to); });
            else { CancelThinking(); app.Show(to); }
        }

        public override bool OnEscape() { if (timeline.Reviewing) ReturnToMatch(); else LeaveToMenu(); return true; }
        public override void Leave() { CancelThinking(); OnlineLeave(); }
        /// <summary>The app goes to the background or quits: keep the clocks as they stand.</summary>
        public override void OnPause() => SaveLocal();

        // ───────── battle cry ─────────
        /// <summary>"Check!" in the checking army's language, said by the device's voice for it and shown over the board
        /// (web: callCheck in src/ui/UIManager.ts): the word large, how it is read (or "Check!") under it.</summary>
        void CallCheck(Civ civ)
        {
            var v = Voices.Of(civ);
            Speech.Say(civ, Store.Settings.EffectsVolume);
            var old = boardHolder.Find("CheckCall");
            if (old != null) Object.Destroy(old.gameObject);
            var def = Catalog.Get(civ);
            var p = Ui.Panel(boardHolder, "CheckCall", Theme.Hex(def.Primary, 0.92f));
            p.raycastTarget = false;
            // 18 % above the board's foot, as the web's .voice-callout
            p.rectTransform.Place(new Vector2(0.5f, 0.18f), new Vector2(0.5f, 0.18f), new Vector2(0.5f, 0), Vector2.zero, new Vector2(440, 124));
            var edge = p.gameObject.AddComponent<UnityEngine.UI.Outline>();
            edge.effectColor = Theme.Hex(def.Secondary, 0.7f); edge.effectDistance = new Vector2(1.5f, -1.5f);
            // a script the UI's font cannot show is written with a font of the device, or read out in Latin letters
            Font native = v.CaptionReading ? null : ScriptFont(v);
            bool latin = v.Reading == null;
            string word = latin || native != null ? v.Text : v.Reading;
            string gloss = latin ? (v.Text == Lang.T("Check!") ? "" : Lang.T("Check!")) : native != null ? v.Reading : Lang.T("Check!");
            var a = Ui.Label(p.transform, "Word", word, Theme.Display, 50, Theme.Hex("#f6ecd6"), TextAnchor.MiddleCenter, FontStyle.Bold);
            if (native != null) a.font = native;
            a.rectTransform.Fill(12, 8, 12, gloss.Length > 0 ? 40 : 8);
            if (gloss.Length > 0)
            {
                var b = Ui.Label(p.transform, "Gloss", gloss, Theme.Body, 18, Theme.Hex("#d8d4cb"), TextAnchor.MiddleCenter);
                b.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 10), new Vector2(-20, 28));
            }
            Object.Destroy(p.gameObject, 2.2f);
        }

        static readonly System.Collections.Generic.Dictionary<string, Font> scriptFonts = new System.Collections.Generic.Dictionary<string, Font>();

        /// <summary>An installed font of the device that has the language's script (Japanese here), or null.</summary>
        static Font ScriptFont(CivVoice v)
        {
            var lang = v.Langs[v.Langs.Length - 1];
            if (scriptFonts.TryGetValue(lang, out var f)) return f;
            string[] wanted = lang == "ja"
                ? new[] { "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Yu Gothic UI", "Meiryo", "MS Gothic", "Noto Sans CJK JP", "Noto Sans JP", "NotoSansCJK-Regular", "Source Han Sans JP", "Droid Sans Japanese", "IPAGothic" }
                : new string[0];
            try
            {
                var installed = new System.Collections.Generic.HashSet<string>(Font.GetOSInstalledFontNames());
                foreach (var name in wanted)
                    if (installed.Contains(name)) { f = Font.CreateDynamicFontFromOSFont(name, 50); break; }
            }
            catch { f = null; }
            scriptFonts[lang] = f;
            return f;
        }

        // ───────── promotion ─────────
        void PromotionDialog(System.Action<PieceType> pick)
        {
            if (Compact) { PromotionUpright(pick); return; }
            var d = app.OpenModal(720, 330);
            var title = Ui.Label(d, "Title", Lang.T("Promote your pawn"), Theme.Display, 30, Theme.White, TextAnchor.MiddleCenter);
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -20), new Vector2(0, 44));
            var types = new[] { PieceType.Queen, PieceType.Rook, PieceType.Bishop, PieceType.Knight };
            for (int i = 0; i < 4; i++)
            {
                var t = types[i];
                var civOfSet = Looks.PieceCiv(pieceSet);
                var card = Ui.Card(d, "Opt" + t, Theme.Piece(pieceSet, board.Turn, t), Lang.T(Catalog.RoleTitles[Catalog.RoleIndex(t)]), civOfSet != null ? Lang.T(Catalog.Get(civOfSet.Value).Characters[Catalog.RoleIndex(t)]) : "", false, () => { app.CloseModal(); pick(t); });
                card.GetComponent<RectTransform>().At(-246 + i * 164, -30, 150, 220);
            }
        }

        /// <summary>The promotion choice in the upright form: the four cards two by two, larger.</summary>
        void PromotionUpright(System.Action<PieceType> pick)
        {
            var d = PDialog.Open(app);
            float y = PDialog.Title(d, Lang.T("Promote your pawn"), -24, 34, Theme.White);
            var types = new[] { PieceType.Queen, PieceType.Rook, PieceType.Bishop, PieceType.Knight };
            const float k = 1.25f, cw = 150 * k, ch = 220 * k, gap = 20;
            var civOfSet = Looks.PieceCiv(pieceSet);
            for (int i = 0; i < 4; i++)
            {
                var t = types[i];
                var card = Ui.Card(d, "Opt" + t, Theme.Piece(pieceSet, board.Turn, t), Lang.T(Catalog.RoleTitles[Catalog.RoleIndex(t)]), civOfSet != null ? Lang.T(Catalog.Get(civOfSet.Value).Characters[Catalog.RoleIndex(t)]) : "", false, () => { app.CloseModal(); pick(t); });
                var rt = card.GetComponent<RectTransform>();
                rt.At((i % 2 == 0 ? -1 : 1) * (cw + gap) / 2, y - 6 - (i / 2) * (ch + gap) - ch / 2, 150, 220, 0.5f, 1);
                rt.pivot = new Vector2(0.5f, 0.5f);
                rt.localScale = new Vector3(k, k, 1);
            }
            PDialog.Finish(d, y - 6 - 2 * ch - gap - 10);
        }

        /// <summary>The frame a side wears in the match: what the server says of an opponent, the player's own at their own side.</summary>
        FrameDef WornIn(bool ai, Civ civ, PlayerInfo info) =>
            ai || Spectating ? Catalog.Worn(info?.Frame) : Catalog.Worn(Store.Profile.ranks[(int)civ]?.frameId);

        // ───────── result ─────────
        string ReasonText()
        {
            if (Online && over && OnlineReasonText() != null) return OnlineReasonText();
            if (timedOut) return Lang.T(winner == null ? "Time out · no mate possible" : "Time out");
            return overReason switch
            {
                GameOverReason.Checkmate => Lang.T("Checkmate"),
                GameOverReason.Stalemate => Lang.T("Stalemate"),
                GameOverReason.InsufficientMaterial => Lang.T("Insufficient material"),
                GameOverReason.DeadPosition => Lang.T("Dead position · no mate possible"),
                GameOverReason.FivefoldRepetition => Lang.T("Fivefold repetition"),
                GameOverReason.SeventyFiveMoves => Lang.T("75-move rule"),
                GameOverReason.ThreefoldRepetition => Lang.T("Threefold repetition (claimed)"),
                GameOverReason.FiftyMoves => Lang.T("50-move rule (claimed)"),
                _ => "",
            };
        }

        /// <summary>The reason as stored in the record and the result event (lowercase, as the web game).</summary>
        string ReasonCode() => timedOut ? (winner == null ? "timeout_insufficient" : "timeout") : overReason switch
        {
            GameOverReason.Checkmate => "checkmate",
            GameOverReason.Stalemate => "stalemate",
            GameOverReason.InsufficientMaterial => "insufficient_material",
            GameOverReason.FivefoldRepetition => "fivefold_repetition",
            GameOverReason.SeventyFiveMoves => "seventy_five_moves",
            GameOverReason.DeadPosition => "dead_position",
            GameOverReason.ThreefoldRepetition => "threefold_repetition",
            GameOverReason.FiftyMoves => "fifty_moves",
            _ => "",
        };

        void Finish(GameOverReason reason)
        {
            if (over) return;
            if (timedOut)
            {
                // flag fall: the other side wins unless it has no mating material left
                var flagged = board.Turn;
                winner = board.CanStillMate(Piece.Other(flagged)) ? Piece.Other(flagged) : (Side?)null;
            }
            else winner = reason == GameOverReason.Checkmate ? Piece.Other(board.Turn) : (Side?)null;
            over = true; overReason = reason;
            Store.ClearGame();   // a finished game is not offered again
            CancelThinking();
            ReturnToMatch();   // the result is shown on the final position
            string outcome = winner == null ? "draw" : winner == playerSide ? "victory" : "defeat";
            Report report = null;
            if (mode != MatchMode.Training)
            {
                // the profile's side only (on one device, the guest's result is not recorded)
                var ev = new ResultEvent
                {
                    Kind = Hotseat ? ResultKind.VsLocal : ResultKind.Single,
                    Id = runId,
                    Outcome = outcome == "victory" ? Outcome.Victory : outcome == "defeat" ? Outcome.Defeat : Outcome.Draw,
                    Side = playerSide,
                    Reason = ReasonCode(),
                    Stats = MoveStats.Of(board.History, playerSide, reason == GameOverReason.Checkmate && winner == playerSide),
                    Look = Looks.CivsOf(Store.Profile.look),
                    Difficulty = level,
                };
                var record = new MatchRecord { mode = Hotseat ? "vsLocal" : "single", outcome = outcome, reason = ReasonCode(), opponentCiv = (int)aiCiv, difficulty = (int)level, color = (int)playerSide, moves = board.FullmoveNumber };
                report = Store.Profile.Apply(ev, record);
                Store.SaveProfile();
            }
            Refresh();
            Sfx.Play(outcome == "victory" ? SoundName.Victory : outcome == "defeat" ? SoundName.Defeat : SoundName.Draw);
            app.StartCoroutine(ShowResultLater(outcome, report));
        }

        /// <summary>The lesson's answer was played: the result is applied once per attempt, then the completion window.</summary>
        void CompleteLesson()
        {
            if (over) return;
            over = true;
            CancelThinking();
            var report = Store.Profile.Apply(new ResultEvent { Kind = ResultKind.Lesson, Id = runId, LessonId = lesson.Id, Mistakes = lessonMistakes });
            Store.SaveProfile();
            hintBar.gameObject.SetActive(false);
            Refresh();
            Sfx.Play(SoundName.Victory);
            app.StartCoroutine(LessonResultLater(report));
        }

        System.Collections.IEnumerator LessonResultLater(Report report)
        {
            yield return new WaitForSeconds(Store.Settings.animations ? 0.7f : 0.15f);
            int i = System.Array.IndexOf(Lessons.All, lesson);
            var next = i + 1 < Lessons.All.Length ? Lessons.All[i + 1] : null;
            if (Compact)
            {
                var pd = PDialog.Open(app);
                float py = PDialog.Kicker(pd, Lang.F("Lesson {0}", i + 1), -26);
                py = PDialog.Title(pd, Lang.Upper(Lang.T("Lesson complete")), py, 44, Theme.Gold);
                py = PDialog.Text(pd, "Reason", lesson.Title + " · " + (lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : Lang.T("no wrong moves")), py, L.Body, Win.Ivory);
                py = PDialog.Text(pd, "Rewards", string.Join("\n", RewardTexts(report, Mode.Tutorial)), py - 4, L.Small, Theme.Hex("#e6d6b8"), lineSpacing: 1.15f);
                if (next != null) py = PDialog.Row(pd, py - 8, (Lang.T("Next lesson"), true, () => { app.CloseModal(); app.LessonId = next.Id; app.Show(ScreenId.Game); }));
                py = PDialog.Row(pd, next != null ? py : py - 8, (Lang.T("Replay"), next == null, () => { app.CloseModal(); app.Show(ScreenId.Game); }), (Lang.T("All lessons"), false, () => { app.TutorialTab = 0; app.Show(ScreenId.Lessons); }));
                PDialog.Finish(pd, py);
                yield break;
            }
            var d = app.OpenModal(720, 600);
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(Lang.F("Lesson {0}", i + 1)), 1), Theme.BodyBold, 16, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -40, 600, 24, 0.5f, 1);
            var title = Ui.Label(d, "Title", Lang.Upper(Lang.T("Lesson complete")), Theme.Display, 52, Theme.Gold, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -84, 660, 70, 0.5f, 1);
            var sub = Ui.Label(d, "Reason", lesson.Title + " · " + (lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : Lang.T("no wrong moves")), Theme.Name, 24, Win.Ivory, TextAnchor.MiddleCenter);
            sub.rectTransform.At(0, -160, 660, 34, 0.5f, 1);
            RewardLines(d, report, -214, Mode.Tutorial);
            float x = next != null ? -230 : -115;
            if (next != null)
            {
                var n = Win.Plate(d, "Next", Lang.T("Next lesson"), true, () => { app.CloseModal(); app.LessonId = next.Id; app.Show(ScreenId.Game); }, 16);
                n.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0); x += 230;
            }
            var again = Win.Plate(d, "Replay", Lang.T("Replay"), next == null, () => { app.CloseModal(); app.Show(ScreenId.Game); }, 16);
            again.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0); x += 230;
            var all = Win.Plate(d, "All", Lang.T("All lessons"), false, () => { app.TutorialTab = 0; app.Show(ScreenId.Lessons); }, 16);
            all.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0);
        }

        /// <summary>The puzzle's last move was found: recorded on this device, then the solved window.</summary>
        void CompletePuzzle()
        {
            if (over) return;
            over = true;
            CancelThinking();
            bool clean = lessonMistakes == 0;
            Store.SolvePuzzle(puzzle.Id, clean);
            // the daily flag only holds while that puzzle is still the one of the day it was opened on
            bool daily = app.PuzzleDaily >= 0 && Puzzles.Daily(app.PuzzleDaily) == puzzle;
            var report = Store.Profile.Apply(new ResultEvent { Kind = ResultKind.Puzzle, Id = runId, PuzzleId = puzzle.Id, PuzzleKind = puzzle.Kind.ToString().ToLowerInvariant(), Clean = clean, Daily = daily ? app.PuzzleDaily : -1 });
            Store.SaveProfile();
            hintBar.gameObject.SetActive(false);
            Refresh();
            Sfx.Play(SoundName.Victory);
            app.StartCoroutine(PuzzleResultLater(report, daily));
        }

        System.Collections.IEnumerator PuzzleResultLater(Report report, bool daily)
        {
            yield return new WaitForSeconds(Store.Settings.animations ? 0.7f : 0.15f);
            var next = Puzzles.Next(puzzle, Store.SolvedPuzzles().Keys);
            string streakNote = daily && !report.Duplicate ? Lang.F("Days in a row: {0}", Store.Profile.progress.Count("puzzles.dailyStreak")) : null;
            if (Compact)
            {
                var pd = PDialog.Open(app);
                float py = PDialog.Kicker(pd, daily ? Lang.T("Puzzle of the day") : Lang.F("Puzzle {0}", Puzzles.IndexOf(puzzle) + 1), -26);
                py = PDialog.Title(pd, Lang.Upper(Lang.T("Puzzle solved")), py, 44, Theme.Gold);
                py = PDialog.Text(pd, "Reason", puzzle.KindName + " · " + (lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : Lang.T("no wrong moves")), py, L.Body, Win.Ivory);
                py = PDialog.Text(pd, "Rewards", string.Join("\n", RewardTexts(report, Mode.Tutorial, streakNote)), py - 4, L.Small, Theme.Hex("#e6d6b8"), lineSpacing: 1.15f);
                if (next != null) py = PDialog.Row(pd, py - 8, (Lang.T("Next puzzle"), true, () => { app.CloseModal(); app.PuzzleId = next.Id; app.Show(ScreenId.Game); }));
                py = PDialog.Row(pd, next != null ? py : py - 8, (Lang.T("Replay"), next == null, () => { app.CloseModal(); app.Show(ScreenId.Game); }), (Lang.T("All puzzles"), false, () => { app.TutorialTab = 1; app.Show(ScreenId.Lessons); }));
                PDialog.Finish(pd, py);
                yield break;
            }
            var d = app.OpenModal(720, 600);
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(daily ? Lang.T("Puzzle of the day") : Lang.F("Puzzle {0}", Puzzles.IndexOf(puzzle) + 1)), 1), Theme.BodyBold, 16, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -40, 600, 24, 0.5f, 1);
            var title = Ui.Label(d, "Title", Lang.Upper(Lang.T("Puzzle solved")), Theme.Display, 52, Theme.Gold, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -84, 660, 70, 0.5f, 1);
            var sub = Ui.Label(d, "Reason", puzzle.KindName + " · " + (lessonMistakes > 0 ? Lang.F("{0} wrong moves", lessonMistakes) : Lang.T("no wrong moves")), Theme.Name, 24, Win.Ivory, TextAnchor.MiddleCenter);
            sub.rectTransform.At(0, -160, 660, 34, 0.5f, 1);
            RewardLines(d, report, -214, Mode.Tutorial, streakNote);
            float x = next != null ? -230 : -115;
            if (next != null)
            {
                var n = Win.Plate(d, "Next", Lang.T("Next puzzle"), true, () => { app.CloseModal(); app.PuzzleId = next.Id; app.Show(ScreenId.Game); }, 16);
                n.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0); x += 230;
            }
            var again = Win.Plate(d, "Replay", Lang.T("Replay"), next == null, () => { app.CloseModal(); app.Show(ScreenId.Game); }, 16);
            again.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0); x += 230;
            var all = Win.Plate(d, "All", Lang.T("All puzzles"), false, () => { app.TutorialTab = 1; app.Show(ScreenId.Lessons); }, 16);
            all.GetComponent<RectTransform>().At(x, 44, 220, 60, 0.5f, 0);
        }

        /// <summary>What a lesson or match earned: game points (by mode), achievement tiers and a level-up, or why nothing.</summary>
        void RewardLines(RectTransform d, Report r, float y, Mode m, string note = null)
        {
            var t = Ui.Label(d, "Rewards", string.Join("\n", RewardTexts(r, m, note)), Theme.Name, 21, Theme.Hex("#e6d6b8"), TextAnchor.UpperCenter);
            t.rectTransform.At(0, y, 640, 200, 0.5f, 1);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.lineSpacing = 1.15f;
        }

        List<string> RewardTexts(Report r, Mode m, string note = null)
        {
            var lines = new List<string>();
            if (mode == MatchMode.Training) lines.Add(Lang.T("Position games give no rewards."));
            else if (r == null || r.Duplicate) lines.Add(Lang.T("Already counted – rewards are given once per game."));
            else
            {
                string modeName = Lang.T(m == Mode.Tutorial ? "Lessons" : m == Mode.Single ? "Vs computer" : "Vs players");
                foreach (var l in r.Points) lines.Add(l.Source == "short" ? Lang.T("Too short for game points.") : Lang.F(l.Amount == 1 ? "+{0} game point" : "+{0} game points", l.Amount) + $"  <color=#bfae92>· {modeName}{(l.Source == "checkmate" ? " · " + Lang.T("Checkmate") : "")}</color>");
                if (puzzle != null) { if (r.Awards.Count == 0) lines.Add(Lang.T("Puzzles give no game points – only achievements.")); }
                else if (r.Points.Count == 0) lines.Add(m == Mode.Tutorial ? Lang.T("Replay – the lesson's game points were given on its first completion.")
                    : Lang.T("Too short for game points."));
                foreach (var a in r.Awards) lines.Add($"<color=#e2c27e>★</color> {a.Achievement.Name}{(a.Achievement.Tiers.Length > 1 ? " " + Roman(a.Tier + 1) : "")}  <color=#bfae92>+{a.Points} {Lang.T("achievement points")}</color>");
                if (r.LevelAfter > r.LevelBefore) lines.Add($"<color=#e2c27e>{Lang.F("Level up! Level {0}", r.LevelAfter)}</color>");
                foreach (var t in MenuMusic.OpenedBy(Store.Profile.Civ, r.LevelBefore, r.LevelAfter)) lines.Add($"<color=#e2c27e>{Lang.F("New music: {0}", Lang.T(t.Name))}</color>");
                foreach (var c in r.Unlocked) lines.Add($"<color=#e2c27e>{Lang.F("Unlocked: civilization {0}", Lang.T(c == CosmeticCategory.Board ? "boards" : c == CosmeticCategory.Hall ? "halls" : "piece sets"))}</color>");
                if (note != null) lines.Add($"<color=#e2c27e>{note}</color>");
            }
            return lines;
        }

        /// <summary>The result window in the upright form: the winner's king, the heading, the rewards, then the plates.</summary>
        void ResultUpright(string outcome, Report report)
        {
            var d = PDialog.Open(app);
            float y = ResultHead(d, board.FullmoveNumber);
            y = PDialog.Text(d, "Rewards", string.Join("\n", RewardTexts(report, Hotseat ? Mode.Vs : Mode.Single)), y - 4, L.Small, Theme.Hex("#e6d6b8"), lineSpacing: 1.15f);
            bool swap = mode != MatchMode.Training || startFen == ChessBoard.StartFen && startMoves.Count == 0;
            string other = Lang.T(playerSide == Side.White ? "Black" : "White");
            y = PDialog.Row(d, y - 8, (Lang.T("Play again"), true, () => { app.CloseModal(); NewGame(); }), (Lang.T("See the board"), false, app.CloseModal));
            if (swap) y = PDialog.Row(d, y, (Lang.F("Rematch as {0}", other), false, () => { app.CloseModal(); app.MatchPlayerSide = Piece.Other(playerSide); app.Show(ScreenId.Game); }));
            y = CanAnalyse
                ? PDialog.Row(d, y, (Lang.T("Main menu"), false, () => app.Show(ScreenId.Menu)), (Lang.T("Analyse the game"), false, OpenAnalysis))
                : PDialog.Row(d, y, (Lang.T("Main menu"), false, () => app.Show(ScreenId.Menu)));
            PDialog.Finish(d, y);
        }

        /// <summary>The name shown for a side in this match.</summary>
        string SideName(Side side) => side == playerSide ? BottomName
            : Online ? OpponentName : Hotseat ? Lang.T("Guest") : mode == MatchMode.Lesson ? Lang.T(puzzle != null ? "Defender" : "Lesson") : Lang.T(Catalog.Get(aiCiv).AiNames[(int)level]);

        /// <summary>The top of a result window (phone and desktop): the winner's king – their civilization's own piece – in a
        /// laurel seal, WINNER, their name, civilization and colour, then how the game ended. A draw shows both kings.
        /// Returns the y below it.</summary>
        float ResultHead(RectTransform d, int moves)
        {
            float w = Compact ? PDialog.Inner : 640;
            float y;
            // closes the window: the final position is still on the board behind it
            var close = Ui.Button(d, "Close", "×", Ui.ButtonKind.Quiet, app.CloseModal, 40);
            close.GetComponent<RectTransform>().At(-8, -8, 60, 60, 1, 1);
            if (winner == null)
            {
                foreach (var side in new[] { playerSide, Piece.Other(playerSide) })
                {
                    float x = (side == playerSide ? -1 : 1) * 118;
                    KingSeal(d, side, x, -20, 176);
                    var n = Ui.Label(d, "Name", SideName(side), Theme.Display, L.Small, Win.Ivory, TextAnchor.MiddleCenter);
                    n.rectTransform.At(x, -204, 226, 30, 0.5f, 1);
                }
                y = -238;
            }
            else
            {
                KingSeal(d, winner.Value, 0, -20, 224);
                var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Winner")), 2), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleCenter);
                k.rectTransform.At(0, -254, 200, 28, 0.5f, 1);
                var g0 = Theme.Hex("#c99a4e", 0); var g1 = Theme.Hex("#e3c287", 0.8f);
                foreach (int s in new[] { -1, 1 })
                {
                    var wing = Ui.Image(d, s < 0 ? "WingL" : "WingR", Color.white, s < 0 ? Theme.Gradient(false, 0, g0, g1) : Theme.Gradient(false, 0, g1, g0));
                    wing.rectTransform.At(s * 170, -268, 150, 1.5f, 0.5f, 1);
                }
                y = -282;
            }
            string head = winner == null ? Lang.T("Draw") : SideName(winner.Value);
            var t = Ui.Label(d, "Title", Lang.Upper(head), Theme.Display, 50, Win.GoldHi, TextAnchor.MiddleCenter, FontStyle.Bold);
            t.resizeTextForBestFit = true; t.resizeTextMinSize = 26; t.resizeTextMaxSize = 50;
            t.rectTransform.At(0, y, w, 62, 0.5f, 1);
            var ts = t.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            ts.effectColor = new Color(0, 0, 0, 0.6f); ts.effectDistance = new Vector2(0, -3);
            y -= 62;
            if (winner != null)
            {
                var civ = Catalog.Get(winner.Value == playerSide ? playerCiv : aiCiv);
                var c = Ui.Label(d, "Civ", $"{Lang.T(civ.Name)} · {Lang.T(winner == Side.White ? "White" : "Black")}", Theme.Name, L.Small, Theme.Hex("#cdb48c"), TextAnchor.MiddleCenter);
                c.rectTransform.At(0, y, w, 28, 0.5f, 1);
                y -= 32;
            }
            var r = Ui.Label(d, "Reason", Lang.Upper(ReasonText()) + "   ·   " + Lang.F("Total moves: {0}", moves), Theme.BodyBold, L.Min, Theme.Text, TextAnchor.MiddleCenter);
            r.rectTransform.At(0, y - 4, w, 28, 0.5f, 1);
            return y - 42;
        }

        /// <summary>A side's king – the piece of its civilization, whatever set is on the board – before a disc in the
        /// civilization's colour inside a laurel ring.</summary>
        void KingSeal(RectTransform d, Side side, float x, float y, float size)
        {
            var civ = side == playerSide ? playerCiv : aiCiv;
            var primary = Theme.Hex(Catalog.Get(civ).Primary);
            var seal = Ui.Rect("Seal", d).At(x, y, size, size, 0.5f, 1);
            var light = Ui.Image(seal, "Light", Color.Lerp(primary, Theme.Hex("#ffd98a"), 0.45f), Theme.Art("Ui/soft-light"));
            light.rectTransform.At(0, 0, size * 1.75f, size * 1.6f);
            var lo = Ui.Image(seal, "Rim", PlayerFrame.GoldLo, Theme.Circle);
            lo.rectTransform.Fill(size * 0.09f, size * 0.09f, size * 0.09f, size * 0.09f);
            var disc = Ui.Image(seal, "Disc", Color.Lerp(primary, Color.black, 0.3f), Theme.Circle);
            disc.rectTransform.Fill(size * 0.1f, size * 0.1f, size * 0.1f, size * 0.1f);
            var core = Ui.Image(seal, "Core", new Color(1, 0.9f, 0.7f, 0.55f), Theme.Art("Ui/soft-light"));
            core.rectTransform.At(0, size * 0.05f, size * 0.8f, size * 0.8f);
            var laurel = Ui.Picture(seal, "Laurel", Theme.Art("Ui/laurel-ring"));
            laurel.rectTransform.Fill();
            var king = Ui.Picture(seal, "King", Theme.Piece(civ, side, PieceType.King));
            king.rectTransform.At(0, 0, size * 0.94f, size * 0.94f);
        }

        static string Roman(int n) => n switch { 1 => "I", 2 => "II", 3 => "III", 4 => "IV", 5 => "V", _ => n.ToString() };

        System.Collections.IEnumerator ShowResultLater(string outcome, Report report)
        {
            yield return new WaitForSeconds(0.9f);
            if (root != null) ShowResult(() => LocalResult(outcome, report));
        }

        void LocalResult(string outcome, Report report)
        {
            if (Compact) { ResultUpright(outcome, report); return; }
            var d = app.OpenModal(720, 860);
            float hy = ResultHead(d, board.FullmoveNumber);
            RewardLines(d, report, hy - 4, Hotseat ? Mode.Vs : Mode.Single);
            var again = Ui.Button(d, "Again", Lang.T("Play again"), Ui.ButtonKind.Primary, () => { app.CloseModal(); NewGame(); });
            again.GetComponent<RectTransform>().At(-150, 110, 270, 60, 0.5f, 0);
            string other = Lang.T(playerSide == Side.White ? "Black" : "White");
            var swap = Ui.Button(d, "Swap", Lang.F("Rematch as {0}", other), Ui.ButtonKind.Secondary, () => { app.CloseModal(); app.MatchPlayerSide = Piece.Other(playerSide); app.Show(ScreenId.Game); });
            swap.GetComponent<RectTransform>().At(150, 110, 270, 60, 0.5f, 0);
            swap.gameObject.SetActive(mode != MatchMode.Training || startFen == ChessBoard.StartFen && startMoves.Count == 0);
            var look = Ui.Button(d, "Board", Lang.T("See the board"), Ui.ButtonKind.Secondary, app.CloseModal);
            look.GetComponent<RectTransform>().At(0, 184, 270, 54, 0.5f, 0);
            var menu = Ui.Button(d, "Menu", Lang.T("Main menu"), Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Menu));
            menu.GetComponent<RectTransform>().At(CanAnalyse ? -150 : 0, 36, 270, 54, 0.5f, 0);
            if (CanAnalyse)
            {
                var an = Ui.Button(d, "Analyse", Lang.T("Analyse the game"), Ui.ButtonKind.Secondary, OpenAnalysis);
                an.GetComponent<RectTransform>().At(150, 36, 270, 54, 0.5f, 0);
            }
        }
    }
}
