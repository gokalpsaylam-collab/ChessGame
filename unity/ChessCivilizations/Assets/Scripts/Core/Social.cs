// Friends and sportsmanship, as the server tells them.
using System.Collections.Generic;
using System.Net.Http;
using System.Threading.Tasks;

namespace ChessCiv.Core
{
    /// <summary>What opponents gave a player after their games: the mean of 1–5 stars, by how many players, and the
    /// place on the sportsmanship board (0: not on it).</summary>
    public class Sportsmanship
    {
        /// <summary>Fewer votes than this are not shown as a score yet.</summary>
        public const int MinVotes = 5;
        public double Score;
        public int Votes, Place;
        public bool Shown => Votes >= MinVotes;
        /// <summary>1 gold, 2 silver, 3 bronze rosette (places 4–10); 0 none.</summary>
        public int Rosette => Place < 1 || Place > 10 ? 0 : Place == 1 ? 1 : Place <= 3 ? 2 : 3;
        public static Sportsmanship From(Dictionary<string, object> o)
        {
            var s = new Sportsmanship();
            if (o == null) return s;
            s.Score = o.TryGetValue("score", out var v) && v is double d ? d : 0;
            s.Votes = Json.Int(o, "votes"); s.Place = Json.Int(o, "place");
            return s;
        }
    }

    /// <summary>Busy: here, but not to be invited. The player's own status is Online, Busy or Offline (hidden from friends).</summary>
    public enum FriendState { Offline, Busy, Online, Playing }

    /// <summary>One friend, one request or one place on the sportsmanship board.</summary>
    public class SocialPlayer
    {
        public PlayerInfo Info;
        public FriendState State;
        /// <summary>Playing: "ranked" or "friend", the time control, and whether the game may be watched.</summary>
        public string GameKind, GameTc;
        public bool CanWatch, You;
        /// <summary>Offline: how long ago they were last here, in minutes.</summary>
        public int LastSeenMinutes = -1;   // -1: not told

        public static SocialPlayer From(object o)
        {
            var d = o as Dictionary<string, object>;
            if (Json.Str(d, "id") == null) return null;
            var state = Json.Str(d, "state");
            var g = Json.Obj(d, "game");
            return new SocialPlayer
            {
                Info = PlayerInfo.From(d),
                State = state == "playing" ? FriendState.Playing : state == "online" ? Json.Bool(d, "busy") ? FriendState.Busy : FriendState.Online : FriendState.Offline,
                GameKind = Json.Str(g, "kind"), GameTc = Json.Str(g, "tc") ?? "", CanWatch = Json.Bool(g, "canWatch"),
                LastSeenMinutes = Json.Has(d, "lastSeen") ? System.Math.Max(0, Json.Int(d, "lastSeen")) : -1,
            };
        }
    }

    /// <summary>GET /api/friends (server/social.ts): the own code, whether friends see this player and may invite them, the friends, the requests to
    /// answer and the ones this player sent (a declined one still looks unanswered).</summary>
    public class FriendList
    {
        public string Code = "";
        public bool Hidden, Busy;
        public List<SocialPlayer> Friends = new List<SocialPlayer>(), Requests = new List<SocialPlayer>(), Sent = new List<SocialPlayer>();

        public static FriendList From(Dictionary<string, object> o)
        {
            var l = new FriendList { Code = Json.Str(o, "code") ?? "", Hidden = Json.Bool(o, "hidden"), Busy = Json.Bool(o, "busy") };
            foreach (var x in Json.Arr(o, "friends") ?? new List<object>()) if (SocialPlayer.From(x) is SocialPlayer f) l.Friends.Add(f);
            foreach (var x in Json.Arr(o, "requests") ?? new List<object>()) if (SocialPlayer.From(x) is SocialPlayer r) l.Requests.Add(r);
            foreach (var x in Json.Arr(o, "sent") ?? new List<object>()) if (SocialPlayer.From(x) is SocialPlayer s) l.Sent.Add(s);
            return l;
        }
    }

