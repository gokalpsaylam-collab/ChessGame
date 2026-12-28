// Accounts, the game archive, blocks and reports over the server's HTTP API
// (web: the "accounts, archive, blocks" part of src/online/OnlineClient.ts; server: server/accounts.ts).
//
// An account is a Google or an Apple identity: no password or address of the game's own. Signing in opens
// the provider's page in the system browser (StartSignIn), and the game asks the server how it went
// (PollSignIn) until the player is back. A new identity turns this device's guest into the account, so its
// rating, games and progress stay; a known one gives this device a new token for that account (the
// guest's goes), the socket reconnects as it, and the account's progress comes down (CloudSync).
// E-mail addresses and tokens are never written to a log by this code.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;

namespace ChessCiv.Core
{
    /// <summary>The signed-in account: how it signs in ("google" or "apple"), its e-mail address (only its owner's
    /// session gets it; null = the provider did not share it) and since when it exists.</summary>
    public class AccountInfo
    {
        public string Provider, Email;
        public long Since;
        /// <summary>The wanted name was somebody else's: the account has a similar free one, and may choose another once.</summary>
        public bool NameOpen;
        /// <summary>Every sign-in that opens this account (Google, Apple or both) and its address (null = not shared).</summary>
        public readonly Dictionary<string, string> Methods = new Dictionary<string, string>();
        /// <summary>The player hides the real address from us: this is the one Apple forwards from.</summary>
        public static bool Relayed(string email) => email != null && email.EndsWith("@privaterelay.appleid.com", StringComparison.OrdinalIgnoreCase);
        public static AccountInfo From(Dictionary<string, object> o)
        {
            var p = Json.Str(o, "provider");
            if (p != "google" && p != "apple") return null;
            var a = new AccountInfo { Provider = p, Email = Json.Str(o, "email"), Since = Json.Long(o, "since"), NameOpen = Json.Bool(o, "nameOpen") };
            foreach (var m in Json.Arr(o, "methods") ?? new List<object>())
                if (Json.Str(m, "provider") is string mp && (mp == "google" || mp == "apple")) a.Methods[mp] = Json.Str(m, "email");
            if (a.Methods.Count == 0) a.Methods[p] = a.Email;
            return a;
        }

        public bool Same(AccountInfo b)
        {
            if (b == null || b.Provider != Provider || b.Email != Email || b.Since != Since || b.Methods.Count != Methods.Count) return false;
            foreach (var kv in Methods) if (!b.Methods.TryGetValue(kv.Key, out var e) || e != kv.Value) return false;
            return true;
        }
    }

    /// <summary>An account the player proved to be theirs too, before it is joined to the one signed in to.</summary>
    public class OtherAccount
    {
        public string Name;
        public int Points, Matches;
        public static OtherAccount From(Dictionary<string, object> o) =>
            o == null ? null : new OtherAccount { Name = Json.Str(o, "name") ?? "?", Points = Json.Int(o, "points"), Matches = Json.Int(o, "matches") };
    }

    /// <summary>The sign-in methods are part of the client. Only their availability comes from the server.</summary>
    public sealed class SignInAvailability
    {
        public static readonly IReadOnlyList<string> Methods = Array.AsReadOnly(new[] { "apple", "google" });
        public readonly string Error;
        public readonly bool Apple, Google;

        public SignInAvailability(ApiResult response)
        {
            if (!response.Ok) { Error = response.Error ?? "generic"; return; }
            if (response.Body == null || !response.Body.TryGetValue("apple", out var a) || !(a is bool apple)
                || !response.Body.TryGetValue("google", out var g) || !(g is bool google))
            {
                Error = "generic";
                return;
            }
            Apple = apple;
            Google = google;
        }

        public bool CanUse(string method) => method == "apple" ? Apple : method == "google" && Google;
    }

    /// <summary>A sign-in under way: its id to poll with and the provider's page to open.</summary>
    public class SignInStart { public string Id, Url; }

    /// <summary>An account call's answer: ok with the server's body, or its error code.</summary>
    public class ApiResult
    {
        public bool Ok;
        public string Error;
        public Dictionary<string, object> Body;
        public static ApiResult Fail(string error) => new ApiResult { Ok = false, Error = error };
    }

