// The achievement catalog – data only, generated from the web game's src/progress/achievements.ts
// (same ids, tiers and texts). Each entry names a measured condition (a metric of the player's
// progress, or membership of a set) and one or more tiers (target + achievement points). A tier is
// awarded once, when its target is first reached (ProgressEngine).
using System;

namespace ChessCiv.Core
{
    public readonly struct Tier
    {
        public readonly int Target, Points;
        public Tier(int target, int points) { Target = target; Points = points; }
    }

    public class Achievement
    {
        /// <summary>Permanent id: never renamed, stored in profiles.</summary>
        public string Id, Family;
        public Mode[] Modes;
        /// <summary>A metric id, or (Set, Includes) for "this set contains that value".</summary>
        public string Metric, Set, Includes;
        public Tier[] Tiers;
        public string NameEn, NameTr, DescEn, DescTr;
        public string Name => Lang.Tr ? NameTr : NameEn;
        public string Desc => Lang.Tr ? DescTr : DescEn;
        /// <summary>Needs ranked online play (an online server).</summary>
        public bool OnlineOnly => Metric != null && (Metric.StartsWith("ranked.") || Metric == "rating.peak");
    }

    public static class Achievements
    {
        public static readonly string[] FamilyOrder = { "tutorial", "single", "vs", "skill", "points", "collection" };

