// Match screen: player vs AI on the civilization board between two commander banners, with a dock below
// (status, move history, captured pieces, material bar, undo / hint / flip, draw claims; PGN and restart in the menu), promotion,
// battle-cry captions on the player's checks and the result dialog.
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class GameScreen : ScreenBase
    {
        ChessBoard board;
        BoardView view;
        Civ playerCiv, aiCiv;
        Side playerSide;
        Difficulty level;
        GameOverReason overReason = GameOverReason.None;
        Side? winner;
        bool over;

        Task<ChessAI.Result> aiTask, hintTask;
        ChessAI aiEngine, hintEngine;
        float aiStartedAt;
        int session;

        UnityEngine.UI.Text status, statusSub, moves, capturedW, capturedB, aiFlag, playerFlag;
        RectTransform capIconsW, capIconsB, matFill, claimRow, aiStrip, playerStrip;
        UnityEngine.UI.Button takeBackBtn, hintBtn;
        RectTransform boardHolder;
        int lastCry = -1;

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
        static Sprite BannerArt(string key)
        {
            var tex = Resources.Load<Texture2D>($"Art/Civ/{key}/banner-plain");
            if (tex == null) { Debug.LogWarning("[Chess Civilizations] missing art: banner-plain " + key); return Theme.Rounded; }
            // border = left, bottom, right, top (art px)
            return Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(124, 470, 124, 150));
        }
        static readonly string[] AiRank = { "tactician", "regent", "sovereign" };   // easy, normal, hard

        public override void Build()
        {
            playerCiv = app.MatchPlayerCiv; aiCiv = app.MatchAiCiv; playerSide = app.MatchPlayerSide; level = app.MatchDifficulty;
            board = new ChessBoard();
            // backdrop: the smoky hall with two worn warrior cloaks behind the banners, dyed for the host (cover-fit)
            // the cloaks around the match follow the host (the profile's player): navy, charcoal, faded bordeaux or teal
            var cloak = playerCiv switch { Civ.Japanese => "navy", Civ.Roman => "charcoal", Civ.Egyptian => "teal", _ => "crimson" };
            var back = Ui.Image(root, "Backdrop", Color.white, Theme.Art("Ui/match-backdrop-" + cloak));
            back.rectTransform.anchorMin = back.rectTransform.anchorMax = new Vector2(0.5f, 0.5f);
            back.rectTransform.sizeDelta = new Vector2(1920, 1080);
            var fit = back.gameObject.AddComponent<UnityEngine.UI.AspectRatioFitter>();
            fit.aspectMode = UnityEngine.UI.AspectRatioFitter.AspectMode.EnvelopeParent; fit.aspectRatio = 16f / 9f;
            TopBar();

            boardHolder = Ui.Rect("BoardHolder", root).At(0, BoardY, BoardSize, BoardSize);
            var white = playerSide == Side.White ? playerCiv : aiCiv;
            var black = playerSide == Side.White ? aiCiv : playerCiv;
            view = BoardView.Create(boardHolder, BoardSize, Store.Profile.boardId, white, black, playerSide);
            view.ShowLegal = Store.Settings.showLegalMoves;
            view.CanSelect = s => PlayerTurn() && board[s] != 0 && Piece.SideOf(board[s]) == playerSide;
            view.Targets = s => board.LegalMovesFrom(s);
            view.OnMoveRequest = RequestMove;
            view.OnIllegal = () => Sfx.Play(SoundName.Illegal);
            view.OnSelect = _ => Sfx.Play(SoundName.Select);

            aiBanner = Banner(true);
            playerBanner = Banner(false);
            aiStrip = aiBanner; playerStrip = playerBanner;
            BuildPanel();
            NewGame();
        }

        /// <summary>Centred title between gold rules; the match menu on the right.</summary>
        void TopBar()
        {
            var brand = Ui.Label(root, "Brand", "C H E S S   C I V I L I Z A T I O N S", Theme.Display, 30, Win.GoldHi, TextAnchor.MiddleCenter);
            brand.rectTransform.At(16, -38, 760, 44, 0.5f, 1);
            var crown = Ui.Picture(root, "Crown", Theme.Art("Ui/crown"));
            crown.rectTransform.At(-brand.preferredWidth / 2 - 14, -38, 26, 30, 0.5f, 1);
            for (int i = -1; i <= 1; i += 2)
            {
                var line = Ui.Image(root, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.79f, 0.6f, 0.3f, 0), Theme.Hex("#c99a4e")));
                line.rectTransform.At(i * (brand.preferredWidth / 2 + 90), -38, 110, 1.5f, 0.5f, 1);
                if (i < 0) line.rectTransform.localScale = Vector3.one; else line.rectTransform.localScale = new Vector3(-1, 1, 1);
            }
            var menuBtn = Win.Plate(root, "MatchMenu", "", false, () => menuPop.gameObject.SetActive(!menuPop.gameObject.activeSelf), 16, null);
            menuBtn.GetComponent<RectTransform>().At(-58, -38, 58, 52, 1, 1);
            var mi = Ui.Picture(menuBtn.transform, "Icon", Theme.Icon("menu"));
            mi.color = Win.GoldHi; mi.rectTransform.At(0, 0, 26, 26);
            menuPop = Ui.Panel(root, "MatchMenuItems", Theme.Hex("#241912", 0.97f)).rectTransform;
            menuPop.At(-30, -74, 250, 196, 1, 1);
            var items = new (string, UnityEngine.Events.UnityAction)[] { ("Restart", Restart), ("Copy PGN", CopyPgn), ("Main menu", LeaveToMenu) };
            for (int i = 0; i < items.Length; i++)
            {
                var it = items[i];
                var b = Win.Plate(menuPop, "Item" + i, it.Item1, false, () => { menuPop.gameObject.SetActive(false); it.Item2(); }, 15);
                b.GetComponent<RectTransform>().At(0, -12 - i * 60, 226, 54, 0.5f, 1);
            }
            menuPop.gameObject.SetActive(false);
        }

        void Restart()
        {
            if (!over && board.History.Count > 0) app.Confirm("Restart this match? It will not be counted.", "Restart", NewGame);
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
            sym.rectTransform.At(0, -100 * S, ClothW * 0.5f, 112, 0.5f, 1);
            // portrait inside a laurel ring: the player's avatar, or the king of that side's set
            var wrap = Ui.Rect("Portrait", c).At(0, -100 * S - 124, 196, 218, 0.5f, 1);
            var back = Ui.Image(wrap, "Back", Theme.Hex("#241614"), Theme.Circle);
            back.rectTransform.Fill(17, 19, 17, 19);
            back.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = true;
            var face = Ui.Image(back.transform, "Face", Color.white, ai || Store.Profile.avatar == 0 || Store.Profile.Civ != civ ? Theme.Piece(civ, side, PieceType.King, "bust/") : Theme.Avatar(civ, Store.Profile.avatar));
            face.preserveAspect = false;
            face.rectTransform.Fill();
            var laurel = Ui.Picture(wrap, "Laurel", Theme.Art("Ui/laurel-ring"));
            laurel.color = metal;
            laurel.rectTransform.Fill();
            var turn = Ui.Label(wrap, "Turn", "", Theme.BodyBold, 14, ink.Rank, TextAnchor.MiddleCenter);
            turn.rectTransform.At(0, -6, 160, 22, 0.5f, 0);
            if (ai) aiFlag = turn; else playerFlag = turn;

            string name = ai ? def.AiNames[(int)level] : (Store.Profile.username.Length > 0 ? Store.Profile.username : "You");
            var n = Ui.Label(c, "Name", Ui.Spaced(name.ToUpperInvariant(), 1), Theme.Display, 22, ink.Name, TextAnchor.MiddleCenter);
            n.rectTransform.At(0, -392, ClothW - 50, 32, 0.5f, 1);
            n.horizontalOverflow = HorizontalWrapMode.Wrap; n.resizeTextForBestFit = true; n.resizeTextMinSize = 14; n.resizeTextMaxSize = 22;
            var m = Ui.Label(c, "Meta", $"{def.Name} · {(side == Side.White ? "White" : "Black")}", Theme.Name, 17, ink.Meta, TextAnchor.MiddleCenter);
            m.rectTransform.At(0, -424, ClothW - 50, 24, 0.5f, 1);

            var titleId = ai ? AiRank[(int)level] : Store.Profile.RankOf(civ).titleId;
            var title = Catalog.Title(titleId);
            var ins = Ui.Picture(c, "Insignia", Theme.Art("Ranks/" + title.Id));
            ins.color = metal;
            ins.rectTransform.At(0, -456, 70, 70, 0.5f, 1);
            var rn = Ui.Label(c, "Rank", Ui.Spaced(title.Name.ToUpperInvariant(), 1), Theme.Display, 17, ink.Rank, TextAnchor.MiddleCenter);
            rn.rectTransform.At(0, -530, ClothW - 50, 24, 0.5f, 1);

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
            return holder;
        }

        /// <summary>The banner of the side at the top of the board hangs on the left, the bottom side's on the right.</summary>
        void PlaceBanners()
        {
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

            DockTitle(t, "MovesTitle", "MOVE HISTORY", 28, histW - 40);
            status = Ui.Label(t, "Status", "", Theme.Display, 16, dockText, TextAnchor.MiddleRight);
            status.rectTransform.At(330, -16, 150, 26, 0, 1);
            status.alignment = TextAnchor.MiddleLeft;
            statusSub = Ui.Label(t, "StatusSub", "", Theme.Name, 16, dockMuted, TextAnchor.MiddleLeft, FontStyle.Italic);
            statusSub.rectTransform.At(480, -16, histW - 500, 26, 0, 1);
            claimRow = Ui.Rect("Claims", t).Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(380, -82), new Vector2(histW - 400, 40));
            moves = Ui.Label(t, "Moves", "", Theme.Name, 18, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
            moves.rectTransform.At(28, -48, histW - 50, 66, 0, 1);
            moves.verticalOverflow = VerticalWrapMode.Truncate;

            Divider(t, histW);
            DockTitle(t, "CapturedTitle", "CAPTURED", histW + 24, capW - 44);
            capturedW = CapRow(t, "White", histW + 24, -50, capW - 44, out capIconsW);
            capturedB = CapRow(t, "Black", histW + 24, -80, capW - 44, out capIconsB);
            var bar = Ui.Image(t, "MaterialBar", Theme.Hex("#120b08"), Theme.Rounded);
            bar.rectTransform.At(histW + 24, -110, capW - 48, 4, 0, 1);
            matFill = Ui.Image(bar.transform, "White", Theme.Hex("#e6d6b8"), Theme.Rounded).rectTransform;
            matFill.Place(new Vector2(0, 0), new Vector2(0.5f, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            Divider(t, histW + capW);

            float tx = histW + capW + 24, tw = (W - tx - 24 - 2 * 12) / 3;
            takeBackBtn = Win.Plate(t, "TakeBack", "Undo", false, TakeBack, 16, "undo");
            hintBtn = Win.Plate(t, "Hint", "Hint", false, Hint, 16, "bulb");
            var flip = Win.Plate(t, "Flip", "Flip board", false, () => { view.SetBottom(Piece.Other(view.Bottom)); PlaceBanners(); }, 16, "flip");
            var tools = new[] { takeBackBtn, hintBtn, flip };
            for (int i = 0; i < 3; i++) tools[i].GetComponent<RectTransform>().At(tx + i * (tw + 12), 0, tw, 66, 0, 0.5f);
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
            session++;
            CancelThinking();
            board = new ChessBoard();
            over = false; overReason = GameOverReason.None; winner = null;
            view.SetBottom(playerSide);
            PlaceBanners();
            view.SetPosition(board);
            view.MarkState(-1, -1, -1);
            Sfx.Play(SoundName.GameStart);
            AfterMove();
        }

        bool PlayerTurn() => !over && board.Turn == playerSide && aiTask == null;

        void RequestMove(int from, int to)
        {
            if (!PlayerTurn()) return;
            if (board.NeedsPromotion(from, to)) { PromotionDialog(p => Play(from, to, p)); return; }
            Play(from, to, PieceType.None);
        }

        void Play(int from, int to, PieceType promo)
        {
            var pm = board.TryPlay(from, to, promo);
            if (pm == null) { Sfx.Play(SoundName.Illegal); return; }
            Applied(pm, true);
        }

        void Applied(PlayedMove pm, bool byPlayer)
        {
            view.ApplyMove(pm, board);
            Sfx.Play(pm.IsCheck ? SoundName.Check : pm.PromotionType != PieceType.None ? SoundName.Promote : pm.RookFrom >= 0 ? SoundName.Castle : pm.CapturedType != PieceType.None ? SoundName.Capture : byPlayer ? SoundName.Move : SoundName.MoveOpponent);
            if (byPlayer && pm.IsCheck && Store.Settings.battleCries) BattleCry();
            AfterMove();
        }

        void AfterMove()
        {
            var last = board.History.Count > 0 ? board.History[board.History.Count - 1] : null;
            view.MarkState(last?.Move.From ?? -1, last?.Move.To ?? -1, board.InCheck() ? board.KingSquare(board.Turn) : -1);
            var end = board.AutomaticEnd();
            if (end != GameOverReason.None) { Finish(end); return; }
            if (board.Turn != playerSide) StartAi();
            Refresh();
        }

        void StartAi()
        {
            aiEngine = new ChessAI();
            var copy = board.Clone();
            var lvl = level;
            aiStartedAt = Time.unscaledTime;
#if UNITY_WEBGL && !UNITY_EDITOR
            aiTask = Task.FromResult(aiEngine.Choose(copy, lvl));
#else
            var engine = aiEngine;
            aiTask = Task.Run(() => engine.Choose(copy, lvl));
#endif
            view.SetInteractive(false);
        }

        void CancelThinking()
        {
            if (aiEngine != null) aiEngine.Cancel = true;
            if (hintEngine != null) hintEngine.Cancel = true;
            aiTask = null; hintTask = null;
        }

        public override void Tick()
        {
            if (aiTask != null && aiTask.IsCompleted && Time.unscaledTime - aiStartedAt >= 0.45f)
            {
                var task = aiTask; aiTask = null;
                if (!task.IsFaulted && task.Result.Found && !over)
                {
                    var m = task.Result.Move;
                    var pm = board.TryPlay(m.From, m.To, m.Promotion);
                    if (pm != null) Applied(pm, false);
                }
                else Refresh();
            }
            if (hintTask != null && hintTask.IsCompleted)
            {
                var task = hintTask; hintTask = null;
                if (!task.IsFaulted && task.Result.Found && PlayerTurn())
                {
                    view.ShowHint(task.Result.Move.From, task.Result.Move.To);
                    statusSub.text = $"Suggested move: {Sq.Name(task.Result.Move.From)}–{Sq.Name(task.Result.Move.To)}";
                }
                hintBtn.interactable = PlayerTurn();
            }
        }

        void Refresh()
        {
            bool playerTurn = PlayerTurn();
            view.SetInteractive(playerTurn);
            bool check = board.InCheck();
            string side = board.Turn == Side.White ? "White" : "Black";
            if (over) { status.text = overReason == GameOverReason.Checkmate ? "Checkmate" : winner == null ? "Draw" : "Game over"; }
            else if (check) { status.text = "Check!"; status.color = Theme.Danger; }
            else { status.text = playerTurn ? "Your move" : "Opponent thinking…"; }
            if (!check || over) status.color = Theme.Hex("#f3e3c0");
            status.text = Ui.Spaced(status.text.ToUpperInvariant(), 1);
            statusSub.text = over ? ReasonText() : $"{side} to move · Move {board.FullmoveNumber}";
            aiFlag.text = !over && !playerTurn ? "THINKING…" : "";
            playerFlag.text = !over && playerTurn ? "TO MOVE" : "";
            takeBackBtn.interactable = !over && HasPlayerMove();
            hintBtn.interactable = playerTurn && hintTask == null;

            // claims
            Ui.Clear(claimRow);
            if (playerTurn)
            {
                float x = 0;
                if (board.CanClaimThreefold) { var b = Ui.Button(claimRow, "Threefold", "Claim draw (threefold)", Ui.ButtonKind.Secondary, () => Finish(GameOverReason.ThreefoldRepetition), 17); b.GetComponent<RectTransform>().Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(x, 0), new Vector2(200, 40)); x += 210; }
                if (board.CanClaimFifty) { var b = Ui.Button(claimRow, "Fifty", "Claim draw (50 moves)", Ui.ButtonKind.Secondary, () => Finish(GameOverReason.FiftyMoves), 17); b.GetComponent<RectTransform>().Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(x, 0), new Vector2(200, 40)); }
            }

            // move list (latest rows)
            var h = board.History;
            var sb = new StringBuilder();
            int rows = (h.Count + 1) / 2, first = Mathf.Max(0, rows - 9);   // the latest moves, in one flowing line
            for (int r = first; r < rows; r++)
            {
                string w = h[r * 2].San, bl = r * 2 + 1 < h.Count ? h[r * 2 + 1].San : "";
                bool lastW = r * 2 == h.Count - 1, lastB = r * 2 + 1 == h.Count - 1;
                sb.Append($"<color=#a08865>{r + 1}.</color> ");
                sb.Append(lastW ? $"<b><color=#fff3d6>{w}</color></b>" : w);
                sb.Append(' ');
                sb.Append(lastB ? $"<b><color=#fff3d6>{bl}</color></b>" : bl);
                sb.Append("     ");
            }
            moves.text = h.Count == 0 ? "<i><color=#bfa983>No moves yet</color></i>" : sb.ToString();

            // captured + material
            var takenBy = new Dictionary<Side, List<PieceType>> { [Side.White] = new List<PieceType>(), [Side.Black] = new List<PieceType>() };
            foreach (var pm in h) if (pm.CapturedType != PieceType.None) takenBy[pm.Side].Add(pm.CapturedType);
            int matW = 0, matB = 0;
            for (int s = 0; s < 64; s++) { int p = board[s]; if (p == 0) continue; if (Piece.SideOf(p) == Side.White) matW += Value[(int)Piece.Type(p)]; else matB += Value[(int)Piece.Type(p)]; }
            FillCaptured(capIconsW, takenBy[Side.White], Side.Black);
            FillCaptured(capIconsB, takenBy[Side.Black], Side.White);
            capturedW.text = matW > matB ? "+" + (matW - matB) : "";
            capturedB.text = matB > matW ? "+" + (matB - matW) : "";
            matFill.anchorMax = new Vector2(matW / (float)Mathf.Max(1, matW + matB), 1);
        }

        void FillCaptured(RectTransform holder, List<PieceType> taken, Side victimSide)
        {
            Ui.Clear(holder);
            taken.Sort((a, b) => Value[(int)b].CompareTo(Value[(int)a]));
            var civ = victimSide == playerSide ? playerCiv : aiCiv;
            for (int i = 0; i < taken.Count; i++)
            {
                var img = Ui.Picture(holder, "C" + i, Theme.Piece(civ, victimSide, taken[i], "mini/"));
                img.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(i * 20, 0), new Vector2(28, 28));
            }
        }

        bool HasPlayerMove() { foreach (var pm in board.History) if (pm.Side == playerSide) return true; return false; }

        void TakeBack()
        {
            if (!HasPlayerMove() || over) return;
            CancelThinking();
            while (board.History.Count > 0)
            {
                var pm = board.TakeBack();
                if (pm.Side == playerSide) break;
            }
            view.SetPosition(board);
            Sfx.Play(SoundName.MoveOpponent);
            AfterMove();
        }

        void Hint()
        {
            if (!PlayerTurn() || hintTask != null) return;
            hintEngine = new ChessAI();
            var copy = board.Clone();
            statusSub.text = "Looking for the best move…";
            hintBtn.interactable = false;
#if UNITY_WEBGL && !UNITY_EDITOR
            hintTask = Task.FromResult(hintEngine.Think(copy, 6, 700));
#else
            var engine = hintEngine;
            hintTask = Task.Run(() => engine.Think(copy, 6, 700));
#endif
        }

        void CopyPgn()
        {
            string me = Store.Profile.username.Length > 0 ? Store.Profile.username : "You";
            string ai = Catalog.Get(aiCiv).AiNames[(int)level];
            string result = !over ? "*" : winner == Side.White ? "1-0" : winner == Side.Black ? "0-1" : "1/2-1/2";
            var headers = new Dictionary<string, string>
            {
                ["Event"] = "Chess Civilizations", ["Site"] = "Chess Civilizations", ["Date"] = System.DateTime.Now.ToString("yyyy.MM.dd"),
                ["White"] = playerSide == Side.White ? me : ai, ["Black"] = playerSide == Side.White ? ai : me, ["Result"] = result,
            };
            GUIUtility.systemCopyBuffer = board.Pgn(headers, result);
            app.Toast("PGN copied to the clipboard");
        }

        void LeaveToMenu()
        {
            if (!over && board.History.Count > 0) app.Confirm("Leave this match? It will not be counted.", "Leave", () => { CancelThinking(); app.Show(ScreenId.Menu); });
            else { CancelThinking(); app.Show(ScreenId.Menu); }
        }

        public override bool OnEscape() { LeaveToMenu(); return true; }
        public override void Leave() => CancelThinking();

        // ───────── battle cry ─────────
        void BattleCry()
        {
            var cries = Catalog.Get(playerCiv).BattleCries;
            int i = Random.Range(0, cries.Length);
            if (cries.Length > 1 && i == lastCry) i = (i + 1) % cries.Length;
            lastCry = i;
            var parts = cries[i].Split('|');
            var p = Ui.Panel(boardHolder, "BattleCry", Theme.Hex(Catalog.Get(playerCiv).Primary, 0.92f));
            p.rectTransform.At(0, -170, 600, 130);
            var a = Ui.Label(p.transform, "Cry", parts[0], Theme.Display, 46, Theme.Hex("#f6ecd6"), TextAnchor.MiddleCenter, FontStyle.Bold);
            a.rectTransform.Fill(10, 8, 10, 40);
            var b = Ui.Label(p.transform, "En", parts[1] + " · " + Catalog.Get(playerCiv).Name, Theme.Body, 18, Theme.Hex("#d8d4cb"), TextAnchor.MiddleCenter);
            b.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 10), new Vector2(-20, 28));
            Object.Destroy(p.gameObject, 2.4f);
        }

        // ───────── promotion ─────────
        void PromotionDialog(System.Action<PieceType> pick)
        {
            var d = app.OpenModal(720, 330);
            var title = Ui.Label(d, "Title", "Promote your pawn", Theme.Display, 30, Theme.White, TextAnchor.MiddleCenter);
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -20), new Vector2(0, 44));
            var types = new[] { PieceType.Queen, PieceType.Rook, PieceType.Bishop, PieceType.Knight };
            for (int i = 0; i < 4; i++)
            {
                var t = types[i];
                var card = Ui.Card(d, "Opt" + t, Theme.Piece(playerCiv, playerSide, t), Catalog.RoleTitles[Catalog.RoleIndex(t)], Catalog.Get(playerCiv).Characters[Catalog.RoleIndex(t)], false, () => { app.CloseModal(); pick(t); });
                card.GetComponent<RectTransform>().At(-246 + i * 164, -30, 150, 220);
            }
        }

        // ───────── result ─────────
        string ReasonText() => overReason switch
        {
            GameOverReason.Checkmate => "Checkmate",
            GameOverReason.Stalemate => "Stalemate",
            GameOverReason.InsufficientMaterial => "Insufficient material",
            GameOverReason.FivefoldRepetition => "Fivefold repetition",
            GameOverReason.SeventyFiveMoves => "75-move rule",
            GameOverReason.ThreefoldRepetition => "Threefold repetition (claimed)",
            GameOverReason.FiftyMoves => "50-move rule (claimed)",
            _ => "",
        };

        void Finish(GameOverReason reason)
        {
            if (over) return;
            over = true; overReason = reason;
            CancelThinking();
            winner = reason == GameOverReason.Checkmate ? Piece.Other(board.Turn) : (Side?)null;
            string outcome = winner == null ? "draw" : winner == playerSide ? "victory" : "defeat";
            int levelBefore = Store.Profile.Level;
            int xp = Store.Profile.Record(playerCiv, outcome, reason == GameOverReason.Checkmate ? "Checkmate" : ReasonText(), aiCiv, level, board.FullmoveNumber);
            Store.SaveProfile();
            Refresh();
            Sfx.Play(outcome == "victory" ? SoundName.Victory : outcome == "defeat" ? SoundName.Defeat : SoundName.Draw);
            app.StartCoroutine(ShowResultLater(outcome, xp, Store.Profile.Level > levelBefore));
        }

        System.Collections.IEnumerator ShowResultLater(string outcome, int xp, bool levelUp)
        {
            yield return new WaitForSeconds(0.9f);
            var d = app.OpenModal(680, 640);
            var winSide = winner ?? playerSide;
            var winCiv = winSide == playerSide ? playerCiv : aiCiv;
            var glow = Ui.Image(d, "Glow", Theme.Hex(Catalog.Get(winCiv).Primary, 0.5f), Theme.Circle);
            glow.rectTransform.At(0, -160, 300, 260, 0.5f, 1);
            var king = Ui.Picture(d, "King", Theme.Piece(winCiv, winSide, PieceType.King));
            king.rectTransform.At(0, -30, 230, 230, 0.5f, 1);
            var title = Ui.Label(d, "Title", outcome == "victory" ? "VICTORY" : outcome == "defeat" ? "DEFEAT" : "DRAW", Theme.Display, 66, outcome == "victory" ? Theme.Gold : Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -310, 600, 80, 0.5f, 1);
            var reason = Ui.Label(d, "Reason", ReasonText().ToUpperInvariant(), Theme.BodyBold, 22, Theme.Text, TextAnchor.MiddleCenter);
            reason.rectTransform.At(0, -370, 600, 30, 0.5f, 1);
            var info = Ui.Label(d, "Info", $"Total moves: {board.FullmoveNumber}   ·   +{xp} XP" + (levelUp ? $"   ·   <color=#c9a35a>Level up! Level {Store.Profile.Level}</color>" : ""), Theme.Body, 20, Theme.TextDim, TextAnchor.MiddleCenter);
            info.rectTransform.At(0, -410, 640, 30, 0.5f, 1);
            var again = Ui.Button(d, "Again", "Play again", Ui.ButtonKind.Primary, () => { app.CloseModal(); NewGame(); });
            again.GetComponent<RectTransform>().At(-150, 110, 270, 60, 0.5f, 0);
            string other = playerSide == Side.White ? "Black" : "White";
            var swap = Ui.Button(d, "Swap", "Rematch as " + other, Ui.ButtonKind.Secondary, () => { app.CloseModal(); app.MatchPlayerSide = Piece.Other(playerSide); app.Show(ScreenId.Game); });
            swap.GetComponent<RectTransform>().At(150, 110, 270, 60, 0.5f, 0);
            var menu = Ui.Button(d, "Menu", "Main menu", Ui.ButtonKind.Ghost, () => app.Show(ScreenId.Menu));
            menu.GetComponent<RectTransform>().At(0, 36, 220, 54, 0.5f, 0);
        }
    }
}
