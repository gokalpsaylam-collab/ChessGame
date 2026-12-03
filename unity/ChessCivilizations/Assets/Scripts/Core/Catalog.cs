// Content shared by all screens: civilizations, characters, boards, halls, avatars, ranks,
// and the player profile model with XP progression (same rules as the web game).
using System;
using System.Collections.Generic;

namespace ChessCiv.Core
{
    public enum Civ { Turkish, Japanese, Egyptian, Roman }

    public class CivDef
    {
        public Civ Id;
        public string Key, Name, Tag, Symbol;
        public string Primary, Secondary;               // palette (hex)
        public string[] Characters;                     // king, queen, bishop, knight, rook, pawn
        public string[] AiNames;                        // easy, normal, hard
        public string[] AvatarNames;
        public string[] BattleCries;                    // spoken language + English in brackets
    }

    public class BoardDef { public string Id, Name, Description; public Civ? Civ; public string Ink; public bool Emblem; }
    public class HallDef { public string Id, Name, Description; public Civ? Civ; }
    public class TitleDef { public string Id, Name; public int UnlockLevel; }
    public class FrameDef { public string Id, Name, Hi, Lo; public int UnlockLevel; }

    public static class Catalog
    {
        public static readonly CivDef[] Civs =
        {
            new CivDef { Id = Civ.Turkish, Key = "turkish", Name = "Türks", Tag = "Lords of the Steppe", Symbol = "Bozkurt & Old Turkic tamgas", Primary = "#7a161c", Secondary = "#e9e4da",
                Characters = new[] { "Khagan", "Khatun", "Shaman", "Steppe Horse Archer", "Wolf Shield Guard", "Steppe Spearman" },
                AiNames = new[] { "Kutlu the Scout", "Tonyukuk the Wise", "Bumin Khagan" },
                AvatarNames = new[] { "Master Bowyer", "Rider of the Steppe", "Keeper of the Yurt", "Elder of the Clan" },
                BattleCries = new[] { "Şah!|Check!", "Şahın tehlikede!|Your king is in danger!", "Kaçacak yerin kalmadı!|You have nowhere left to run!" } },
            new CivDef { Id = Civ.Japanese, Key = "japanese", Name = "Japan", Tag = "Way of the Blade", Symbol = "Rising Sun & the Great Wave", Primary = "#24366e", Secondary = "#b3202a",
                Characters = new[] { "Shogun", "Empress", "Temple Monk", "Samurai Cavalry", "Castle Shield Samurai", "Ashigaru Spearman" },
                AiNames = new[] { "Taro the Ashigaru", "Lady Tomoe", "Shogun Nobunaga" },
                AvatarNames = new[] { "The Elder Lord", "Harbor Merchant", "Master Calligrapher", "Woodblock Printer" },
                BattleCries = new[] { "Ōte!|Check!", "Ōte da!|That is check!", "Kakugo seyo!|Prepare yourself!" } },
            new CivDef { Id = Civ.Egyptian, Key = "egyptian", Name = "Egypt", Tag = "Children of the Nile", Symbol = "Eye of Horus & Ankh", Primary = "#0f4f5e", Secondary = "#c9a24a",
                Characters = new[] { "Pharaoh", "Queen of the Nile", "High Priest", "Camel Rider", "Anubis Guardian", "Khopesh Warrior" },
                AiNames = new[] { "Ani the Scribe", "Vizier Imhotep", "Pharaoh Ramesses" },
                AvatarNames = new[] { "Temple Healer", "Master Builder", "Royal Scribe", "Daughter of the Nile" },
                BattleCries = new[] { "Kiş melik!|Check!", "al-Malik fī khaṭar!|The king is in danger!", "Iḥdhar yā malik!|Beware, O king!" } },
            new CivDef { Id = Civ.Roman, Key = "roman", Name = "Rome", Tag = "Legions of the Eagle", Symbol = "Aquila & SPQR", Primary = "#1a1b1e", Secondary = "#c3c8cf",
                Characters = new[] { "Emperor", "Empress", "Pontifex", "Roman Cavalry", "Praetorian Guard", "Legionary" },
                AiNames = new[] { "Marcus the Recruit", "Legate Agrippa", "Imperator Caesar" },
                AvatarNames = new[] { "Harbor Magistrate", "Architect of the Forum", "Mosaic Artisan", "Aqueduct Engineer" },
                BattleCries = new[] { "Cave, rex!|Beware, king!", "Rex in periculo est!|The king is in danger!", "Ad regem!|At the king!" } },
        };

