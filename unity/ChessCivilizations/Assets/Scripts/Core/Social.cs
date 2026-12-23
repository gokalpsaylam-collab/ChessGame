// Friends and sportsmanship, as the server tells them.
using System.Collections.Generic;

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
        /// <summary>1 gold, 2 silver, 3 bronze laurel (places 4–10); 0 none.</summary>
        public int Laurel => Place < 1 || Place > 10 ? 0 : Place == 1 ? 1 : Place <= 3 ? 2 : 3;
        public static Sportsmanship From(Dictionary<string, object> o)
        {
            var s = new Sportsmanship();
            if (o == null) return s;
            s.Score = o.TryGetValue("score", out var v) && v is double d ? d : 0;
            s.Votes = Json.Int(o, "votes"); s.Place = Json.Int(o, "place");
            return s;
        }
    }

    public enum FriendState { Offline, Online, Playing }

    /// <summary>One friend, one request or one place on the sportsmanship board.</summary>
    public class SocialPlayer
    {
        public PlayerInfo Info;
        public FriendState State;
        /// <summary>Playing: "ranked" or "friend", the time control, and whether the game may be watched.</summary>
        public string GameKind, GameTc;
        public bool CanWatch, You;
        /// <summary>Offline: how long ago they were last here, in minutes.</summary>
        public int LastSeenMinutes;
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
