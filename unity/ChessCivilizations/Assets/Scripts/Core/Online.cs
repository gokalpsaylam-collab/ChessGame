// Online protocol – the server's messages as typed objects (same shapes as the web game's
// src/online/OnlineClient.ts), the time controls, invite codes, the reconciliation of the local
// board with the server's committed move list, and the ranked result event built only from the
// server's final record (web: src/progress/matchEvents.ts).
using System;
using System.Collections.Generic;
using System.Linq;

namespace ChessCiv.Core
{
    public class PlayerInfo
    {
        public string Id, Name, Civ;
        public bool Online;
        /// <summary>The rank and look the player chose, their rating and sportsmanship (null / 0: not sent).</summary>
        public string Title, Avatar;
        /// <summary>The profile frame, sent only when it is one of the two finest and earned (laurel, crown).</summary>
        public string Frame;
        public int Mmr;
        public Sportsmanship Fair = new Sportsmanship();
        public static PlayerInfo From(Dictionary<string, object> o) => o == null ? null : new PlayerInfo
        {
            Id = Json.Str(o, "id"), Name = Json.Str(o, "name") ?? "Guest", Civ = Json.Str(o, "civ") ?? "turkish", Online = Json.Bool(o, "online"),
            Title = Json.Str(o, "title"), Avatar = Json.Str(o, "avatar"), Frame = Json.Str(o, "frame"), Mmr = Json.Int(o, "mmr"), Fair = Sportsmanship.From(Json.Obj(o, "fair")),
        };
        /// <summary>The civilization by its server key (turkish, japanese, roman, egyptian).</summary>
        public Civ CivEnum => Catalog.Civs.FirstOrDefault(c => c.Key == Civ)?.Id ?? Core.Civ.Turkish;
    }

    public class OnlineRating
    {
        public int Mmr, Peak, Games;
        public bool HasRecord;
        public int Wins, Losses, Draws;
        public static OnlineRating From(Dictionary<string, object> o)
        {
            if (o == null) return null;
            var r = new OnlineRating { Mmr = Json.Int(o, "mmr"), Peak = Json.Int(o, "peak"), Games = Json.Int(o, "games") };
            if (Json.Has(o, "wins") && Json.Has(o, "losses") && Json.Has(o, "draws")) { r.HasRecord = true; r.Wins = Json.Int(o, "wins"); r.Losses = Json.Int(o, "losses"); r.Draws = Json.Int(o, "draws"); }
            return r;
        }
        public RatingMirror Mirror() => new RatingMirror { mmr = Mmr, peak = Math.Max(Peak, Mmr), games = Games, hasRecord = HasRecord, wins = Wins, losses = Losses, draws = Draws };
    }

    /// <summary>One leaderboard row: public name, civilization id, the chosen avatar ("turkish-2", or null), score,
    /// rated games (Ranked board, else -1); `You` marks the asking player's own row.</summary>
    public class BoardRow
    {
        public string Name, Civ, Avatar;
        public int Score, Games = -1;
        public bool You;
    }

    /// <summary>Quick phrases in online matches (web: src/online/phrases.ts, same ids in the same order). Only the id
    /// travels; each game shows it in its own language. The English text is also the translation key.</summary>
    public static class QuickPhrases
    {
        public static readonly string[] Ids = { "hello", "good_luck", "nice_move", "thanks", "oops", "thinking", "well_played", "rematch" };
        static readonly string[] English = { "Hello!", "Good luck!", "Nice move!", "Thanks!", "Oops!", "Let me think…", "Well played!", "Rematch?" };
        /// <summary>At most one phrase per player in this many seconds (the server enforces it too).</summary>
        public const float GapSeconds = 3f;
        public static bool IsValid(string id) => id != null && Array.IndexOf(Ids, id) >= 0;
        public static string Text(string id) { int i = Array.IndexOf(Ids, id); return i < 0 ? "" : Lang.T(English[i]); }
    }

    /// <summary>The asking player's own place on one board: `Rank` among `Of` listed players.</summary>
    public class Standing
    {
        public int Rank, Of, Score, Games = -1;

