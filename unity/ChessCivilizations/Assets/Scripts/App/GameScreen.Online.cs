// Match screen, online (MatchMode.Online): the server's match (web: src/online/OnlineMatch.ts).
// The server's committed move list is the truth. The player's move is shown at once and sent; the
// server's state either confirms it, adds the opponent's reply, or (on a rejection or a gap) the
// board is rebuilt from the server's moves. Clocks are the server's, counted down locally from the
// moment the state arrived. Resign, draw offers, claims and the rematch are server commands; the
// result (and, for a rated game, the MMR change and the ranked rewards) comes from the server.
using System.Collections.Generic;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class GameScreen
    {
        MatchView ov;
        NetClient net;
        float ovAt;
        bool moveInFlight, oppOnline = true, drawAsked, onlineStarted;
        string onlineReason;
        bool Online => mode == MatchMode.Online;

        void OnlineSetup()
        {
            ov = Net.Live;
            net = Net.Client;
            ovAt = Time.unscaledTime;
            playerSide = ov?.You ?? Side.White;
            playerCiv = Store.Profile.Civ;
            var opp = ov?.OpponentInfo;
            aiCiv = opp?.CivEnum ?? (playerCiv == Civ.Roman ? Civ.Turkish : Civ.Roman);
            oppOnline = opp?.Online ?? true;
            startFen = ov?.StartFen ?? ChessBoard.StartFen;
            clocked = true;   // the server's clocks under the flags
            net.State += OnOnlineState;
            net.Presence += OnPresence;
            net.StatusChanged += OnNetStatus;
            net.Welcome += OnNetWelcome;
            Net.Connect();
        }

        void OnlineLeave()
        {
            if (net == null) return;
            net.State -= OnOnlineState;
            net.Presence -= OnPresence;
            net.StatusChanged -= OnNetStatus;
            net.Welcome -= OnNetWelcome;
        }

        string OpponentName => ov?.OpponentInfo?.Name ?? Lang.T("Opponent");

        /// <summary>Builds the board from the server's moves (start, a rejected move, a gap, a reconnect).</summary>
        void OnlineRebuild()
        {
            session++;
            CancelThinking();
            timeline = new MoveTimeline(playerSide, ov.StartFen, false);
            board = timeline.Board;
            foreach (var m in ov.Moves) if (PlayUci(m.uci) == null) break;
            timeline.ClearRedo();
            view.SetPosition(board);
            if (!onlineStarted)
            {
                onlineStarted = true;
                over = false; overReason = GameOverReason.None; winner = null; timedOut = false;
                view.SetBottom(playerSide);
                PlaceBanners();
                if (!ov.Finished) Sfx.Play(SoundName.GameStart);
            }
            AfterMove();
            if (ov.Finished) OnlineOver();
        }

        PlayedMove PlayUci(string uci)
        {
            if (string.IsNullOrEmpty(uci) || uci.Length < 4) return null;
            return timeline.Play(Sq.Parse(uci.Substring(0, 2)), Sq.Parse(uci.Substring(2, 2)), uci.Length > 4 ? PromoOf(uci[4]) : PieceType.None);
        }

        /// <summary>The player's move went on the board: send it with the version it was made on.</summary>
        async void SendMove(PlayedMove pm)
        {
            moveInFlight = true;
            var fields = new Dictionary<string, object> { ["matchId"] = ov.Id, ["version"] = ov.Version, ["from"] = Sq.Name(pm.Move.From), ["to"] = Sq.Name(pm.Move.To) };
            if (pm.PromotionType != PieceType.None) fields["promotion"] = PromoChar(pm.PromotionType).ToString();
            var ack = await net.Send("match.move", fields);
            if (root == null || !Online) return;
            moveInFlight = false;
            if (!ack.Ok)
            {
                // the server's state (returned with the rejection) wins; without it, ask for it
                Rejected(ack.Error);
                if (ack.Match != null) ApplyOnline(ack.Match, true);
                else Resync();
            }
            Refresh();
        }

        async void Resync()
        {
            var a = await net.Send("match.sync", new Dictionary<string, object> { ["matchId"] = ov.Id });
            if (root != null && a.Ok && a.Match != null) ApplyOnline(a.Match, true);
        }

        void Rejected(string error)
        {
            Sfx.Play(SoundName.Illegal);
            app.Toast(Net.MatchError(error ?? "other"));
        }

        async void Command(string type, Dictionary<string, object> extra = null, bool versioned = true)
        {
            var fields = new Dictionary<string, object> { ["matchId"] = ov.Id };
            if (versioned) fields["version"] = ov.Version;
            if (extra != null) foreach (var kv in extra) fields[kv.Key] = kv.Value;
            var ack = await net.Send(type, fields);
            if (root == null) return;
            if (!ack.Ok && ack.Error != null) Rejected(ack.Error);
            Refresh();
        }

        // ───────── server events ─────────
        void OnOnlineState(MatchView v)
        {
            if (root == null || ov == null) return;
            ApplyOnline(v, false);
        }

        void OnPresence(string matchId, bool online)
        {
            if (root == null || ov == null || matchId != ov.Id) return;
            oppOnline = online;
            if (!over) Notice(Lang.T(online ? "Opponent connected" : "Your opponent is disconnected – their clock is running."));
        }

        void OnNetStatus(NetStatus s)
        {
            if (root == null) return;
            if (s == NetStatus.Reconnecting && !over) Notice(Lang.T("Connection lost – reconnecting… Your clock keeps running."));
        }

        /// <summary>Back online: ask for the match (the server keeps it; we may have missed moves).</summary>
        void OnNetWelcome(PlayerInfo me, MatchView m, string queued, OnlineRating rating)
        {
            if (root == null || ov == null) return;
            if (m != null && m.Id == ov.Id) ApplyOnline(m, true);
            else Resync();
        }

        /// <summary>Mirrors a committed server state onto the board.</summary>
        void ApplyOnline(MatchView v, bool force)
        {
            if (v.Id != ov.Id)
            {
                // the rematch started (its state can arrive before the old match's nextMatchId)
                if (v.Id == ov.NextMatchId || (v.Active && ov.Finished && (v.Creator?.Id == ov.Creator?.Id || v.Creator?.Id == ov.Opponent?.Id))) Enter(v);
                return;
            }
            if (!force && v.Version < ov.Version) return;   // an older push arriving late
            bool wasFinished = ov.Finished;
            ov = v;
            ovAt = Time.unscaledTime;
            var opp = v.OpponentInfo;
            if (opp != null) oppOnline = opp.Online;

            var local = board.History.Select(h => h.Move.Uci).ToList();
            var server = v.Moves.Select(m => m.uci).ToList();
            switch (OnlineSync.Compare(local, server, moveInFlight))
            {
                case SyncStep.Same:
                case SyncStep.KeepPending:
                    Refresh();
                    break;
                case SyncStep.OneMore:
                    if (timeline.Reviewing) ReturnToMatch();
                    var pm = PlayUci(server[server.Count - 1]);
                    if (pm != null) Applied(pm, pm.Side == playerSide);
                    else OnlineRebuild();
                    break;
                default:
                    OnlineRebuild();
                    break;
            }

            if (v.Finished && !wasFinished) OnlineOver();
            else if (!v.Finished) DrawOfferPrompt();
            if (!string.IsNullOrEmpty(v.NextMatchId) && v.NextMatchId != ov.Id) FollowRematch(v.NextMatchId);
            if (over && resultDialog != null) UpdateRematchButton();
        }

        void Enter(MatchView v)
        {
            Net.Live = v;
            app.Mode = MatchMode.Online;
            app.Show(ScreenId.Game);
        }

        bool following;
        async void FollowRematch(string id)
        {
            if (following) return;
            following = true;
            var a = await net.Send("match.sync", new Dictionary<string, object> { ["matchId"] = id });
            if (root != null && a.Ok && a.Match != null) Enter(a.Match);
            following = false;
        }

        // ───────── draw offers, claims, resign ─────────
        Side OppSide => Piece.Other(playerSide);
        bool OfferedByMe => ov.DrawOffer == playerSide;
        bool OfferedToMe => ov.DrawOffer == OppSide;

        void DrawOfferPrompt()
        {
            if (!OfferedToMe) { drawAsked = false; return; }
            if (drawAsked || over) return;
            drawAsked = true;
            var d = app.OpenModal(640, 290);
            var k = Ui.Label(d, "Kicker", Ui.Spaced(Lang.Upper(OpponentName), 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -34, 500, 24, 0.5f, 1);
            var t = Ui.Label(d, "Message", Lang.T("Your opponent offers a draw."), Theme.Name, 26, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.Fill(36, 60, 36, 110);
            var no = Win.Plate(d, "Decline", Lang.T("Decline"), false, () => { app.CloseModal(); Command("match.declineDraw"); });
            no.GetComponent<RectTransform>().At(-120, 40, 210, 62, 0.5f, 0);
            var ok = Win.Plate(d, "Accept", Lang.T("Accept"), true, () => { app.CloseModal(); Command("match.acceptDraw"); });
            ok.GetComponent<RectTransform>().At(120, 40, 210, 62, 0.5f, 0);
        }

        void DrawButton()
        {
            if (over || !ov.Active) return;
            if (OfferedToMe) Command("match.acceptDraw");
            else if (!OfferedByMe) { Command("match.offerDraw"); app.Toast(Lang.T("Draw offered – waiting for your opponent.")); }
        }

        void Resign()
        {
            if (over || !ov.Active) return;
            app.Confirm(Lang.T("Resign this game?"), Lang.T("Resign"), () => Command("match.resign"));
        }

        /// <summary>Draw claims the server allows now (on the player's turn).</summary>
        List<string> OnlineClaims() => PlayerTurn() ? ov.Claims.Where(c => c == "threefold_repetition" || c == "fifty_moves").ToList() : new List<string>();

        void Claim(string claim) => Command("match.claimDraw", new Dictionary<string, object> { ["claim"] = claim });

        // ───────── clocks ─────────
        void TickOnlineClock()
        {
            if (ov == null) return;
            float since = (Time.unscaledTime - ovAt) * 1000;
            float Left(Side s) => Mathf.Max(0, ov.ClockOf(s) - (ov.Running == s && ov.Active ? since : 0)) / 1000f;
            var opp = OppSide;
            playerClock.text = ClockText(Left(playerSide));
            aiClock.text = ClockText(Left(opp));
            playerClock.color = ov.Active && ov.Running == playerSide ? (Left(playerSide) < 10 ? Theme.Danger : Win.GoldHi) : Win.Ivory;
            aiClock.color = ov.Active && ov.Running == opp ? (Left(opp) < 10 ? Theme.Danger : Win.GoldHi) : Win.Ivory;
            // a flag fall is the server's to decide: ask for the state when a clock reaches zero
            if (ov.Active && ov.Running != null && Left(ov.Running.Value) <= 0 && Time.unscaledTime - lastFlagSync > 2) { lastFlagSync = Time.unscaledTime; Resync(); }
        }
        float lastFlagSync = -10;

        // ───────── the result ─────────
        static GameOverReason ReasonOf(string r) => r switch
        {
            "checkmate" => GameOverReason.Checkmate,
            "stalemate" => GameOverReason.Stalemate,
            "insufficient_material" => GameOverReason.InsufficientMaterial,
            "fivefold_repetition" => GameOverReason.FivefoldRepetition,
            "seventyfive_moves" => GameOverReason.SeventyFiveMoves,
            "threefold_repetition" => GameOverReason.ThreefoldRepetition,
            "fifty_moves" => GameOverReason.FiftyMoves,
            _ => GameOverReason.None,
        };

        string OnlineReasonText() => onlineReason switch
        {
            "timeout" => Lang.T("Time out"),
            "timeout_insufficient" => Lang.T("Time out · insufficient material"),
            "resignation" => Lang.T("Resignation"),
            "agreement" => Lang.T("Draw agreed"),
            _ => null,
        };

        /// <summary>The server finished the match: the result, the ranked rewards (rated games), the dialog.</summary>
        void OnlineOver()
        {
            if (over) return;
            over = true;
            onlineReason = ov.Reason ?? "agreement";
            overReason = ReasonOf(onlineReason);
            winner = ov.Winner;
            CancelThinking();
            ReturnToMatch();
            app.CloseModal();
            var you = ov.You ?? playerSide;
            var outcome = OnlineSync.OutcomeFor(ov.Result, you);
            Report report = null;
            var ev = OnlineSync.RankedEvent(ov, Looks.CivsOf(Store.Profile.look));
            if (ev != null)
            {
                var o = ov.OpponentInfo;
                var record = new MatchRecord
                {
                    mode = "ranked", outcome = outcome == Outcome.Victory ? "victory" : outcome == Outcome.Defeat ? "defeat" : "draw",
                    reason = onlineReason, opponentCiv = (int)(o?.CivEnum ?? aiCiv), opponentName = o?.Name ?? "", color = (int)you,
                    moves = (ov.Moves.Count + 1) / 2,
                };
                report = Store.Profile.Apply(ev, record);
                Store.SaveProfile();
                if (ov.MyRating != null) Net.Rating = ov.MyRating;
            }
            Refresh();
            Sfx.Play(outcome == Outcome.Victory ? SoundName.Victory : outcome == Outcome.Defeat ? SoundName.Defeat : SoundName.Draw);
            app.StartCoroutine(OnlineResultLater(outcome, report));
        }

        RectTransform resultDialog;
        UnityEngine.UI.Button rematchBtn;

        System.Collections.IEnumerator OnlineResultLater(Outcome outcome, Report report)
        {
            yield return new WaitForSeconds(0.9f);
            if (root == null) yield break;
            var d = app.OpenModal(720, 720);
            resultDialog = d;
            var winSide = winner ?? playerSide;
            var winCiv = winSide == playerSide ? playerCiv : aiCiv;
            var glow = Ui.Image(d, "Glow", Theme.Hex(Catalog.Get(winCiv).Primary, 0.5f), Theme.Circle);
            glow.rectTransform.At(0, -140, 280, 240, 0.5f, 1);
            var king = Ui.Picture(d, "King", Theme.Piece(pieceSet, winSide, PieceType.King));
            king.rectTransform.At(0, -24, 210, 210, 0.5f, 1);
            var title = Ui.Label(d, "Title", Lang.Upper(Lang.T(outcome == Outcome.Victory ? "Victory" : outcome == Outcome.Defeat ? "Defeat" : "Draw")), Theme.Display, 60, outcome == Outcome.Victory ? Theme.Gold : Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -270, 660, 76, 0.5f, 1);
            var reason = Ui.Label(d, "Reason", Lang.Upper(ReasonText()) + "   ·   " + Lang.F("Total moves: {0}", (ov.Moves.Count + 1) / 2), Theme.BodyBold, 20, Theme.Text, TextAnchor.MiddleCenter);
            reason.rectTransform.At(0, -330, 660, 30, 0.5f, 1);

            var lines = new List<string>();
            if (!ov.Rated) lines.Add(Lang.T("Private room · unrated"));
            else if (ov.RatingAborted) lines.Add(Lang.T("Aborted before both sides moved: no rating change, no rewards."));
            else if (!ov.HasRating) lines.Add(Lang.T("Waiting for the server's result…"));
            else
            {
                int before = playerSide == Side.White ? ov.WBefore : ov.BBefore, after = playerSide == Side.White ? ov.WAfter : ov.BAfter;
                int delta = after - before;
                lines.Add($"<b>MMR {after}</b>  <color={(delta >= 0 ? "#9fd28a" : "#ff8a80")}>({(delta >= 0 ? "+" : "")}{delta})</color>");
            }
            if (report != null && !report.Duplicate)
            {
                foreach (var l in report.Points) lines.Add(Lang.F("+{0} game points", l.Amount) + $"  <color=#bfae92>· {Lang.T("Vs players")}</color>");
                foreach (var a in report.Awards) lines.Add($"<color=#e2c27e>★</color> {a.Achievement.Name}{(a.Achievement.Tiers.Length > 1 ? " " + Roman(a.Tier + 1) : "")}  <color=#bfae92>+{a.Points} {Lang.T("achievement points")}</color>");
                if (report.LevelAfter > report.LevelBefore) lines.Add($"<color=#e2c27e>{Lang.F("Level up! Level {0}", report.LevelAfter)}</color>");
                foreach (var c in report.Unlocked) lines.Add($"<color=#e2c27e>{Lang.F("Unlocked: civilization {0}", Lang.T(c == CosmeticCategory.Board ? "boards" : c == CosmeticCategory.Hall ? "halls" : "piece sets"))}</color>");
            }
            else if (report != null) lines.Add(Lang.T("Already counted – rewards are given once per game."));
            var t = Ui.Label(d, "Rewards", string.Join("\n", lines), Theme.Name, 21, Theme.Hex("#e6d6b8"), TextAnchor.UpperCenter);
            t.rectTransform.At(0, -376, 640, 200, 0.5f, 1);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.lineSpacing = 1.15f;

            rematchBtn = Ui.Button(d, "Rematch", Lang.T("Rematch"), Ui.ButtonKind.Primary, () => Command("match.rematch", null, false));
            rematchBtn.GetComponent<RectTransform>().At(-150, 110, 270, 60, 0.5f, 0);
            var board = Ui.Button(d, "Board", Lang.T("Return to match"), Ui.ButtonKind.Secondary, app.CloseModal);
            board.GetComponent<RectTransform>().At(150, 110, 270, 60, 0.5f, 0);
            var menu = Ui.Button(d, "Menu", Lang.T("Main menu"), Ui.ButtonKind.Ghost, () => app.Show(ScreenId.Menu));
            menu.GetComponent<RectTransform>().At(CanAnalyse ? -150 : 0, 36, 220, 54, 0.5f, 0);
            if (CanAnalyse)
            {
                var an = Ui.Button(d, "Analyse", Lang.T("Analyse the game"), Ui.ButtonKind.Quiet, OpenAnalysis);
                an.GetComponent<RectTransform>().At(150, 36, 270, 54, 0.5f, 0);
            }
            UpdateRematchButton();
        }

        void UpdateRematchButton()
        {
            if (rematchBtn == null) return;
            rematchBtn.interactable = !ov.RematchYou && string.IsNullOrEmpty(ov.NextMatchId);
            rematchBtn.SetLabel(Lang.T(ov.RematchYou ? "Waiting for opponent…" : ov.RematchOpponent ? "Accept rematch" : "Rematch"));
        }
    }
}