        public static readonly Achievement[] All =
        {
            new Achievement { Id = "tut.first-lesson", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "lessons.distinct", Tiers = new[] { new Tier(1, 5) },
                NameEn = "First Lesson", NameTr = "İlk Ders", DescEn = "Complete any lesson.", DescTr = "Herhangi bir dersi tamamla." },
            new Achievement { Id = "tut.first-castle", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Set = "lessons", Includes = "castle", Tiers = new[] { new Tier(1, 10) },
                NameEn = "First Castle", NameTr = "İlk Rok", DescEn = "Complete the castling lesson.", DescTr = "Rok dersini tamamla." },
            new Achievement { Id = "tut.three-lessons", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "lessons.distinct", Tiers = new[] { new Tier(3, 15) },
                NameEn = "Three Lessons", NameTr = "Üç Ders", DescEn = "Complete three different lessons.", DescTr = "Üç farklı dersi tamamla." },
            new Achievement { Id = "tut.all-lessons", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "lessons.distinct", Tiers = new[] { new Tier(6, 30) },
                NameEn = "Textbook", NameTr = "Ders Kitabı", DescEn = "Complete six different lessons.", DescTr = "Altı farklı dersi tamamla." },
            new Achievement { Id = "tut.en-passant", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Set = "lessons", Includes = "en-passant", Tiers = new[] { new Tier(1, 10) },
                NameEn = "En Passant Lesson", NameTr = "Geçerken Alma Dersi", DescEn = "Complete the en passant lesson.", DescTr = "Geçerken alma dersini tamamla." },
            new Achievement { Id = "tut.promotion", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Set = "lessons", Includes = "promotion", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Promotion Ceremony", NameTr = "Terfi Töreni", DescEn = "Complete the promotion lesson.", DescTr = "Terfi dersini tamamla." },
            new Achievement { Id = "tut.flawless", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "lessons.flawless", Tiers = new[] { new Tier(1, 5), new Tier(3, 10), new Tier(6, 20) },
                NameEn = "Flawless", NameTr = "Kusursuz", DescEn = "Finish lessons without a wrong move.", DescTr = "Dersleri hiç yanlış hamle yapmadan bitir." },
            new Achievement { Id = "tut.repeat", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "lessons.completions", Tiers = new[] { new Tier(10, 15) },
                NameEn = "Practice Makes Perfect", NameTr = "Tekrar Ustası", DescEn = "Complete lessons ten times in all (repeats count).", DescTr = "Dersleri toplam on kez tamamla (tekrarlar sayılır)." },
            new Achievement { Id = "puzzle.first", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "puzzles.distinct", Tiers = new[] { new Tier(1, 5) },
                NameEn = "First Puzzle", NameTr = "İlk Bulmaca", DescEn = "Solve a puzzle.", DescTr = "Bir bulmaca çöz." },
            new Achievement { Id = "puzzle.solver", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "puzzles.distinct", Tiers = new[] { new Tier(10, 10), new Tier(25, 20) },
                NameEn = "Puzzle Solver", NameTr = "Bulmaca Çözücü", DescEn = "Solve different puzzles.", DescTr = "Farklı bulmacalar çöz." },
            new Achievement { Id = "puzzle.clean", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "puzzles.clean", Tiers = new[] { new Tier(5, 10), new Tier(15, 20) },
                NameEn = "Sharp Eye", NameTr = "Keskin Göz", DescEn = "Solve puzzles without a wrong move.", DescTr = "Bulmacaları hiç yanlış hamle yapmadan çöz." },
            new Achievement { Id = "puzzle.mate3", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Set = "puzzleKinds", Includes = "mate3", Tiers = new[] { new Tier(1, 15) },
                NameEn = "Three Moves Ahead", NameTr = "Üç Hamle Ötesi", DescEn = "Solve a mate-in-three puzzle.", DescTr = "Bir \"3 hamlede mat\" bulmacası çöz." },
            new Achievement { Id = "puzzle.daily", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "puzzles.dailyDays", Tiers = new[] { new Tier(1, 5), new Tier(10, 15) },
                NameEn = "Puzzle of the Day", NameTr = "Günün Bulmacası", DescEn = "Solve the puzzle of the day.", DescTr = "Günün bulmacasını çöz." },
            new Achievement { Id = "puzzle.streak", Family = "tutorial", Modes = new[] { Mode.Tutorial }, Metric = "puzzles.dailyBest", Tiers = new[] { new Tier(3, 10), new Tier(7, 20) },
                NameEn = "Daily Habit", NameTr = "Her Gün Bir Bulmaca", DescEn = "Solve the puzzle of the day on days in a row.", DescTr = "Günün bulmacasını art arda günlerde çöz." },
            new Achievement { Id = "single.first-win", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.wins", Tiers = new[] { new Tier(1, 10) },
                NameEn = "First Victory", NameTr = "İlk Zafer", DescEn = "Win a game against the computer.", DescTr = "Bilgisayara karşı bir maç kazan." },
            new Achievement { Id = "single.two-levels", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.difficultiesWon", Tiers = new[] { new Tier(2, 15) },
                NameEn = "Two Levels", NameTr = "İki Zorluk", DescEn = "Beat the computer on two difficulties.", DescTr = "Bilgisayarı iki farklı zorlukta yen." },
            new Achievement { Id = "single.all-levels", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.difficultiesWon", Tiers = new[] { new Tier(3, 30) },
                NameEn = "Every Level", NameTr = "Üç Zorluk", DescEn = "Beat the computer on all three difficulties.", DescTr = "Bilgisayarı üç zorlukta da yen." },
            new Achievement { Id = "single.hard-win", Family = "single", Modes = new[] { Mode.Single }, Set = "single.difficultiesWon", Includes = "hard", Tiers = new[] { new Tier(1, 25) },
                NameEn = "Master Hunter", NameTr = "Usta Avcısı", DescEn = "Beat the computer on Hard.", DescTr = "Bilgisayarı Zor seviyede yen." },
            new Achievement { Id = "single.wins", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.wins", Tiers = new[] { new Tier(5, 10), new Tier(15, 20), new Tier(40, 40) },
                NameEn = "Bot Conqueror", NameTr = "Bot Fatihi", DescEn = "Win games against the computer.", DescTr = "Bilgisayara karşı maç kazan." },
            new Achievement { Id = "single.games", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.games", Tiers = new[] { new Tier(10, 10), new Tier(30, 20) },
                NameEn = "Sparring Partner", NameTr = "Antrenman Ortağı", DescEn = "Complete games against the computer.", DescTr = "Bilgisayara karşı maç tamamla." },
            new Achievement { Id = "single.black-win", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.winsBlack", Tiers = new[] { new Tier(1, 15) },
                NameEn = "Victory with Black", NameTr = "Siyahla Zafer", DescEn = "Beat the computer playing Black.", DescTr = "Bilgisayarı siyah taşlarla yen." },
            new Achievement { Id = "single.mates", Family = "single", Modes = new[] { Mode.Single }, Metric = "single.mates", Tiers = new[] { new Tier(3, 15) },
                NameEn = "Checkmate the Bot", NameTr = "Bota Mat", DescEn = "Checkmate the computer three times.", DescTr = "Bilgisayarı üç kez matla yen." },
            new Achievement { Id = "vs.first-local", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "vsLocal.games", Tiers = new[] { new Tier(1, 5) },
                NameEn = "Across the Table", NameTr = "Aynı Masada", DescEn = "Complete a two-player game on one device.", DescTr = "Aynı cihazda iki kişilik bir maç tamamla." },
            new Achievement { Id = "vs.first-ranked", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "ranked.games", Tiers = new[] { new Tier(1, 10) },
                NameEn = "First Ranked Game", NameTr = "Dereceli İlk Adım", DescEn = "Complete a ranked online game.", DescTr = "Bir dereceli çevrimiçi maç tamamla." },
            new Achievement { Id = "vs.ranked-win", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "ranked.wins", Tiers = new[] { new Tier(1, 15) },
                NameEn = "Ranked Victory", NameTr = "Dereceli Zafer", DescEn = "Win a ranked game.", DescTr = "Bir dereceli maç kazan." },
            new Achievement { Id = "vs.both-colors", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "ranked.colorsWon", Tiers = new[] { new Tier(2, 20) },
                NameEn = "Both Colours", NameTr = "İki Renkle", DescEn = "Win ranked games with both White and Black.", DescTr = "Dereceli maçı hem beyazla hem siyahla kazan." },
            new Achievement { Id = "vs.ranked-wins", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "ranked.wins", Tiers = new[] { new Tier(5, 15), new Tier(15, 30) },
                NameEn = "Arena Veteran", NameTr = "Arena Gazisi", DescEn = "Win ranked games.", DescTr = "Dereceli maç kazan." },
            new Achievement { Id = "vs.local-games", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "vsLocal.games", Tiers = new[] { new Tier(3, 5), new Tier(10, 15) },
                NameEn = "Coffeehouse", NameTr = "Kahvehane", DescEn = "Complete two-player games on one device.", DescTr = "Aynı cihazda iki kişilik maç tamamla." },
            new Achievement { Id = "vs.local-win", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "vsLocal.wins", Tiers = new[] { new Tier(1, 5) },
                NameEn = "Winner at the Table", NameTr = "Masanın Galibi", DescEn = "Win a same-device game with your profile side.", DescTr = "Aynı cihazdaki maçı profil tarafıyla kazan." },
            new Achievement { Id = "vs.peak-mmr", Family = "vs", Modes = new[] { Mode.Vs }, Metric = "rating.peak", Tiers = new[] { new Tier(1060, 10), new Tier(1120, 15), new Tier(1200, 25) },
                NameEn = "Rising Star", NameTr = "Yükselen Yıldız", DescEn = "Raise your MMR in ranked games.", DescTr = "Dereceli maçlarda MMR yükselt." },
            new Achievement { Id = "skill.castle", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.castleKing", Tiers = new[] { new Tier(1, 5) },
                NameEn = "Short Castle", NameTr = "Kısa Rok", DescEn = "Castle kingside in a game.", DescTr = "Bir maçta kısa rok yap." },
            new Achievement { Id = "skill.en-passant", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.enPassant", Tiers = new[] { new Tier(1, 10) },
                NameEn = "En Passant", NameTr = "Geçerken Alma", DescEn = "Capture en passant in a game.", DescTr = "Bir maçta geçerken alma yap." },
            new Achievement { Id = "skill.long-castle", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.castleQueen", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Long Castle", NameTr = "Uzun Rok", DescEn = "Castle queenside in a game.", DescTr = "Bir maçta uzun rok yap." },
            new Achievement { Id = "skill.promotion", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.promotions", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Pawn Promotion", NameTr = "Piyon Terfisi", DescEn = "Promote a pawn in a game.", DescTr = "Bir maçta piyon terfi ettir." },
            new Achievement { Id = "skill.underpromotion", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.underPromotions", Tiers = new[] { new Tier(1, 20) },
                NameEn = "Underpromotion", NameTr = "Alçakgönüllü Terfi", DescEn = "Promote a pawn to anything but a queen.", DescTr = "Bir maçta piyonu vezir dışında bir taşa terfi ettir." },
            new Achievement { Id = "skill.mates", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.mates", Tiers = new[] { new Tier(1, 10), new Tier(10, 20), new Tier(25, 40) },
                NameEn = "Checkmate Artist", NameTr = "Mat Ustası", DescEn = "Deliver checkmate in games.", DescTr = "Maçlarda mat et." },
            new Achievement { Id = "skill.captures", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.captures", Tiers = new[] { new Tier(50, 10), new Tier(250, 25) },
                NameEn = "Spoils of War", NameTr = "Ganimet", DescEn = "Capture enemy pieces in games.", DescTr = "Maçlarda rakip taş al." },
            new Achievement { Id = "skill.queen-capture", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.queenCaptures", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Queen Hunt", NameTr = "Vezir Avı", DescEn = "Capture the opponent's queen in a game.", DescTr = "Bir maçta rakibin vezirini al." },
            new Achievement { Id = "skill.checks", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.checks", Tiers = new[] { new Tier(25, 10), new Tier(100, 20) },
                NameEn = "Rain of Checks", NameTr = "Şah Yağmuru", DescEn = "Give check in games.", DescTr = "Maçlarda şah çek." },
            new Achievement { Id = "skill.double-promotion", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.maxPromotionsInMatch", Tiers = new[] { new Tier(2, 20) },
                NameEn = "Double Crown", NameTr = "Çifte Taç", DescEn = "Promote two pawns in the same game.", DescTr = "Aynı maçta iki piyon terfi ettir." },
            new Achievement { Id = "skill.quick-mate", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.quickMates", Tiers = new[] { new Tier(1, 20) },
                NameEn = "Lightning Mate", NameTr = "Yıldırım Mat", DescEn = "Checkmate within 25 of your moves.", DescTr = "En fazla 25 hamlende mat et." },
            new Achievement { Id = "skill.long-game", Family = "skill", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "skill.longGames", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Long Haul", NameTr = "Uzun Soluklu", DescEn = "Complete a game of at least 60 moves.", DescTr = "En az 60 hamle süren bir maçı tamamla." },
            new Achievement { Id = "points.hundred", Family = "points", Modes = new[] { Mode.Tutorial, Mode.Single, Mode.Vs }, Metric = "points.total", Tiers = new[] { new Tier(100, 10) },
                NameEn = "One Hundred Points", NameTr = "Yüz Puan", DescEn = "Earn 100 game points in all.", DescTr = "Toplam 100 oyun puanı topla." },
            new Achievement { Id = "points.three-modes", Family = "points", Modes = new[] { Mode.Tutorial, Mode.Single, Mode.Vs }, Metric = "points.modes", Tiers = new[] { new Tier(3, 20) },
                NameEn = "Three Fronts", NameTr = "Üç Cephe", DescEn = "Earn game points in Lessons, Vs Computer and Vs Players.", DescTr = "Dersler, Bilgisayara Karşı ve Oyuncuya Karşı modlarının her birinden oyun puanı kazan." },
            new Achievement { Id = "points.total", Family = "points", Modes = new[] { Mode.Tutorial, Mode.Single, Mode.Vs }, Metric = "points.total", Tiers = new[] { new Tier(500, 15), new Tier(1500, 30), new Tier(5000, 60) },
                NameEn = "Treasury", NameTr = "Hazine", DescEn = "Build up game points.", DescTr = "Oyun puanı biriktir." },
            new Achievement { Id = "points.tutorial", Family = "points", Modes = new[] { Mode.Tutorial }, Metric = "points.tutorial", Tiers = new[] { new Tier(100, 10) },
                NameEn = "Diligent Student", NameTr = "Çalışkan Öğrenci", DescEn = "Earn 100 game points in Lessons.", DescTr = "Derslerden 100 oyun puanı kazan." },
            new Achievement { Id = "points.single", Family = "points", Modes = new[] { Mode.Single }, Metric = "points.single", Tiers = new[] { new Tier(250, 15) },
                NameEn = "Solo Campaign", NameTr = "Tek Başına", DescEn = "Earn 250 game points vs the computer.", DescTr = "Bilgisayara karşı 250 oyun puanı kazan." },
            new Achievement { Id = "points.vs", Family = "points", Modes = new[] { Mode.Vs }, Metric = "points.vs", Tiers = new[] { new Tier(150, 15) },
                NameEn = "Challenger", NameTr = "Meydan Okuyan", DescEn = "Earn 150 game points vs players.", DescTr = "Oyunculara karşı 150 oyun puanı kazan." },
            new Achievement { Id = "points.achiever", Family = "points", Modes = new[] { Mode.Tutorial, Mode.Single, Mode.Vs }, Metric = "achievementPoints", Tiers = new[] { new Tier(100, 15) },
                NameEn = "Medal Collector", NameTr = "Nişan Koleksiyoncusu", DescEn = "Reach 100 achievement points.", DescTr = "100 başarım puanına ulaş." },
            new Achievement { Id = "points.level", Family = "points", Modes = new[] { Mode.Tutorial, Mode.Single, Mode.Vs }, Metric = "level", Tiers = new[] { new Tier(5, 15) },
                NameEn = "Level Five", NameTr = "Beşinci Seviye", DescEn = "Reach level 5 with game points.", DescTr = "Oyun puanıyla 5. seviyeye ulaş." },
            new Achievement { Id = "collection.board", Family = "collection", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "look.civBoardMatches", Tiers = new[] { new Tier(1, 10) },
                NameEn = "Civilization Board", NameTr = "Medeniyet Tahtası", DescEn = "Complete a game on a civilization board you unlocked.", DescTr = "Açtığın bir medeniyet tahtasıyla maç tamamla." },
            new Achievement { Id = "collection.hall", Family = "collection", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "look.civHallMatches", Tiers = new[] { new Tier(1, 15) },
                NameEn = "Civilization Hall", NameTr = "Medeniyet Salonu", DescEn = "Complete a game in a civilization hall.", DescTr = "Bir medeniyet salonunda maç tamamla." },
            new Achievement { Id = "collection.pieces", Family = "collection", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "look.civPiecesMatches", Tiers = new[] { new Tier(1, 20) },
                NameEn = "Civilization Army", NameTr = "Medeniyet Ordusu", DescEn = "Complete a game with a civilization piece set.", DescTr = "Bir medeniyet taş setiyle maç tamamla." },
            new Achievement { Id = "collection.full-set", Family = "collection", Modes = new[] { Mode.Single, Mode.Vs }, Metric = "look.fullSetMatches", Tiers = new[] { new Tier(1, 30) },
                NameEn = "Full Regalia", NameTr = "Tam Takım", DescEn = "Complete a game with one civilization's board, hall and pieces.", DescTr = "Aynı medeniyetin tahtası, salonu ve taşlarıyla maç tamamla." },
        };

        public static Achievement Get(string id) => Array.Find(All, a => a.Id == id);
    }
}