        public static Standing From(object o)
        {
            if (!(o is Dictionary<string, object> d)) return null;
            bool Whole(string k, out int v) { v = 0; if (!d.TryGetValue(k, out var x) || !(x is double n) || double.IsNaN(n) || double.IsInfinity(n) || n < 0 || n != Math.Floor(n)) return false; v = (int)n; return true; }
            if (!Whole("rank", out int rank) || !Whole("of", out int of) || rank < 1 || rank > of) return null;
            if (!d.TryGetValue("score", out var sc) || !(sc is double score) || double.IsNaN(score) || double.IsInfinity(score)) return null;
            return new Standing { Rank = rank, Of = of, Score = (int)Math.Round(score), Games = Whole("games", out int g) ? g : -1 };
        }
    }

    /// <summary>The boards (web: OnlineClient.leaderboard): ranked MMR and achievement points on the main menu, and
    /// sportsmanship on the friends screen (in the server's order, which weighs the number of votes too).</summary>
    public class Boards
    {
        public const int Rows = 10;
        public List<BoardRow> Ranked = new List<BoardRow>(), Achievement = new List<BoardRow>();
        /// <summary>Only with a session (`HasMe`): the player's place on each board, null while they are not on it.</summary>
        public bool HasMe;
        public Standing MeRanked, MeAchievement;
        public List<SocialPlayer> Fair = new List<SocialPlayer>();
        /// <summary>The asking player's own sportsmanship (`Place` = the real rank, also below the ten), or null.</summary>
        public Sportsmanship MeFair;

        /// <summary>Reads GET /api/leaderboard; malformed rows are dropped, each board is sorted high to low and cut to ten.</summary>
        public static Boards From(object body)
        {
            var b = new Boards();
            b.Ranked = RowsOf(Json.Arr(body, "ranked"));
            b.Achievement = RowsOf(Json.Arr(body, "achievement"));
            foreach (var o in Json.Arr(body, "fair") ?? new List<object>())
            {
                if (b.Fair.Count == Rows || !(o is Dictionary<string, object> d) || Json.Str(d, "name") == null || Json.Str(d, "civ") == null) continue;
                var p = PlayerInfo.From(d);
                p.Fair = Sportsmanship.From(d);
                p.Fair.Place = b.Fair.Count + 1;
                b.Fair.Add(new SocialPlayer { Info = p, You = Json.Bool(d, "you") });
            }
            var me = Json.Obj(body, "me");
            if (me != null)
            {
                b.HasMe = true;
                b.MeRanked = me.TryGetValue("ranked", out var r) ? Standing.From(r) : null;
                b.MeAchievement = me.TryGetValue("achievement", out var a) ? Standing.From(a) : null;
                if (Json.Obj(me, "fair") is Dictionary<string, object> f) { b.MeFair = Sportsmanship.From(f); b.MeFair.Place = Json.Int(f, "rank"); }
            }
            return b;
        }

        static List<BoardRow> RowsOf(List<object> list)
        {
            var rows = new List<BoardRow>();
            if (list == null) return rows;
            foreach (var o in list)
            {
                var name = Json.Str(o, "name"); var civ = Json.Str(o, "civ");
                if (name == null || civ == null || !(o is Dictionary<string, object> d) || !(d.TryGetValue("score", out var sc) && sc is double n) || double.IsNaN(n) || double.IsInfinity(n)) continue;
                var avatar = Json.Str(o, "avatar");
                if (avatar != null && !System.Text.RegularExpressions.Regex.IsMatch(avatar, "^[a-z]+-[1-9]$")) avatar = null;
                int games = d.TryGetValue("games", out var g) && g is double gn && !double.IsNaN(gn) && !double.IsInfinity(gn) ? (int)Math.Round(gn) : -1;
                rows.Add(new BoardRow { Name = name, Civ = civ, Avatar = avatar, Score = (int)Math.Round(n), Games = games, You = Json.Bool(o, "you") });
            }
            rows.Sort((x, y) => y.Score.CompareTo(x.Score));
            if (rows.Count > Rows) rows.RemoveRange(Rows, rows.Count - Rows);
            return rows;
        }
    }

