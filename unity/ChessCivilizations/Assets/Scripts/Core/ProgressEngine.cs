// Progress engine – game points per mode, achievement progress and awards (same rules as the web
// game's src/progress/progress.ts), and the ranked rating as last confirmed by the server.
//
// Every finished lesson or match is one ResultEvent with a unique id. Apply() records the id; the same
// id a second time changes nothing, so points and awards are written once.
using System;
using System.Collections.Generic;
using System.Linq;

namespace ChessCiv.Core
{
    [Serializable] public class Counter { public string key; public int value; }
    [Serializable] public class NamedSet { public string key; public List<string> values = new List<string>(); }
    [Serializable] public class Award { public string achievementId; public int tier; public int points; public string at; }

    /// <summary>The ranked rating as the server last reported it (games = 0: no ranked contact yet).</summary>
    [Serializable]
    public class RatingMirror
    {
        public int mmr, peak, games;
        /// <summary>The server's rated record; hasRecord false until the server sent one.</summary>
        public bool hasRecord;
        public int wins, losses, draws;
        public RatingMirror Clone() => (RatingMirror)MemberwiseClone();
    }

    /// <summary>The player's progress (stored inside the profile; lists only, so JsonUtility can save it).</summary>
    [Serializable]
    public class Progress
    {
        public int version = 1;
        /// <summary>Game points earned in each mode.</summary>
        public int tutorial, single, vs;
        public int achievementPoints;
        public List<Award> awards = new List<Award>();
        public List<Counter> counters = new List<Counter>();
        public List<NamedSet> sets = new List<NamedSet>();
        /// <summary>Lesson id → times completed.</summary>
        public List<Counter> lessons = new List<Counter>();
        /// <summary>Ids of results already applied (newest last).</summary>
        public List<string> processed = new List<string>();
        /// <summary>Cosmetic categories whose unlock notice was shown.</summary>
        public List<string> unlocksSeen = new List<string>();
        /// <summary>Ranked rating as last reported by the server (hasRating false until the first ranked contact).</summary>
        public bool hasRating;
        public RatingMirror rating = new RatingMirror();
        public int Peak => hasRating ? rating.peak : 0;

        public int Total => tutorial + single + vs;
        public int Level => Balance.LevelFromPoints(Total);
        public int PointsOf(Mode m) => m == Mode.Tutorial ? tutorial : m == Mode.Single ? single : vs;

        public int Count(string key) { var c = counters.Find(x => x.key == key); return c?.value ?? 0; }
        public void Inc(string key, int by = 1)
        {
            var c = counters.Find(x => x.key == key);
            if (c == null) counters.Add(c = new Counter { key = key });
            c.value += by;
        }
        public void SetCount(string key, int v) { var c = counters.Find(x => x.key == key); if (c == null) counters.Add(c = new Counter { key = key }); c.value = v; }
        public List<string> SetOf(string key) => sets.Find(s => s.key == key)?.values ?? new List<string>();
        public void AddTo(string key, string v)
        {
            var s = sets.Find(x => x.key == key);
            if (s == null) sets.Add(s = new NamedSet { key = key });
            if (!s.values.Contains(v)) s.values.Add(v);
        }
        public int LessonRuns(string id) => lessons.Find(x => x.key == id)?.value ?? 0;

        public Progress Clone()
        {
            var p = (Progress)MemberwiseClone();
            p.awards = awards.Select(a => new Award { achievementId = a.achievementId, tier = a.tier, points = a.points, at = a.at }).ToList();
            p.counters = counters.Select(c => new Counter { key = c.key, value = c.value }).ToList();
            p.sets = sets.Select(s => new NamedSet { key = s.key, values = new List<string>(s.values) }).ToList();
            p.lessons = lessons.Select(c => new Counter { key = c.key, value = c.value }).ToList();
            p.processed = new List<string>(processed);
            p.unlocksSeen = new List<string>(unlocksSeen);
            p.rating = (rating ?? new RatingMirror()).Clone();
            return p;
        }

