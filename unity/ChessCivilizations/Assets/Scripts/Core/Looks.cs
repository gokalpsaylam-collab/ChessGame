// Looks – the three independent cosmetic selections used in a match (web: src/profile/looks.ts):
// the board, the hall (the painting behind the match) and the piece set. Board and hall have a
// classic choice that is always open; the piece set has three free starter sets (Ivory & Ebony is
// the default, Cut Stone opens at level 3, Palace Seal at level 5); the civilization choices open by
// category with the highest ranked MMR (Balance.CosmeticMmr) and are shown only while playing that civilization.
// Also the main-menu themes (web: src/profile/menuThemes.ts).
using System;
using System.Collections.Generic;
using System.Linq;

namespace ChessCiv.Core
{
    [Serializable]
    public class Look
    {
        public string board = Looks.Classic;
        public string hall = Looks.Classic;
        /// <summary>A starter set id or a civilization key (that civilization's character set).</summary>
        public string pieces = Looks.DefaultPieceSet;
        public Look Copy() => new Look { board = board, hall = hall, pieces = pieces };
    }

    public class LookChoice
    {
        public string Id;
        public CosmeticCategory Category;
        /// <summary>Civilization the choice belongs to (null = classic / shared).</summary>
        public Civ? Civ;
        /// <summary>Free choices need no category unlock.</summary>
        public bool Free;
        /// <summary>Player level a choice needs, if any (0 = none).</summary>
        public int Level;
    }

    public class MenuThemeDef
    {
        public string Id, NameEn, NameTr, DescEn, DescTr;
        /// <summary>The painting (Resources/Art/Halls/&lt;Art&gt;, with a "-soft" copy for the other screens).</summary>
        public string Art;
        /// <summary>Player level that opens it (1 = from the start).</summary>
        public int Level;
        public string Name => Lang.Tr ? NameTr : NameEn;
        public string Desc => Lang.Tr ? DescTr : DescEn;
    }

    public static class Looks
    {
        public const string Classic = "classic";
        /// <summary>Starter piece sets, listed by the level that opens them.</summary>
        public static readonly string[] StarterSets = { "ivory-ebony", "cut-stone", "palace-seal" };
        public const string DefaultPieceSet = "ivory-ebony";
        public static bool IsStarterSet(string id) => Array.IndexOf(StarterSets, id) >= 0;
        public static int StarterLevel(string id) => Balance.StarterSetLevels.TryGetValue(id, out var l) ? l : 0;

        static Civ? CivOfKey(string key) { foreach (var c in Catalog.Civs) if (c.Key == key) return c.Id; return null; }

        public static readonly LookChoice[] BoardChoices =
            new[] { new LookChoice { Id = Classic, Category = CosmeticCategory.Board, Free = true } }
            .Concat(Catalog.Boards.Select(b => new LookChoice { Id = b.Id, Category = CosmeticCategory.Board, Civ = b.Civ, Free = b.Civ == null })).ToArray();

        /// <summary>The classic hall and the eight civilization halls (two per civilization).</summary>
        public static readonly LookChoice[] HallChoices =
            new[] { new LookChoice { Id = Classic, Category = CosmeticCategory.Hall, Free = true } }
            .Concat(Catalog.Halls.Where(h => h.Civ != null).Select(h => new LookChoice { Id = h.Id, Category = CosmeticCategory.Hall, Civ = h.Civ })).ToArray();

        public static readonly LookChoice[] PieceChoices =
            StarterSets.Select(id => new LookChoice { Id = id, Category = CosmeticCategory.Pieces, Free = true, Level = StarterLevel(id) })
            .Concat(Catalog.Civs.Select(c => new LookChoice { Id = c.Key, Category = CosmeticCategory.Pieces, Civ = c.Id })).ToArray();

        public static LookChoice[] Choices(CosmeticCategory c) => c == CosmeticCategory.Board ? BoardChoices : c == CosmeticCategory.Hall ? HallChoices : PieceChoices;
        public static LookChoice Choice(CosmeticCategory c, string id) => Array.Find(Choices(c), x => x.Id == id);

        /// <summary>Open: the player's level reaches the choice's level (if any), and it is free or its category is open.</summary>
        public static bool IsOpen(LookChoice c, Progress p)
        {
            if (c.Level > 0 && p.Level < c.Level) return false;
            return c.Free || ProgressEngine.IsCategoryUnlocked(p, c.Category);
        }