    /// <summary>One match as the server shows it to this player.</summary>
    public class MatchView
    {
        public string Id, Kind, Status, Role, StartFen, Fen, Reason, Result, InviteCode, NextMatchId;
        public int Version;
        public string TcId; public long InitialMs, IncrementMs;
        public Side? You;
        public PlayerInfo Creator, Opponent;
        public bool ReadyYou, ReadyOpponent, RematchYou, RematchOpponent, Rated;
        public List<(string uci, string san)> Moves = new List<(string, string)>();
        public Side Turn;
        public long ClockW, ClockB; public Side? Running;
        public long ServerNow, InviteExpiresAt;
        public Side? DrawOffer;
        public List<string> Claims = new List<string>();
        /// <summary>Rated and finished: both ratings before / after; RatingAborted when it ended before both sides moved.</summary>
        public bool HasRating, RatingAborted;
        public int WBefore, WAfter, BBefore, BAfter;
        public OnlineRating MyRating;
        /// <summary>Players, while the match is pending or live: the watch code, whether watching is open (neither player
        /// closed it), whether this player allows it, and how many watch now. Spectators: none of it.</summary>
        public bool HasWatch, WatchOpen, WatchYouAllow;
        public string WatchCode;
        public int WatchCount;
        /// <summary>Who sits on each side (a player id; for spectators "creator" / "opponent").</summary>
        public string White, Black;
        /// <summary>Spectators: how far their view runs behind the game (ms).</summary>
        public long DelayMs;
        /// <summary>Players, while the opponent is disconnected in a live game: from when (server ms) the game can be claimed.</summary>
        public bool HasAbandon;
        public long AbandonClaimAt;

        static Side? SideOf(string s) => s == "w" ? Side.White : s == "b" ? Side.Black : (Side?)null;

        public static MatchView From(Dictionary<string, object> o)
        {
            if (o == null) return null;
            var v = new MatchView
            {
                Id = Json.Str(o, "id"), Kind = Json.Str(o, "kind"), Status = Json.Str(o, "status"), Role = Json.Str(o, "role"),
                Version = Json.Int(o, "version"), You = SideOf(Json.Str(o, "you")),
                Creator = PlayerInfo.From(Json.Obj(o, "creator")), Opponent = PlayerInfo.From(Json.Obj(o, "opponent")),
                StartFen = Json.Str(o, "startFen") ?? ChessBoard.StartFen, Fen = Json.Str(o, "fen"),
                Turn = Json.Str(o, "turn") == "b" ? Side.Black : Side.White,
                ServerNow = Json.Long(o, "serverNow"), DrawOffer = SideOf(Json.Str(o, "drawOffer")),
                Result = Json.Str(o, "result"), Reason = Json.Str(o, "reason"), NextMatchId = Json.Str(o, "nextMatchId"),
                Rated = Json.Bool(o, "rated"), InviteCode = Json.Str(o, "inviteCode"), InviteExpiresAt = Json.Long(o, "inviteExpiresAt"),
                MyRating = OnlineRating.From(Json.Obj(o, "myRating")),
                White = Json.Str(o, "white"), Black = Json.Str(o, "black"), DelayMs = Json.Long(o, "delayMs"),
            };
            var w = Json.Obj(o, "watch");
            if (w != null && Json.Str(w, "code") is string wc)
            {
                v.HasWatch = true; v.WatchCode = wc; v.WatchOpen = Json.Bool(w, "open"); v.WatchYouAllow = Json.Bool(w, "youAllow");
                v.WatchCount = Math.Max(0, Json.Int(w, "count"));
            }
            var ab = Json.Obj(o, "abandon");
            if (ab != null && Json.Long(ab, "claimAt") > 0) { v.HasAbandon = true; v.AbandonClaimAt = Json.Long(ab, "claimAt"); }
            var tc = Json.Obj(o, "tc");
            v.TcId = Json.Str(tc, "id") ?? ""; v.InitialMs = Json.Long(tc, "initialMs"); v.IncrementMs = Json.Long(tc, "incrementMs");
            var ready = Json.Obj(o, "ready"); v.ReadyYou = Json.Bool(ready, "you"); v.ReadyOpponent = Json.Bool(ready, "opponent");
            var re = Json.Obj(o, "rematch"); v.RematchYou = Json.Bool(re, "you"); v.RematchOpponent = Json.Bool(re, "opponent");
            foreach (var m in Json.Arr(o, "moves") ?? new List<object>()) v.Moves.Add((Json.Str(m, "uci"), Json.Str(m, "san")));
            var cl = Json.Obj(o, "clocks"); v.ClockW = Json.Long(cl, "w"); v.ClockB = Json.Long(cl, "b"); v.Running = SideOf(Json.Str(cl, "running"));
            foreach (var c in Json.Arr(o, "claims") ?? new List<object>()) if (c is string s) v.Claims.Add(s);
            var r = Json.Obj(o, "rating");
            if (r != null)
            {
                if (Json.Bool(r, "aborted")) v.RatingAborted = true;
                else if (Json.Obj(r, "w") != null && Json.Obj(r, "b") != null)
                {
                    v.HasRating = true;
                    v.WBefore = Json.Int(Json.Obj(r, "w"), "before"); v.WAfter = Json.Int(Json.Obj(r, "w"), "after");
                    v.BBefore = Json.Int(Json.Obj(r, "b"), "before"); v.BAfter = Json.Int(Json.Obj(r, "b"), "after");
                }
            }
            return v;
        }