        /// <summary>Brings a stored progress back to a consistent shape.</summary>
        public void Normalize()
        {
            tutorial = Math.Max(0, tutorial); single = Math.Max(0, single); vs = Math.Max(0, vs);
            awards = (awards ?? new List<Award>()).Where(a => a != null && !string.IsNullOrEmpty(a.achievementId)).ToList();
            achievementPoints = awards.Sum(a => Math.Max(0, a.points));   // always the sum of the awards
            counters = (counters ?? new List<Counter>()).Where(c => c != null && c.key != null).GroupBy(c => c.key).Select(g => new Counter { key = g.Key, value = Math.Max(0, g.Max(c => c.value)) }).ToList();
            sets = (sets ?? new List<NamedSet>()).Where(s => s != null && s.key != null).GroupBy(s => s.key).Select(g => new NamedSet { key = g.Key, values = g.SelectMany(s => s.values ?? new List<string>()).Distinct().ToList() }).ToList();
            lessons = (lessons ?? new List<Counter>()).Where(c => c != null && c.key != null).ToList();
            processed = (processed ?? new List<string>());
            if (processed.Count > ProgressEngine.ProcessedLimit) processed = processed.Skip(processed.Count - ProgressEngine.ProcessedLimit).ToList();
            unlocksSeen = (unlocksSeen ?? new List<string>()).Distinct().ToList();
            rating ??= new RatingMirror();
            rating.mmr = Math.Max(0, rating.mmr); rating.games = Math.Max(0, rating.games);
            rating.peak = Math.Max(rating.peak, rating.mmr);
            if (!hasRating) rating = new RatingMirror();
        }
    }

    public enum Outcome { Victory, Defeat, Draw }

    /// <summary>What a finished match did, counted for one player (the profile's side).</summary>
    public class MoveStats
    {
        public int PlayerMoves, CastleKing, CastleQueen, EnPassant, Promotions, UnderPromotions, Captures, QueenCaptures, Checks;
        /// <summary>The player delivered checkmate.</summary>
        public bool Mated;

        public static MoveStats Of(IReadOnlyList<PlayedMove> history, Side side, bool mated)
        {
            var s = new MoveStats { Mated = mated };
            foreach (var m in history)
            {
                if (m.Side != side) continue;
                s.PlayerMoves++;
                if (m.RookFrom >= 0) { if (Sq.File(m.Move.To) == 6) s.CastleKing++; else s.CastleQueen++; }
                if (m.CapturedType != PieceType.None)
                {
                    s.Captures++;
                    if (m.CapturedType == PieceType.Queen) s.QueenCaptures++;
                    if (m.CapturedSquare >= 0 && m.CapturedSquare != m.Move.To) s.EnPassant++;
                }
                if (m.PromotionType != PieceType.None) { s.Promotions++; if (m.PromotionType != PieceType.Queen) s.UnderPromotions++; }
                if (m.IsCheck) s.Checks++;
            }
            return s;
        }
    }

    /// <summary>Civilizations of the cosmetics equipped during the match (null = classic or shared).</summary>
    public struct LookCivs { public Civ? Board, Hall, Pieces; }

    public enum ResultKind { Lesson, Single, VsLocal, Ranked, Puzzle }

    /// <summary>One finished lesson or match.</summary>
    public class ResultEvent
    {
        public ResultKind Kind;
        public string Id;
        // lesson
        public string LessonId;
        public int Mistakes;
        // puzzle: its id and kind (mate1 | mate2 | mate3 | material), solved without a wrong move,
        // and the day number (Puzzles.DayNumber) when it was that day's puzzle of the day (-1 otherwise)
        public string PuzzleId, PuzzleKind;
        public bool Clean;
        public int Daily = -1;
        // match
        public Outcome Outcome;
        public Side Side;
        /// <summary>"checkmate", "stalemate", "resign" …</summary>
        public string Reason = "";
        public MoveStats Stats = new MoveStats();
        public LookCivs Look;
        public Difficulty Difficulty;
        // ranked: the player's rating after the game and this match's own before / after (from the server)
        public RatingMirror Rating;
        public int ChangeBefore = -1, ChangeAfter = -1;
    }

    public class PointsLine { public Mode Mode; public int Amount; public string Source; }
    public class AwardLine { public Achievement Achievement; public int Tier, Points; }
    public class AdvanceLine { public Achievement Achievement; public int Value, Target; }

    public class Report
    {
        public bool Duplicate;
        public List<PointsLine> Points = new List<PointsLine>();
        public List<AwardLine> Awards = new List<AwardLine>();
        /// <summary>Achievements that moved closer to their next tier (not yet reached).</summary>
        public List<AdvanceLine> Advanced = new List<AdvanceLine>();
        public int LevelBefore, LevelAfter;
        public List<CosmeticCategory> Unlocked = new List<CosmeticCategory>();
        /// <summary>Ranked: the rating before and after this match (null otherwise).</summary>
        public RatingMirror RatingBefore, RatingAfter;
        public int PointsTotal => Points.Sum(l => l.Amount);
    }

