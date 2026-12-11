/**
 * Opening names. Each entry is an ECO code, its English and Turkish names and the moves (SAN) that reach it.
 * A game is named by the latest of its positions that is one of these lines' end positions, so a
 * transposition (the same position by another move order) still gets its name. Games from a custom
 * position are not named. Every line is replayed in tests/unit/openings.test.ts; the Unity table
 * (Core/Openings.cs) is generated from this file by scripts/gen-openings-cs.mjs.
 */
import { Chess } from 'chess.js';

export interface Opening {
  eco: string;
  en: string;
  tr: string;
  moves: string;
}

export const OPENINGS: Opening[] = [
  // ── 1.e4 ──
  { eco: 'B00', en: "King's Pawn Opening", tr: 'Şah Piyonu Açılışı', moves: 'e4' },
  { eco: 'C20', en: "King's Pawn Game", tr: 'Şah Piyonu Oyunu', moves: 'e4 e5' },
  { eco: 'C40', en: "King's Knight Opening", tr: 'Şah Atı Açılışı', moves: 'e4 e5 Nf3' },
  { eco: 'C44', en: "King's Knight Opening: Normal Variation", tr: 'Şah Atı Açılışı: Normal Varyant', moves: 'e4 e5 Nf3 Nc6' },
  { eco: 'C50', en: 'Italian Game', tr: 'İtalyan Oyunu', moves: 'e4 e5 Nf3 Nc6 Bc4' },
  { eco: 'C50', en: 'Italian Game: Giuoco Piano', tr: 'İtalyan Oyunu: Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { eco: 'C53', en: 'Italian Game: Classical Variation', tr: 'İtalyan Oyunu: Klasik Varyant', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3' },
  { eco: 'C50', en: 'Italian Game: Giuoco Pianissimo', tr: 'İtalyan Oyunu: Giuoco Pianissimo', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3' },
  { eco: 'C51', en: 'Italian Game: Evans Gambit', tr: 'İtalyan Oyunu: Evans Gambiti', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4' },
  { eco: 'C55', en: 'Italian Game: Two Knights Defence', tr: 'İtalyan Oyunu: İki At Savunması', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { eco: 'C57', en: 'Two Knights Defence: Knight Attack', tr: 'İki At Savunması: At Saldırısı', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5' },
  { eco: 'C57', en: 'Two Knights Defence: Fried Liver Attack', tr: 'İki At Savunması: Kızarmış Ciğer Saldırısı', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7' },
  { eco: 'C50', en: 'Italian Game: Hungarian Defence', tr: 'İtalyan Oyunu: Macar Savunması', moves: 'e4 e5 Nf3 Nc6 Bc4 Be7' },
  { eco: 'C60', en: 'Ruy Lopez (Spanish Game)', tr: 'İspanyol Açılışı (Ruy Lopez)', moves: 'e4 e5 Nf3 Nc6 Bb5' },
  { eco: 'C68', en: 'Ruy Lopez: Morphy Defence', tr: 'İspanyol Açılışı: Morphy Savunması', moves: 'e4 e5 Nf3 Nc6 Bb5 a6' },
  { eco: 'C68', en: 'Ruy Lopez: Exchange Variation', tr: 'İspanyol Açılışı: Değişim Varyantı', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6' },
  { eco: 'C78', en: 'Ruy Lopez: Morphy Defence, Main Line', tr: 'İspanyol Açılışı: Morphy Savunması, Ana Hat', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O' },
  { eco: 'C84', en: 'Ruy Lopez: Closed', tr: 'İspanyol Açılışı: Kapalı', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7' },
  { eco: 'C89', en: 'Ruy Lopez: Marshall Attack', tr: 'İspanyol Açılışı: Marshall Saldırısı', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5' },
  { eco: 'C65', en: 'Ruy Lopez: Berlin Defence', tr: 'İspanyol Açılışı: Berlin Savunması', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6' },
  { eco: 'C67', en: 'Ruy Lopez: Berlin Defence, Berlin Wall', tr: 'İspanyol Açılışı: Berlin Duvarı', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8' },
  { eco: 'C64', en: 'Ruy Lopez: Classical Defence', tr: 'İspanyol Açılışı: Klasik Savunma', moves: 'e4 e5 Nf3 Nc6 Bb5 Bc5' },
  { eco: 'C45', en: 'Scotch Game', tr: 'İskoç Oyunu', moves: 'e4 e5 Nf3 Nc6 d4' },
  { eco: 'C45', en: 'Scotch Game: Main Line', tr: 'İskoç Oyunu: Ana Hat', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4' },
  { eco: 'C44', en: 'Scotch Gambit', tr: 'İskoç Gambiti', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Bc4' },
  { eco: 'C46', en: 'Three Knights Opening', tr: 'Üç At Oyunu', moves: 'e4 e5 Nf3 Nc6 Nc3' },
  { eco: 'C47', en: 'Four Knights Game', tr: 'Dört At Oyunu', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6' },
  { eco: 'C48', en: 'Four Knights Game: Spanish Variation', tr: 'Dört At Oyunu: İspanyol Varyantı', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5' },
  { eco: 'C44', en: 'Ponziani Opening', tr: 'Ponziani Açılışı', moves: 'e4 e5 Nf3 Nc6 c3' },
  { eco: 'C42', en: 'Petrov’s Defence', tr: 'Petrov Savunması', moves: 'e4 e5 Nf3 Nf6' },
  { eco: 'C42', en: 'Petrov’s Defence: Classical Attack', tr: 'Petrov Savunması: Klasik Saldırı', moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4' },
  { eco: 'C41', en: 'Philidor Defence', tr: 'Philidor Savunması', moves: 'e4 e5 Nf3 d6' },
  { eco: 'C40', en: 'Latvian Gambit', tr: 'Letonya Gambiti', moves: 'e4 e5 Nf3 f5' },
  { eco: 'C40', en: 'Elephant Gambit', tr: 'Fil Gambiti', moves: 'e4 e5 Nf3 d5' },
  { eco: 'C23', en: "Bishop's Opening", tr: 'Fil Açılışı', moves: 'e4 e5 Bc4' },
  { eco: 'C25', en: 'Vienna Game', tr: 'Viyana Oyunu', moves: 'e4 e5 Nc3' },
  { eco: 'C29', en: 'Vienna Gambit', tr: 'Viyana Gambiti', moves: 'e4 e5 Nc3 Nf6 f4' },
  { eco: 'C21', en: 'Centre Game', tr: 'Merkez Oyunu', moves: 'e4 e5 d4 exd4' },
  { eco: 'C21', en: 'Danish Gambit', tr: 'Danimarka Gambiti', moves: 'e4 e5 d4 exd4 c3' },
  { eco: 'C30', en: "King's Gambit", tr: 'Şah Gambiti', moves: 'e4 e5 f4' },
  { eco: 'C33', en: "King's Gambit Accepted", tr: 'Kabul Edilmiş Şah Gambiti', moves: 'e4 e5 f4 exf4' },
  { eco: 'C30', en: "King's Gambit Declined", tr: 'Reddedilmiş Şah Gambiti', moves: 'e4 e5 f4 Bc5' },
  { eco: 'C31', en: "King's Gambit: Falkbeer Countergambit", tr: 'Şah Gambiti: Falkbeer Karşı Gambiti', moves: 'e4 e5 f4 d5' },
  { eco: 'C20', en: "King's Pawn Game: Wayward Queen Attack", tr: 'Şah Piyonu Oyunu: Erken Vezir Saldırısı', moves: 'e4 e5 Qh5' },
  { eco: 'B20', en: 'Sicilian Defence', tr: 'Sicilya Savunması', moves: 'e4 c5' },
  { eco: 'B27', en: 'Sicilian Defence: Open', tr: 'Sicilya Savunması: Açık', moves: 'e4 c5 Nf3' },
  { eco: 'B50', en: 'Sicilian Defence: Modern Variations', tr: 'Sicilya Savunması: Modern Varyantlar', moves: 'e4 c5 Nf3 d6' },
  { eco: 'B54', en: 'Sicilian Defence: Open, d6 Line', tr: 'Sicilya Savunması: Açık, d6 Hattı', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4' },
  { eco: 'B90', en: 'Sicilian Defence: Najdorf Variation', tr: 'Sicilya Savunması: Najdorf Varyantı', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },
  { eco: 'B70', en: 'Sicilian Defence: Dragon Variation', tr: 'Sicilya Savunması: Ejderha Varyantı', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6' },
  { eco: 'B80', en: 'Sicilian Defence: Scheveningen Variation', tr: 'Sicilya Savunması: Scheveningen Varyantı', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6' },
  { eco: 'B56', en: 'Sicilian Defence: Classical Variation', tr: 'Sicilya Savunması: Klasik Varyant', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6' },
  { eco: 'B30', en: 'Sicilian Defence: Old Sicilian', tr: 'Sicilya Savunması: Eski Sicilya', moves: 'e4 c5 Nf3 Nc6' },
  { eco: 'B33', en: 'Sicilian Defence: Sveshnikov Variation', tr: 'Sicilya Savunması: Sveşnikov Varyantı', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5' },
  { eco: 'B35', en: 'Sicilian Defence: Accelerated Dragon', tr: 'Sicilya Savunması: Hızlandırılmış Ejderha', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6' },
  { eco: 'B31', en: 'Sicilian Defence: Rossolimo Variation', tr: 'Sicilya Savunması: Rossolimo Varyantı', moves: 'e4 c5 Nf3 Nc6 Bb5' },
  { eco: 'B40', en: 'Sicilian Defence: French Variation', tr: 'Sicilya Savunması: Fransız Varyantı', moves: 'e4 c5 Nf3 e6' },
  { eco: 'B44', en: 'Sicilian Defence: Taimanov Variation', tr: 'Sicilya Savunması: Taymanov Varyantı', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6' },
  { eco: 'B42', en: 'Sicilian Defence: Kan Variation', tr: 'Sicilya Savunması: Kan Varyantı', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6' },
  { eco: 'B23', en: 'Sicilian Defence: Closed', tr: 'Sicilya Savunması: Kapalı', moves: 'e4 c5 Nc3' },
  { eco: 'B22', en: 'Sicilian Defence: Alapin Variation', tr: 'Sicilya Savunması: Alapin Varyantı', moves: 'e4 c5 c3' },
  { eco: 'B21', en: 'Sicilian Defence: Smith-Morra Gambit', tr: 'Sicilya Savunması: Smith-Morra Gambiti', moves: 'e4 c5 d4 cxd4 c3' },
  { eco: 'B21', en: 'Sicilian Defence: Grand Prix Attack', tr: 'Sicilya Savunması: Grand Prix Saldırısı', moves: 'e4 c5 f4' },
  { eco: 'C00', en: 'French Defence', tr: 'Fransız Savunması', moves: 'e4 e6' },
  { eco: 'C00', en: 'French Defence: Normal Variation', tr: 'Fransız Savunması: Normal Varyant', moves: 'e4 e6 d4 d5' },
  { eco: 'C02', en: 'French Defence: Advance Variation', tr: 'Fransız Savunması: İlerleme Varyantı', moves: 'e4 e6 d4 d5 e5' },
  { eco: 'C01', en: 'French Defence: Exchange Variation', tr: 'Fransız Savunması: Değişim Varyantı', moves: 'e4 e6 d4 d5 exd5 exd5' },
  { eco: 'C03', en: 'French Defence: Tarrasch Variation', tr: 'Fransız Savunması: Tarrasch Varyantı', moves: 'e4 e6 d4 d5 Nd2' },
  { eco: 'C15', en: 'French Defence: Winawer Variation', tr: 'Fransız Savunması: Winawer Varyantı', moves: 'e4 e6 d4 d5 Nc3 Bb4' },
  { eco: 'C11', en: 'French Defence: Classical Variation', tr: 'Fransız Savunması: Klasik Varyant', moves: 'e4 e6 d4 d5 Nc3 Nf6' },
  { eco: 'C10', en: 'French Defence: Rubinstein Variation', tr: 'Fransız Savunması: Rubinstein Varyantı', moves: 'e4 e6 d4 d5 Nc3 dxe4' },
  { eco: 'B10', en: 'Caro-Kann Defence', tr: 'Caro-Kann Savunması', moves: 'e4 c6' },
  { eco: 'B12', en: 'Caro-Kann Defence: Advance Variation', tr: 'Caro-Kann Savunması: İlerleme Varyantı', moves: 'e4 c6 d4 d5 e5' },
  { eco: 'B13', en: 'Caro-Kann Defence: Exchange Variation', tr: 'Caro-Kann Savunması: Değişim Varyantı', moves: 'e4 c6 d4 d5 exd5 cxd5' },
  { eco: 'B18', en: 'Caro-Kann Defence: Classical Variation', tr: 'Caro-Kann Savunması: Klasik Varyant', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },
  { eco: 'B14', en: 'Caro-Kann Defence: Panov Attack', tr: 'Caro-Kann Savunması: Panov Saldırısı', moves: 'e4 c6 d4 d5 exd5 cxd5 c4' },
  { eco: 'B11', en: 'Caro-Kann Defence: Two Knights Attack', tr: 'Caro-Kann Savunması: İki At Saldırısı', moves: 'e4 c6 Nc3 d5 Nf3' },
  { eco: 'B01', en: 'Scandinavian Defence', tr: 'İskandinav Savunması', moves: 'e4 d5' },
  { eco: 'B01', en: 'Scandinavian Defence: Main Line', tr: 'İskandinav Savunması: Ana Hat', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5' },
  { eco: 'B01', en: 'Scandinavian Defence: Modern Variation', tr: 'İskandinav Savunması: Modern Varyant', moves: 'e4 d5 exd5 Nf6' },
  { eco: 'B07', en: 'Pirc Defence', tr: 'Pirc Savunması', moves: 'e4 d6 d4 Nf6 Nc3 g6' },
  { eco: 'B06', en: 'Modern Defence', tr: 'Modern Savunma', moves: 'e4 g6' },
  { eco: 'B02', en: 'Alekhine’s Defence', tr: 'Alekhine Savunması', moves: 'e4 Nf6' },
  { eco: 'B03', en: 'Alekhine’s Defence: Four Pawns Attack', tr: 'Alekhine Savunması: Dört Piyon Saldırısı', moves: 'e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 f4' },
  { eco: 'B00', en: 'Nimzowitsch Defence', tr: 'Nimzowitsch Savunması', moves: 'e4 Nc6' },
  { eco: 'B00', en: 'Owen’s Defence', tr: 'Owen Savunması', moves: 'e4 b6' },
  { eco: 'C20', en: "King's Pawn Game: Napoleon Attack", tr: 'Şah Piyonu Oyunu: Napolyon Saldırısı', moves: 'e4 e5 Qf3' },

  // ── 1.d4 ──
  { eco: 'A40', en: "Queen's Pawn Opening", tr: 'Vezir Piyonu Açılışı', moves: 'd4' },
  { eco: 'D00', en: "Queen's Pawn Game", tr: 'Vezir Piyonu Oyunu', moves: 'd4 d5' },
  { eco: 'D06', en: "Queen's Gambit", tr: 'Vezir Gambiti', moves: 'd4 d5 c4' },
  { eco: 'D20', en: "Queen's Gambit Accepted", tr: 'Kabul Edilmiş Vezir Gambiti', moves: 'd4 d5 c4 dxc4' },
  { eco: 'D30', en: "Queen's Gambit Declined", tr: 'Reddedilmiş Vezir Gambiti', moves: 'd4 d5 c4 e6' },
  { eco: 'D35', en: "Queen's Gambit Declined: Exchange Variation", tr: 'Reddedilmiş Vezir Gambiti: Değişim Varyantı', moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5' },
  { eco: 'D37', en: "Queen's Gambit Declined: Three Knights", tr: 'Reddedilmiş Vezir Gambiti: Üç At', moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3' },
  { eco: 'D53', en: "Queen's Gambit Declined: Modern Variation", tr: 'Reddedilmiş Vezir Gambiti: Modern Varyant', moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5' },
  { eco: 'D32', en: 'Tarrasch Defence', tr: 'Tarrasch Savunması', moves: 'd4 d5 c4 e6 Nc3 c5' },
  { eco: 'D10', en: 'Slav Defence', tr: 'Slav Savunması', moves: 'd4 d5 c4 c6' },
  { eco: 'D15', en: 'Slav Defence: Main Line', tr: 'Slav Savunması: Ana Hat', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4' },
  { eco: 'D43', en: 'Semi-Slav Defence', tr: 'Yarı Slav Savunması', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6' },
  { eco: 'D08', en: 'Albin Countergambit', tr: 'Albin Karşı Gambiti', moves: 'd4 d5 c4 e5' },
  { eco: 'D07', en: 'Chigorin Defence', tr: 'Çigorin Savunması', moves: 'd4 d5 c4 Nc6' },
  { eco: 'D02', en: 'London System', tr: 'Londra Sistemi', moves: 'd4 d5 Nf3 Nf6 Bf4' },
  { eco: 'A46', en: 'London System', tr: 'Londra Sistemi', moves: 'd4 Nf6 Nf3 e6 Bf4' },
  { eco: 'D00', en: 'London System', tr: 'Londra Sistemi', moves: 'd4 d5 Bf4' },
  { eco: 'D05', en: 'Colle System', tr: 'Colle Sistemi', moves: 'd4 d5 Nf3 Nf6 e3 e6 Bd3' },
  { eco: 'D01', en: 'Richter-Veresov Attack', tr: 'Richter-Veresov Saldırısı', moves: 'd4 d5 Nc3 Nf6 Bg5' },
  { eco: 'D00', en: 'Blackmar-Diemer Gambit', tr: 'Blackmar-Diemer Gambiti', moves: 'd4 d5 e4' },
  { eco: 'A45', en: 'Indian Defence', tr: 'Hint Savunması', moves: 'd4 Nf6' },
  { eco: 'A45', en: 'Trompowsky Attack', tr: 'Trompowsky Saldırısı', moves: 'd4 Nf6 Bg5' },
  { eco: 'A50', en: 'Indian Defence: Normal Variation', tr: 'Hint Savunması: Normal Varyant', moves: 'd4 Nf6 c4' },
  { eco: 'E60', en: "King's Indian Defence", tr: 'Şah Hint Savunması', moves: 'd4 Nf6 c4 g6' },
  { eco: 'E70', en: "King's Indian Defence: Normal Variation", tr: 'Şah Hint Savunması: Normal Varyant', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6' },
  { eco: 'E92', en: "King's Indian Defence: Classical Variation", tr: 'Şah Hint Savunması: Klasik Varyant', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5' },
  { eco: 'E80', en: "King's Indian Defence: Sämisch Variation", tr: 'Şah Hint Savunması: Sämisch Varyantı', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3' },
  { eco: 'D80', en: 'Grünfeld Defence', tr: 'Grünfeld Savunması', moves: 'd4 Nf6 c4 g6 Nc3 d5' },
  { eco: 'D85', en: 'Grünfeld Defence: Exchange Variation', tr: 'Grünfeld Savunması: Değişim Varyantı', moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3' },
  { eco: 'E20', en: 'Nimzo-Indian Defence', tr: 'Nimzo-Hint Savunması', moves: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { eco: 'E32', en: 'Nimzo-Indian Defence: Classical Variation', tr: 'Nimzo-Hint Savunması: Klasik Varyant', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2' },
  { eco: 'E40', en: 'Nimzo-Indian Defence: Rubinstein Variation', tr: 'Nimzo-Hint Savunması: Rubinstein Varyantı', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3' },
  { eco: 'E12', en: "Queen's Indian Defence", tr: 'Vezir Hint Savunması', moves: 'd4 Nf6 c4 e6 Nf3 b6' },
  { eco: 'E11', en: 'Bogo-Indian Defence', tr: 'Bogo-Hint Savunması', moves: 'd4 Nf6 c4 e6 Nf3 Bb4+' },
  { eco: 'E00', en: 'Catalan Opening', tr: 'Katalan Açılışı', moves: 'd4 Nf6 c4 e6 g3' },
  { eco: 'E04', en: 'Catalan Opening: Open Defence', tr: 'Katalan Açılışı: Açık Savunma', moves: 'd4 Nf6 c4 e6 g3 d5 Bg2 dxc4' },
  { eco: 'A56', en: 'Benoni Defence', tr: 'Benoni Savunması', moves: 'd4 Nf6 c4 c5' },
  { eco: 'A60', en: 'Benoni Defence: Modern Variation', tr: 'Benoni Savunması: Modern Varyant', moves: 'd4 Nf6 c4 c5 d5 e6' },
  { eco: 'A57', en: 'Benko Gambit', tr: 'Benko Gambiti', moves: 'd4 Nf6 c4 c5 d5 b5' },
  { eco: 'A51', en: 'Budapest Gambit', tr: 'Budapeşte Gambiti', moves: 'd4 Nf6 c4 e5' },
  { eco: 'A53', en: 'Old Indian Defence', tr: 'Eski Hint Savunması', moves: 'd4 Nf6 c4 d6' },
  { eco: 'A80', en: 'Dutch Defence', tr: 'Hollanda Savunması', moves: 'd4 f5' },
  { eco: 'A87', en: 'Dutch Defence: Leningrad Variation', tr: 'Hollanda Savunması: Leningrad Varyantı', moves: 'd4 f5 c4 Nf6 g3 g6' },
  { eco: 'A90', en: 'Dutch Defence: Stonewall', tr: 'Hollanda Savunması: Taş Duvar', moves: 'd4 f5 c4 Nf6 g3 e6 Bg2 d5' },
  { eco: 'A40', en: 'Englund Gambit', tr: 'Englund Gambiti', moves: 'd4 e5' },
  { eco: 'A43', en: 'Old Benoni Defence', tr: 'Eski Benoni Savunması', moves: 'd4 c5' },
  { eco: 'A40', en: 'Modern Defence: Queen’s Pawn', tr: 'Modern Savunma: Vezir Piyonu', moves: 'd4 g6' },

  // ── flank openings ──
  { eco: 'A10', en: 'English Opening', tr: 'İngiliz Açılışı', moves: 'c4' },
  { eco: 'A20', en: 'English Opening: King’s English', tr: 'İngiliz Açılışı: Ters Sicilya', moves: 'c4 e5' },
  { eco: 'A30', en: 'English Opening: Symmetrical Variation', tr: 'İngiliz Açılışı: Simetrik Varyant', moves: 'c4 c5' },
  { eco: 'A15', en: 'English Opening: Anglo-Indian Defence', tr: 'İngiliz Açılışı: Anglo-Hint Savunması', moves: 'c4 Nf6' },
  { eco: 'A04', en: 'Réti Opening', tr: 'Réti Açılışı', moves: 'Nf3' },
  { eco: 'A09', en: 'Réti Opening: Main Line', tr: 'Réti Açılışı: Ana Hat', moves: 'Nf3 d5 c4' },
  { eco: 'A07', en: "King's Indian Attack", tr: 'Şah Hint Saldırısı', moves: 'Nf3 d5 g3' },
  { eco: 'A02', en: 'Bird’s Opening', tr: 'Bird Açılışı', moves: 'f4' },
  { eco: 'A02', en: 'Bird’s Opening: From’s Gambit', tr: 'Bird Açılışı: From Gambiti', moves: 'f4 e5' },
  { eco: 'A01', en: 'Nimzo-Larsen Attack', tr: 'Nimzo-Larsen Saldırısı', moves: 'b3' },
  { eco: 'A00', en: 'Polish Opening', tr: 'Polonya Açılışı', moves: 'b4' },
  { eco: 'A00', en: 'Hungarian Opening', tr: 'Macar Açılışı', moves: 'g3' },
  { eco: 'A00', en: 'Van ’t Kruijs Opening', tr: 'Van ’t Kruijs Açılışı', moves: 'e3' },
  { eco: 'A00', en: 'Mieses Opening', tr: 'Mieses Açılışı', moves: 'd3' },
  { eco: 'A00', en: 'Van Geet Opening', tr: 'Van Geet Açılışı', moves: 'Nc3' },
  { eco: 'A00', en: 'Grob Opening', tr: 'Grob Açılışı', moves: 'g4' },
  { eco: 'A00', en: 'Saragossa Opening', tr: 'Saragosa Açılışı', moves: 'c3' },
];

/** A position key: the pieces, the side to move and the castling rights (no move counters). */
function key(c: Chess): string {
  const [board, turn, castling] = c.fen().split(' ');
  return `${board} ${turn} ${castling}`;
}

let index: Map<string, Opening> | null = null;

/** End position → opening (a longer line wins a shared position). */
function openingIndex(): Map<string, Opening> {
  if (index) return index;
  index = new Map();
  for (const o of OPENINGS) {
    const c = new Chess();
    for (const san of o.moves.split(' ')) c.move(san);
    const k = key(c);
    const had = index.get(k);
    if (!had || had.moves.split(' ').length < o.moves.split(' ').length) index.set(k, o);
  }
  return index;
}

/** The opening of a game from the standard start, given its moves (UCI or SAN), or null. */
export function openingOf(moves: readonly string[]): Opening | null {
  const idx = openingIndex();
  const c = new Chess();
  let found: Opening | null = null;
  for (const m of moves.slice(0, 40)) {
    try {
      if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      else c.move(m);
    } catch {
      break;
    }
    found = idx.get(key(c)) ?? found;
  }
  return found;
}

/** The opening's name in the language ("tr" or anything else for English). */
export const openingName = (o: Opening, lang: string): string => (lang === 'tr' ? o.tr : o.en);
