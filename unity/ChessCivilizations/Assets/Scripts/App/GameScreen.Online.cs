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
        /// <summary>Watching someone else's game: read only, a few seconds behind, white at the bottom.</summary>
        bool Spectating => Online && ov != null && ov.Spectating;
        /// <summary>The bottom side's name: the profile's, or (watching) white's player.</summary>
        string BottomName => Spectating ? ov.Seat(Side.White)?.Name ?? Lang.T("White") : Store.Profile.DisplayName.Length > 0 ? Store.Profile.DisplayName : Lang.T("You");

        void OnlineSetup()
        {
            ov = Net.Live;
            net = Net.Client;
            ovAt = Time.unscaledTime;
            playerSide = ov?.You ?? Side.White;
            playerCiv = ov != null && ov.Spectating ? ov.Seat(Side.White)?.CivEnum ?? Civ.Turkish : Store.Profile.Civ;
            var opp = ov?.OpponentInfo;
            aiCiv = opp?.CivEnum ?? (playerCiv == Civ.Roman ? Civ.Turkish : Civ.Roman);
            oppOnline = opp?.Online ?? true;
            claimAt = ov != null && ov.HasAbandon ? ovAt + (ov.AbandonClaimAt - ov.ServerNow) / 1000f : -1;
            claimShown = -2;
            startFen = ov?.StartFen ?? ChessBoard.StartFen;
            clocked = true;   // the server's clocks under the flags
            net.State += OnOnlineState;
            net.Presence += OnPresence;
            net.Away += OnAway;
            net.Phrase += OnPhrase;
            net.Spectators += OnSpectators;
            net.WatchEnd += OnWatchEnd;
            net.StatusChanged += OnNetStatus;
            net.Welcome += OnNetWelcome;
            Net.Connect();
        }

        void OnlineLeave()
        {
            if (net == null) return;
            net.State -= OnOnlineState;
            net.Presence -= OnPresence;
            net.Away -= OnAway;
            net.Phrase -= OnPhrase;
            net.Spectators -= OnSpectators;
            net.WatchEnd -= OnWatchEnd;
            net.StatusChanged -= OnNetStatus;
            net.Welcome -= OnNetWelcome;
            // leaving a watched game (not for its rematch, which opens this screen again): the server is told
            if (Spectating && !(Net.Live != null && Net.Live.Spectating && Net.Live.Id != ov.Id))
            {
                _ = net.Send("match.unwatch", new Dictionary<string, object> { ["matchId"] = ov.Id });
                Net.Live = null;
                Net.WatchCode = Net.WatchFriend = null;
            }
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
                if (Spectating) BuildWatchStrip();
                else BuildClaimBar();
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
            var fields = new Dictionary<string, object> { ["matchId"] = ov.Id, ["version"] = ov.Version, ["from"] = Sq.Name(pm.Move.From), ["to"] = Sq.Name(pm.Move.To),
                // how long the player thought here: the server gives the network's share of the clock time back (capped)
                ["elapsedMs"] = Mathf.Max(0, Mathf.RoundToInt((Time.realtimeSinceStartup - turnSince) * 1000)) };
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
            if (online) claimAt = -1;
            if (!over) Notice(Lang.T(online ? "Opponent connected" : "Your opponent is disconnected – their clock is running."));
        }

        // ───────── quick phrases (web: UIManager sayPhrase / showBubble) ─────────
        RectTransform phrasePop;
        readonly List<UnityEngine.UI.Button> phraseOpts = new List<UnityEngine.UI.Button>();
        float phraseReadyAt;
        readonly int[] bubbleIds = new int[2];

        /// <summary>The picker: the eight phrases on two columns in a dark panel at `pos` (top-right anchored to `parent`).</summary>
        void BuildPhrasePop(RectTransform parent, Vector2 pos, float itemW, float itemH, int size, bool upward)
        {
            phraseOpts.Clear();
            int rows = (QuickPhrases.Ids.Length + 1) / 2;
            float w = 2 * itemW + 30, h = rows * (itemH + 8) + 16;
            phrasePop = Ui.Panel(parent, "PhraseMenu", Theme.Hex("#241912", 0.98f)).rectTransform;
            phrasePop.At(pos.x, pos.y + (upward ? h : 0), w, h, 1, 1);
            for (int i = 0; i < QuickPhrases.Ids.Length; i++)
            {
                string id = QuickPhrases.Ids[i];
                var b = Win.Plate(phrasePop, "Phrase_" + id, QuickPhrases.Text(id), false, () => Say(id), size);
                b.GetComponent<RectTransform>().At(10 + (i % 2) * (itemW + 10), -10 - (i / 2) * (itemH + 8), itemW, itemH, 0, 1);
                phraseOpts.Add(b);
            }
            phrasePop.gameObject.SetActive(false);
        }

        void TogglePhrases()
        {
            if (phrasePop == null) return;
            bool open = !phrasePop.gameObject.activeSelf;
            phrasePop.gameObject.SetActive(open);
            if (open) { phrasePop.SetAsLastSibling(); PaintPhraseOpts(); }
        }

        void PaintPhraseOpts()
        {
            bool ready = Time.unscaledTime >= phraseReadyAt && (VsAi || net != null && net.Status == NetStatus.Online);
            foreach (var b in phraseOpts) if (b != null) b.interactable = ready;
        }

        /// <summary>Sends a phrase id (never text) and shows it by your own banner; then the picker waits out the gap.</summary>
        void Say(string id)
        {
            if (phrasePop != null) phrasePop.gameObject.SetActive(false);
            if (VsAi)
            {
                if (Time.unscaledTime < phraseReadyAt) return;
                phraseReadyAt = Time.unscaledTime + QuickPhrases.GapSeconds;
                ShowBubble(false, id);
                app.StartCoroutine(AnswerLater(AiPhrases.Reply(id, over, over && winner == Piece.Other(playerSide)), ++aiAnswer));
                return;
            }
            if (!Online || ov == null || Time.unscaledTime < phraseReadyAt || net.Status != NetStatus.Online) return;
            phraseReadyAt = Time.unscaledTime + QuickPhrases.GapSeconds;
            _ = net.Send("match.say", new Dictionary<string, object> { ["matchId"] = ov.Id, ["phrase"] = id });
            ShowBubble(false, id);
        }

        /// <summary>The player can use the quick phrases: online with the opponent, and against the computer.</summary>
        bool CanTalk => Online ? !Spectating : VsAi;
        int aiAnswer;

        /// <summary>The computer takes a moment, then answers; a newer phrase replaces an answer still to come.</summary>
        System.Collections.IEnumerator AnswerLater(string id, int my)
        {
            yield return new WaitForSeconds(1.1f);
            if (root != null && my == aiAnswer && Store.Settings.opponentPhrases) ShowBubble(true, id);
        }

        void OnPhrase(string matchId, string id)
        {
            if (root == null || ov == null || matchId != ov.Id || !Store.Settings.opponentPhrases) return;
            ShowBubble(true, id);
        }

        /// <summary>The phrase in a speech bubble that comes out of that side's portrait, for four seconds, in this game's
        /// language: to the right of the portrait on a phone's strip, under it on the desktop's cloth.</summary>
        void ShowBubble(bool ai, string id)
        {
            var banner = ai ? aiBanner : playerBanner;
            if (banner == null) return;
            if (!Compact && banner.Find("Cloth") is RectTransform cloth) banner = cloth;
            var portrait = banner.Find("Portrait") as RectTransform;
            var rt = banner.Find("Bubble") as RectTransform;
            UnityEngine.UI.Text label;
            if (rt == null) rt = PlayerFrame.Bubble(banner, !Compact, Compact ? 26 : 20, out label);
            else label = rt.Find("Text").GetComponent<UnityEngine.UI.Text>();
            label.text = AiPhrases.Text(id);
            float w = Mathf.Clamp(label.preferredWidth + 48, 110, Compact ? 290 : 240);
            if (Compact)
            {
                // over the name lines, level with the face; the clock and the rank stay in view
                float px = portrait != null ? portrait.anchoredPosition.x + portrait.sizeDelta.x : 120;
                rt.At(px + 22, stripH >= 118 ? 18 : 0, w, 62, 0, 0.5f);
            }
            else rt.At(0, -72 - 210 - 14, w, 46, 0.5f, 1);
            rt.SetAsLastSibling();
            rt.gameObject.SetActive(true);
            int k = ai ? 0 : 1, my = ++bubbleIds[k];
            app.StartCoroutine(PopBubble(rt, k, my));
        }

        /// <summary>The bubble grows out of the portrait, stays and goes.</summary>
        System.Collections.IEnumerator PopBubble(RectTransform rt, int k, int id)
        {
            // it grows from its tail: scaled about the edge the tail is on
            rt.pivot = Compact ? new Vector2(0, 0.5f) : new Vector2(0.5f, 1);
            for (float t = 0; t < 1; t += Time.unscaledDeltaTime / 0.18f)
            {
                if (rt == null || bubbleIds[k] != id) yield break;
                float e = 1 - (1 - t) * (1 - t) * (1 - t);
                rt.localScale = Vector3.one * Mathf.Lerp(0.3f, 1, e);
                yield return null;
            }
            if (rt == null) yield break;
            rt.localScale = Vector3.one;
            yield return new WaitForSeconds(4f);
            if (rt != null && bubbleIds[k] == id) rt.gameObject.SetActive(false);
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
            // a spectator simply watches again (the server forgets spectators when it restarts)
            if (Spectating) 
            {
                if (Net.WatchFriend != null) _ = net.Send("friend.watch", new Dictionary<string, object> { ["playerId"] = Net.WatchFriend });
                else if (Net.WatchCode != null) _ = net.Send("match.watch", new Dictionary<string, object> { ["code"] = Net.WatchCode });
                return;
            }
            if (m != null && m.Id == ov.Id) ApplyOnline(m, true);
            else Resync();
        }

        /// <summary>Mirrors a committed server state onto the board.</summary>
        void ApplyOnline(MatchView v, bool force)
        {
            if (v.Id != ov.Id)
            {
                // watching: the server moves spectators into the players' rematch
                if (Spectating) { if (v.Spectating) { app.Toast(Lang.T("The players started a rematch.")); Enter(v); } return; }
                // the rematch started (its state can arrive before the old match's nextMatchId)
                if (v.Id == ov.NextMatchId || (v.Active && ov.Finished && (v.Creator?.Id == ov.Creator?.Id || v.Creator?.Id == ov.Opponent?.Id))) Enter(v);
                return;
            }
            if (!force && v.Version < ov.Version) return;   // an older push arriving late
            bool wasFinished = ov.Finished;
            // the own draw offer is gone and the game goes on: turned down, or the opponent played on
            bool refused = !Spectating && ov.DrawOffer == playerSide && v.DrawOffer == null && v.Active && (v.Moves.Count == ov.Moves.Count || v.Turn == playerSide);
            ov = v;
            ovAt = Time.unscaledTime;
            var opp = v.OpponentInfo;
            if (opp != null) oppOnline = opp.Online;
            claimAt = v.HasAbandon ? ovAt + (v.AbandonClaimAt - v.ServerNow) / 1000f : oppOnline ? -1 : claimAt;
            TrackTurn(v);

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
            if (refused) app.Toast(Lang.T("Your opponent did not accept the draw."));
            if (!Spectating && !string.IsNullOrEmpty(v.NextMatchId) && v.NextMatchId != ov.Id) FollowRematch(v.NextMatchId);
            RefreshWatch();
            if (over && resultDialog != null) UpdateRematchButton();
            else if (over && !Spectating && v.RematchOpponent && !v.RematchYou && openResult != null && rematchTold != v.Id)
            {
                // asked while the player looks at the board: say so once, with the way back to the window that answers it
                rematchTold = v.Id;
                app.Toast(Lang.T("Your opponent wants a rematch."), Lang.T("Result"), openResult);
            }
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
            if (Spectating) return;
            if (!OfferedToMe) { drawAsked = false; return; }
            if (drawAsked || over) return;
            drawAsked = true;
            if (Compact)
            {
                var pd = PDialog.Open(app);
                float py = PDialog.Kicker(pd, OpponentName, -28);
                py = PDialog.Text(pd, "Message", Lang.T("Your opponent offers a draw."), py - 4, 26, Win.Ivory);
                py = PDialog.Row(pd, py - 10, (Lang.T("Decline"), false, () => { app.CloseModal(); Command("match.declineDraw"); }),
                    (Lang.T("Accept"), true, () => { app.CloseModal(); Command("match.acceptDraw"); }));
                PDialog.Finish(pd, py);
                return;
            }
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

        // ───────── fairness: thinking time for lag compensation, a vanished opponent ─────────
        float turnSince;
        int turnPly = -1;
        /// <summary>While the opponent is gone: from when (Time.unscaledTime) the game can be claimed; -1 otherwise.</summary>
        float claimAt = -1;
        RectTransform claimBar;
        UnityEngine.UI.Text claimText;
        GameObject claimButtons;
        int claimShown = -2;

        /// <summary>Notes when a new turn of this player began on this device.</summary>
        void TrackTurn(MatchView v)
        {
            if (v.Active && v.You != null && v.Turn == v.You && v.Moves.Count != turnPly) { turnPly = v.Moves.Count; turnSince = Time.realtimeSinceStartup; }
        }

        void OnAway(string matchId, long at, long serverNow)
        {
            if (root == null || ov == null || matchId != ov.Id) return;
            claimAt = Time.unscaledTime + (at - serverNow) / 1000f;
        }

        /// <summary>Seconds until the game against a disconnected opponent can be claimed (0: now); -1 when there is nothing to claim.</summary>
        float ClaimIn => Spectating || ov == null || !ov.Active || over || oppOnline || claimAt < 0 ? -1 : Mathf.Max(0, claimAt - Time.unscaledTime);

        /// <summary>A bar over the board while the opponent is gone: a countdown, then Claim the win / Call it a draw.</summary>
        void BuildClaimBar()
        {
            var bg = Ui.Image(Compact ? column : root, "ClaimBar", Theme.Hex("#2e140e", 0.95f), Theme.Rounded);
            var rim = bg.gameObject.AddComponent<UnityEngine.UI.Outline>();
            rim.effectColor = Theme.Hex("#9c4a34"); rim.effectDistance = new Vector2(1, -1);
            claimBar = bg.rectTransform;
            // phone: under the status lines in the side column; desktop: one row in the board frame's top margin, above rank 8
            float w = Compact ? ColW - 16 : 600, h = Compact ? 150 : 40;
            if (Compact) claimBar.At(8, -StripH - 84, w, h, 0, 1);
            else claimBar.At(0, -97, w, h, 0.5f, 1);
            claimText = Ui.Label(bg.transform, "Text", "", Theme.Name, Compact ? 22 : 16, Theme.Hex("#ffe2d6"), TextAnchor.MiddleCenter);
            claimText.horizontalOverflow = HorizontalWrapMode.Wrap;
            claimText.resizeTextForBestFit = true; claimText.resizeTextMinSize = 12; claimText.resizeTextMaxSize = Compact ? 22 : 16;
            var row = Ui.Rect("Buttons", bg.transform);
            claimButtons = row.gameObject;
            float bw = Compact ? 300 : 140, bh = Compact ? 64 : 32;
            var win = Win.Plate(row, "ClaimWin", Lang.T("Claim the win"), Compact,  // the gold plate's label is unreadable at the desktop row's size
                () => Command("match.claimAbandon", new Dictionary<string, object> { ["outcome"] = "win" }), Compact ? 17 : 13);
            var draw = Win.Plate(row, "ClaimDraw", Lang.T("Call it a draw"), false, () => Command("match.claimAbandon", new Dictionary<string, object> { ["outcome"] = "draw" }), Compact ? 17 : 13);
            if (Compact)
            {
                claimText.rectTransform.At(0, -10, w - 32, 50, 0.5f, 1);
                row.At(0, 10, w, 70, 0.5f, 0);
                win.GetComponent<RectTransform>().At(-8, 0, bw, bh, 1, 0.5f);
                draw.GetComponent<RectTransform>().At(8, 0, bw, bh, 0, 0.5f);
                ((RectTransform)win.transform).anchorMin = ((RectTransform)win.transform).anchorMax = new Vector2(0.5f, 0.5f);
                ((RectTransform)draw.transform).anchorMin = ((RectTransform)draw.transform).anchorMax = new Vector2(0.5f, 0.5f);
            }
            else
            {
                claimText.rectTransform.Fill(16, 0, 16, 0);
                row.At(-6, 0, bw * 2 + 8, bh, 1, 0.5f);
                win.GetComponent<RectTransform>().At(0, 0, bw, bh, 0, 0.5f);
                draw.GetComponent<RectTransform>().At(0, 0, bw, bh, 1, 0.5f);
            }
            claimBar.gameObject.SetActive(false);
        }

        void TickClaim()
        {
            if (claimBar == null) return;
            float wait = ClaimIn;
            int shown = wait < 0 ? -1 : Mathf.CeilToInt(wait);
            if (shown == claimShown) return;
            claimShown = shown;
            claimBar.gameObject.SetActive(shown >= 0);
            if (shown < 0) return;
            claimBar.SetAsLastSibling();
            claimButtons.SetActive(shown == 0);
            // desktop: the text shares the row with the buttons once they show
            if (!Compact) claimText.rectTransform.Fill(16, 0, shown == 0 ? 16 + 2 * 140 + 8 + 12 : 16, 0);
            claimText.text = shown > 0 ? Lang.F("Your opponent is disconnected – you can claim the game in {0} s.", shown) : Lang.T("Your opponent has been gone for a while.");
        }

        // ───────── clocks ─────────
        void TickOnlineClock()
        {
            if (ov == null) return;
            TickClaim();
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
            "seventy_five_moves" or "seventyfive_moves" => GameOverReason.SeventyFiveMoves,
            "dead_position" => GameOverReason.DeadPosition,
            "threefold_repetition" => GameOverReason.ThreefoldRepetition,
            "fifty_moves" => GameOverReason.FiftyMoves,
            _ => GameOverReason.None,
        };

        string OnlineReasonText() => onlineReason switch
        {
            "timeout" => Lang.T("Time out"),
            "timeout_insufficient" => Lang.T("Time out · no mate possible"),
            "resignation" => Lang.T("Resignation"),
            "agreement" => Lang.T("Draw agreed"),
            "abandoned" => Lang.T("The opponent left the game"),
            "abandoned_draw" => Lang.T("Drawn: the opponent left the game"),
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
            var ev = Spectating ? null : OnlineSync.RankedEvent(ov, Looks.CivsOf(Store.Profile.look));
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
            Sfx.Play(Spectating ? (winner == null ? SoundName.Draw : SoundName.Victory) : outcome == Outcome.Victory ? SoundName.Victory : outcome == Outcome.Defeat ? SoundName.Defeat : SoundName.Draw);
            app.StartCoroutine(OnlineResultLater(outcome, report));
        }

        RectTransform resultDialog;
        UnityEngine.UI.Button rematchBtn;
        /// <summary>The match whose rematch request the player has been told about.</summary>
        string rematchTold;

        System.Collections.IEnumerator OnlineResultLater(Outcome outcome, Report report)
        {
            yield return new WaitForSeconds(0.9f);
            if (root == null) yield break;
            ShowResult(() => OnlineResult(outcome, report));
        }

        void OnlineResult(Outcome outcome, Report report)
        {
            if (Compact) { OnlineResultUpright(outcome, report); return; }
            var d = app.OpenModal(720, CanReport ? 1060 : 790);
            resultDialog = d;
            rematchPlate = false;
            float hy = ResultHead(d, (ov.Moves.Count + 1) / 2);

            var t = Ui.Label(d, "Rewards", string.Join("\n", OnlineResultLines(report)), Theme.Name, 21, Theme.Hex("#e6d6b8"), TextAnchor.UpperCenter);
            t.rectTransform.At(0, hy - 4, 640, CanReport ? 236 : 200, 0.5f, 1);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.lineSpacing = 1.15f;
            if (CanReport) SocialUi.RateOpponent(d, app, ov.OpponentInfo, ov.Id, ov.Moves.Count, -1060 + 180 + 46 + 12 + 206, false);

            rematchBtn = Ui.Button(d, "Rematch", Lang.T("Rematch"), Ui.ButtonKind.Primary, () => Command("match.rematch", null, false));
            rematchBtn.GetComponent<RectTransform>().At(-150, 110, 270, 60, 0.5f, 0);
            if (Spectating) { Object.Destroy(rematchBtn.gameObject); rematchBtn = null; }
            var board = Ui.Button(d, "Board", Lang.T("See the board"), Ui.ButtonKind.Secondary, app.CloseModal);
            board.GetComponent<RectTransform>().At(150, 110, 270, 60, 0.5f, 0);
            var menu = Ui.Button(d, "Menu", Lang.T("Main menu"), Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Menu));
            menu.GetComponent<RectTransform>().At(CanAnalyse ? -150 : 0, 36, 270, 54, 0.5f, 0);
            if (CanAnalyse)
            {
                var an = Ui.Button(d, "Analyse", Lang.T("Analyse the game"), Ui.ButtonKind.Secondary, OpenAnalysis);
                an.GetComponent<RectTransform>().At(150, 36, 270, 54, 0.5f, 0);
            }
            if (CanReport)
            {
                var rep = Ui.Button(d, "Report", Lang.T("Report or block"), Ui.ButtonKind.Quiet, ReportOpponent);
                rep.GetComponent<RectTransform>().At(0, 180, 300, 46, 0.5f, 0);
            }
            UpdateRematchButton();
        }

        /// <summary>A player (not a spectator) may report or block the opponent of a finished game.</summary>
        bool CanReport => !Spectating && ov != null && ov.Finished && ov.OpponentInfo != null && !string.IsNullOrEmpty(ov.OpponentInfo.Id);

        /// <summary>Opens the game in the account window's archive on its report step (reason, block too).</summary>
        void ReportOpponent()
        {
            if (!CanReport) return;
            AccountScreen.ReportMatch = ov.Id;
            AccountScreen.OpenTab = AccountScreen.Tab.Games;
            AccountScreen.BackTo = ScreenId.Menu;
            app.CloseModal();
            app.Show(ScreenId.Account);
        }

        /// <summary>Whether <see cref="rematchBtn"/> is a window plate (its label spaced capitals), not a regular button.</summary>
        bool rematchPlate;

        /// <summary>The online result window in the upright form (unity/PHONE-LAYOUT.md).</summary>
        void OnlineResultUpright(Outcome outcome, Report report)
        {
            var d = PDialog.Open(app);
            resultDialog = d;
            float y = ResultHead(d, (ov.Moves.Count + 1) / 2);
            y = PDialog.Text(d, "Rewards", string.Join("\n", OnlineResultLines(report)), y - 4, L.Small, Theme.Hex("#e6d6b8"), lineSpacing: 1.15f);
            if (CanReport) y = SocialUi.RateOpponent(d, app, ov.OpponentInfo, ov.Id, ov.Moves.Count, y - 2);
            y -= 8;
            if (Spectating) { rematchBtn = null; y = PDialog.Row(d, y, (Lang.T("See the board"), true, app.CloseModal)); }
            else
            {
                rematchBtn = PDialog.RowButtons(d, y, (Lang.T("Rematch"), true, () => Command("match.rematch", null, false)), (Lang.T("See the board"), false, app.CloseModal))[0];
                rematchPlate = true;
                y -= L.Touch + 12;
            }
            y = CanAnalyse
                ? PDialog.Row(d, y, (Lang.T("Main menu"), false, () => app.Show(ScreenId.Menu)), (Lang.T("Analyse the game"), false, OpenAnalysis))
                : PDialog.Row(d, y, (Lang.T("Main menu"), false, () => app.Show(ScreenId.Menu)));
            if (CanReport) y = PDialog.Row(d, y, (Lang.T("Report or block"), false, ReportOpponent));
            PDialog.Finish(d, y);
            UpdateRematchButton();
        }

        List<string> OnlineResultLines(Report report)
        {
            var lines = new List<string>();
            if (Spectating) lines.Add(Lang.T("The game you watched is over"));
            else if (!ov.Rated) lines.Add(Lang.T("Private room · unrated"));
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
                foreach (var l in report.Points) lines.Add(Lang.F(l.Amount == 1 ? "+{0} game point" : "+{0} game points", l.Amount) + $"  <color=#bfae92>· {Lang.T("Vs players")}</color>");
                foreach (var a in report.Awards) lines.Add($"<color=#e2c27e>★</color> {a.Achievement.Name}{(a.Achievement.Tiers.Length > 1 ? " " + Roman(a.Tier + 1) : "")}  <color=#bfae92>+{a.Points} {Lang.T("achievement points")}</color>");
                if (report.LevelAfter > report.LevelBefore) lines.Add($"<color=#e2c27e>{Lang.F("Level up! Level {0}", report.LevelAfter)}</color>");
                foreach (var t in MenuMusic.OpenedBy(Store.Profile.Civ, report.LevelBefore, report.LevelAfter)) lines.Add($"<color=#e2c27e>{Lang.F("New music: {0}", Lang.T(t.Name))}</color>");
                foreach (var c in report.Unlocked) lines.Add($"<color=#e2c27e>{Lang.F("Unlocked: civilization {0}", Lang.T(c == CosmeticCategory.Board ? "boards" : c == CosmeticCategory.Hall ? "halls" : "piece sets"))}</color>");
            }
            else if (report != null) lines.Add(Lang.T("Already counted – rewards are given once per game."));
            return lines;
        }

        // ───────── spectators (web: UIManager startWatching / refreshWatchers) ─────────
        UnityEngine.UI.Button watchToggleBtn;
        RectTransform watchChip;
        UnityEngine.UI.Text watchChipLabel;

        string WatchToggleLabel => Lang.T(ov != null && ov.HasWatch && !ov.WatchYouAllow ? "Allow spectators" : "Close to spectators");

        /// <summary>The match menu: players also copy the watch code and open / close the game to spectators.</summary>
        (string, UnityEngine.Events.UnityAction)[] MenuItems()
        {
            if (Spectating) return new (string, UnityEngine.Events.UnityAction)[] { (MusicLabel, SwitchMusic), (Lang.T("Copy PGN"), CopyPgn), (Lang.T("Main menu"), LeaveToMenu) };
            if (Online) return new (string, UnityEngine.Events.UnityAction)[] { (Lang.T("Copy watch code"), CopyWatchCode), (WatchToggleLabel, ToggleWatch), (MusicLabel, SwitchMusic), (Lang.T("Copy PGN"), CopyPgn), (Lang.T("Main menu"), LeaveToMenu) };
            return new (string, UnityEngine.Events.UnityAction)[] { (Lang.T("Restart"), Restart), (MusicLabel, SwitchMusic), (Lang.T("Copy PGN"), CopyPgn), (Lang.T("Main menu"), LeaveToMenu) };
        }

        // the match menu's music switch: its label names what a tap does
        string MusicLabel => Lang.T(Music.OnInMatches ? "Turn the music off" : "Turn the music on");
        UnityEngine.UI.Button musicBtn;
        void SwitchMusic()
        {
            Music.SwitchInMatches();
            musicBtn.SetLabel(Ui.Spaced(Lang.Upper(MusicLabel), 1));
        }

        /// <summary>Opens the match menu over everything built after it (banners, pennants).</summary>
        void ToggleMatchMenu()
        {
            bool open = !menuPop.gameObject.activeSelf;
            if (open) menuPop.SetAsLastSibling();
            menuPop.gameObject.SetActive(open);
        }

        /// <summary>Players: "N watching" by the top-bar buttons (hidden while nobody watches).</summary>
        void BuildWatchChip(RectTransform parent, Vector2 pos)
        {
            var bg = Ui.Image(parent, "Watchers", Theme.Hex("#000000", 0.5f), Theme.Rounded);
            var rim = bg.gameObject.AddComponent<UnityEngine.UI.Outline>();
            rim.effectColor = Theme.Hex("#c9a466", 0.6f); rim.effectDistance = new Vector2(1, -1);
            watchChip = bg.rectTransform;
            watchChip.At(pos.x, pos.y, 84, 40, 1, 1);
            var ic = Ui.Picture(bg.transform, "Icon", Theme.Icon("eye"));
            ic.color = Win.GoldHi; ic.rectTransform.At(14, 0, 24, 24, 0, 0.5f);
            watchChipLabel = Ui.Label(bg.transform, "Count", "0", Theme.BodyBold, 20, Win.GoldHi, TextAnchor.MiddleLeft);
            watchChipLabel.rectTransform.At(44, 0, 36, 30, 0, 0.5f);
            RefreshWatch();
        }

        void RefreshWatch()
        {
            if (ov == null || Spectating) return;
            int n = ov.HasWatch ? ov.WatchCount : 0;
            if (watchChip != null) { watchChip.gameObject.SetActive(n > 0); watchChipLabel.text = n.ToString(); }
            if (watchToggleBtn != null) { watchToggleBtn.SetLabel(Ui.Spaced(Lang.Upper(WatchToggleLabel), 1)); watchToggleBtn.interactable = ov.HasWatch; }
        }

        void OnSpectators(string matchId, int count)
        {
            if (root == null || ov == null || matchId != ov.Id) return;
            ov.WatchCount = count;
            RefreshWatch();
        }

        void OnWatchEnd(string matchId)
        {
            if (root == null || ov == null || matchId != ov.Id || !Spectating) return;
            app.Toast(Lang.T("The players closed this game to spectators."));
            app.Show(ScreenId.Menu);
        }

        /// <summary>Players: the code a spectator types in the lobby (Play a Friend → Watch a game).</summary>
        void CopyWatchCode()
        {
            if (ov == null || !ov.HasWatch) return;
            var code = OnlineRules.FormatWatch(ov.WatchCode);
            GUIUtility.systemCopyBuffer = code;
            app.Toast(Lang.F("Watch code copied: {0}", code));
        }

        void ToggleWatch()
        {
            if (ov == null || !ov.HasWatch) return;
            bool allow = !ov.WatchYouAllow;
            Command("match.spectators", new Dictionary<string, object> { ["allow"] = allow }, false);
            app.Toast(Lang.T(allow ? "Spectators may watch (unless your opponent closed it)." : "Closed to spectators."));
        }

        /// <summary>Watching: a "live, N s behind" line over the board for the whole game.</summary>
        void BuildWatchStrip()
        {
            var bg = Ui.Image(root, "WatchStrip", Theme.Hex("#120e0a", 0.92f), Theme.Rounded);
            var rim = bg.gameObject.AddComponent<UnityEngine.UI.Outline>();
            rim.effectColor = Theme.Hex("#d2a650", 0.7f); rim.effectDistance = new Vector2(1, -1);
            var dot = Ui.Image(bg.transform, "Live", Theme.Hex("#e0523c"), Theme.Circle);
            dot.rectTransform.At(18, 0, 12, 12, 0, 0.5f);
            var l = Ui.Label(bg.transform, "Text", Lang.F("Watching · live, {0} s behind", Mathf.Max(1, Mathf.RoundToInt(ov.DelayMs / 1000f))), Theme.Name, Compact ? 24 : 19, Theme.Hex("#f1e2c3"), TextAnchor.MiddleLeft);
            l.rectTransform.Fill(40, 0, 16, 0);
            float w = l.preferredWidth + 60;
            // top right, left of the menu button (where a player's watcher count sits)
            // phone: under the status lines in the side column (spectators get no hint caption there)
            if (Compact) bg.rectTransform.At(0, -42, Mathf.Min(w, PW - 180), 38, 0.5f, 1);   // phone: under the title, in place of the opening
            if (Compact && openingLabel != null) openingLabel.gameObject.SetActive(false);
            else bg.rectTransform.At(-120, -40, w, 40, 1, 1);
        }

        void UpdateRematchButton()
        {
            if (rematchBtn == null) return;
            rematchBtn.interactable = !ov.RematchYou && string.IsNullOrEmpty(ov.NextMatchId);
            string label = Lang.T(ov.RematchYou ? "Waiting for opponent…" : ov.RematchOpponent ? "Accept rematch" : "Rematch");
            rematchBtn.SetLabel(rematchPlate ? Ui.Spaced(Lang.Upper(label), 1) : label);
        }
    }
}
