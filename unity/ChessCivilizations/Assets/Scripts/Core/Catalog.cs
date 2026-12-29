// Content shared by all screens: civilizations, characters, boards, halls, avatars, ranks,
// and the player profile model with game points, achievements and the match look (same rules as the web game).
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
    }

    public class BoardDef { public string Id, Name, Description; public Civ? Civ; public string Ink; public bool Emblem; }
    public class HallDef { public string Id, Name, Description; public Civ? Civ; }
    public class TitleDef { public string Id, Name; }
    public class FrameDef
    {
        public string Id, Name, Hi, Lo;
        /// <summary>The two finest frames are rendered art around the ring (Resources/Art/Ui/&lt;Art&gt;), this many times its size,
        /// and are worn wherever the player is seen.</summary>
        public string Art; public float Scale = 1;
    }

    public static class Catalog
    {
        /// <summary>The frame worn outside the profile (menu, matches, friends): one of the two finest, else none.</summary>
        public static FrameDef Worn(string frameId) => Array.Find(Frames, f => f.Id == frameId && f.Art != null);

        public static readonly CivDef[] Civs =
        {
            new CivDef { Id = Civ.Turkish, Key = "turkish", Name = "Turkish", Tag = "Lords of the Steppe", Symbol = "Bozkurt & Old Turkic tamgas", Primary = "#7a161c", Secondary = "#e9e4da",
                Characters = new[] { "Khagan", "Khatun", "Shaman", "Steppe Horse Archer", "Wolf Shield Guard", "Steppe Spearman" },
                AiNames = new[] { "Kutlu the Scout", "Tonyukuk the Wise", "Bumin Khagan" },
                AvatarNames = new[] { "Master Bowyer", "Rider of the Steppe", "Keeper of the Yurt", "Elder of the Clan" } },
            new CivDef { Id = Civ.Japanese, Key = "japanese", Name = "Japan", Tag = "Way of the Blade", Symbol = "Rising Sun & the Great Wave", Primary = "#24366e", Secondary = "#b3202a",
                Characters = new[] { "Shogun", "Empress", "Temple Monk", "Samurai Cavalry", "Castle Shield Samurai", "Ashigaru Spearman" },
                AiNames = new[] { "Taro the Ashigaru", "Lady Tomoe", "Shogun Nobunaga" },
                AvatarNames = new[] { "The Elder Lord", "Harbor Merchant", "Master Calligrapher", "Woodblock Printer" } },
            new CivDef { Id = Civ.Egyptian, Key = "egyptian", Name = "Egypt", Tag = "Children of the Nile", Symbol = "Eye of Horus & Ankh", Primary = "#0f4f5e", Secondary = "#c9a24a",
                Characters = new[] { "Pharaoh", "Queen of the Nile", "High Priest", "Camel Rider", "Anubis Guardian", "Khopesh Warrior" },
                AiNames = new[] { "Ani the Scribe", "Vizier Imhotep", "Pharaoh Ramesses" },
                AvatarNames = new[] { "Temple Healer", "Master Builder", "Royal Scribe", "Daughter of the Nile" } },
            new CivDef { Id = Civ.Roman, Key = "roman", Name = "Rome", Tag = "Legions of the Eagle", Symbol = "Aquila & SPQR", Primary = "#1a1b1e", Secondary = "#c3c8cf",
                Characters = new[] { "Emperor", "Empress", "Pontifex", "Roman Cavalry", "Praetorian Guard", "Legionary" },
                AiNames = new[] { "Marcus the Legionary", "Legate Agrippa", "Imperator Caesar" },
                AvatarNames = new[] { "Harbor Magistrate", "Architect of the Forum", "Mosaic Artisan", "Aqueduct Engineer" } },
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
            new BoardDef { Id = "turkish-velvet", Civ = Civ.Turkish, Name = "Crimson Velvet", Description = "Crimson velvet and parchment squares in a gold-lined frame.", Ink = "#efcf95" },
            new BoardDef { Id = "japanese-navy", Civ = Civ.Japanese, Name = "Navy & Ivory", Description = "Navy and ivory squares in a lacquered frame with gold lines.", Ink = "#efd49c" },
            new BoardDef { Id = "roman-silver", Civ = Civ.Roman, Name = "Marble & Silver", Description = "Black and white marble in a silver-lined frame.", Ink = "#e8e7e4" },
            new BoardDef { Id = "egyptian-teal", Civ = Civ.Egyptian, Name = "Nile Teal", Description = "Teal and papyrus squares in a gold-lined frame.", Ink = "#efd9a0" },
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

        /// <summary>Ranks, step by step on the road of ranks (Balance.RankTiers); each has its gold insignia in Resources/Art/Ranks/&lt;id&gt;.</summary>
        public static readonly TitleDef[] Titles =
        {
            new TitleDef { Id = "recruit", Name = "Recruit" }, new TitleDef { Id = "novice", Name = "Novice" },
            new TitleDef { Id = "tactician", Name = "Tactician" }, new TitleDef { Id = "sentinel", Name = "Sentinel" },
            new TitleDef { Id = "regent", Name = "Regent" }, new TitleDef { Id = "sovereign", Name = "Sovereign" },
        };
        /// <summary>Titles from older saves, mapped onto the current ranks.</summary>
        public static readonly Dictionary<string, string> LegacyTitles = new Dictionary<string, string>
        {
            ["squire"] = "novice", ["commander"] = "tactician", ["strategist"] = "sentinel", ["warlord"] = "regent", ["emperor"] = "sovereign",
        };
        public static TitleDef Title(string id) => Array.Find(Titles, t => t.Id == id) ?? Titles[0];

        /// <summary>Profile frames around the avatar, step by step on the same road (metal colours: highlight / shadow).</summary>
        public static readonly FrameDef[] Frames =
        {
            new FrameDef { Id = "iron", Name = "Iron Ring", Hi = "#b9bcc0", Lo = "#3c3f43" },
            new FrameDef { Id = "silver", Name = "Imperial Silver", Hi = "#f1f3f6", Lo = "#5f666f" },
            new FrameDef { Id = "titanium", Name = "Titanium Crest", Hi = "#d9e4ee", Lo = "#3d4b58" },
            new FrameDef { Id = "gold", Name = "Antique Gold", Hi = "#e9cf8e", Lo = "#6b4c1c" },
            new FrameDef { Id = "laurel", Name = "Conqueror's Laurel", Hi = "#f4cf7c", Lo = "#5b3a0e", Art = "frame-laurel", Scale = 1.46f },
            new FrameDef { Id = "crown", Name = "Sovereign's Crown", Hi = "#f4cf7c", Lo = "#5b3a0e", Art = "frame-crown", Scale = 1.66f },
        };
        public static FrameDef Frame(string id) => Array.Find(Frames, f => f.Id == id) ?? Frames[0];

        public static BoardDef Board(string id) => Array.Find(Boards, b => b.Id == id) ?? Boards[0];
        public static HallDef Hall(string id) => Array.Find(Halls, h => h.Id == id) ?? Halls[0];

    }

    public static class Progression
    {
        /// <summary>The highest rank open at a level and a highest MMR.</summary>
        public static TitleDef TitleFor(int level, int peak) => Catalog.Titles[Balance.TopTier(level, peak)];
    }

    [Serializable]
    public class MatchRecord
    {
        /// <summary>"single" (vs computer), "vsLocal" (same device), "ranked" or "friend" (online).</summary>
        public string mode = "single";
        /// <summary>Online games: the opponent's name.</summary>
        public string opponentName = "";
        public string outcome; public string reason; public int opponentCiv; public int difficulty; public int color; public int moves;
        /// <summary>Game points this match earned.</summary>
        public int points;
        /// <summary>XP of a save from before game points (shown for old records only).</summary>
        public int xp;
        public string date;
        /// <summary>When it ended, UTC ISO 8601 (the cloud save's key for the record; empty in older saves).</summary>
        public string at = "";
        /// <summary>The civilization the player had (-1: an older save; the profile's is used).</summary>
        public int civ = -1;
    }

    /// <summary>One civilization's title and frame choice (the level is shared: it comes from all game points).</summary>
    [Serializable]
    public class CivRank
    {
        /// <summary>XP of a save from before game points (moved into the progress once).</summary>
        public int xp;
        public string titleId = "recruit";
        public string frameId = "iron";
        /// <summary>The player picked a rank below the highest open one; otherwise the rank rises by itself.</summary>
        public bool chosen;
    }

    /// <summary>Player profile (stored as JSON): identity, the look used in matches, the menu theme, game points and
    /// achievements (progress), per-civilization title and frame, statistics and history.</summary>
    [Serializable]
    public class Profile
    {
        public int version = 1;
        public bool onboarded;
        public string username = "";
        public int civ;                         // Civ
        public int avatar;                      // 1..4, 0 = civilization emblem
        /// <summary>Board, hall and piece set used in matches (independent of the civilization).</summary>
        public Look look = new Look();
        /// <summary>Main-menu theme; always one the player has opened.</summary>
        public string menuThemeId = Looks.DefaultTheme;
        public Progress progress = new Progress();
        /// <summary>0 = a save from before game points (migrated once by Normalize).</summary>
        public int progressVersion;
        public string titleId = "recruit";
        public string frameId = "iron";
        public List<CivRank> ranks = new List<CivRank>();   // one per Civ, by index
        public int rankCiv = -1;                // civilization the top-level title and frame belong to
        /// <summary>Taken from a cloud save on a device that does not know the account's rating yet: the steps asking for MMR
        /// are judged once it is known.</summary>
        public bool ratingPending;
        public int matches, victories, defeats, draws, checkmates;
        public List<MatchRecord> history = new List<MatchRecord>();
        // fields of older saves, read once by the migration
        public string boardId = "", hallId = "";
        public int xp;
        /// <summary>When the profile was made (UTC ISO 8601).</summary>
        public string createdAt = "";

        public Civ Civ { get => (Civ)Math.Clamp(civ, 0, 3); set => civ = (int)value; }
        public int Level => progress.Level;
        public int Points => progress.Total;
        public CivRank RankOf(Civ c) { Normalize(); return ranks[(int)c]; }
        public TitleDef Title => Catalog.Title(titleId);
        public FrameDef Frame => Catalog.Frame(frameId);

        public static string IsoNow() => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);

        public string DisplayName => CleanName(username);
        public static string CleanName(string s)
        {
            s = (s ?? "").Trim();
            var b = new System.Text.StringBuilder();
            foreach (var ch in s) if (ch >= ' ' && ch != '<' && ch != '>') b.Append(ch);
            s = b.ToString();
            while (s.Contains("  ")) s = s.Replace("  ", " ");
            return s.Length > 18 ? s.Substring(0, 18) : s;
        }

        public void Normalize()
        {
            civ = Math.Clamp(civ, 0, 3);
            avatar = Math.Clamp(avatar, 0, 4);
            username = CleanName(username);
            if (progress == null) progress = new Progress();
            if (look == null) look = new Look();
            if (ranks == null) ranks = new List<CivRank>();
            bool hadRanks = ranks.Count > 0;
            while (ranks.Count < 4) ranks.Add(new CivRank());
            if (ranks.Count > 4) ranks.RemoveRange(4, ranks.Count - 4);

            if (progressVersion < 1)
            {
                // a save from before game points: its XP becomes Single game points at half its value (levels cost
                // half as many points as they cost XP, so every level stays the same); its board and hall move to the look
                int legacyXp = 0;
                foreach (var r in ranks) legacyXp += Math.Max(0, r.xp);
                if (legacyXp == 0) legacyXp = Math.Max(0, xp);
                if (legacyXp > 0 && progress.Total == 0) { progress.single = legacyXp / 2; progress.processed.Add("legacy-xp"); }
                if (!string.IsNullOrEmpty(boardId)) look.board = boardId;
                if (!string.IsNullOrEmpty(hallId))
                {
                    var h = Array.Find(Catalog.Halls, x => x.Id == hallId);
                    if (h != null && h.Civ != null) look.hall = h.Id; else menuThemeId = hallId;
                }
                if (!hadRanks) { ranks[civ].titleId = titleId; ranks[civ].frameId = frameId; rankCiv = civ; }
                progressVersion = 1;
            }
            boardId = ""; hallId = ""; xp = 0;
            foreach (var r in ranks) r.xp = 0;

            progress.Normalize();
            look = Looks.Valid(look, progress, Civ);
            menuThemeId = Looks.EffectiveTheme(menuThemeId, progress);

            // the top-level title and frame are the choices for rankCiv; keep them, then load the active civilization
            if (rankCiv < 0 || rankCiv > 3) rankCiv = civ;
            ranks[rankCiv].titleId = titleId;
            ranks[rankCiv].frameId = frameId;
            rankCiv = civ;
            int lvl = Level, peak = progress.Peak;
            if (progress.hasRating) ratingPending = false;
            bool Held(int tier) => ratingPending && tier >= 0 && Balance.RankTiers[tier].mmr > 0;
            int top = Balance.TopTier(lvl, peak);
            foreach (var r in ranks)
            {
                if (r.titleId != null && Catalog.LegacyTitles.TryGetValue(r.titleId, out var mapped)) r.titleId = mapped;
                // the rank rises with the level and the rating; only a lower open one the player picked themselves stays
                int title = Array.FindIndex(Catalog.Titles, x => x.Id == r.titleId);
                r.chosen = r.chosen && title >= 0 && (Held(title) || title < top && Balance.TierOpen(title, lvl, peak));
                if (!r.chosen && !Held(title)) r.titleId = Catalog.Titles[top].Id;
                int frame = Array.FindIndex(Catalog.Frames, x => x.Id == r.frameId);
                if (!Held(frame) && !Balance.TierOpen(frame, lvl, peak)) r.frameId = Catalog.Frames[0].Id;
            }
            titleId = ranks[civ].titleId; frameId = ranks[civ].frameId;
            if (string.IsNullOrEmpty(createdAt)) createdAt = IsoNow();
            if (history == null) history = new List<MatchRecord>();
            if (history.Count > 50) history.RemoveRange(50, history.Count - 50);
        }

        /// <summary>The player picks the rank they show; anything below the highest open one stays when the level or the rating rises.</summary>
        public void ChooseTitle(string id)
        {
            titleId = ranks[civ].titleId = id;
            ranks[civ].chosen = id != Progression.TitleFor(Level, progress.Peak).Id;
        }

        /// <summary>Applies one finished lesson or match (once per result id) and, for a match, its statistics and history.</summary>
        public Report Apply(ResultEvent ev, MatchRecord record = null)
        {
            Normalize();
            var (next, report) = ProgressEngine.Apply(progress, ev);
            if (report.Duplicate) return report;
            progress = next;   // the rank rises with the level (Normalize below)
            if (record != null)
            {
                matches++;
                if (record.outcome == "victory") victories++; else if (record.outcome == "defeat") defeats++; else draws++;
                if (record.outcome == "victory" && record.reason == "checkmate") checkmates++;
                record.points = report.PointsTotal;
                record.date = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
                record.at = IsoNow();
                if (record.civ < 0) record.civ = civ;
                history.Insert(0, record);
            }
            Normalize();
            return report;
        }
    }

    /// <summary>Player settings (stored as JSON).</summary>
    [Serializable]
    /// <summary>A menu track: resource key (file name without extension), name, and, for a civilization's own music,
    /// that civilization and the player level that opens it.</summary>
    public readonly struct MenuTrack
    {
        public readonly string Key, Name;
        public readonly Civ? Civ;
        public readonly int Level;
        public MenuTrack(string key, string name, Civ? civ = null, int level = 0) { Key = key; Name = name; Civ = civ; Level = level; }
    }

    /// <summary>The main menu's music (files under Resources/Music): nine tracks open to everyone, and two per
    /// civilization that only its players hear, opened at player levels 6 and 12 (Balance.CivMusicLevels).</summary>
    public static class MenuMusic
    {
        /// <summary>Lang.T gives a Turkish name for the first four; the others keep the titles they came with.</summary>
        public static readonly MenuTrack[] Tracks =
        {
            new MenuTrack("amber", "Amber"),
            new MenuTrack("deep-lake", "Deep Lake"),
            new MenuTrack("sleepy-valley", "Sleepy Valley"),
            new MenuTrack("stone-arch", "Stone Arch"),
            new MenuTrack("lanternlight", "Lanternlight"),
            new MenuTrack("silent-atlas", "Silent Atlas"),
            new MenuTrack("silk-road", "Silk Road"),
            new MenuTrack("jade-garden", "Jade Garden"),
            new MenuTrack("marble-hall", "Marble Hall"),
            new MenuTrack("turkish-drum-of-the-sky", "Drum of the Sky", ChessCiv.Core.Civ.Turkish, Balance.CivMusicLevels[0]),
            new MenuTrack("turkish-winds-of-orkhon", "Winds of Orkhon", ChessCiv.Core.Civ.Turkish, Balance.CivMusicLevels[1]),
            new MenuTrack("rome-the-gilded-kithara", "The Gilded Kithara", ChessCiv.Core.Civ.Roman, Balance.CivMusicLevels[0]),
            new MenuTrack("rome-bronze-at-dawn", "Bronze at Dawn", ChessCiv.Core.Civ.Roman, Balance.CivMusicLevels[1]),
            new MenuTrack("egypt-lotus-on-the-nile", "Lotus on the Nile", ChessCiv.Core.Civ.Egyptian, Balance.CivMusicLevels[0]),
            new MenuTrack("egypt-echoes-of-hathor", "Echoes of Hathor", ChessCiv.Core.Civ.Egyptian, Balance.CivMusicLevels[1]),
            new MenuTrack("japan-rain-on-the-koto", "Rain on the Koto", ChessCiv.Core.Civ.Japanese, Balance.CivMusicLevels[0]),
            new MenuTrack("japan-the-phoenix-court", "The Phoenix Court", ChessCiv.Core.Civ.Japanese, Balance.CivMusicLevels[1]),
        };

        public const string Default = "amber";

        /// <summary>The track's place in the list; an unknown key (an old or edited save) falls back to the first.</summary>
        public static int Index(string key)
        {
            for (int i = 0; i < Tracks.Length; i++) if (Tracks[i].Key == key) return i;
            return 0;
        }

        /// <summary>Tracks the picker shows for a civilization: the shared ones and that civilization's own (open or not).</summary>
        public static int[] Shown(Civ civ)
        {
            var list = new System.Collections.Generic.List<int>();
            for (int i = 0; i < Tracks.Length; i++) if (Tracks[i].Civ == null || Tracks[i].Civ == civ) list.Add(i);
            return list.ToArray();
        }

        /// <summary>Can a player of this civilization and level choose the track?</summary>
        public static bool Open(MenuTrack t, Civ civ, int level) => t.Civ == null || (t.Civ == civ && level >= t.Level);

        /// <summary>What plays: the saved pick while it is open to the player's civilization and level, else the default.
        /// The pick stays saved, so it comes back with its civilization.</summary>
        public static string Resolve(string key, Civ civ, int level)
        {
            int i = Index(key);
            return Tracks[i].Key == key && Open(Tracks[i], civ, level) ? key : Default;
        }

        /// <summary>The civilization's tracks a level-up from <paramref name="before"/> to <paramref name="after"/> opened.</summary>
        public static MenuTrack[] OpenedBy(Civ civ, int before, int after) =>
            System.Linq.Enumerable.ToArray(System.Linq.Enumerable.Where(Tracks, t => t.Civ == civ && t.Level > before && t.Level <= after));

        /// <summary>The index <paramref name="step"/> places after <paramref name="index"/> in the civilization's list, wrapping.</summary>
        public static int Step(int index, int step, Civ civ)
        {
            var shown = Shown(civ);
            int at = System.Array.IndexOf(shown, index);
            if (at < 0) at = 0;
            int n = shown.Length;
            return shown[((at + step) % n + n) % n];
        }
    }

    public class Settings
    {
        /// <summary>Sound on/off (the speaker plate on the menu): off silences music, effects and voices.</summary>
        public bool soundOn = true;
        /// <summary>Background music: a MenuMusic key, its volume (under the effects), and whether matches have it too.</summary>
        public string menuMusic = MenuMusic.Default;
        public float musicVolume = 0.6f;
        public bool matchMusic = true;
        public float sfxVolume = 0.7f;
        /// <summary>The effects volume as heard: 0 while the sound is off.</summary>
        public float EffectsVolume => soundOn ? sfxVolume : 0;
        public int soundPack;                   // SoundPack
        public bool showLegalMoves = true;
        public bool battleCries = true;
        public bool animations = true;
        /// <summary>Play the opening film when the game starts.</summary>
        public bool introVideo = true;
        /// <summary>Online: show the quick phrases the opponent sends (off hides them; yours still go out).</summary>
        public bool opponentPhrases = true;
        /// <summary>Interface language: "en" or "tr" (a first launch is always in English).</summary>
        public string language = "en";
        /// <summary>The language when no settings are saved: English on a first launch. A player who made a profile before
        /// the language was saved at launch has seen the game in the device's language, and keeps it.</summary>
        public static string FirstLanguage(bool hasProfile, bool turkishDevice) => hasProfile && turkishDevice ? "tr" : "en";
        /// <summary>The game's own server, used until the player sets another address.</summary>
        public const string DefaultServer = "https://chesscivilization.com";
        /// <summary>The online server's address: always the game's own (Store.Load sets it; no longer a setting).</summary>
        public string onlineServer = DefaultServer;
        /// <summary>Phone layout: 0 automatic (small screens), 1 always, 2 never.</summary>
        public int phoneLayout;
    }
}