    public struct AchievementState { public int Value, Target, TiersDone, NextPoints; public bool Complete; }

    public static class ProgressEngine
    {
        public const int ProcessedLimit = 1000;
        static readonly Mode[] Modes = { Mode.Tutorial, Mode.Single, Mode.Vs };

        public static int Metric(Progress p, string id)
        {
            switch (id)
            {
                case "lessons.distinct": return p.SetOf("lessons").Count;
                case "lessons.flawless": return p.SetOf("lessonsFlawless").Count;
                case "single.difficultiesWon": return p.SetOf("single.difficultiesWon").Count;
                case "ranked.colorsWon": return p.SetOf("ranked.colorsWon").Count;
                case "puzzles.distinct": return p.SetOf("puzzles").Count;
                case "puzzles.clean": return p.SetOf("puzzlesClean").Count;
                case "rating.peak": return p.Peak;
                case "points.total": return p.Total;
                case "points.tutorial": return p.tutorial;
                case "points.single": return p.single;
                case "points.vs": return p.vs;
                case "points.modes": return Modes.Count(m => p.PointsOf(m) > 0);
                case "achievementPoints": return p.achievementPoints;
                case "level": return p.Level;
                default: return p.Count(id);
            }
        }

        public static int ConditionValue(Progress p, Achievement a) => a.Metric != null ? Metric(p, a.Metric) : p.SetOf(a.Set).Contains(a.Includes) ? 1 : 0;

        /// <summary>Current value, the next tier's target (or the last one when complete) and how many tiers are done.</summary>
        public static AchievementState State(Progress p, Achievement a)
        {
            int value = ConditionValue(p, a);
            int done = p.awards.Count(w => w.achievementId == a.Id);
            bool complete = done >= a.Tiers.Length;
            var next = complete ? a.Tiers[a.Tiers.Length - 1] : a.Tiers[done];
            return new AchievementState { Value = value, Target = next.Target, TiersDone = done, Complete = complete, NextPoints = complete ? 0 : next.Points };
        }

        /// <summary>Categories open at the highest MMR reached (see Balance.CosmeticMmr).</summary>
        public static List<CosmeticCategory> UnlockedCategories(int peak) => Balance.Categories.Where(c => peak >= Balance.CosmeticMmr(c)).ToList();
        public static bool IsCategoryUnlocked(Progress p, CosmeticCategory c) => p.Peak >= Balance.CosmeticMmr(c);
        /// <summary>The next category to open (null when all are open).</summary>
        public static CosmeticCategory? NextUnlock(Progress p) { foreach (var c in Balance.Categories) if (!IsCategoryUnlocked(p, c)) return c; return null; }

        static void Earn(Progress p, List<PointsLine> lines, Mode mode, int amount, string source)
        {
            if (amount <= 0) return;
            if (mode == Mode.Tutorial) p.tutorial += amount; else if (mode == Mode.Single) p.single += amount; else p.vs += amount;
            lines.Add(new PointsLine { Mode = mode, Amount = amount, Source = source });
        }

        static void CountSkills(Progress p, MoveStats s, Outcome outcome)
        {
            p.Inc("skill.castleKing", s.CastleKing); p.Inc("skill.castleQueen", s.CastleQueen); p.Inc("skill.enPassant", s.EnPassant);
            p.Inc("skill.promotions", s.Promotions); p.Inc("skill.underPromotions", s.UnderPromotions); p.Inc("skill.captures", s.Captures);
            p.Inc("skill.queenCaptures", s.QueenCaptures); p.Inc("skill.checks", s.Checks);
            p.SetCount("skill.maxPromotionsInMatch", Math.Max(p.Count("skill.maxPromotionsInMatch"), s.Promotions));
            if (s.Mated && outcome == Outcome.Victory)
            {
                p.Inc("skill.mates");
                if (s.PlayerMoves <= 25) p.Inc("skill.quickMates");
            }
            if (s.PlayerMoves >= 60) p.Inc("skill.longGames");
        }

        static void CountLook(Progress p, LookCivs look)
        {
            if (look.Board != null) p.Inc("look.civBoardMatches");
            if (look.Hall != null) p.Inc("look.civHallMatches");
            if (look.Pieces != null) p.Inc("look.civPiecesMatches");
            if (look.Board != null && look.Board == look.Hall && look.Hall == look.Pieces) p.Inc("look.fullSetMatches");
        }