        /// <summary>Watching someone else's game: no seat, read only, a few seconds behind.</summary>
        public bool Spectating => Role == "spectator";
        /// <summary>The player on a side (null while the seat is empty).</summary>
        public PlayerInfo Seat(Side s)
        {
            var id = s == Side.White ? White : Black;
            if (id == null) return null;
            if (Opponent != null && Opponent.Id == id) return Opponent;
            return Creator != null && Creator.Id == id ? Creator : null;
        }
        /// <summary>The top banner's player: the opponent, or (watching) black.</summary>
        public PlayerInfo OpponentInfo => Spectating ? Seat(Side.Black) : Role == "creator" ? Opponent : Creator;
        /// <summary>This player as the server shows them (null while watching).</summary>
        public PlayerInfo Mine => Spectating ? null : Role == "creator" ? Creator : Opponent;
        public long ClockOf(Side s) => s == Side.White ? ClockW : ClockB;
        public bool Active => Status == "active";
        public bool Finished => Status == "finished";
        /// <summary>Winner from the result string (null: a draw or not finished).</summary>
        public Side? Winner => Result == "1-0" ? Side.White : Result == "0-1" ? Side.Black : (Side?)null;
    }

    public class Ack
    {
        public string RequestId, Error;
        public bool Ok;
        public MatchView Match;
        public string Queued;
        public OnlineRating Rating;
        /// <summary>session.sync: this player as the others see them.</summary>
        public PlayerInfo Me;
        /// <summary>match.watch: the match now watched, and the spectator delay (ms).</summary>
        public string Watching;
        public long DelayMs;
        public static Ack From(Dictionary<string, object> o) => new Ack
        {
            RequestId = Json.Str(o, "requestId"), Ok = Json.Bool(o, "ok"), Error = Json.Str(o, "error"),
            Match = MatchView.From(Json.Obj(o, "match")), Queued = Json.Str(o, "queued"), Rating = OnlineRating.From(Json.Obj(o, "rating")), Me = PlayerInfo.From(Json.Obj(o, "me")),
            Watching = Json.Str(o, "watching"), DelayMs = Json.Long(o, "delayMs"),
        };
        public static Ack Failed(string error) => new Ack { Ok = false, Error = error };
    }

    public static class OnlineRules
    {
        /// <summary>Private rooms (Play a Friend) and the automatic pairing (ranked) time controls.</summary>
        public static readonly string[] FriendTcs = { "3+2", "5+3", "10+0", "15+10" };
        public static readonly string[] QueueTcs = { "5+3", "10+0" };
        public const string InviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

        /// <summary>"abcd-2345" and "ABCD2345" are the same code; null when it cannot be one.</summary>
        public static string NormalizeInvite(string code)
        {
            if (code == null) return null;
            var c = code.Trim().ToUpperInvariant().Replace("-", "").Replace(" ", "");
            if (c.Length != 8 || c.Any(ch => InviteAlphabet.IndexOf(ch) < 0)) return null;
            return c;
        }

        public static string FormatInvite(string code) => code != null && code.Length == 8 ? code.Substring(0, 4) + "-" + code.Substring(4) : code ?? "";