        public static CivDef Get(Civ c) => Civs[(int)c];
        public static readonly string[] RoleNames = { "king", "queen", "bishop", "knight", "rook", "pawn" };
        public static readonly string[] RoleTitles = { "King", "Queen", "Bishop", "Knight", "Rook", "Pawn" };

        /// <summary>Index into RoleNames for an engine piece type.</summary>
        public static int RoleIndex(PieceType t) => t switch
        {
            PieceType.King => 0, PieceType.Queen => 1, PieceType.Bishop => 2, PieceType.Knight => 3, PieceType.Rook => 4, _ => 5,
        };

        public static readonly BoardDef[] Boards =
        {
            new BoardDef { Id = "marble-walnut", Name = "Stone & Walnut", Description = "Light stone and warm walnut squares.", Ink = "#e4ddcf" },
            new BoardDef { Id = "turkish-walnut", Civ = Civ.Turkish, Name = "Walnut & Crimson", Description = "Crimson and ivory in a walnut frame.", Ink = "#e4ddcf", Emblem = true },
            new BoardDef { Id = "turkish-crimson", Civ = Civ.Turkish, Name = "Crimson Felt", Description = "Deep red felt and the wolf emblem.", Ink = "#e4ddcf", Emblem = true },
            new BoardDef { Id = "japanese-washi", Civ = Civ.Japanese, Name = "Washi & Indigo", Description = "Indigo on washi paper, red lacquer line.", Ink = "#3a3128", Emblem = true },
            new BoardDef { Id = "japanese-indigo", Civ = Civ.Japanese, Name = "Indigo Sun", Description = "Navy squares under the rising sun.", Ink = "#e4ddcf", Emblem = true },
            new BoardDef { Id = "roman-mosaic", Civ = Civ.Roman, Name = "Forum Mosaic", Description = "Charcoal and ivory tesserae in travertine.", Ink = "#3a3128", Emblem = true },
            new BoardDef { Id = "roman-obsidian", Civ = Civ.Roman, Name = "Obsidian & Marble", Description = "White marble and black stone, silver eagle.", Ink = "#e4ddcf", Emblem = true },
            new BoardDef { Id = "egyptian-malachite", Civ = Civ.Egyptian, Name = "Malachite", Description = "Petrol green and papyrus, Eye of Horus.", Ink = "#e4ddcf", Emblem = true },
            new BoardDef { Id = "egyptian-sand", Civ = Civ.Egyptian, Name = "Desert Sand", Description = "Teal faience on sandstone.", Ink = "#3a3128", Emblem = true },
        };

        public static readonly HallDef[] Halls =
        {
            new HallDef { Id = "throne-hall", Name = "Celestial Throne Hall", Description = "Moonlit marble hall beneath the orbiting rings." },
            new HallDef { Id = "knights-gambit", Name = "Knight's Gambit", Description = "An ivory knight charges through golden dust." },
            new HallDef { Id = "window-of-dawn", Name = "Window of Dawn", Description = "First light across an ancient stone board." },
            new HallDef { Id = "clockwork-board", Name = "Clockwork Board", Description = "Brass gears beneath a marble battlefield." },
            new HallDef { Id = "storm-of-kings", Name = "Storm of Kings", Description = "Two armies under lightning and rain." },
            new HallDef { Id = "steppe-dawn", Civ = Civ.Turkish, Name = "Dawn over the Steppe", Description = "Yurts, balbal stones and snow-capped peaks." },
            new HallDef { Id = "khagan-court", Civ = Civ.Turkish, Name = "Rose Terrace of the Khagan", Description = "Carved arches, red silk and roses." },
            new HallDef { Id = "sakura-garden", Civ = Civ.Japanese, Name = "Sakura Garden", Description = "Cherry blossoms beneath Mount Fuji." },
            new HallDef { Id = "castle-rain", Civ = Civ.Japanese, Name = "Castle in the Rain", Description = "Lanterns on wet stone below the castle." },
            new HallDef { Id = "forum-night", Civ = Civ.Roman, Name = "Forum by Moonlight", Description = "Temples and torchlit marble at night." },
            new HallDef { Id = "colosseum", Civ = Civ.Roman, Name = "The Colosseum", Description = "Light over the marble arena." },
            new HallDef { Id = "nile-moon", Civ = Civ.Egyptian, Name = "Moonlit Nile Terrace", Description = "Lotus columns above the night river." },
            new HallDef { Id = "giza-dusk", Civ = Civ.Egyptian, Name = "Sands of Giza", Description = "The pyramids at sunset." },
        };