        /// <summary>Awards every tier whose target is reached (repeats until stable: awards can reach new targets).</summary>
        public static List<AwardLine> Settle(Progress p, string now)
        {
            var outList = new List<AwardLine>();
            for (int guard = 0; guard < 10; guard++)
            {
                bool changed = false;
                foreach (var a in Achievements.All)
                {
                    var st = State(p, a);
                    if (st.Complete || st.Value < a.Tiers[st.TiersDone].Target) continue;
                    var tier = a.Tiers[st.TiersDone];
                    p.awards.Add(new Award { achievementId = a.Id, tier = st.TiersDone, points = tier.Points, at = now });
                    p.achievementPoints += tier.Points;
                    outList.Add(new AwardLine { Achievement = a, Tier = st.TiersDone, Points = tier.Points });
                    changed = true;
                }
                if (!changed) break;
            }
            return outList;
        }

        static string SourceOf(Outcome o) => o == Outcome.Victory ? "win" : o == Outcome.Draw ? "draw" : "loss";

        /// <summary>Applies one finished lesson or match. A result id seen before changes nothing (Duplicate).</summary>
        /// <summary>The puzzle of the day solved on <paramref name="day"/>: once per day; the streak goes on from yesterday, else starts again.</summary>
        static void ApplyDaily(Progress p, int day)
        {
            int last = p.Count("puzzles.dailyLast");
            if (day <= last) return;
            int streak = last == day - 1 ? p.Count("puzzles.dailyStreak") + 1 : 1;
            p.SetCount("puzzles.dailyLast", day);
            p.SetCount("puzzles.dailyStreak", streak);
            p.SetCount("puzzles.dailyBest", Math.Max(p.Count("puzzles.dailyBest"), streak));
            p.Inc("puzzles.dailyDays");
        }

        /// <summary>The days in a row the puzzle of the day was solved, as of <paramref name="today"/> (0 once a day was missed).</summary>
        public static int DailyStreak(Progress p, int today)
        {
            int last = p.Count("puzzles.dailyLast");
            return last == today || last == today - 1 ? p.Count("puzzles.dailyStreak") : 0;
        }

