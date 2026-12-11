/**
 * Lessons (Tutorial mode) – each lesson is a start position, a short task and the move(s) that
 * complete it. Only the learner moves; a legal move that is not the task's answer is refused and
 * counted as a mistake (a lesson finished with no mistakes counts as flawless). The first
 * completion of each lesson gives game points once (core/balance.ts); lessons can be replayed.
 * Every answer is also checked against the chess engine in tests/unit/lessons.test.ts.
 */
import type { Color, Square } from '../core/ChessEngine';

export interface Lesson {
  /** Permanent id (achievements refer to it). */
  id: string;
  fen: string;
  side: Color;
  /** The move(s) that complete the task, in UCI. */
  answers: string[];
  title: { tr: string; en: string };
  task: { tr: string; en: string };
  /** Shown after a refused move. */
  hint: { tr: string; en: string };
  /** Square to point at with the hint. */
  focus: Square;
}

export const LESSONS: Lesson[] = [
  {
    id: 'castle',
    fen: 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 4 8',
    side: 'w',
    answers: ['e1g1'],
    title: { tr: 'Kısa Rok', en: 'Short Castling' },
    task: { tr: 'Şahını güvenceye al: kısa rok yap (Şah e1’den g1’e, kale h1’den f1’e).', en: 'Bring your king to safety: castle short (king e1 to g1, rook h1 to f1).' },
    hint: { tr: 'Şahı iki kare sağa, g1’e taşı. Kale kendiliğinden f1’e geçer.', en: 'Move the king two squares right, to g1. The rook jumps to f1 by itself.' },
    focus: 'e1',
  },
  {
    id: 'castle-long',
    fen: 'r3k2r/ppp2ppp/2nqbn2/2bpp3/3PP3/2NQBN2/PPP2PPP/R3K2R w KQkq - 0 9',
    side: 'w',
    answers: ['e1c1'],
    title: { tr: 'Uzun Rok', en: 'Long Castling' },
    task: { tr: 'Vezir kanadına uzun rok yap (Şah e1’den c1’e, kale a1’den d1’e).', en: 'Castle long on the queenside (king e1 to c1, rook a1 to d1).' },
    hint: { tr: 'Şahı iki kare sola, c1’e taşı.', en: 'Move the king two squares left, to c1.' },
    focus: 'e1',
  },
  {
    id: 'en-passant',
    fen: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
    side: 'w',
    answers: ['e5f6'],
    title: { tr: 'Geçerken Alma', en: 'En Passant' },
    task: { tr: 'Siyah piyon f7’den f5’e iki kare ilerledi. e5’teki piyonunla onu geçerken al.', en: 'Black’s pawn just jumped from f7 to f5. Capture it en passant with your e5 pawn.' },
    hint: { tr: 'Piyonunu çapraz f6’ya taşı: f5’teki piyon tahtadan kalkar.', en: 'Move your pawn diagonally to f6: the pawn on f5 is taken off.' },
    focus: 'e5',
  },
  {
    id: 'promotion',
    fen: '6k1/1P3ppp/8/8/8/8/5PPP/6K1 w - - 0 1',
    side: 'w',
    answers: ['b7b8q'],
    title: { tr: 'Terfi', en: 'Promotion' },
    task: { tr: 'Piyonunu son sıraya ilerlet ve vezire terfi ettir.', en: 'Push your pawn to the last rank and promote it to a queen.' },
    hint: { tr: 'b7’deki piyonu b8’e sür ve terfi penceresinde veziri seç.', en: 'Push the b7 pawn to b8 and pick the queen in the promotion window.' },
    focus: 'b7',
  },
  {
    id: 'back-rank',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    side: 'w',
    answers: ['a1a8'],
    title: { tr: 'Arka Sıra Matı', en: 'Back-Rank Mate' },
    task: { tr: 'Siyah şah kendi piyonlarının arkasında sıkıştı. Tek hamlede mat et.', en: 'Black’s king is trapped behind its own pawns. Checkmate in one move.' },
    hint: { tr: 'Kaleni sekizinci sıraya, a8’e çıkar.', en: 'Lift your rook to the eighth rank, a8.' },
    focus: 'a1',
  },
  {
    id: 'fork',
    fen: 'q3k3/8/8/1N6/8/8/8/4K3 w - - 0 1',
    side: 'w',
    answers: ['b5c7'],
    title: { tr: 'At Çatalı', en: 'Knight Fork' },
    task: { tr: 'Atınla şaha şah çekerken aynı anda veziri de tehdit et.', en: 'Check the king with your knight while attacking the queen at the same time.' },
    hint: { tr: 'At c7’de hem e8’deki şahı hem a8’deki veziri görür.', en: 'On c7 the knight hits both the king on e8 and the queen on a8.' },
    focus: 'b5',
  },
  {
    id: 'check-escape',
    fen: '4k3/8/8/2N5/4r3/8/8/4K3 w - - 0 1',
    side: 'w',
    answers: ['c5e4'],
    title: { tr: 'Şahtan Kurtul', en: 'Escape the Check' },
    task: { tr: 'Şahın tehdit altında! Kaçmak yerine şah çeken kaleyi al.', en: 'Your king is in check! Instead of running, capture the checking rook.' },
    hint: { tr: 'c5’teki atın e4’e sıçrayıp kaleyi alabilir.', en: 'Your knight on c5 can jump to e4 and take the rook.' },
    focus: 'c5',
  },
  {
    id: 'stalemate',
    fen: 'k7/3Q4/1K6/8/8/8/8/8 w - - 0 1',
    side: 'w',
    answers: ['d7c8', 'd7d8', 'd7e8', 'd7b7', 'd7a7'],
    title: { tr: 'Pata Tuzağı', en: 'Stalemate Trap' },
    task: { tr: 'Tek hamlede mat et, ama dikkat: rakip şahı hamlesiz bırakıp pata yapma (Vc7 berabere biter!).', en: 'Mate in one, but careful: do not leave the king without moves and no check (Qc7 is a draw!).' },
    hint: { tr: 'Veziri sekizinci sıraya çıkar ya da b7’ye getir: şah çekmeden kapatma.', en: 'Bring the queen to the eighth rank or to b7: never box the king in without check.' },
    focus: 'd7',
  },
  {
    id: 'pin',
    fen: '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1',
    side: 'w',
    answers: ['f1b5'],
    title: { tr: 'Açmaz', en: 'The Pin' },
    task: { tr: 'Filinle c6’daki atı şahına çivile: at yerinden kıpırdayamasın.', en: 'Pin the knight on c6 to its king with your bishop: it must not be able to move.' },
    hint: { tr: 'Fil b5’ten bakınca at ile şah aynı çaprazda kalır.', en: 'From b5 the bishop lines up the knight and the king on one diagonal.' },
    focus: 'f1',
  },
  {
    id: 'skewer',
    fen: 'R7/8/3k4/8/8/7K/8/3q4 w - - 0 1',
    side: 'w',
    answers: ['a8d8'],
    title: { tr: 'Şiş', en: 'The Skewer' },
    task: { tr: 'Şaha şah çek; şah kaçınca arkasındaki vezir açıkta kalsın.', en: 'Check the king so that when it steps aside, the queen behind it is left hanging.' },
    hint: { tr: 'Kaleyi d8’e getir: d sütununda şah ve vezir art arda dizili.', en: 'Bring the rook to d8: the king and the queen stand one behind the other on the d-file.' },
    focus: 'a8',
  },
  {
    id: 'smothered',
    fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
    side: 'w',
    answers: ['g5f7'],
    title: { tr: 'Boğmaca Mat', en: 'Smothered Mate' },
    task: { tr: 'Siyah şah kendi taşlarının arasında sıkıştı. Atınla tek hamlede mat et.', en: 'Black’s king is boxed in by its own pieces. Mate in one with your knight.' },
    hint: { tr: 'At f7’ye sıçrarsa şah hiçbir yere kaçamaz.', en: 'If the knight jumps to f7, the king has nowhere to go.' },
    focus: 'g5',
  },
  {
    id: 'underpromotion',
    fen: '8/2q1P1k1/8/8/8/8/8/K7 w - - 0 1',
    side: 'w',
    answers: ['e7e8n'],
    title: { tr: 'Ata Terfi', en: 'Promote to a Knight' },
    task: { tr: 'Piyonunu terfi ettir, ama vezir yerine at seç: şah çekip veziri de tehdit et.', en: 'Promote your pawn, but pick a knight instead of a queen: check the king and attack the queen.' },
    hint: { tr: 'e8’e sür ve terfi penceresinde atı seç: g7 ve c7 aynı anda tehdit altında kalır.', en: 'Push to e8 and pick the knight: g7 and c7 are attacked at once.' },
    focus: 'e7',
  },
];

export const lessonById = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);
