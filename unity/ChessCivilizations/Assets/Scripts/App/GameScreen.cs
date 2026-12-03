// Match screen: player vs AI on the civilization board, with the side panel (status, moves,
// captured pieces, material bar, take back / hint / flip / PGN / draw claims), promotion,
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

        public override void Build()
        {
            playerCiv = app.MatchPlayerCiv; aiCiv = app.MatchAiCiv; playerSide = app.MatchPlayerSide; level = app.MatchDifficulty;
            board = new ChessBoard();
            var shade = Ui.Image(root, "Shade", new Color(0.05f, 0.05f, 0.07f, 0.45f));
            shade.rectTransform.Fill();

            const float boardSize = 840;
            boardHolder = Ui.Rect("BoardHolder", root).At(-250, 0, boardSize, boardSize);
            var white = playerSide == Side.White ? playerCiv : aiCiv;
            var black = playerSide == Side.White ? aiCiv : playerCiv;
            view = BoardView.Create(boardHolder, boardSize, Store.Profile.boardId, white, black, playerSide);
            view.ShowLegal = Store.Settings.showLegalMoves;
            view.CanSelect = s => PlayerTurn() && board[s] != 0 && Piece.SideOf(board[s]) == playerSide;
            view.Targets = s => board.LegalMovesFrom(s);
            view.OnMoveRequest = RequestMove;
            view.OnIllegal = () => Sfx.Play(SoundName.Illegal);
            view.OnSelect = _ => Sfx.Play(SoundName.Select);

            aiStrip = Strip(true).rectTransform;
            aiStrip.At(-250, boardSize / 2 + 44, boardSize, 64);
            playerStrip = Strip(false).rectTransform;
            playerStrip.At(-250, -boardSize / 2 - 44, boardSize, 64);
            BuildPanel();
            NewGame();
        }

        UnityEngine.UI.Image Strip(bool ai)
        {
            var civ = ai ? aiCiv : playerCiv;
            var side = ai ? Piece.Other(playerSide) : playerSide;
            var p = Ui.Panel(root, ai ? "AiStrip" : "PlayerStrip");
            var ring = Ui.Image(p.transform, "Ring", Theme.Hex("#9aa1aa"), Theme.Circle);
            ring.rectTransform.At(36, 0, 50, 50, 0, 0.5f);
            var back = Ui.Image(ring.transform, "Back", side == Side.Black ? Theme.Hex("#cfc8b8") : Theme.Hex(Catalog.Get(civ).Primary), Theme.Circle);
            back.rectTransform.Fill(2, 2, 2, 2);
            var maskGo = back.gameObject.AddComponent<UnityEngine.UI.Mask>();
            maskGo.showMaskGraphic = true;
            var face = Ui.Image(back.transform, "Face", Color.white, ai || Store.Profile.avatar == 0 ? Theme.Piece(civ, side, PieceType.King, "bust/") : Theme.Avatar(civ, Store.Profile.avatar));
            face.rectTransform.Fill();
            string name = ai ? Catalog.Get(aiCiv).AiNames[(int)level] : (Store.Profile.username.Length > 0 ? Store.Profile.username : "You");
            var n = Ui.Label(p.transform, "Name", name, Theme.Name, 26, Theme.White, TextAnchor.LowerLeft, FontStyle.Bold);
            n.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0), new Vector2(76, 0), new Vector2(-300, 30));
            string meta = $"{Catalog.Get(civ).Name} · {(side == Side.White ? "White" : "Black")}" + (ai ? $" · AI {level}" : "");
            var m = Ui.Label(p.transform, "Meta", meta, Theme.Body, 17, Theme.TextDim, TextAnchor.UpperLeft);
            m.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 1), new Vector2(76, -2), new Vector2(-300, 24));
            var flag = Ui.Label(p.transform, "Turn", "", Theme.BodyBold, 17, Theme.Gold, TextAnchor.MiddleRight);
            flag.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-20, 0), new Vector2(260, 30));
            if (ai) aiFlag = flag; else playerFlag = flag;
            return p;
        }

        void BuildPanel()
        {
            var panel = Ui.Panel(root, "MatchPanel");
            panel.rectTransform.At(470, 0, 460, 992);
            var t = panel.transform;
            status = Ui.Label(t, "Status", "", Theme.Display, 34, Theme.White, TextAnchor.UpperLeft, FontStyle.Bold);
            status.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(28, -24), new Vector2(-56, 44));
            statusSub = Ui.Label(t, "StatusSub", "", Theme.Body, 19, Theme.TextDim, TextAnchor.UpperLeft);
            statusSub.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(28, -72), new Vector2(-56, 26));
            claimRow = Ui.Rect("Claims", t).Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(28, -104), new Vector2(-56, 44));

            var mt = Ui.Label(t, "MovesTitle", "MOVES", Theme.BodyBold, 16, Theme.TextDim, TextAnchor.MiddleLeft);
            mt.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(28, -160), new Vector2(-56, 24));
            moves = Ui.Label(t, "Moves", "", Theme.Body, 21, Theme.Text, TextAnchor.UpperLeft);
            moves.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0, 1), new Vector2(28, -192), new Vector2(-56, 470));
            moves.lineSpacing = 1.15f;

            var ct = Ui.Label(t, "CapturedTitle", "CAPTURED", Theme.BodyBold, 16, Theme.TextDim, TextAnchor.MiddleLeft);
            ct.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 0), new Vector2(28, 300), new Vector2(-56, 24));
            capturedW = CapRow(t, "White", 250, out capIconsW);
            capturedB = CapRow(t, "Black", 204, out capIconsB);
            var bar = Ui.Image(t, "MaterialBar", Theme.Hex("#24262b"), Theme.Rounded);
            bar.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 0), new Vector2(28, 182), new Vector2(-56, 8));
            matFill = Ui.Image(bar.transform, "White", Theme.Hex("#e6e0d2"), Theme.Rounded).rectTransform;
            matFill.Place(new Vector2(0, 0), new Vector2(0.5f, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);

            var tools = new List<RectTransform>();
            takeBackBtn = Ui.Button(t, "TakeBack", "Take back", Ui.ButtonKind.Secondary, TakeBack, 19);
            hintBtn = Ui.Button(t, "Hint", "Hint", Ui.ButtonKind.Secondary, Hint, 19);
            var flip = Ui.Button(t, "Flip", "Flip board", Ui.ButtonKind.Secondary, () => view.SetBottom(Piece.Other(view.Bottom)), 19);
            foreach (var b in new[] { takeBackBtn, hintBtn, flip }) tools.Add(b.GetComponent<RectTransform>());
            for (int i = 0; i < 3; i++) tools[i].Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0), new Vector2(28 + i * 140, 100), new Vector2(128, 54));
            var pgn = Ui.Button(t, "Pgn", "Copy PGN", Ui.ButtonKind.Ghost, CopyPgn, 18);
            pgn.GetComponent<RectTransform>().Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0), new Vector2(28, 30), new Vector2(194, 50));
            var menu = Ui.Button(t, "Menu", "Main menu", Ui.ButtonKind.Ghost, LeaveToMenu, 18);
            menu.GetComponent<RectTransform>().Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0), new Vector2(234, 30), new Vector2(198, 50));
        }

        UnityEngine.UI.Text CapRow(Transform t, string side, float y, out RectTransform icons)
        {
            var label = Ui.Label(t, "Cap" + side, side, Theme.Body, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            label.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0, 0), new Vector2(28, y), new Vector2(80, 40));
            icons = Ui.Rect("Icons" + side, t).Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0, 0), new Vector2(110, y), new Vector2(-200, 40));
            var diff = Ui.Label(t, "Diff" + side, "", Theme.BodyBold, 18, Theme.Text, TextAnchor.MiddleRight);
            diff.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 0), new Vector2(1, 0), new Vector2(-28, y), new Vector2(60, 40));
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
            else { status.text = playerTurn ? "Your move" : "Opponent thinking…"; status.color = Theme.White; }
            if (!check || over) status.color = Theme.White;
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
            int rows = (h.Count + 1) / 2, first = Mathf.Max(0, rows - 16);
            for (int r = first; r < rows; r++)
            {
                string w = h[r * 2].San, bl = r * 2 + 1 < h.Count ? h[r * 2 + 1].San : "";
                bool lastW = r * 2 == h.Count - 1, lastB = r * 2 + 1 == h.Count - 1;
                sb.Append($"<color=#8b8e94>{r + 1}.</color>  ");
                sb.Append(lastW ? $"<b><color=#f6f2ea>{w}</color></b>" : w);
                sb.Append(new string(' ', Mathf.Max(2, 10 - w.Length)));
                sb.Append(lastB ? $"<b><color=#f6f2ea>{bl}</color></b>" : bl);
                sb.Append('\n');
            }
            moves.text = h.Count == 0 ? "<color=#8b8e94>Make your first move</color>" : sb.ToString();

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
                img.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(i * 22, 0), new Vector2(40, 40));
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