    public class ArchivedMove { public string Uci, San; }

    /// <summary>One finished game in the archive (Moves and StartFen only once opened).</summary>
    public class ArchivedGame
    {
        public string Id, Kind, Tc, You, Result, Reason, StartFen;
        public long EndedAt;
        public bool Rated;
        public int Plies;
        public PlayerInfo Opponent;
        public string OpponentAvatar;
        public bool OpponentDeleted;
        public int? RatingBefore, RatingAfter;
        public List<ArchivedMove> Moves;

        /// <summary>"win", "loss" or "draw" from the player's side.</summary>
        public string Outcome => Result == "1/2-1/2" ? "draw" : (Result == "1-0") == (You == "w") ? "win" : "loss";

        public static ArchivedGame From(Dictionary<string, object> o)
        {
            if (o == null || Json.Str(o, "id") == null) return null;
            var opp = Json.Obj(o, "opponent");
            var g = new ArchivedGame
            {
                Id = Json.Str(o, "id"),
                EndedAt = Json.Long(o, "endedAt"),
                Kind = Json.Str(o, "kind") ?? "invite",
                Rated = Json.Bool(o, "rated"),
                Tc = Json.Str(o, "tc") ?? "",
                You = Json.Str(o, "you") == "b" ? "b" : "w",
                Opponent = PlayerInfo.From(opp) ?? new PlayerInfo { Name = "?" },
                OpponentAvatar = Json.Str(opp, "avatar"),
                OpponentDeleted = Json.Bool(opp, "deleted"),
                Result = Json.Str(o, "result") ?? "1/2-1/2",
                Reason = Json.Str(o, "reason"),
                Plies = Json.Int(o, "plies"),
                StartFen = Json.Str(o, "startFen"),
            };
            var r = Json.Obj(o, "rating");
            if (r != null && Json.Has(r, "before") && Json.Has(r, "after")) { g.RatingBefore = Json.Int(r, "before"); g.RatingAfter = Json.Int(r, "after"); }
            var moves = Json.Arr(o, "moves");
            if (moves != null)
            {
                g.Moves = new List<ArchivedMove>();
                foreach (var m in moves)
                {
                    var uci = Json.Str(m, "uci");
                    if (uci == null) break;
                    g.Moves.Add(new ArchivedMove { Uci = uci, San = Json.Str(m, "san") ?? uci });
                }
            }
            return g;
        }

        /// <summary>The game as PGN text: players, time control, result and the moves.</summary>
        public string Pgn(string myName)
        {
            string white = You == "w" ? myName : Opponent.Name, black = You == "w" ? Opponent.Name : myName;
            var date = DateTimeOffset.FromUnixTimeMilliseconds(EndedAt).UtcDateTime.ToString("yyyy.MM.dd", CultureInfo.InvariantCulture);
            string esc(string s) => (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
            var sb = new StringBuilder();
            sb.Append("[Event \"").Append(Rated ? "Rated game" : "Online game").Append("\"]\n");
            sb.Append("[Site \"Chess Civilizations\"]\n[Date \"").Append(date).Append("\"]\n");
            sb.Append("[White \"").Append(esc(white)).Append("\"]\n[Black \"").Append(esc(black)).Append("\"]\n");
            sb.Append("[Result \"").Append(Result).Append("\"]\n");
            var tc = Tc.Split('+');
            if (tc.Length == 2 && int.TryParse(tc[0], out var min) && int.TryParse(tc[1], out var inc)) sb.Append("[TimeControl \"").Append(min * 60).Append('+').Append(inc).Append("\"]\n");
            bool custom = !string.IsNullOrEmpty(StartFen) && StartFen != ChessBoard.StartFen;
            if (custom) sb.Append("[SetUp \"1\"]\n[FEN \"").Append(StartFen).Append("\"]\n");
            sb.Append('\n');
            bool blackFirst = custom && StartFen.Split(' ').Length > 1 && StartFen.Split(' ')[1] == "b";
            int no = 1;
            if (custom && StartFen.Split(' ').Length > 5) int.TryParse(StartFen.Split(' ')[5], out no);
            var moves = Moves ?? new List<ArchivedMove>();
            for (int i = 0; i < moves.Count; i++)
            {
                bool whiteMove = (i % 2 == 0) != blackFirst;
                if (whiteMove) sb.Append(no).Append(". ");
                else if (i == 0) sb.Append(no).Append("... ");
                sb.Append(moves[i].San).Append(' ');
                if (!whiteMove) no++;
            }
            sb.Append(Result).Append('\n');
            return sb.ToString();
        }
    }

