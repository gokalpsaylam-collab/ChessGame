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
];

export const lessonById = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);