        /// <summary>Watch codes are ten symbols from the same alphabet ("abcde-23456" = "ABCDE23456"); a whole watch
        /// link ("…#watch=CODE") works too. Null when it cannot be one.</summary>
        public static string NormalizeWatch(string code)
        {
            if (code == null) return null;
            int at = code.IndexOf("#watch=", StringComparison.Ordinal);
            if (at >= 0) code = code.Substring(at + 7);
            var c = code.Trim().ToUpperInvariant().Replace("-", "").Replace(" ", "");
            if (c.Length != 10 || c.Any(ch => InviteAlphabet.IndexOf(ch) < 0)) return null;
            return c;
        }

        public static string FormatWatch(string code) => code != null && code.Length == 10 ? code.Substring(0, 5) + "-" + code.Substring(5) : code ?? "";

        /// <summary>A request id the server accepts ([A-Za-z0-9_-]{8,64}).</summary>
        public static string NewRequestId() => "r" + Guid.NewGuid().ToString("N");

        public static string ReasonCode(GameOverReason r) => r switch
        {
            GameOverReason.Checkmate => "checkmate", GameOverReason.Stalemate => "stalemate", GameOverReason.InsufficientMaterial => "insufficient_material",
            GameOverReason.FivefoldRepetition => "fivefold_repetition", GameOverReason.SeventyFiveMoves => "seventy_five_moves", GameOverReason.DeadPosition => "dead_position",
            GameOverReason.ThreefoldRepetition => "threefold_repetition", GameOverReason.FiftyMoves => "fifty_moves", _ => "",
        };
    }

    /// <summary>What a server state means for the local board (the server's committed moves are the truth).</summary>
    public enum SyncStep { Same, KeepPending, OneMore, Rebuild }

    public static class OnlineSync
    {
        /// <summary>Compares the local move list with the server's: nothing new, our move still on its way,
        /// exactly one new move to play, or anything else (rebuild from the server).</summary>
        public static SyncStep Compare(IReadOnlyList<string> local, IReadOnlyList<string> server, bool moveInFlight)
        {
            bool Same(int n) { for (int i = 0; i < n; i++) if (server[i] != local[i]) return false; return true; }
            if (server.Count == local.Count && Same(server.Count)) return SyncStep.Same;
            if (moveInFlight && server.Count == local.Count - 1 && Same(server.Count)) return SyncStep.KeepPending;
            if (server.Count == local.Count + 1 && Same(local.Count)) return SyncStep.OneMore;
            return SyncStep.Rebuild;
        }

        /// <summary>The server's game replayed from its start position (stops at the first move it cannot play).</summary>
        public static ChessBoard Replay(string startFen, IEnumerable<string> ucis)
        {
            var b = new ChessBoard(startFen);
            foreach (var u in ucis) if (b.TryPlayUci(u) == null) break;
            return b;
        }

        public static Outcome OutcomeFor(string result, Side you) =>
            result == "1/2-1/2" ? Outcome.Draw : (result == "1-0") == (you == Side.White) ? Outcome.Victory : Outcome.Defeat;

        /// <summary>A ranked result for the viewer, or null when the match gives no rewards: not rated, not finished,
        /// aborted before both sides moved, or without the server's rating. The id is the match id, so it applies once.</summary>
        public static ResultEvent RankedEvent(MatchView v, LookCivs look)
        {
            if (v == null || !v.Rated || !v.Finished || v.You == null || string.IsNullOrEmpty(v.Result) || !v.HasRating) return null;
            var you = v.You.Value;
            var outcome = OutcomeFor(v.Result, you);
            var history = Replay(v.StartFen, v.Moves.Select(m => m.uci)).History;
            bool mated = v.Reason == "checkmate" && outcome == Outcome.Victory;
            return new ResultEvent
            {
                Kind = ResultKind.Ranked,
                Id = "ranked:" + v.Id,
                Outcome = outcome,
                Side = you,
                Reason = v.Reason ?? "",
                Stats = MoveStats.Of(history, you, mated),
                Look = look,
                Rating = v.MyRating?.Mirror(),
                ChangeBefore = you == Side.White ? v.WBefore : v.BBefore,
                ChangeAfter = you == Side.White ? v.WAfter : v.BAfter,
            };
        }
    }
}