    public partial class NetClient
    {
        /// <summary>A request came, was accepted, or a friendship ended: read the list again.</summary>
        public event System.Action FriendsChanged;
        /// <summary>A friend calls this player to their open room: match id, time control, who.</summary>
        public event System.Action<string, string, PlayerInfo> FriendInvite;

        void HandleSocial(string type, object m)
        {
            if (type == "friends") FriendsChanged?.Invoke();
            else if (Json.Str(m, "matchId") is string id && PlayerInfo.From(Json.Obj(m, "from")) is PlayerInfo from) FriendInvite?.Invoke(id, Json.Str(m, "tc") ?? "", from);
        }

        public async Task<(ApiResult result, FriendList list)> Friends()
        {
            var r = await Call(HttpMethod.Get, "/api/friends");
            return (r, r.Ok ? FriendList.From(r.Body) : null);
        }

        /// <summary>Asks someone met in a game (or whose request came) to be a friend. Body "result": "sent", "accepted" (they had asked already) or "already".</summary>
        public Task<ApiResult> AddFriend(string playerId) => Call(HttpMethod.Post, "/api/friends", new Dictionary<string, object> { ["playerId"] = playerId });
        public Task<ApiResult> AddFriendByCode(string code) => Call(HttpMethod.Post, "/api/friends", new Dictionary<string, object> { ["code"] = code });
        public Task<ApiResult> AnswerFriend(string playerId, bool accept) => Call(HttpMethod.Post, "/api/friends/respond", new Dictionary<string, object> { ["playerId"] = playerId, ["accept"] = accept });
        /// <summary>Ends a friendship, or takes back a request this player sent.</summary>
        public Task<ApiResult> RemoveFriend(string playerId) => Call(HttpMethod.Delete, "/api/friends/" + System.Uri.EscapeDataString(playerId ?? ""));
        /// <summary>Hidden: friends see this player as offline. Busy: friends see them, but cannot invite them.</summary>
        public Task<ApiResult> SetStatus(bool hidden, bool busy) => Call(HttpMethod.Post, "/api/friends/privacy", new Dictionary<string, object> { ["hidden"] = hidden, ["busy"] = busy });
        /// <summary>1–5 stars for the opponent of a finished game; sending again changes them.</summary>
        public Task<ApiResult> RateOpponent(string matchId, int stars) => Call(HttpMethod.Post, "/api/ratings", new Dictionary<string, object> { ["matchId"] = matchId, ["stars"] = stars });
    }

    /// <summary>The computer's quick phrases: what it says back. Its own answers are not in the players' picker.</summary>
    public static class AiPhrases
    {
        public static readonly string[] Ids = { "ai_welcome", "ai_happens", "ai_take_time", "ai_finish_first", "ai_gladly", "ai_you_too", "ai_learned" };
        static readonly string[] English = { "You're welcome!", "It happens!", "Take your time.", "Let's finish this one first.", "Gladly!", "You too!", "You taught me something." };

        public static string Text(string id)
        {
            int i = System.Array.IndexOf(Ids, id);
            return i >= 0 ? Lang.T(English[i]) : QuickPhrases.Text(id);
        }

        /// <summary>The answer to a player's phrase; `over`: the game has ended, `aiWon`: the computer won it.</summary>
        public static string Reply(string phrase, bool over, bool aiWon) => phrase switch
        {
            "hello" => "hello",
            "good_luck" => "ai_you_too",
            "nice_move" => "thanks",
            "thanks" => "ai_welcome",
            "oops" => "ai_happens",
            "thinking" => "ai_take_time",
            "well_played" => over && !aiWon ? "ai_learned" : over ? "well_played" : "thanks",
            "rematch" => over ? "ai_gladly" : "ai_finish_first",
            _ => "hello",
        };
    }
}
