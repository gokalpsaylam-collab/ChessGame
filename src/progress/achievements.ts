/**
 * The achievement catalog – data only. Each entry names a measured condition (a metric of the
 * player's progress, or membership of a set) and one or more tiers (target + achievement points).
 * A tier is awarded once, when its target is first reached. Adding a goal for an existing condition
 * is one more entry here; the engine (progress.ts) needs no change.
 *
 * `slice: 1` marks the first twelve achievements the reward flow was built and checked with.
 */
import type { Mode } from './progress';

export type Family = 'tutorial' | 'single' | 'vs' | 'skill' | 'points' | 'collection';

/** Numeric conditions the engine can measure (see METRICS in progress.ts). */
export type MetricId =
  | 'lessons.distinct'
  | 'lessons.flawless'
  | 'lessons.completions'
  | 'single.games'
  | 'single.wins'
  | 'single.winsBlack'
  | 'single.mates'
  | 'single.difficultiesWon'
  | 'vsLocal.games'
  | 'vsLocal.wins'
  | 'ranked.games'
  | 'ranked.wins'
  | 'ranked.draws'
  | 'ranked.colorsWon'
  | 'rating.peak'
  | 'skill.castleKing'
  | 'skill.castleQueen'
  | 'skill.enPassant'
  | 'skill.promotions'
  | 'skill.underPromotions'
  | 'skill.mates'
  | 'skill.captures'
  | 'skill.queenCaptures'
  | 'skill.checks'
  | 'skill.maxPromotionsInMatch'
  | 'skill.quickMates'
  | 'skill.longGames'
  | 'points.total'
  | 'points.tutorial'
  | 'points.single'
  | 'points.vs'
  | 'points.modes'
  | 'achievementPoints'
  | 'level'
  | 'look.civBoardMatches'
  | 'look.civHallMatches'
  | 'look.civPiecesMatches'
  | 'look.fullSetMatches'
  | 'puzzles.distinct'
  | 'puzzles.clean'
  | 'puzzles.solves'
  | 'puzzles.dailyDays'
  | 'puzzles.dailyBest'
  | 'puzzles.dailyStreak'
  | 'puzzles.dailyLast';

/** Sets of distinct things the player has done (e.g. lessons completed, difficulties beaten). */
export type SetId = 'lessons' | 'lessonsFlawless' | 'single.difficultiesWon' | 'ranked.colorsWon' | 'puzzles' | 'puzzlesClean' | 'puzzleKinds';

export type Condition = { metric: MetricId } | { set: SetId; includes: string };

export interface Tier {
  target: number;
  points: number;
}

export interface Achievement {
  /** Permanent id: never renamed, stored in profiles. */
  id: string;
  family: Family;
  /** Modes in which progress can be made. */
  modes: Mode[];
  name: { tr: string; en: string };
  desc: { tr: string; en: string };
  condition: Condition;
  tiers: Tier[];
  slice?: 1;
}

const ALL_MODES: Mode[] = ['tutorial', 'single', 'vs'];
const MATCH_MODES: Mode[] = ['single', 'vs'];
const one = (points: number): Tier[] => [{ target: 1, points }];

