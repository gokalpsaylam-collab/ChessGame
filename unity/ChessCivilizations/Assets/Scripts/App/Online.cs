// Online play in the app: the shared connection to the game server (Net) and the lobby (Play a Friend,
// Ranked Online), as in the web game (src/ui/LobbyView.ts). The match itself is GameScreen in MatchMode.Online.
//
// The server must allow the app's origin: APP_ORIGINS=app://chess-civilizations (unity/README.md).
// Online play always uses the game's own server (Settings.DefaultServer; not a setting). WebGL builds have no online play:
// .NET's ClientWebSocket does not exist in the browser (the web game is the browser version).
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class Net
    {
        const string TokenKey = "cc.online.token";
        static NetClient client;

        /// <summary>The match the lobby hands to the match screen.</summary>
        public static MatchView Live;
        /// <summary>Watching: the normalised watch code (sent again after a reconnect), or null.</summary>
        public static string WatchCode;
        /// <summary>Watching a friend's game from the friends screen: the friend (asked for again after a reconnect), or null.</summary>
        public static string WatchFriend;
        /// <summary>The last rating the server sent (null: not known in this run).</summary>
        public static OnlineRating Rating;

        public static bool Supported => Application.platform != RuntimePlatform.WebGLPlayer;
        public static bool Configured => Supported && !string.IsNullOrWhiteSpace(Store.Settings.onlineServer);

        public static NetClient Client
        {
            get
            {
                if (client == null)
                {
                    // the session token is kept with the saved data; it is never shown or logged
                    client = new NetClient(() => PlayerPrefs.GetString(TokenKey, ""), t => { PlayerPrefs.SetString(TokenKey, t); PlayerPrefs.Save(); });
                    client.Welcome += (_, __, ___, rating) => { if (rating != null) SyncRating(rating); };
                    CloudSync.Start(client);
                    Social.Start(client);
                }
                client.SetServer(Configured ? Store.Settings.onlineServer : "");
                return client;
            }
        }

        /// <summary>Opens (or keeps) the connection with the profile's name and civilization.</summary>
        public static void Connect()
        {
            if (!Configured) return;
            var p = Store.Profile;
            var key = Catalog.Get(p.Civ).Key;
            // the leaderboard portrait: the chosen avatar ("turkish-2"); none for the civilization emblem
            _ = Client.Connect(p.DisplayName.Length > 0 ? p.DisplayName : "Guest", key, p.avatar > 0 ? key + "-" + p.avatar : null, p.RankOf(p.Civ).titleId);
        }

        /// <summary>A profile was just made: a session opened on the sign-in screen has no name of its own yet.</summary>
        public static void NameSession()
        {
            if (!Configured) return;
            var p = Store.Profile;
            var key = Catalog.Get(p.Civ).Key;
            _ = Client.NameSession(p.DisplayName, key, p.avatar > 0 ? key + "-" + p.avatar : null, p.RankOf(p.Civ).titleId);
        }

        /// <summary>The server's rating for this player: the local mirror, MMR cosmetics and MMR achievements follow it.</summary>
        public static void SyncRating(OnlineRating r)
        {
            Rating = r;
            var (progress, opened, _) = ProgressEngine.SyncRating(Store.Profile.progress, r.Mirror());
            Store.Profile.progress = progress;
            Store.SaveProfile();
            var boot = Object.FindFirstObjectByType<Boot>();
            foreach (var c in opened)
                boot?.Toast(Lang.F("Unlocked: civilization {0}", Lang.T(c == CosmeticCategory.Board ? "boards" : c == CosmeticCategory.Hall ? "halls" : "piece sets")));
        }

        /// <summary>A short status line for the connection.</summary>
        public static string StatusText(NetStatus s) => Lang.T(s == NetStatus.Unavailable && client != null && client.Banned ? "Online play is closed for this player" : s switch
        {
            NetStatus.Online => "Connected",
            NetStatus.Reconnecting => "Connection lost – reconnecting… Your clock keeps running.",
            NetStatus.Unavailable => "Server unavailable",
            _ => "Connecting…",
        });

        /// <summary>A server error as a sentence (lobby).</summary>
        public static string LobbyError(string err) => Lang.T(err switch
        {
            "room_full" => "This room is already full.",
            "invite_invalid" or "invalid_field" => "That invite code is not valid.",
            "invite_expired" => "This invite has expired. Ask your friend for a new one.",
            "room_cancelled" => "The host closed this room.",
            "already_in_match" => "You are already in a game or a room.",
            "already_queued" => "You are already searching for a game.",
            "rate_limited" => "Too many attempts – wait a moment.",
            "own_room" => "This is your own room.",
            "watch_invalid" => "That watch code is not valid, or the game is over.",
            "watch_own_match" => "This is your own game.",
            "watch_closed" => "The players closed this game to spectators.",
            "watch_full" => "Too many spectators already – try again later.",
            "friend_offline" or "friend_busy" => err == "friend_busy" ? "Your friend is in a game." : "Your friend is not here any more.",
            "friend_dnd" => "Your friend is busy and takes no invitations now.",
            "timeout" => "The server did not answer. Try again.",
            _ => "Something went wrong on the server. Try again.",
        });

        /// <summary>A refused match action as a sentence.</summary>
        public static string MatchError(string err) => Lang.T(err switch
        {
            "stale_version" => "The game moved on – your view was updated.",
            "not_your_turn" => "Move rejected: it is not your turn.",
            "illegal_move" => "Move rejected: not a legal move.",
            "promotion_required" => "Move rejected: choose a promotion piece.",
            "time_expired" => "Too late – your time ran out.",
            "timeout" => "No answer from the server – resyncing.",
            "rate_limited" => "Slow down – too many actions.",
            "not_active" => "The game is not running.",
            "claim_too_early" => "Too early – give your opponent a little longer.",
            "opponent_online" => "Your opponent is back; the game goes on.",
            _ => "The server rejected that action.",
        });

        public static string TcName(string tc) => Lang.T(tc == "10+0" || tc == "15+10" ? "Rapid" : "Blitz");
    }

    public enum LobbyKind { Friend, Queue }

    public partial class LobbyScreen : ScreenBase
    {
        public static LobbyKind Kind = LobbyKind.Queue;
        /// <summary>Ranked Online: start searching once connected (Find Match on the menu).</summary>
        public static bool AutoSearch;
        /// <summary>Play a Friend: the friend (from the friends screen) who is called to the room once it is open.</summary>
        public static PlayerInfo Invited;
        PlayerInfo invited;

        enum Phase { Choose, Room, Searching, Notice }
        Phase phase = Phase.Choose;
        MatchView view;
        string notice;
        bool noticeAgain, noticeAccount, busy;
        float searchSince;
        string tc = "5+3", color = "random", code = "", watch = "";
        UnityEngine.UI.Text elapsed, expires, statusLine;
        NetClient net;

        public override void Build()
        {
            if (Kind == LobbyKind.Friend) tc = "10+0";
            invited = Kind == LobbyKind.Friend ? Invited : null;
            Invited = null;
            if (Net.Configured)
            {
                net = Net.Client;
                net.StatusChanged += OnStatus;
                net.Welcome += OnWelcome;
                net.State += OnView;
                Net.Connect();
                if (net.Status == NetStatus.Online) Sync();
            }
            Paint();
        }

        public override void Leave()
        {
            if (net == null) return;
            net.StatusChanged -= OnStatus;
            net.Welcome -= OnWelcome;
            net.State -= OnView;
        }

        /// <summary>Leaving the lobby: a search is cancelled, an open room is closed.</summary>
        void Exit()
        {
            if (net != null && phase == Phase.Searching) _ = net.Send("queue.leave");
            if (net != null && phase == Phase.Room && view != null && (view.Status == "open" || view.Status == "pending"))
                _ = net.Send("match.leave", new Dictionary<string, object> { ["matchId"] = view.Id });
            app.Show(ScreenId.Menu);
        }

        public override bool OnEscape() { Exit(); return true; }

        // ───────── server events ─────────
        void OnStatus(NetStatus s) => Paint();

        void OnWelcome(PlayerInfo me, MatchView m, string queued, OnlineRating rating)
        {
            if (m != null) { OnView(m); return; }
            if (queued != null) { phase = Phase.Searching; tc = queued; searchSince = Time.unscaledTime; }
            else if (phase == Phase.Searching) phase = Phase.Choose;   // the server dropped the search meanwhile
            if (AutoSearch && Kind == LobbyKind.Queue && phase == Phase.Choose) { AutoSearch = false; Search(); }
            Paint();
        }

        async void Sync()
        {
            var ack = await net.Send("session.sync");
            if (ack.Ok && root != null) OnWelcome(net.Me, ack.Match, ack.Queued, ack.Rating);
        }

        void OnView(MatchView v)
        {
            if (root == null) return;
            // spectator views only open the game being watched (the one just asked for)
            if (v.Spectating)
            {
                if (watchPending == null || v.Id != watchPending) return;
                watchPending = null;
                Net.Live = v; app.Mode = MatchMode.Online; app.Show(ScreenId.Game);
                return;
            }
            if (view != null && view.Id == v.Id && v.Version < view.Version) return;
            if (v.Active) { Net.Live = v; app.Mode = MatchMode.Online; app.Show(ScreenId.Game); return; }
            if (v.Status == "cancelled")
            {
                if (view == null || view.Id != v.Id) return;   // only the room on screen
                notice = v.Reason == "opponent_left" ? Lang.T("Your opponent left before the game started.")
                    : v.Reason == "expired" ? Net.LobbyError("invite_expired")
                    : v.Role == "creator" ? Lang.T("The room was closed.") : Net.LobbyError("room_cancelled");
                noticeAgain = v.Kind == "queue";
                phase = Phase.Notice; noticeAccount = false; view = null;
                Paint();
                return;
            }
            if (v.Finished) return;
            phase = Phase.Room; view = v;
            // paired by the queue: get ready right away (both sides do), the game starts when both are
            // – after a moment to see who it is; no clock runs yet
            if (v.Kind == "queue" && !v.ReadyYou)
            {
                if (paired.id != v.Id) { paired = (v.Id, Time.unscaledTime + PairingShown); app.StartCoroutine(ReadyLater(v.Id)); }
                else if (Time.unscaledTime >= paired.readyAt) SendReady(v);
            }
            Paint();
        }

        const float PairingShown = 2.5f;
        (string id, float readyAt) paired;
        void SendReady(MatchView v) => _ = net.Send("match.ready", new Dictionary<string, object> { ["matchId"] = v.Id, ["version"] = v.Version });
        System.Collections.IEnumerator ReadyLater(string id)
        {
            yield return new WaitForSecondsRealtime(PairingShown);
            if (root != null && phase == Phase.Room && view != null && view.Id == id && !view.ReadyYou) SendReady(view);
        }

        // ───────── actions ─────────
        async System.Threading.Tasks.Task<Ack> Run(string type, Dictionary<string, object> fields = null)
        {
            if (busy || net == null) return null;
            busy = true; Paint();
            var ack = await net.Send(type, fields);
            busy = false;
            if (root == null) return ack;
            if (!ack.Ok) Fail(ack);
            Paint();
            return ack;
        }

        void Fail(Ack ack)
        {
            var err = ack.Error ?? "internal";
            if (err == "own_room" && ack.Match != null) { OnView(ack.Match); return; }
            if (err == "account_required")
            {
                // ranked games need an account; friend games stay open to guests
                phase = Phase.Notice; notice = Lang.T("Ranked games need an account. Sign in once with Google or Apple; friend games stay open to guests."); noticeAgain = false; noticeAccount = true;
                return;
            }
            if (err == "room_full" || err == "invite_invalid" || err == "invite_expired" || err == "room_cancelled" || err == "invalid_field")
            {
                phase = Phase.Notice; noticeAccount = false; notice = Net.LobbyError(err); noticeAgain = false;
                return;
            }
            app.Toast(Net.LobbyError(err));
        }

        async void Search()
        {
            var ack = await Run("queue.join", new Dictionary<string, object> { ["tc"] = tc });
            if (ack != null && ack.Ok && root != null) { phase = Phase.Searching; searchSince = Time.unscaledTime; Paint(); }
        }

        async void Create()
        {
            var ack = await Run("room.create", new Dictionary<string, object> { ["tc"] = tc, ["color"] = color });
            if (ack == null || !ack.Ok || ack.Match == null || root == null) return;
            OnView(ack.Match);
            if (invited == null) return;
            // the friend is told; whatever comes of it, the room and its code stay open
            var call = await net.Send("friend.invite", new Dictionary<string, object> { ["matchId"] = ack.Match.Id, ["playerId"] = invited.Id });
            if (root == null) return;
            if (call.Ok) app.Toast(Lang.F("{0} was invited.", invited.Name));
            else { invited = null; app.Toast(Net.LobbyError(call.Error)); Paint(); }
        }

        string WaitingText => invited != null ? Lang.F("Waiting for {0} to join…", invited.Name) : Lang.T("Waiting for your friend to join…");

        async void Join()
        {
            var c = OnlineRules.NormalizeInvite(code);
            if (c == null) { phase = Phase.Notice; noticeAccount = false; notice = Net.LobbyError("invite_invalid"); noticeAgain = false; Paint(); return; }
            var ack = await Run("room.join", new Dictionary<string, object> { ["code"] = c });
            if (ack != null && ack.Ok && ack.Match != null && root != null) OnView(ack.Match);
        }

        string watchPending;

        /// <summary>Watch a friend's game by its watch code (read only, a few seconds behind).</summary>
        async void Watch()
        {
            var c = OnlineRules.NormalizeWatch(watch);
            if (c == null) { app.Toast(Net.LobbyError("watch_invalid")); return; }
            var ack = await Run("match.watch", new Dictionary<string, object> { ["code"] = c });
            if (ack == null || !ack.Ok || root == null) return;
            Net.WatchCode = c; Net.WatchFriend = null;
            if (ack.Match != null) { watchPending = ack.Match.Id; if (ack.Match.Spectating) OnView(ack.Match); }
            else app.Toast(Lang.T("Connecting to the game…"));
        }

        async void CancelSearch() { await Run("queue.leave"); phase = Phase.Choose; Paint(); }

        async void LeaveRoom()
        {
            if (view != null) await Run("match.leave", new Dictionary<string, object> { ["matchId"] = view.Id });
            phase = Phase.Choose; view = null; Paint();
        }

        void Ready()
        {
            if (view != null) _ = Run("match.ready", new Dictionary<string, object> { ["matchId"] = view.Id, ["version"] = view.Version });
        }

        // ───────── painting ─────────
        void Paint()
        {
            if (root == null) return;
            Ui.Clear(root);
            elapsed = expires = null;
            if (Compact) { PaintUpright(); return; }
            bool friend = Kind == LobbyKind.Friend;
            var f = Win.Build(root, Lang.T("Online"), Lang.T(friend ? "Private room" : "Ranked pairing"), Lang.T(friend ? "Play a Friend" : "Ranked Online"), Exit, 1500);

            // connection state in the head
            var st = net?.Status ?? NetStatus.Unavailable;
            statusLine = Ui.Label(f.Aside, "Net", "", Theme.Name, 20, st == NetStatus.Online ? Win.GoldHi : Win.Muted, TextAnchor.MiddleRight);
            statusLine.rectTransform.Fill();
            statusLine.text = !Net.Supported ? Lang.T("Online play is not available in the browser build – play online in the web game.")
                : !Net.Configured ? Lang.T("Online play is unavailable. Check your connection and try again.")
                : $"<b>{Net.StatusText(st)}</b>\n<size=16>{Lang.T(st == NetStatus.Online ? (friend ? "Guests can play or watch. Both players tap “I'm ready”." : "You are paired with a player who chose the same time control.") : st == NetStatus.Unavailable ? (net != null && net.Banned ? "Reports about this player were reviewed and online play was closed. Games against the computer, lessons and puzzles still work. Write to support if you think this is a mistake." : "Online play needs the game server. Retrying automatically.") : "Opening a secure session with the server.")}</size>";

            if (!Net.Configured)
            {
                Win.Status(f, Lang.T("Online play is off"), Lang.T("Local games, lessons and the collection work without a server."));
                var acts = new List<(string, bool, UnityEngine.Events.UnityAction)> { (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)) };
                if (Net.Supported) acts.Add((Lang.T("Settings"), true, () => app.Show(ScreenId.Settings)));
                Win.Actions(f, acts.ToArray());
                return;
            }

            bool online = st == NetStatus.Online && !busy;
            switch (phase)
            {
                case Phase.Notice:
                    Center(f.Body, notice ?? "", "");
                    Win.Status(f, Lang.T(friend ? "Play a Friend" : "Ranked Online"), "");
                    if (noticeAccount)
                        Win.Actions(f, (Lang.T("Back to the lobby"), false, () => { phase = Phase.Choose; noticeAccount = false; Paint(); }),
                            (Lang.T("Sign in"), true, () => { AccountScreen.OpenTab = AccountScreen.Tab.Account; AccountScreen.BackTo = ScreenId.Lobby; app.Show(ScreenId.Account); }));
                    else Win.Actions(f, noticeAgain
                        ? (Lang.T("Search again"), true, (UnityEngine.Events.UnityAction)(() => { phase = Phase.Choose; Search(); }))
                        : (Lang.T("Back to the lobby"), true, () => { phase = Phase.Choose; Paint(); }));
                    break;
                case Phase.Searching:
                    Center(f.Body, Lang.T("Searching for an opponent…"), $"{tc} · {Net.TcName(tc)} · {Lang.T("ranked")} · ");
                    elapsed = f.Body.Find("Sub").GetComponent<UnityEngine.UI.Text>();
                    Win.Status(f, Lang.T("Ranked Online"), Lang.T("Ranked games: the server rates the result (MMR) and civilization cosmetics open with your highest MMR."));
                    Win.Actions(f, (Lang.T("Cancel search"), false, CancelSearch));
                    break;
                case Phase.Room:
                    RoomBody(f);
                    break;
                default:
                    if (friend) FriendChoose(f, online); else QueueChoose(f, online);
                    break;
            }
            Tick();
        }

        void Center(RectTransform body, string title, string sub)
        {
            var t = Ui.Label(body, "Title", title, Theme.Display, 40, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, 40, 1200, 60);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            var s = Ui.Label(body, "Sub", sub, Theme.Name, 24, Win.Muted, TextAnchor.MiddleCenter);
            s.rectTransform.At(0, -20, 1200, 34);
        }

        /// <summary>Time controls as plates (Blitz / Rapid under the numbers).</summary>
        void TcPlates(Transform parent, string[] tcs, float x, float y, float w)
        {
            float bw = (w - (tcs.Length - 1) * 12) / tcs.Length;
            for (int i = 0; i < tcs.Length; i++)
            {
                var id = tcs[i];
                var b = Win.Choice(parent, "Tc" + id, id == tc, () => { tc = id; Paint(); });
                b.GetComponent<RectTransform>().At(x + i * (bw + 12), y, bw, 92, 0, 1);
                var l = Ui.Label(b.transform, "Label", id, Theme.Display, 28, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, 12, bw - 12, 36);
                var s = Ui.Label(b.transform, "Sub", Net.TcName(id), Theme.Name, 17, Theme.Hex("#cdb994"), TextAnchor.MiddleCenter);
                s.rectTransform.At(0, -20, bw - 12, 24);
            }
        }

        void QueueChoose(Win.Frame f, bool online)
        {
            if (!System.Array.Exists(OnlineRules.QueueTcs, t => t == tc)) tc = OnlineRules.QueueTcs[0];
            float y = Win.SectionHead(f.Body, "", Lang.T("Time control"), "", -26);
            TcPlates(f.Body, OnlineRules.QueueTcs, 44, y, 620);
            var hint = Ui.Label(f.Body, "Hint", Lang.T("Ranked games: the server rates the result (MMR) and civilization cosmetics open with your highest MMR."), Theme.Name, 19, Win.Muted, TextAnchor.UpperLeft);
            hint.rectTransform.At(44, y - 116, 620, 80, 0, 1);
            hint.horizontalOverflow = HorizontalWrapMode.Wrap;
            RatingCard(f.Body, 760, -26, 650);
            Win.Status(f, Lang.T("Ranked Online"), Lang.T("You are paired with a player who chose the same time control."));
            var b = Win.Actions(f, (Lang.T("Find opponent"), true, Search));
            b[0].interactable = online;
        }

        /// <summary>Rating, highest rating and ranked record (the server's, or the last known one).</summary>
        void RatingCard(Transform body, float x, float y, float w)
        {
            var well = Win.Well(body, "Rating");
            well.rectTransform.At(x, y, w, 300, 0, 1);
            var t = well.transform;
            Win.Caption(t, "Kicker", Lang.T("MMR"), 30, -26, w - 60);
            var p = Store.Profile.progress;
            RatingMirror r = Net.Rating?.Mirror() ?? (p.hasRating ? p.rating : null);
            if (r == null || r.games == 0)
            {
                var none = Ui.Label(t, "None", Lang.T("No ranked games yet – Find Match starts your first rated game."), Theme.Name, 22, Win.Text, TextAnchor.UpperLeft);
                none.rectTransform.At(30, -64, w - 60, 120, 0, 1);
                none.horizontalOverflow = HorizontalWrapMode.Wrap;
                return;
            }
            var mmr = Ui.Label(t, "Mmr", Lang.F("MMR {0}", r.mmr), Theme.Display, 46, Win.GoldHi, TextAnchor.MiddleLeft);
            mmr.rectTransform.At(30, -84, w - 60, 60, 0, 1);
            var peak = Ui.Label(t, "Peak", Lang.F("Peak {0} · {1} ranked games", r.peak, r.games), Theme.Name, 21, Win.Text, TextAnchor.MiddleLeft);
            peak.rectTransform.At(30, -134, w - 60, 30, 0, 1);
            if (r.hasRecord)
            {
                int n = r.wins + r.losses + r.draws;
                var rec = Ui.Label(t, "Record", $"{Lang.T("Wins")} {r.wins}   ·   {Lang.T("Losses")} {r.losses}   ·   {Lang.T("Draws")} {r.draws}   ·   {Lang.T("Win Rate")} {(n > 0 ? Mathf.RoundToInt(100f * r.wins / n) : 0)}%", Theme.Name, 20, Win.Muted, TextAnchor.MiddleLeft);
                rec.rectTransform.At(30, -176, w - 60, 30, 0, 1);
            }
            int next = new[] { Balance.CosmeticMmr(CosmeticCategory.Board), Balance.CosmeticMmr(CosmeticCategory.Hall), Balance.CosmeticMmr(CosmeticCategory.Pieces) }.FirstOrDefaultAbove(r.peak);
            var nx = Ui.Label(t, "Next", next > 0 ? Lang.F("{0} MMR to go", next - r.peak) : Lang.T("Every civilization cosmetic is open."), Theme.Name, 19, Win.Muted, TextAnchor.MiddleLeft, FontStyle.Italic);
            nx.rectTransform.At(30, -222, w - 60, 30, 0, 1);
        }

        void FriendChoose(Win.Frame f, bool online)
        {
            const float colW = 640;
            float y = Win.SectionHead(f.Body, "", invited != null ? Lang.F("Invite {0}", invited.Name) : Lang.T("Create room"), "", -26);
            Win.Caption(f.Body, "TcLabel", Lang.T("Time control"), 44, y + 6, 400);
            TcPlates(f.Body, OnlineRules.FriendTcs, 44, y - 22, colW);
            Win.Caption(f.Body, "ColorLabel", Lang.T("Your side"), 44, y - 132, 400);
            string[] ids = { "random", "w", "b" }, names = { Lang.T("Random"), Lang.T("White"), Lang.T("Black") };
            for (int i = 0; i < 3; i++)
            {
                var id = ids[i];
                var b = Win.Plate(f.Body, "Color" + id, names[i], color == id, () => { color = id; Paint(); }, 16);
                b.GetComponent<RectTransform>().At(44 + i * 216, y - 160, 204, 56, 0, 1);
            }
            var create = Win.Plate(f.Body, "Create", invited != null ? Lang.F("Invite {0}", invited.Name) : Lang.T("Create room"), true, Create, 18, "crown");
            create.GetComponent<RectTransform>().At(44, y - 250, 320, 62, 0, 1);
            create.interactable = online;

            float jx = 44 + colW + 90, jw = 1500 - jx - 44;
            var div = Ui.Image(f.Body, "Divider", Win.LineSoft);
            div.rectTransform.At(jx - 45, -30, 1, 420, 0, 1);
            var jy = Win.SectionHead(Ui.Rect("Join", f.Body).Fill(jx - 44, 0, 0, 0), "", Lang.T("Join a room"), "", -26);
            Win.Caption(f.Body, "CodeLabel", Lang.T("Join code"), jx, jy + 6, 400);
            var field = Win.Field(f.Body, "Code", code, "ABCD-2345", 12);
            field.GetComponent<RectTransform>().At(jx, jy - 22, jw, 66, 0, 1);
            field.onValueChanged.AddListener(v => code = v);
            field.onEndEdit.AddListener(_ => { if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter)) Join(); });
            var hint = Ui.Label(f.Body, "JoinHint", Lang.T("Ask your friend for their 8-character code."), Theme.Name, 19, Win.Muted, TextAnchor.UpperLeft);
            hint.rectTransform.At(jx, jy - 100, jw, 60, 0, 1);
            hint.horizontalOverflow = HorizontalWrapMode.Wrap;
            var join = Win.Plate(f.Body, "Join", Lang.T("Join"), false, Join, 18, "next");
            join.GetComponent<RectTransform>().At(jx, jy - 170, 260, 62, 0, 1);
            join.interactable = online;

            // watch a game: the code a player copies from their match menu
            Win.Caption(f.Body, "WatchLabel", Lang.T("Watch a game"), jx, jy - 262, 400);
            var wf = Win.Field(f.Body, "WatchCode", watch, "ABCDE-23456", 14);
            wf.GetComponent<RectTransform>().At(jx, jy - 290, jw - 280, 62, 0, 1);
            wf.onValueChanged.AddListener(v => watch = v);
            wf.onEndEdit.AddListener(_ => { if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter)) Watch(); });
            var wb = Win.Plate(f.Body, "Watch", Lang.T("Watch"), false, Watch, 18, "eye");
            wb.GetComponent<RectTransform>().At(jx + jw - 260, jy - 290, 260, 62, 0, 1);
            wb.interactable = online;

            Win.Status(f, Lang.T("Play a Friend"), Lang.T("Private room · unrated"));
            Win.Actions(f, (Lang.T("Back"), false, Exit));
        }

        void RoomBody(Win.Frame f)
        {
            Note();
            var v = view;
            bool host = v.Role == "creator";
            float y = Win.SectionHead(f.Body, $"{v.TcId} · {Net.TcName(v.TcId)} · {Lang.T(v.Kind == "queue" ? "ranked" : "private room")}",
                v.Status == "open" ? WaitingText : Lang.T(v.Kind == "queue" ? "Opponent found – starting…" : !v.ReadyYou ? "Press Ready to start." : "Waiting for the other player…"), "", -26);

            // the two seats
            var me = net.Me?.Name ?? Store.Profile.DisplayName;
            if (v.Kind == "queue" && v.OpponentInfo != null) SocialUi.Versus(f.Body, (1500 - (Boot.PortraitW - 2 * Win.PPad)) / 2, y, v.Mine ?? net.Me, v.OpponentInfo);
            else
            {
                Seat(f.Body, 0, y, me, v.ReadyYou, true, true);
                var opp = v.OpponentInfo;
                if (opp != null) Seat(f.Body, 1, y, opp.Name, v.ReadyOpponent, false, opp.Online);
                else Seat(f.Body, 1, y, Lang.T("Free seat"), false, false, false, true);
            }

            // the invite code (host, room open)
            if (host && v.Status == "open" && !string.IsNullOrEmpty(v.InviteCode))
            {
                var well = Win.Well(f.Body, "Invite");
                well.rectTransform.At(760, y, 650, 250, 0, 1);
                Win.Caption(well.transform, "Kicker", Lang.T("Join code"), 30, -26, 400);
                var c = Ui.Label(well.transform, "Code", OnlineRules.FormatInvite(v.InviteCode), Theme.Display, 64, Win.GoldHi, TextAnchor.MiddleLeft);
                c.rectTransform.At(30, -90, 600, 80, 0, 1);
                var copy = Win.Plate(well.transform, "Copy", Lang.T("Copy code"), true, () => { GUIUtility.systemCopyBuffer = v.InviteCode; app.Toast(Lang.T("Join code copied.")); }, 16);
                copy.GetComponent<RectTransform>().At(30, -150, 240, 54, 0, 1);
                expires = Ui.Label(well.transform, "Expires", "", Theme.Name, 19, Win.Muted, TextAnchor.MiddleLeft);
                expires.rectTransform.At(290, -177, 340, 30, 0, 1);
            }

            Win.Status(f, Lang.T(v.Kind == "queue" ? "Ranked Online" : "Play a Friend"), Lang.T(v.Kind == "queue" ? "You are paired with a player who chose the same time control." : "Share the link or the code. The game starts when both are ready."));
            var acts = new List<(string, bool, UnityEngine.Events.UnityAction)>();
            acts.Add((Lang.T(host ? "Close room" : "Leave room"), false, LeaveRoom));
            if (v.Kind == "invite" && v.Status == "pending" && !v.ReadyYou) acts.Add((Lang.T("I'm ready"), true, Ready));
            var buttons = Win.Actions(f, acts.ToArray());
            foreach (var b in buttons) b.interactable = !busy;
        }

        static void Seat(Transform body, int i, float y, string name, bool ready, bool you, bool online, bool empty = false)
        {
            var row = Ui.Panel(body, "Seat" + i, Theme.Hex("#1c1511", 0.85f));
            row.rectTransform.At(44, y - i * 92, 640, 80, 0, 1);
            var dot = Ui.Image(row.transform, "Dot", online ? Theme.Hex("#7fc47a") : Theme.Hex("#6d6259"), Theme.Circle);
            dot.rectTransform.At(26, 0, 14, 14, 0, 0.5f);
            var n = Ui.Label(row.transform, "Name", empty ? $"<i>{name}</i>" : $"<b>{name}</b>{(you ? $"  <size=17><color=#a3927b>{Lang.T("you")}</color></size>" : "")}", Theme.Name, 26, empty ? Win.Muted : Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(56, 0, 400, 40, 0, 0.5f);
            if (empty) return;
            var r = Ui.Label(row.transform, "Ready", ready ? "✓ " + Lang.T("Ready") : Lang.T("Not ready"), Theme.BodyBold, 18, ready ? Win.GoldHi : Win.Muted, TextAnchor.MiddleRight);
            r.rectTransform.At(-24, 0, 200, 30, 1, 0.5f);
        }

        public override void Tick()
        {
            if (elapsed != null)
            {
                int s = Mathf.FloorToInt(Time.unscaledTime - searchSince);
                elapsed.text = $"{tc} · {Net.TcName(tc)} · {Lang.T("ranked")} · {s / 60}:{s % 60:00}";
            }
            if (expires != null && view != null && view.InviteExpiresAt > 0)
            {
                // the server's clock: expiry − (serverNow at the view) − time since the view arrived
                long left = view.InviteExpiresAt - view.ServerNow - (long)((Time.unscaledTime - viewAt) * 1000);
                int s = Mathf.Max(0, (int)(left / 1000));
                expires.text = Lang.T("Invite expires in") + $" {s / 60}:{s % 60:00}";
            }
        }

        float viewAt;
        MatchView lastSeen;
        // remember when the shown room arrived (for the expiry countdown)
        void Note() { if (view != lastSeen) { lastSeen = view; viewAt = Time.unscaledTime; } }
    }

    static class LobbyExt
    {
        /// <summary>The first value above <paramref name="v"/> (0 if none).</summary>
        public static int FirstOrDefaultAbove(this int[] values, int v)
        {
            foreach (var x in values) if (x > v) return x;
            return 0;
        }
    }
}