        /// <summary>Civilization items belong to their civilization: a player sees only the free ones and those of the civilization they play.</summary>
        public static bool IsVisible(LookChoice c, Civ civ) => c.Civ == null || c.Civ == civ;
        public static IEnumerable<LookChoice> Visible(CosmeticCategory cat, Civ civ) => Choices(cat).Where(c => IsVisible(c, civ));

        static string Get(Look l, CosmeticCategory c) => c == CosmeticCategory.Board ? l.board : c == CosmeticCategory.Hall ? l.hall : l.pieces;
        static void Set(Look l, CosmeticCategory c, string v) { if (c == CosmeticCategory.Board) l.board = v; else if (c == CosmeticCategory.Hall) l.hall = v; else l.pieces = v; }

        /// <summary>A stored look made valid: unknown or locked choices, and another civilization's items, fall back to classic (pieces: Ivory &amp; Ebony).</summary>
        public static Look Valid(Look raw, Progress p, Civ civ)
        {
            var o = new Look();
            if (raw == null) return o;
            foreach (var cat in Balance.Categories)
            {
                var c = Choice(cat, Get(raw, cat));
                if (c != null && IsOpen(c, p) && IsVisible(c, civ)) Set(o, cat, c.Id);
            }
            return o;
        }

        /// <summary>Civilizations of a look (for the achievements counting matches played in civilization cosmetics).</summary>
        public static LookCivs CivsOf(Look l) => new LookCivs { Board = Choice(CosmeticCategory.Board, l.board)?.Civ, Hall = Choice(CosmeticCategory.Hall, l.hall)?.Civ, Pieces = Choice(CosmeticCategory.Pieces, l.pieces)?.Civ };

        /// <summary>The piece set a look draws: a starter set id or a civilization key (both are folders under Resources/Art/Pieces).</summary>
        public static string PieceSet(Look l) => Choice(CosmeticCategory.Pieces, l.pieces)?.Id ?? DefaultPieceSet;
        public static Civ? PieceCiv(string set) => CivOfKey(set);
        /// <summary>English name of a piece set (pass through Lang.T): a starter set's name, or the civilization's name.</summary>
        public static string SetName(string set) => set switch
        {
            "ivory-ebony" => "Ivory & Ebony",
            "cut-stone" => "Cut Stone",
            "palace-seal" => "Palace Seal",
            _ => PieceCiv(set) is Civ c ? Catalog.Get(c).Name : set,
        };

        // ── main-menu themes: the five general paintings; the first is open from the start ──
        public static readonly MenuThemeDef[] Themes =
        {
            new MenuThemeDef { Id = "endless-observatory", Art = "throne-hall", Level = 1, NameEn = "Endless Observatory", NameTr = "Sonsuz Rasathane", DescEn = "Moonlit marble hall beneath the orbiting rings.", DescTr = "Yörüngedeki halkaların altında ay ışığında mermer salon." },
            new MenuThemeDef { Id = "heart-of-the-board", Art = "clockwork-board", Level = 5, NameEn = "Heart of the Board", NameTr = "Tahtanın Kalbi", DescEn = "Brass gears beneath a marble battlefield.", DescTr = "Mermer savaş alanının altında pirinç çarklar." },
            new MenuThemeDef { Id = "before-the-storm", Art = "storm-of-kings", Level = 10, NameEn = "Before the Storm", NameTr = "Fırtına Öncesi", DescEn = "Two armies under lightning and rain.", DescTr = "Şimşek ve yağmur altında iki ordu." },
            new MenuThemeDef { Id = "echo-of-the-move", Art = "knights-gambit", Level = 15, NameEn = "Echo of the Move", NameTr = "Hamlenin Yankısı", DescEn = "An ivory knight charges through golden dust.", DescTr = "Fildişi bir at altın tozun içinden atılıyor." },
            new MenuThemeDef { Id = "last-stand", Art = "window-of-dawn", Level = 20, NameEn = "The Last Stand", NameTr = "Son Savunma", DescEn = "First light across an ancient stone board.", DescTr = "Kadim bir taş tahtanın üzerine ilk ışık." },
        };
        public const string DefaultTheme = "endless-observatory";
        public static MenuThemeDef Theme(string id) => Array.Find(Themes, t => t.Id == id);
        public static bool IsThemeOpen(MenuThemeDef t, Progress p) => p.Level >= t.Level;

        /// <summary>The saved theme (an old save's shared hall moves to the theme with the same painting) when it is open; otherwise the first theme.</summary>
        public static string EffectiveTheme(string saved, Progress p)
        {
            var t = Theme(saved) ?? Array.Find(Themes, x => x.Art == saved);
            return t != null && IsThemeOpen(t, p) ? t.Id : DefaultTheme;
        }
    }
}