    public class BlockedPlayer { public string Id, Name, Civ; }

    public class ArchivePage
    {
        public List<ArchivedGame> Games = new List<ArchivedGame>();
        public bool More;
    }

    public partial class NetClient
    {
        /// <summary>The account this device is signed in to, or null for a guest.</summary>
        public AccountInfo Account { get; private set; }
        /// <summary>The account changed (signed in, created, changed, signed out, deleted): the account (or null) and the
        /// player's name when it changed with it.</summary>
        public event Action<AccountInfo, string> AccountChanged;
        /// <summary>Another device of this player sent new progress to the account.</summary>
        public event Action SaveChanged;
        /// <summary>Every player was removed from the server at this time (ms), and this device had not been told yet.</summary>
        public event Action<long> PlayersReset;
        /// <summary>The last reset of every player this device knows of (ms, 0: none); kept by the app.</summary>
        public long KnownReset;
        /// <summary>Tells this device's own saves from the player's other devices'.</summary>
        readonly string device = Guid.NewGuid().ToString("N");

        /// <summary>The server's session answers say when every player was last removed: told before anything else happens with
        /// this device's progress.</summary>
        void NoteReset(object body)
        {
            long at = Json.Long(body, "resetAt");
            if (at <= 0 || at == KnownReset) return;
            KnownReset = at;
            reportedPoints = null;
            PlayersReset?.Invoke(at);
        }

        /// <summary>A JSON call with this device's token. Makes sure a guest session exists first.</summary>
        async Task<ApiResult> Call(HttpMethod method, string path, Dictionary<string, object> body = null, bool raw = false)
        {
            if (!Configured) return ApiResult.Fail("no_server");
            if (string.IsNullOrEmpty(loadToken?.Invoke()) && !await EnsureSession()) return ApiResult.Fail("network");
            try
            {
                var req = new HttpRequestMessage(method, BaseUrl + path);
                if (body != null) req.Content = new StringContent(Json.Write(body), Encoding.UTF8, "application/json");
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + loadToken?.Invoke());
                var res = await http.SendAsync(req);
                var text = await res.Content.ReadAsStringAsync();
                if (raw && res.IsSuccessStatusCode) return new ApiResult { Ok = true, Body = new Dictionary<string, object> { ["text"] = text } };
                Dictionary<string, object> parsed = null;
                try { parsed = Json.Parse(text) as Dictionary<string, object>; } catch { }
                NoteReset(parsed);   // also with "no session", after a reset
                if (res.IsSuccessStatusCode) return new ApiResult { Ok = true, Body = parsed ?? new Dictionary<string, object>() };
                var error = Json.Str(parsed, "error") ?? ((int)res.StatusCode >= 500 ? "server" : "generic");
                if (error == "no_session") ForgetSession();
                return new ApiResult { Ok = false, Error = error };
            }
            catch { return ApiResult.Fail("network"); }
        }

        /// <summary>Who this device's session belongs to, without renaming the player (false: no session, or no answer).</summary>
        public async Task<bool> CheckSession()
        {
            if (!Configured || string.IsNullOrEmpty(loadToken?.Invoke())) return false;
            var r = await Call(HttpMethod.Get, "/api/session");
            if (!r.Ok) return false;
            Me = PlayerInfo.From(Json.Obj(r.Body, "player")) ?? Me;
            SetAccount(AccountInfo.From(Json.Obj(r.Body, "account")), null);
            return true;
        }

        /// <summary>Gives this device's session the profile just made (its name, civilization and portrait), without the socket.
        /// Nothing to do where there is no session yet: it is made with them later.</summary>
        public Task<bool> NameSession(string playerName, string playerCiv, string playerAvatar, string playerTitle = null)
        {
            name = playerName; civ = playerCiv; avatar = playerAvatar; title = playerTitle;
            return string.IsNullOrEmpty(loadToken?.Invoke()) ? Task.FromResult(false) : EnsureSession();
        }