        /// <summary>Ranks; each has its gold insignia in Resources/Art/Ranks/&lt;id&gt;.</summary>
        public static readonly TitleDef[] Titles =
        {
            new TitleDef { Id = "recruit", Name = "Recruit", UnlockLevel = 1 }, new TitleDef { Id = "novice", Name = "Novice", UnlockLevel = 3 },
            new TitleDef { Id = "tactician", Name = "Tactician", UnlockLevel = 6 }, new TitleDef { Id = "sentinel", Name = "Sentinel", UnlockLevel = 10 },
            new TitleDef { Id = "regent", Name = "Regent", UnlockLevel = 15 }, new TitleDef { Id = "sovereign", Name = "Sovereign", UnlockLevel = 20 },
        };
        /// <summary>Titles from older saves, mapped onto the current ranks.</summary>
        public static readonly Dictionary<string, string> LegacyTitles = new Dictionary<string, string>
        {
            ["squire"] = "novice", ["commander"] = "tactician", ["strategist"] = "sentinel", ["warlord"] = "regent", ["emperor"] = "sovereign",
        };
        public static TitleDef Title(string id) => Array.Find(Titles, t => t.Id == id) ?? Titles[0];

        /// <summary>Profile frames around the avatar (metal colours: highlight / shadow).</summary>
        public static readonly FrameDef[] Frames =
        {
            new FrameDef { Id = "iron", Name = "Iron Ring", UnlockLevel = 1, Hi = "#b9bcc0", Lo = "#3c3f43" },
            new FrameDef { Id = "silver", Name = "Imperial Silver", UnlockLevel = 3, Hi = "#f1f3f6", Lo = "#5f666f" },
            new FrameDef { Id = "titanium", Name = "Titanium Crest", UnlockLevel = 6, Hi = "#d9e4ee", Lo = "#3d4b58" },
            new FrameDef { Id = "gold", Name = "Antique Gold", UnlockLevel = 10, Hi = "#e9cf8e", Lo = "#6b4c1c" },
        };
        public static FrameDef Frame(string id) => Array.Find(Frames, f => f.Id == id) ?? Frames[0];

        public static IEnumerable<BoardDef> BoardsFor(Civ c) { foreach (var b in Boards) if (b.Civ == c) yield return b; foreach (var b in Boards) if (b.Civ == null) yield return b; }
        public static IEnumerable<HallDef> HallsFor(Civ c) { foreach (var h in Halls) if (h.Civ == c) yield return h; foreach (var h in Halls) if (h.Civ == null) yield return h; }
        public static BoardDef Board(string id) => Array.Find(Boards, b => b.Id == id) ?? Boards[0];
        public static HallDef Hall(string id) => Array.Find(Halls, h => h.Id == id) ?? Halls[0];

        /// <summary>Keep a shared or matching item, otherwise the civilization's first own one.</summary>
        public static string BoardForCiv(Civ c, string current) { var b = Board(current); return b.Civ == null || b.Civ == c ? b.Id : Array.Find(Boards, x => x.Civ == c).Id; }
        public static string HallForCiv(Civ c, string current) { var h = Hall(current); return h.Civ == null || h.Civ == c ? h.Id : Array.Find(Halls, x => x.Civ == c).Id; }
        public static string FirstBoard(Civ c) => Array.Find(Boards, x => x.Civ == c).Id;
        public static string FirstHall(Civ c) => Array.Find(Halls, x => x.Civ == c).Id;
    }

    public static class Progression
    {
        public static int MatchXp(string outcome, Difficulty d, bool byCheckmate)
        {
            double b = outcome == "victory" ? 100 + (byCheckmate ? 25 : 0) : outcome == "draw" ? 50 : 25;
            double mult = d == Difficulty.Easy ? 1 : d == Difficulty.Normal ? 1.25 : 1.5;
            return (int)Math.Round(b * mult, MidpointRounding.AwayFromZero);
        }
        public static int XpForLevel(int level) { int n = Math.Max(0, level - 1); return 50 * n * (n + 1); }
        public static int LevelFromXp(int xp) { int l = 1; while (XpForLevel(l + 1) <= xp) l++; return l; }
        public static TitleDef TitleFor(int level) { var t = Catalog.Titles[0]; foreach (var x in Catalog.Titles) if (x.UnlockLevel <= level) t = x; return t; }
    }

    [Serializable]
    public class MatchRecord { public string outcome; public string reason; public int opponentCiv; public int difficulty; public int moves; public int xp; public string date; }
    /// <summary>One civilization's rank progress and choices.</summary>
    /// <summary>The player's profile (stored as JSON).</summary>
    [Serializable]
    public class CivRank
    {
        public int xp;
        public string titleId = "recruit";
        public string frameId = "iron";
    }