export const ACHIEVEMENTS: Achievement[] = [
  // ── Tutorial and learning (8) ──
  { id: 'tut.first-lesson', family: 'tutorial', modes: ['tutorial'], slice: 1, condition: { metric: 'lessons.distinct' }, tiers: one(5),
    name: { tr: 'İlk Ders', en: 'First Lesson' }, desc: { tr: 'Herhangi bir dersi tamamla.', en: 'Complete any lesson.' } },
  { id: 'tut.first-castle', family: 'tutorial', modes: ['tutorial'], slice: 1, condition: { set: 'lessons', includes: 'castle' }, tiers: one(10),
    name: { tr: 'İlk Rok', en: 'First Castle' }, desc: { tr: 'Rok dersini tamamla.', en: 'Complete the castling lesson.' } },
  { id: 'tut.three-lessons', family: 'tutorial', modes: ['tutorial'], slice: 1, condition: { metric: 'lessons.distinct' }, tiers: [{ target: 3, points: 15 }],
    name: { tr: 'Üç Ders', en: 'Three Lessons' }, desc: { tr: 'Üç farklı dersi tamamla.', en: 'Complete three different lessons.' } },
  { id: 'tut.all-lessons', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'lessons.distinct' }, tiers: [{ target: 6, points: 30 }],
    name: { tr: 'Ders Kitabı', en: 'Textbook' }, desc: { tr: 'Altı farklı dersi tamamla.', en: 'Complete six different lessons.' } },
  { id: 'tut.en-passant', family: 'tutorial', modes: ['tutorial'], condition: { set: 'lessons', includes: 'en-passant' }, tiers: one(10),
    name: { tr: 'Geçerken Alma Dersi', en: 'En Passant Lesson' }, desc: { tr: 'Geçerken alma dersini tamamla.', en: 'Complete the en passant lesson.' } },
  { id: 'tut.promotion', family: 'tutorial', modes: ['tutorial'], condition: { set: 'lessons', includes: 'promotion' }, tiers: one(10),
    name: { tr: 'Terfi Töreni', en: 'Promotion Ceremony' }, desc: { tr: 'Terfi dersini tamamla.', en: 'Complete the promotion lesson.' } },
  { id: 'tut.flawless', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'lessons.flawless' }, tiers: [{ target: 1, points: 5 }, { target: 3, points: 10 }, { target: 6, points: 20 }],
    name: { tr: 'Kusursuz', en: 'Flawless' }, desc: { tr: 'Dersleri hiç yanlış hamle yapmadan bitir.', en: 'Finish lessons without a wrong move.' } },
  { id: 'tut.repeat', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'lessons.completions' }, tiers: [{ target: 10, points: 15 }],
    name: { tr: 'Tekrar Ustası', en: 'Practice Makes Perfect' }, desc: { tr: 'Dersleri toplam on kez tamamla (tekrarlar sayılır).', en: 'Complete lessons ten times in all (repeats count).' } },

  // ── Puzzles (6): achievement points only – puzzles give no game points ──
  { id: 'puzzle.first', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'puzzles.distinct' }, tiers: one(5),
    name: { tr: 'İlk Bulmaca', en: 'First Puzzle' }, desc: { tr: 'Bir bulmaca çöz.', en: 'Solve a puzzle.' } },
  { id: 'puzzle.solver', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'puzzles.distinct' }, tiers: [{ target: 10, points: 10 }, { target: 25, points: 20 }],
    name: { tr: 'Bulmaca Çözücü', en: 'Puzzle Solver' }, desc: { tr: 'Farklı bulmacalar çöz.', en: 'Solve different puzzles.' } },
  { id: 'puzzle.clean', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'puzzles.clean' }, tiers: [{ target: 5, points: 10 }, { target: 15, points: 20 }],
    name: { tr: 'Keskin Göz', en: 'Sharp Eye' }, desc: { tr: 'Bulmacaları hiç yanlış hamle yapmadan çöz.', en: 'Solve puzzles without a wrong move.' } },
  { id: 'puzzle.mate3', family: 'tutorial', modes: ['tutorial'], condition: { set: 'puzzleKinds', includes: 'mate3' }, tiers: one(15),
    name: { tr: 'Üç Hamle Ötesi', en: 'Three Moves Ahead' }, desc: { tr: 'Bir "3 hamlede mat" bulmacası çöz.', en: 'Solve a mate-in-three puzzle.' } },
  { id: 'puzzle.daily', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'puzzles.dailyDays' }, tiers: [{ target: 1, points: 5 }, { target: 10, points: 15 }],
    name: { tr: 'Günün Bulmacası', en: 'Puzzle of the Day' }, desc: { tr: 'Günün bulmacasını çöz.', en: 'Solve the puzzle of the day.' } },
  { id: 'puzzle.streak', family: 'tutorial', modes: ['tutorial'], condition: { metric: 'puzzles.dailyBest' }, tiers: [{ target: 3, points: 10 }, { target: 7, points: 20 }],
    name: { tr: 'Her Gün Bir Bulmaca', en: 'Daily Habit' }, desc: { tr: 'Günün bulmacasını art arda günlerde çöz.', en: 'Solve the puzzle of the day on days in a row.' } },

  // ── Single (8) ──
  { id: 'single.first-win', family: 'single', modes: ['single'], slice: 1, condition: { metric: 'single.wins' }, tiers: one(10),
    name: { tr: 'İlk Zafer', en: 'First Victory' }, desc: { tr: 'Bilgisayara karşı bir maç kazan.', en: 'Win a game against the computer.' } },
  { id: 'single.two-levels', family: 'single', modes: ['single'], slice: 1, condition: { metric: 'single.difficultiesWon' }, tiers: [{ target: 2, points: 15 }],
    name: { tr: 'İki Zorluk', en: 'Two Levels' }, desc: { tr: 'Bilgisayarı iki farklı zorlukta yen.', en: 'Beat the computer on two difficulties.' } },
  { id: 'single.all-levels', family: 'single', modes: ['single'], condition: { metric: 'single.difficultiesWon' }, tiers: [{ target: 3, points: 30 }],
    name: { tr: 'Üç Zorluk', en: 'Every Level' }, desc: { tr: 'Bilgisayarı üç zorlukta da yen.', en: 'Beat the computer on all three difficulties.' } },
  { id: 'single.hard-win', family: 'single', modes: ['single'], condition: { set: 'single.difficultiesWon', includes: 'hard' }, tiers: one(25),
    name: { tr: 'Usta Avcısı', en: 'Master Hunter' }, desc: { tr: 'Bilgisayarı Zor seviyede yen.', en: 'Beat the computer on Hard.' } },
  { id: 'single.wins', family: 'single', modes: ['single'], condition: { metric: 'single.wins' }, tiers: [{ target: 5, points: 10 }, { target: 15, points: 20 }, { target: 40, points: 40 }],
    name: { tr: 'Bot Fatihi', en: 'Bot Conqueror' }, desc: { tr: 'Bilgisayara karşı maç kazan.', en: 'Win games against the computer.' } },
  { id: 'single.games', family: 'single', modes: ['single'], condition: { metric: 'single.games' }, tiers: [{ target: 10, points: 10 }, { target: 30, points: 20 }],
    name: { tr: 'Antrenman Ortağı', en: 'Sparring Partner' }, desc: { tr: 'Bilgisayara karşı maç tamamla.', en: 'Complete games against the computer.' } },
  { id: 'single.black-win', family: 'single', modes: ['single'], condition: { metric: 'single.winsBlack' }, tiers: one(15),
    name: { tr: 'Siyahla Zafer', en: 'Victory with Black' }, desc: { tr: 'Bilgisayarı siyah taşlarla yen.', en: 'Beat the computer playing Black.' } },
  { id: 'single.mates', family: 'single', modes: ['single'], condition: { metric: 'single.mates' }, tiers: [{ target: 3, points: 15 }],
    name: { tr: 'Bota Mat', en: 'Checkmate the Bot' }, desc: { tr: 'Bilgisayarı üç kez matla yen.', en: 'Checkmate the computer three times.' } },

  // ── VS (8) ──
  { id: 'vs.first-local', family: 'vs', modes: ['vs'], slice: 1, condition: { metric: 'vsLocal.games' }, tiers: one(5),
    name: { tr: 'Aynı Masada', en: 'Across the Table' }, desc: { tr: 'Aynı cihazda iki kişilik bir maç tamamla.', en: 'Complete a two-player game on one device.' } },
  { id: 'vs.first-ranked', family: 'vs', modes: ['vs'], slice: 1, condition: { metric: 'ranked.games' }, tiers: one(10),
    name: { tr: 'Dereceli İlk Adım', en: 'First Ranked Game' }, desc: { tr: 'Bir dereceli çevrimiçi maç tamamla.', en: 'Complete a ranked online game.' } },
  { id: 'vs.ranked-win', family: 'vs', modes: ['vs'], condition: { metric: 'ranked.wins' }, tiers: one(15),
    name: { tr: 'Dereceli Zafer', en: 'Ranked Victory' }, desc: { tr: 'Bir dereceli maç kazan.', en: 'Win a ranked game.' } },
  { id: 'vs.both-colors', family: 'vs', modes: ['vs'], condition: { metric: 'ranked.colorsWon' }, tiers: [{ target: 2, points: 20 }],
    name: { tr: 'İki Renkle', en: 'Both Colours' }, desc: { tr: 'Dereceli maçı hem beyazla hem siyahla kazan.', en: 'Win ranked games with both White and Black.' } },
  { id: 'vs.ranked-wins', family: 'vs', modes: ['vs'], condition: { metric: 'ranked.wins' }, tiers: [{ target: 5, points: 15 }, { target: 15, points: 30 }],
    name: { tr: 'Arena Gazisi', en: 'Arena Veteran' }, desc: { tr: 'Dereceli maç kazan.', en: 'Win ranked games.' } },
  { id: 'vs.local-games', family: 'vs', modes: ['vs'], condition: { metric: 'vsLocal.games' }, tiers: [{ target: 3, points: 5 }, { target: 10, points: 15 }],
    name: { tr: 'Kahvehane', en: 'Coffeehouse' }, desc: { tr: 'Aynı cihazda iki kişilik maç tamamla.', en: 'Complete two-player games on one device.' } },
  { id: 'vs.local-win', family: 'vs', modes: ['vs'], condition: { metric: 'vsLocal.wins' }, tiers: one(5),
    name: { tr: 'Masanın Galibi', en: 'Winner at the Table' }, desc: { tr: 'Aynı cihazdaki maçı profil tarafıyla kazan.', en: 'Win a same-device game with your profile side.' } },
  { id: 'vs.peak-mmr', family: 'vs', modes: ['vs'], condition: { metric: 'rating.peak' }, tiers: [{ target: 1060, points: 10 }, { target: 1120, points: 15 }, { target: 1200, points: 25 }],
    name: { tr: 'Yükselen Yıldız', en: 'Rising Star' }, desc: { tr: 'Dereceli maçlarda MMR yükselt.', en: 'Raise your MMR in ranked games.' } },

  // ── Chess skills (12): moves made by the profile player in Single, VS and ranked games ──
  { id: 'skill.castle', family: 'skill', modes: MATCH_MODES, slice: 1, condition: { metric: 'skill.castleKing' }, tiers: one(5),
    name: { tr: 'Kısa Rok', en: 'Short Castle' }, desc: { tr: 'Bir maçta kısa rok yap.', en: 'Castle kingside in a game.' } },
  { id: 'skill.en-passant', family: 'skill', modes: MATCH_MODES, slice: 1, condition: { metric: 'skill.enPassant' }, tiers: one(10),
    name: { tr: 'Geçerken Alma', en: 'En Passant' }, desc: { tr: 'Bir maçta geçerken alma yap.', en: 'Capture en passant in a game.' } },
  { id: 'skill.long-castle', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.castleQueen' }, tiers: one(10),
    name: { tr: 'Uzun Rok', en: 'Long Castle' }, desc: { tr: 'Bir maçta uzun rok yap.', en: 'Castle queenside in a game.' } },
  { id: 'skill.promotion', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.promotions' }, tiers: one(10),
    name: { tr: 'Piyon Terfisi', en: 'Pawn Promotion' }, desc: { tr: 'Bir maçta piyon terfi ettir.', en: 'Promote a pawn in a game.' } },
  { id: 'skill.underpromotion', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.underPromotions' }, tiers: one(20),
    name: { tr: 'Alçakgönüllü Terfi', en: 'Underpromotion' }, desc: { tr: 'Bir maçta piyonu vezir dışında bir taşa terfi ettir.', en: 'Promote a pawn to anything but a queen.' } },
  { id: 'skill.mates', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.mates' }, tiers: [{ target: 1, points: 10 }, { target: 10, points: 20 }, { target: 25, points: 40 }],
    name: { tr: 'Mat Ustası', en: 'Checkmate Artist' }, desc: { tr: 'Maçlarda mat et.', en: 'Deliver checkmate in games.' } },
  { id: 'skill.captures', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.captures' }, tiers: [{ target: 50, points: 10 }, { target: 250, points: 25 }],
    name: { tr: 'Ganimet', en: 'Spoils of War' }, desc: { tr: 'Maçlarda rakip taş al.', en: 'Capture enemy pieces in games.' } },
  { id: 'skill.queen-capture', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.queenCaptures' }, tiers: one(10),
    name: { tr: 'Vezir Avı', en: 'Queen Hunt' }, desc: { tr: 'Bir maçta rakibin vezirini al.', en: "Capture the opponent's queen in a game." } },
  { id: 'skill.checks', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.checks' }, tiers: [{ target: 25, points: 10 }, { target: 100, points: 20 }],
    name: { tr: 'Şah Yağmuru', en: 'Rain of Checks' }, desc: { tr: 'Maçlarda şah çek.', en: 'Give check in games.' } },
  { id: 'skill.double-promotion', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.maxPromotionsInMatch' }, tiers: [{ target: 2, points: 20 }],
    name: { tr: 'Çifte Taç', en: 'Double Crown' }, desc: { tr: 'Aynı maçta iki piyon terfi ettir.', en: 'Promote two pawns in the same game.' } },
  { id: 'skill.quick-mate', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.quickMates' }, tiers: one(20),
    name: { tr: 'Yıldırım Mat', en: 'Lightning Mate' }, desc: { tr: 'En fazla 25 hamlende mat et.', en: 'Checkmate within 25 of your moves.' } },
  { id: 'skill.long-game', family: 'skill', modes: MATCH_MODES, condition: { metric: 'skill.longGames' }, tiers: one(10),
    name: { tr: 'Uzun Soluklu', en: 'Long Haul' }, desc: { tr: 'En az 60 hamle süren bir maçı tamamla.', en: 'Complete a game of at least 60 moves.' } },

  // ── Game points across modes (8) ──
  { id: 'points.hundred', family: 'points', modes: ALL_MODES, slice: 1, condition: { metric: 'points.total' }, tiers: [{ target: 100, points: 10 }],
    name: { tr: 'Yüz Puan', en: 'One Hundred Points' }, desc: { tr: 'Toplam 100 oyun puanı topla.', en: 'Earn 100 game points in all.' } },
  { id: 'points.three-modes', family: 'points', modes: ALL_MODES, slice: 1, condition: { metric: 'points.modes' }, tiers: [{ target: 3, points: 20 }],
    name: { tr: 'Üç Cephe', en: 'Three Fronts' }, desc: { tr: 'Dersler, Bilgisayara Karşı ve Oyuncuya Karşı modlarının her birinden oyun puanı kazan.', en: 'Earn game points in Lessons, Vs Computer and Vs Players.' } },
  { id: 'points.total', family: 'points', modes: ALL_MODES, condition: { metric: 'points.total' }, tiers: [{ target: 500, points: 15 }, { target: 1500, points: 30 }, { target: 5000, points: 60 }],
    name: { tr: 'Hazine', en: 'Treasury' }, desc: { tr: 'Oyun puanı biriktir.', en: 'Build up game points.' } },
  { id: 'points.tutorial', family: 'points', modes: ['tutorial'], condition: { metric: 'points.tutorial' }, tiers: [{ target: 100, points: 10 }],
    name: { tr: 'Çalışkan Öğrenci', en: 'Diligent Student' }, desc: { tr: 'Derslerden 100 oyun puanı kazan.', en: 'Earn 100 game points in Lessons.' } },
  { id: 'points.single', family: 'points', modes: ['single'], condition: { metric: 'points.single' }, tiers: [{ target: 250, points: 15 }],
    name: { tr: 'Tek Başına', en: 'Solo Campaign' }, desc: { tr: 'Bilgisayara karşı 250 oyun puanı kazan.', en: 'Earn 250 game points vs the computer.' } },
  { id: 'points.vs', family: 'points', modes: ['vs'], condition: { metric: 'points.vs' }, tiers: [{ target: 150, points: 15 }],
    name: { tr: 'Meydan Okuyan', en: 'Challenger' }, desc: { tr: 'Oyunculara karşı 150 oyun puanı kazan.', en: 'Earn 150 game points vs players.' } },
  { id: 'points.achiever', family: 'points', modes: ALL_MODES, condition: { metric: 'achievementPoints' }, tiers: [{ target: 100, points: 15 }],
    name: { tr: 'Nişan Koleksiyoncusu', en: 'Medal Collector' }, desc: { tr: '100 başarım puanına ulaş.', en: 'Reach 100 achievement points.' } },
  { id: 'points.level', family: 'points', modes: ALL_MODES, condition: { metric: 'level' }, tiers: [{ target: 5, points: 15 }],
    name: { tr: 'Beşinci Seviye', en: 'Level Five' }, desc: { tr: 'Oyun puanıyla 5. seviyeye ulaş.', en: 'Reach level 5 with game points.' } },

  // ── Civilization collection (4): matches completed with civilization cosmetics equipped ──
  { id: 'collection.board', family: 'collection', modes: MATCH_MODES, slice: 1, condition: { metric: 'look.civBoardMatches' }, tiers: one(10),
    name: { tr: 'Medeniyet Tahtası', en: 'Civilization Board' }, desc: { tr: 'Açtığın bir medeniyet tahtasıyla maç tamamla.', en: 'Complete a game on a civilization board you unlocked.' } },
  { id: 'collection.hall', family: 'collection', modes: MATCH_MODES, condition: { metric: 'look.civHallMatches' }, tiers: one(15),
    name: { tr: 'Medeniyet Salonu', en: 'Civilization Hall' }, desc: { tr: 'Bir medeniyet salonunda maç tamamla.', en: 'Complete a game in a civilization hall.' } },
  { id: 'collection.pieces', family: 'collection', modes: MATCH_MODES, condition: { metric: 'look.civPiecesMatches' }, tiers: one(20),
    name: { tr: 'Medeniyet Ordusu', en: 'Civilization Army' }, desc: { tr: 'Bir medeniyet taş setiyle maç tamamla.', en: 'Complete a game with a civilization piece set.' } },
  { id: 'collection.full-set', family: 'collection', modes: MATCH_MODES, condition: { metric: 'look.fullSetMatches' }, tiers: one(30),
    name: { tr: 'Tam Takım', en: 'Full Regalia' }, desc: { tr: 'Aynı medeniyetin tahtası, salonu ve taşlarıyla maç tamamla.', en: "Complete a game with one civilization's board, hall and pieces." } },
];

export const FAMILY_ORDER: Family[] = ['tutorial', 'single', 'vs', 'skill', 'points', 'collection'];
