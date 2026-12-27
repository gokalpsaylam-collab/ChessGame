// NetClient – the guest session, the WebSocket and the command protocol of the online server
// (web: src/online/OnlineClient.ts). Plain .NET (HttpClient + ClientWebSocket), so it also runs in the
// tests outside Unity; in Unity the awaits resume on the main thread.
//
// The app is not a web page, so it authenticates like the iOS app: the server lists its origin in
// APP_ORIGINS, gives a token in the body of POST /api/session, and the token comes back as
// "Authorization: Bearer …" and as the WebSocket subprotocol "cc.auth.<token>" next to "cc.v1".
// Every command carries a unique request id; one sent while the socket is down is re-sent with the
// SAME id after reconnecting, so the server's idempotency turns a retry into the same result.
// Accounts, the archive, blocks and reports: Accounts.cs (the other half of this class).
using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace ChessCiv.Core
{
    public enum NetStatus { Idle, Connecting, Online, Reconnecting, Unavailable }

    public partial class NetClient
    {
        /// <summary>The origin the app sends; the server must list it in APP_ORIGINS.</summary>
        public const string AppOrigin = "app://chess-civilizations";
        public const int CommandTimeoutMs = 15000;

        public NetStatus Status { get; private set; } = NetStatus.Idle;
        /// <summary>The game's operator closed online play for this player (the server answers "banned").</summary>
        public bool Banned { get; private set; }
        public PlayerInfo Me { get; private set; }
        /// <summary>This player as the others see them, with MMR and sportsmanship (null until the socket said hello).</summary>
        public PlayerInfo Card { get; private set; }
        public string BaseUrl { get; private set; } = "";

        public event Action<NetStatus> StatusChanged;
        /// <summary>On every (re)connect: the player, their live match (or null), the queue they wait in (or null), their rating.</summary>
        public event Action<PlayerInfo, MatchView, string, OnlineRating> Welcome;
        public event Action<MatchView> State;
        public event Action<string, bool> Presence;
        /// <summary>The opponent went away: match id, from when the game can be claimed (server ms), the server's now.</summary>
        public event Action<string, long, long> Away;
        /// <summary>The opponent's quick phrase: match id, phrase id (only ids from QuickPhrases reach this).</summary>
        public event Action<string, string> Phrase;
        /// <summary>How many people watch the player's match now: match id, count.</summary>
        public event Action<string, int> Spectators;
        /// <summary>A player closed the watched match to spectators: match id.</summary>
        public event Action<string> WatchEnd;

        readonly Func<string> loadToken;
        readonly Action<string> saveToken;
        static readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
        ClientWebSocket ws;
        CancellationTokenSource life;
        bool wanted;
        int retry;
        Task<bool> pending;
        string name = "Guest", civ = "turkish", avatar, title;
        readonly SemaphoreSlim sendLock = new SemaphoreSlim(1, 1);
        readonly Dictionary<string, (string payload, TaskCompletionSource<Ack> done)> inflight = new Dictionary<string, (string, TaskCompletionSource<Ack>)>();

        public NetClient(Func<string> loadToken, Action<string> saveToken) { this.loadToken = loadToken; this.saveToken = saveToken; }

        /// <summary>Normalizes and stores the server address ("" = online play off).</summary>
        public void SetServer(string url)
        {
            url = (url ?? "").Trim().TrimEnd('/');
            if (url.Length > 0 && !url.Contains("://")) url = "https://" + url;
            if (url == BaseUrl) return;
            Disconnect();
            BaseUrl = url;
            reportedPoints = null; noSession = false;
        }

        public bool Configured => BaseUrl.Length > 0;
        bool Open => ws != null && ws.State == WebSocketState.Open;

        /// <summary>Creates (or refreshes) the guest session, then opens the socket.</summary>
        public Task<bool> Connect(string playerName, string playerCiv, string playerAvatar = null, string playerTitle = null)
        {
            name = playerName; civ = playerCiv; avatar = playerAvatar; title = playerTitle;
            wanted = true;
            if (ws != null && (ws.State == WebSocketState.Open || ws.State == WebSocketState.Connecting)) return Task.FromResult(true);
            if (pending != null && !pending.IsCompleted) return pending;
            return pending = Guarded();
        }

        /// <summary>POST /api/session: who plays on this device (the server filters the name).</summary>
        StringContent SessionBody()
        {
            var o = new Dictionary<string, object> { ["name"] = name, ["civ"] = civ };
            if (avatar != null) o["avatar"] = avatar;
            if (title != null) o["title"] = title;
            return new StringContent(Json.Write(o), Encoding.UTF8, "application/json");
        }

        // async all the way, so in Unity every continuation stays on the main thread (no ContinueWith on the pool)
        async Task<bool> Guarded()
        {
            try { return await DoConnect(); }
            catch { return false; }
            finally { pending = null; }
        }

        async Task<bool> DoConnect()
        {
            SetStatus(Status == NetStatus.Idle || Status == NetStatus.Unavailable ? NetStatus.Connecting : NetStatus.Reconnecting);
            if (!Configured) { SetStatus(NetStatus.Unavailable); return false; }
            string token = loadToken?.Invoke();
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/session")
                {
                    Content = SessionBody(),
                };
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                if (!string.IsNullOrEmpty(token)) req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                var res = await http.SendAsync(req);
                if ((int)res.StatusCode == 403 && Json.Str(Json.Parse(await res.Content.ReadAsStringAsync()), "error") == "banned")
                {
                    // no retry loop: asking again only gets the same answer (the next launch asks once more)
                    Banned = true;
                    SetStatus(NetStatus.Unavailable);
                    return false;
                }
                if (!res.IsSuccessStatusCode) throw new Exception(((int)res.StatusCode).ToString());
                Banned = false;
                var body = Json.Parse(await res.Content.ReadAsStringAsync());
                NoteReset(body);
                Me = PlayerInfo.From(Json.Obj(body, "player"));
                SetAccount(AccountInfo.From(Json.Obj(body, "account")), null);
                var fresh = Json.Str(body, "token");
                if (!string.IsNullOrEmpty(fresh)) { token = fresh; saveToken?.Invoke(fresh); }
                noSession = false;
            }
            catch
            {
                SetStatus(NetStatus.Unavailable);
                ScheduleReconnect();
                return false;
            }
            if (string.IsNullOrEmpty(token)) { SetStatus(NetStatus.Unavailable); return false; }
            return await OpenSocket(token);
        }

        async Task<bool> OpenSocket(string token)
        {
            var socket = new ClientWebSocket();
            socket.Options.AddSubProtocol("cc.v1");
            socket.Options.AddSubProtocol("cc.auth." + token);
            socket.Options.SetRequestHeader("Origin", AppOrigin);
            var uri = new Uri((BaseUrl.StartsWith("https") ? "wss" + BaseUrl.Substring(5) : "ws" + BaseUrl.Substring(4)) + "/ws");
            life?.Cancel();
            life = new CancellationTokenSource();
            try { await socket.ConnectAsync(uri, life.Token); }
            catch
            {
                socket.Dispose();
                SetStatus(NetStatus.Reconnecting);
                ScheduleReconnect();
                return false;
            }
            ws = socket;
            _ = ReceiveLoop(socket, life.Token);
            return true;
        }

        async Task ReceiveLoop(ClientWebSocket socket, CancellationToken ct)
        {
            var buf = new byte[16384];
            var msg = new StringBuilder();
            try
            {
                while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    var r = await socket.ReceiveAsync(new ArraySegment<byte>(buf), ct);
                    if (r.MessageType == WebSocketMessageType.Close) break;
                    msg.Append(Encoding.UTF8.GetString(buf, 0, r.Count));
                    if (!r.EndOfMessage) continue;
                    var text = msg.ToString();
                    msg.Clear();
                    try { Handle(Json.Parse(text)); } catch { /* a malformed message is ignored */ }
                }
            }
            catch { /* dropped */ }
            if (ws != socket) return;
            ws = null;
            socket.Dispose();
            if (!wanted) return;
            SetStatus(NetStatus.Reconnecting);
            ScheduleReconnect();
        }

        void Handle(object m)
        {
            switch (Json.Str(m, "type"))
            {
                case "welcome":
                    retry = 0;
                    Me = PlayerInfo.From(Json.Obj(m, "me")) ?? PlayerInfo.From(Json.Obj(m, "you")) ?? Me;
                    Card = Me;
                    SetStatus(NetStatus.Online);
                    Welcome?.Invoke(Me, MatchView.From(Json.Obj(m, "match")), Json.Str(m, "queued"), OnlineRating.From(Json.Obj(m, "rating")));
                    // anything sent while offline goes out again with its original request id
                    List<string> again;
                    lock (inflight) { again = new List<string>(); foreach (var f in inflight.Values) again.Add(f.payload); }
                    foreach (var p in again) _ = Raw(p);
                    break;
                case "ack":
                {
                    var ack = Ack.From((Dictionary<string, object>)m);
                    (string payload, TaskCompletionSource<Ack> done) f;
                    lock (inflight)
                    {
                        if (ack.RequestId == null || !inflight.TryGetValue(ack.RequestId, out f)) return;
                        inflight.Remove(ack.RequestId);
                    }
                    if (ack.Me != null) Card = ack.Me;
                    f.done.TrySetResult(ack);
                    if (ack.Match != null) State?.Invoke(ack.Match);
                    break;
                }
                case "state":
                    var v = MatchView.From(Json.Obj(m, "match"));
                    if (v != null) State?.Invoke(v);
                    break;
                case "presence":
                    Presence?.Invoke(Json.Str(m, "matchId"), Json.Bool(m, "online"));
                    if (!Json.Bool(m, "online") && Json.Long(m, "claimAt") > 0) Away?.Invoke(Json.Str(m, "matchId"), Json.Long(m, "claimAt"), Json.Long(m, "serverNow"));
                    break;
                case "phrase":
                    var said = Json.Str(m, "phrase");
                    if (QuickPhrases.IsValid(said) && Json.Str(m, "matchId") is string pm) Phrase?.Invoke(pm, said);
                    break;
                case "spectators":
                    if (Json.Str(m, "matchId") is string sm && Json.Has(m, "count")) Spectators?.Invoke(sm, Math.Max(0, Json.Int(m, "count")));
                    break;
                case "watch_end":
                    if (Json.Str(m, "matchId") is string em) WatchEnd?.Invoke(em);
                    break;
                case "save":
                    if (Json.Str(m, "by") != device) SaveChanged?.Invoke();
                    break;
                case "friends":
                case "friend_invite":
                    HandleSocial(Json.Str(m, "type"), m);
                    break;
                case "banned":
                    // the operator banned this player: the server closes the socket next; no reconnecting
                    Banned = true;
                    break;
                case "session_end":
                    // signed out everywhere (or the account deleted) from another device: this one becomes a guest
                    ForgetSession();
                    break;
            }
        }

        /// <summary>The main menu's boards (null while the server cannot be reached). The bearer token, when there is
        /// one, only lets the server mark this player's own rows.</summary>
        public async Task<Boards> Leaderboard()
        {
            if (!Configured) return null;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Get, BaseUrl + "/api/leaderboard");
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                var token = loadToken?.Invoke();
                if (!string.IsNullOrEmpty(token)) req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                var res = await http.SendAsync(req);
                if (!res.IsSuccessStatusCode) return null;
                return Boards.From(Json.Parse(await res.Content.ReadAsStringAsync()));
            }
            catch { return null; }
        }

        int? reportedPoints;
        bool noSession;
        /// <summary>Sends the profile's achievement points for the board. Only a player who already has an online session
        /// is listed: this never creates one. An unchanged total is not sent again.</summary>
        public async Task ReportAchievementPoints(int points)
        {
            var token = loadToken?.Invoke();
            if (noSession || reportedPoints == points || !Configured || string.IsNullOrEmpty(token)) return;
            try
            {
                var report = new Dictionary<string, object> { ["achievementPoints"] = points };
                if (KnownReset > 0) report["reset"] = KnownReset;
                var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/progress")
                {
                    Content = new StringContent(Json.Write(report), Encoding.UTF8, "application/json"),
                };
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                var res = await http.SendAsync(req);
                if ((int)res.StatusCode == 401) noSession = true;
                if (res.IsSuccessStatusCode) reportedPoints = points;
            }
            catch { /* offline: sent again next time */ }
        }

        /// <summary>Sends a command; resolves with the server's ack (re-sent after a reconnect with the same id;
        /// Ack.Failed("timeout") after 15 s).</summary>
        public async Task<Ack> Send(string type, Dictionary<string, object> fields = null)
        {
            var id = OnlineRules.NewRequestId();
            var cmd = new Dictionary<string, object> { ["type"] = type };
            if (fields != null) foreach (var kv in fields) cmd[kv.Key] = kv.Value;
            cmd["requestId"] = id;
            var payload = Json.Write(cmd);
            var done = new TaskCompletionSource<Ack>();
            lock (inflight) inflight[id] = (payload, done);
            if (Open) _ = Raw(payload);
            var first = await Task.WhenAny(done.Task, Task.Delay(CommandTimeoutMs));
            if (first == done.Task) return done.Task.Result;
            lock (inflight) inflight.Remove(id);
            return Ack.Failed("timeout");
        }

        async Task Raw(string payload)
        {
            var socket = ws;
            if (socket == null || socket.State != WebSocketState.Open) return;
            await sendLock.WaitAsync();
            try { await socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(payload)), WebSocketMessageType.Text, true, CancellationToken.None); }
            catch { /* the receive loop notices the drop */ }
            finally { sendLock.Release(); }
        }

        void ScheduleReconnect()
        {
            if (!wanted) return;
            if (Banned) { SetStatus(NetStatus.Unavailable); return; }
            int delay = Math.Min(8000, 500 * (1 << Math.Min(retry++, 5))) + new Random().Next(300);
            _ = Later(delay);
        }

        async Task Later(int delay)
        {
            await Task.Delay(delay);
            if (wanted && !Open) await Connect(name, civ, avatar, title);
        }

        public void Disconnect()
        {
            wanted = false;
            life?.Cancel();
            var socket = ws;
            ws = null;
            if (socket != null)
            {
                try { _ = socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None); } catch { }
            }
            SetStatus(NetStatus.Idle);
        }

        void SetStatus(NetStatus s)
        {
            if (Status == s) return;
            Status = s;
            StatusChanged?.Invoke(s);
        }
    }
}