        /// <summary>Creates the guest session (without the socket) when there is none yet.</summary>
        public async Task<bool> EnsureSession()
        {
            if (!Configured) return false;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/session")
                {
                    Content = SessionBody(),
                };
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                var old = loadToken?.Invoke();
                if (!string.IsNullOrEmpty(old)) req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + old);
                var res = await http.SendAsync(req);
                if (!res.IsSuccessStatusCode) return false;
                var body = Json.Parse(await res.Content.ReadAsStringAsync());
                NoteReset(body);
                Me = PlayerInfo.From(Json.Obj(body, "player")) ?? Me;
                SetAccount(AccountInfo.From(Json.Obj(body, "account")), null);
                var fresh = Json.Str(body, "token");
                if (!string.IsNullOrEmpty(fresh)) saveToken?.Invoke(fresh);
                noSession = false;
                return !string.IsNullOrEmpty(loadToken?.Invoke());
            }
            catch { return false; }
        }

        public async Task<SignInAvailability> Providers()
        {
            // Opening the account screen also connects the lobby. Reuse that initial guest session.
            var connecting = pending;
            if (connecting != null && string.IsNullOrEmpty(loadToken?.Invoke()))
            {
                // A stalled WebSocket must not block HTTP sign-in after the guest token arrives.
                await Task.WhenAny(connecting, Task.Delay(TimeSpan.FromSeconds(12)));
                if (string.IsNullOrEmpty(loadToken?.Invoke()))
                    return new SignInAvailability(ApiResult.Fail(Banned ? "banned" : "network"));
            }
            return new SignInAvailability(await Call(HttpMethod.Get, "/api/auth/providers"));
        }

        /// <summary>Starts signing in with "google" or "apple": open the page (App/SignInFlow.cs), then PollSignIn.
        /// `link`: connects the provider to the account this device is signed in to. `sheet`: the page is shown in a sheet over
        /// the game, which closes when the server sends it to the game's link.</summary>
        public async Task<(ApiResult result, SignInStart start)> StartSignIn(string provider, string lang, bool link = false, bool sheet = false)
        {
            var ask = new Dictionary<string, object> { ["provider"] = provider, ["client"] = "app", ["lang"] = lang == "tr" ? "tr" : "en" };
            if (link) ask["link"] = true;
            if (sheet) ask["sheet"] = true;
            var r = await Call(HttpMethod.Post, "/api/auth/oauth/start", ask);
            if (!r.Ok) return (r, null);
            var id = Json.Str(r.Body, "id");
            var url = Json.Str(r.Body, "url");
            return id == null || url == null || !url.StartsWith("https://") ? (ApiResult.Fail("generic"), null) : (r, new SignInStart { Id = id, Url = url });
        }

        /// <summary>How the sign-in stands: "pending", "account_created" (this guest became the account) or "signed_in"
        /// (this device moved to an existing account: new token, AccountChanged with its name, the socket reconnects).
        /// Connecting a second provider: "linked", or "other_account" (it has an account of its own, OtherAccount.From(body's
        /// "other"); JoinAccounts makes the two one).</summary>
        public async Task<(ApiResult result, string state)> PollSignIn(string id)
        {
            var r = await Call(HttpMethod.Post, "/api/auth/oauth/poll", new Dictionary<string, object> { ["id"] = id });
            if (!r.Ok) return (r, null);
            var result = Json.Str(r.Body, "result");
            if (result == "other_account") return (r, result);
            if (result == "account_created" || result == "linked")
            {
                SetAccount(AccountInfo.From(Json.Obj(r.Body, "account")), null, force: true);
                return (r, result);
            }
            if (result != "signed_in") return (r, "pending");
            var token = Json.Str(r.Body, "token");
            if (!string.IsNullOrEmpty(token)) saveToken?.Invoke(token);
            var player = PlayerInfo.From(Json.Obj(r.Body, "player"));
            noSession = false; reportedPoints = null;
            if (player != null)
            {
                Me = player; Card = null; name = player.Name;
                SetAccount(AccountInfo.From(Json.Obj(r.Body, "account")), player.Name, force: true);
                Reconnect();
            }
            else SetAccount(AccountInfo.From(Json.Obj(r.Body, "account")), null, force: true);
            return (r, result);
        }

        /// <summary>Joins the account found by an attempt ("other_account") to the one this device is signed in to.</summary>
        public async Task<ApiResult> JoinAccounts(string id)
        {
            var r = await Call(HttpMethod.Post, "/api/auth/oauth/join", new Dictionary<string, object> { ["id"] = id });
            if (r.Ok) SetAccount(AccountInfo.From(Json.Obj(r.Body, "account")), null, force: true);
            return r;
        }

        /// <summary>Deletes the account or this device's guest record (the session is enough; the screen asks first).</summary>
        public async Task<ApiResult> DeleteAccount()
        {
            var r = await Call(HttpMethod.Post, "/api/account/delete", new Dictionary<string, object>());
            if (r.Ok) ForgetSession();
            return r;
        }

        /// <summary>Signs out here, or on every device (their sockets close too). This device carries on as a new guest.</summary>
        public async Task<ApiResult> Logout(bool everywhere)
        {
            var r = await Call(HttpMethod.Post, "/api/auth/logout", new Dictionary<string, object> { ["all"] = everywhere });
            if (r.Ok) ForgetSession();
            return r;
        }

        /// <summary>The account's progress on the server (null: none stored yet, or the call failed — see the result).</summary>
        public async Task<(ApiResult result, Dictionary<string, object> save)> LoadSave()
        {
            var r = await Call(HttpMethod.Get, "/api/account/save");
            return (r, r.Ok ? CloudSave.Read(Json.Obj(r.Body, "save")) : null);
        }

        /// <summary>Whether nobody's account has the name yet; null when the server did not say. Makes no session.</summary>
        public async Task<bool?> NameFree(string name)
        {
            if (!Configured) return null;
            try
            {
                var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/name")
                {
                    Content = new StringContent(Json.Write(new Dictionary<string, object> { ["name"] = name }), Encoding.UTF8, "application/json"),
                };
                req.Headers.TryAddWithoutValidation("Origin", AppOrigin);
                var token = loadToken?.Invoke();
                if (!string.IsNullOrEmpty(token)) req.Headers.TryAddWithoutValidation("Authorization", "Bearer " + token);
                var asked = http.SendAsync(req);
                if (await Task.WhenAny(asked, Task.Delay(4000)) != asked) return null;
                var res = await asked;
                if (!res.IsSuccessStatusCode) return null;
                return Json.Parse(await res.Content.ReadAsStringAsync()) is Dictionary<string, object> o && o.TryGetValue("free", out var v) && v is bool b ? b : (bool?)null;
            }
            catch { return null; }
        }

        /// <summary>An account whose wanted name was taken (NameOpen) chooses its own, once.</summary>
        public async Task<ApiResult> ChooseName(string name)
        {
            var r = await Call(HttpMethod.Post, "/api/account/name", new Dictionary<string, object> { ["name"] = name });
            if (r.Ok && Account != null) Account.NameOpen = Json.Bool(Json.Obj(r.Body, "account"), "nameOpen");
            return r;
        }

        /// <summary>Sends this device's progress; the answer is the joined save (`replace`: overwrite it, after a profile reset).</summary>
        public async Task<(ApiResult result, Dictionary<string, object> save)> StoreSave(Dictionary<string, object> save, bool replace = false)
        {
            var body = new Dictionary<string, object> { ["save"] = save, ["device"] = device };
            if (replace) body["replace"] = true;
            if (KnownReset > 0) body["reset"] = KnownReset;
            var r = await Call(HttpMethod.Post, "/api/account/save", body);
            return (r, r.Ok ? CloudSave.Read(Json.Obj(r.Body, "save")) : null);
        }

        /// <summary>Everything the server keeps about the player, as JSON text (null when it failed).</summary>
        public async Task<string> ExportData()
        {
            var r = await Call(HttpMethod.Get, "/api/account/export", raw: true);
            return r.Ok ? Json.Str(r.Body, "text") : null;
        }

        /// <summary>The player's finished games, newest first; `before` = EndedAt of the last one shown.</summary>
        public async Task<(ApiResult result, ArchivePage page)> Archive(long? before = null, int limit = 20)
        {
            var q = "?limit=" + limit + (before.HasValue ? "&before=" + before.Value : "");
            var r = await Call(HttpMethod.Get, "/api/matches" + q);
            if (!r.Ok) return (r, null);
            var page = new ArchivePage { More = Json.Bool(r.Body, "more") };
            foreach (var o in Json.Arr(r.Body, "matches") ?? new List<object>())
            {
                var g = ArchivedGame.From(o as Dictionary<string, object>);
                if (g != null) page.Games.Add(g);
            }
            return (r, page);
        }

        /// <summary>One finished game with its moves.</summary>
        public async Task<(ApiResult result, ArchivedGame game)> Archived(string id)
        {
            var r = await Call(HttpMethod.Get, "/api/matches/" + Uri.EscapeDataString(id ?? ""));
            return r.Ok ? (r, ArchivedGame.From(Json.Obj(r.Body, "match"))) : (r, null);
        }

        public async Task<(ApiResult result, List<BlockedPlayer> list)> Blocks()
        {
            var r = await Call(HttpMethod.Get, "/api/blocks");
            if (!r.Ok) return (r, null);
            var list = new List<BlockedPlayer>();
            foreach (var o in Json.Arr(r.Body, "blocked") ?? new List<object>())
                if (Json.Str(o, "id") is string id) list.Add(new BlockedPlayer { Id = id, Name = Json.Str(o, "name") ?? "?", Civ = Json.Str(o, "civ") ?? "turkish" });
            return (r, list);
        }

        /// <summary>The shop (server/shop.ts): the civilization the server holds and the bought changes not used yet.</summary>
        public Task<ApiResult> Shop() => Call(HttpMethod.Get, "/api/shop");
        /// <summary>An App Store purchase in Apple's signed form; sending it again gives nothing twice.</summary>
        public Task<ApiResult> Redeem(string jws) => Call(HttpMethod.Post, "/api/shop/redeem", new Dictionary<string, object> { ["jws"] = jws });
        /// <summary>The same for a Google Play purchase: the purchase as Google wrote it, and Google's signature over it.</summary>
        public Task<ApiResult> RedeemGoogle(string data, string signature) =>
            Call(HttpMethod.Post, "/api/shop/redeem", new Dictionary<string, object> { ["data"] = data, ["signature"] = signature });
        /// <summary>Spends one bought change on another civilization.</summary>
        public Task<ApiResult> ChangeCivilization(string civ) => Call(HttpMethod.Post, "/api/shop/use", new Dictionary<string, object> { ["civ"] = civ });

        public Task<ApiResult> Block(string playerId) => Call(HttpMethod.Post, "/api/blocks", new Dictionary<string, object> { ["playerId"] = playerId });
        public Task<ApiResult> Unblock(string playerId) => Call(HttpMethod.Delete, "/api/blocks/" + Uri.EscapeDataString(playerId ?? ""));

        /// <summary>Reports the opponent of a shared game (reason: cheating, abuse, name, other), optionally blocking them too.</summary>
        public Task<ApiResult> Report(string matchId, string playerId, string reason, bool block) =>
            Call(HttpMethod.Post, "/api/reports", new Dictionary<string, object> { ["matchId"] = matchId, ["playerId"] = playerId, ["reason"] = reason, ["block"] = block });

        void SetAccount(AccountInfo a, string newName, bool force = false)
        {
            bool same = a == null ? Account == null : a.Same(Account);
            Account = a;
            if (!same || force) AccountChanged?.Invoke(a, newName);
        }

        /// <summary>The session is gone (signed out, deleted, ended on another device): carry on as a new guest.</summary>
        void ForgetSession()
        {
            saveToken?.Invoke(null);
            Me = null; Card = null;
            reportedPoints = null;
            SetAccount(null, null, force: true);
            Reconnect();
        }

        /// <summary>Drops the socket and, if online play was wanted, opens a new one with the session as it is now.</summary>
        void Reconnect()
        {
            bool was = wanted;
            var socket = ws;
            ws = null;
            life?.Cancel();
            if (socket != null) { try { _ = socket.CloseAsync(System.Net.WebSockets.WebSocketCloseStatus.NormalClosure, "session", System.Threading.CancellationToken.None); } catch { } }
            if (was) { wanted = true; _ = Connect(name, civ, avatar, title); }
        }
    }
}