    /// <summary>Player profile (stored as JSON). Rank, title and frame progress separately for each civilization;
    /// xp / titleId / frameId are the active civilization's values.</summary>
    [Serializable]
    public class Profile
    {
        public int version = 1;
        public bool onboarded;
        public string username = "";
        public int civ;                         // Civ
        public int avatar;                      // 1..4, 0 = civilization emblem
        public string boardId = "marble-walnut";
        public string hallId = "throne-hall";
        public string titleId = "recruit";
        public string frameId = "iron";
        public int xp;
        public List<CivRank> ranks = new List<CivRank>();   // one per Civ, by index
        public int rankCiv = -1;                // civilization the top-level rank fields belong to
        public int matches, victories, defeats, draws, checkmates;
        public List<MatchRecord> history = new List<MatchRecord>();

        public Civ Civ { get => (Civ)Math.Clamp(civ, 0, 3); set => civ = (int)value; }
        public int Level => Progression.LevelFromXp(xp);
        public CivRank RankOf(Civ c) { Normalize(); return ranks[(int)c]; }
        public TitleDef Title => Catalog.Title(titleId);
        public FrameDef Frame => Catalog.Frame(frameId);

        public static string CleanName(string s)
        {
            s = (s ?? "").Trim();
            while (s.Contains("  ")) s = s.Replace("  ", " ");
            return s.Length > 18 ? s.Substring(0, 18) : s;
        }

        public void Normalize()
        {
            civ = Math.Clamp(civ, 0, 3);
            avatar = Math.Clamp(avatar, 0, 4);
            username = CleanName(username);
            boardId = Catalog.BoardForCiv(Civ, boardId);
            hallId = Catalog.HallForCiv(Civ, hallId);
            // per-civilization ranks; an old save's XP and choices go to its current civilization
            if (ranks == null) ranks = new List<CivRank>();
            bool legacy = ranks.Count == 0;
            while (ranks.Count < 4) ranks.Add(new CivRank());
            if (ranks.Count > 4) ranks.RemoveRange(4, ranks.Count - 4);
            if (legacy) { ranks[civ] = new CivRank { xp = Math.Max(0, xp), titleId = titleId, frameId = frameId }; rankCiv = civ; }
            if (rankCiv < 0 || rankCiv > 3) rankCiv = civ;
            // the top-level title and frame are the choices for rankCiv; keep them, then load the active civilization
            ranks[rankCiv].titleId = titleId;
            ranks[rankCiv].frameId = frameId;
            rankCiv = civ;
            foreach (var r in ranks)
            {
                r.xp = Math.Max(0, r.xp);
                int lvl = Progression.LevelFromXp(r.xp);
                // chosen rank and frame must exist and be unlocked for that civilization
                if (r.titleId != null && Catalog.LegacyTitles.TryGetValue(r.titleId, out var mapped)) r.titleId = mapped;
                var title = Catalog.Title(r.titleId);
                r.titleId = title.UnlockLevel <= lvl ? title.Id : Catalog.Titles[0].Id;
                var frame = Catalog.Frame(r.frameId);
                r.frameId = frame.UnlockLevel <= lvl ? frame.Id : Catalog.Frames[0].Id;
            }
            xp = ranks[civ].xp; titleId = ranks[civ].titleId; frameId = ranks[civ].frameId;
            if (history == null) history = new List<MatchRecord>();
            if (history.Count > 50) history.RemoveRange(50, history.Count - 50);
        }

        public int Record(Civ played, string outcome, string reason, Civ opponent, Difficulty d, int moves)
        {
            int gained = Progression.MatchXp(outcome, d, reason == "Checkmate");
            matches++;
            if (outcome == "victory") victories++; else if (outcome == "defeat") defeats++; else draws++;
            if (outcome == "victory" && reason == "Checkmate") checkmates++;
            Normalize();
            ranks[(int)played].xp += gained;
            history.Insert(0, new MatchRecord { outcome = outcome, reason = reason, opponentCiv = (int)opponent, difficulty = (int)d, moves = moves, xp = gained, date = DateTime.Now.ToString("yyyy-MM-dd HH:mm") });
            Normalize();
            return gained;
        }
    }

    /// <summary>Player settings (stored as JSON).</summary>
    [Serializable]
    public class Settings
    {
        public float sfxVolume = 0.7f;
        public int soundPack;                   // SoundPack
        public bool showLegalMoves = true;
        public bool battleCries = true;
        public bool animations = true;
    }
}