        public static (Progress progress, Report report) Apply(Progress prev, ResultEvent ev, string now = null)
        {
            now ??= DateTime.UtcNow.ToString("o");
            var report = new Report { LevelBefore = prev.Level, LevelAfter = prev.Level };
            if (prev.processed.Contains(ev.Id)) { report.Duplicate = true; return (prev, report); }
            var p = prev.Clone();
            p.processed.Add(ev.Id);
            if (p.processed.Count > ProcessedLimit) p.processed.RemoveAt(0);
            var before = Achievements.All.ToDictionary(a => a.Id, a => ConditionValue(p, a));
            var unlockedBefore = UnlockedCategories(p.Peak);
            var lines = report.Points;

            if (ev.Kind == ResultKind.Puzzle)
            {
                // no game points: puzzles are practice; achievements and the daily streak only
                p.Inc("puzzles.solves");
                p.AddTo("puzzles", ev.PuzzleId);
                if (ev.Clean) p.AddTo("puzzlesClean", ev.PuzzleId);
                p.AddTo("puzzleKinds", ev.PuzzleKind);
                if (ev.Daily >= 0) ApplyDaily(p, ev.Daily);
            }
            else if (ev.Kind == ResultKind.Lesson)
            {
                bool first = p.LessonRuns(ev.LessonId) == 0;
                var c = p.lessons.Find(x => x.key == ev.LessonId);
                if (c == null) p.lessons.Add(c = new Counter { key = ev.LessonId });
                c.value++;
                p.Inc("lessons.completions");
                p.AddTo("lessons", ev.LessonId);
                if (ev.Mistakes == 0) p.AddTo("lessonsFlawless", ev.LessonId);
                if (first) Earn(p, lines, Mode.Tutorial, Balance.LessonFirst, "lesson");
            }
            else
            {
                bool won = ev.Outcome == Outcome.Victory;
                if (ev.Kind == ResultKind.Single)
                {
                    p.Inc("single.games");
                    if (won)
                    {
                        p.Inc("single.wins");
                        p.AddTo("single.difficultiesWon", ev.Difficulty.ToString().ToLowerInvariant());
                        if (ev.Side == Side.Black) p.Inc("single.winsBlack");
                        if (ev.Reason == "checkmate") p.Inc("single.mates");
                    }
                    if (ev.Stats.PlayerMoves >= Balance.SingleMinPlayerMoves)
                    {
                        var table = won ? Balance.SingleWin : ev.Outcome == Outcome.Draw ? Balance.SingleDraw : Balance.SingleLoss;
                        Earn(p, lines, Mode.Single, table[(int)ev.Difficulty], SourceOf(ev.Outcome));
                        if (won && ev.Reason == "checkmate") Earn(p, lines, Mode.Single, Balance.CheckmateBonus, "checkmate");
                    }
                    else lines.Add(new PointsLine { Mode = Mode.Single, Amount = 0, Source = "short" });
                }
                else if (ev.Kind == ResultKind.Ranked)
                {
                    p.Inc("ranked.games");
                    if (won) { p.Inc("ranked.wins"); p.AddTo("ranked.colorsWon", ev.Side == Side.White ? "w" : "b"); }
                    if (ev.Outcome == Outcome.Draw) p.Inc("ranked.draws");
                    Earn(p, lines, Mode.Vs, won ? Balance.RankedWin : ev.Outcome == Outcome.Draw ? Balance.RankedDraw : Balance.RankedLoss, SourceOf(ev.Outcome));
                    if (ev.Rating != null)
                    {
                        // the match's own before / after from the server; the local mirror may already hold the new rating
                        var rBefore = ev.ChangeBefore >= 0 ? WithMmr(ev.Rating, ev.ChangeBefore) : p.hasRating ? p.rating.Clone() : null;
                        report.RatingBefore = rBefore;
                        report.RatingAfter = ev.ChangeAfter >= 0 ? WithMmr(ev.Rating, ev.ChangeAfter) : ev.Rating.Clone();
                        ApplyRating(p, ev.Rating);
                    }
                }
                else
                {
                    p.Inc("vsLocal.games");
                    if (won) p.Inc("vsLocal.wins");
                    if (ev.Stats.PlayerMoves >= Balance.LocalMinPlayerMoves)
                        Earn(p, lines, Mode.Vs, won ? Balance.LocalWin : ev.Outcome == Outcome.Draw ? Balance.LocalDraw : Balance.LocalLoss, SourceOf(ev.Outcome));
                    else lines.Add(new PointsLine { Mode = Mode.Vs, Amount = 0, Source = "short" });
                }
                CountSkills(p, ev.Stats, ev.Outcome);
                CountLook(p, ev.Look);
            }

            report.Awards = Settle(p, now);
            foreach (var a in Achievements.All)
            {
                var st = State(p, a);
                if (st.Complete || report.Awards.Any(w => w.Achievement == a)) continue;
                if (st.Value > before[a.Id]) report.Advanced.Add(new AdvanceLine { Achievement = a, Value = st.Value, Target = st.Target });
            }
            report.LevelAfter = p.Level;
            report.Unlocked = UnlockedCategories(p.Peak).Where(c => !unlockedBefore.Contains(c)).ToList();
            return (p, report);
        }

        static RatingMirror WithMmr(RatingMirror r, int mmr) { var c = r.Clone(); c.mmr = mmr; return c; }

        static void ApplyRating(Progress p, RatingMirror r)
        {
            var old = p.hasRating ? p.rating : null;
            var n = r.Clone();
            n.peak = Math.Max(Math.Max(r.peak, r.mmr), old?.peak ?? 0);
            n.games = Math.Max(r.games, old?.games ?? 0);
            if (!r.hasRecord && old != null && old.hasRecord) { n.hasRecord = true; n.wins = old.wins; n.losses = old.losses; n.draws = old.draws; }
            p.rating = n;
            p.hasRating = true;
        }

        /// <summary>The server's latest rating for this player (e.g. on connect): opens categories and MMR achievements.</summary>
        public static (Progress progress, List<CosmeticCategory> unlocked, List<AwardLine> awards) SyncRating(Progress prev, RatingMirror r, string now = null)
        {
            now ??= DateTime.UtcNow.ToString("o");
            var p = prev.Clone();
            var opened = UnlockedCategories(p.Peak);
            ApplyRating(p, r);
            var awards = Settle(p, now);
            return (p, UnlockedCategories(p.Peak).Where(c => !opened.Contains(c)).ToList(), awards);
        }
    }
}
