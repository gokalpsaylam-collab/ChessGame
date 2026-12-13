/**
 * Puzzles – positions from engine games in which the side to move has one clear way to win: a
 * mate in one, two or three, or a single move that wins material. Each line was found and checked
 * offline with an engine (depth 16 for mates; no engine code ships with them); the line alternates the solver's
 * moves and the defender's best replies, starting and ending with the solver.
 *
 * The solver must find each move of the line; the defender's replies are played automatically.
 * On the last move of a mate puzzle any mating move counts. tests/unit/puzzles.test.ts replays
 * every line with the chess engine.
 */
import { ChessEngine, type Color } from '../core/ChessEngine';

export type PuzzleKind = 'mate1' | 'mate2' | 'mate3' | 'material';

export interface Puzzle {
  /** Permanent id (solved progress refers to it). */
  id: string;
  kind: PuzzleKind;
  /** The position with the solver to move. */
  fen: string;
  /** Solver, defender, solver, … (UCI). */
  line: string[];
}

// prettier-ignore
export const PUZZLES: Puzzle[] = [
  /* PUZZLES:BEGIN */
  { id: 'm1-01', kind: 'mate1', fen: '2R5/3Q4/4N1k1/5p1p/1p5P/p4pP1/1P6/6K1 w - - 2 42', line: ['d7g7'] },
  { id: 'm1-02', kind: 'mate1', fen: '6Q1/8/2R2p1k/7p/7P/6P1/3p2K1/8 w - - 0 56', line: ['c6f6'] },
  { id: 'm1-03', kind: 'mate1', fen: '8/8/3R2pk/p4Q2/P6p/5p2/5K2/8 w - - 0 52', line: ['f5g6'] },
  { id: 'm1-04', kind: 'mate1', fen: '8/k1K5/1p6/1P6/6P1/8/2R2P2/8 w - - 5 60', line: ['c2a2'] },
  { id: 'm1-05', kind: 'mate1', fen: '2r4k/1p3ppp/4bn2/1p6/1pP1P1PK/P4q2/7P/8 b - - 1 31', line: ['f3g4'] },
  { id: 'm1-06', kind: 'mate1', fen: '7k/4Q3/1p1B1Rpp/8/p7/8/PP4KP/R7 w - - 2 38', line: ['f6f8'] },
  { id: 'm1-07', kind: 'mate1', fen: 'r5k1/5pp1/8/7p/P4P2/6PP/6q1/3RK3 b - - 0 45', line: ['a8e8'] },
  { id: 'm1-08', kind: 'mate1', fen: '6k1/5pp1/8/5P1p/P7/3q2PP/2r5/4K3 b - - 2 49', line: ['d3e2'] },
  { id: 'm1-09', kind: 'mate1', fen: '2k5/3R1Q2/6P1/P7/1P3p2/1N2P3/4B1K1/8 w - - 0 42', line: ['f7e8'] },
  { id: 'm1-10', kind: 'mate1', fen: '8/1p2kp2/3b4/1K3b2/1P4Rp/7P/q1r3P1/5n2 b - - 7 46', line: ['a2a6'] },
  { id: 'w1-01', kind: 'material', fen: '1q3rk1/Q4ppp/p3b3/3pN3/2N5/1P2P1P1/P4PP1/R5K1 b - - 2 19', line: ['b8a7'] },
  { id: 'w1-02', kind: 'material', fen: '2rq1rk1/3n1N1p/ppp1pnp1/6b1/3P4/5PP1/PP1Q1P1P/2RR1BK1 b - - 0 19', line: ['g5d2'] },
  { id: 'w1-03', kind: 'material', fen: '5r1k/p1p3p1/2P2p1p/1P6/6rP/P7/5Bn1/R3R2K b - - 1 33', line: ['g2e1'] },
  { id: 'w1-04', kind: 'material', fen: '6k1/5p2/1p4pp/1P5P/p7/3r4/2K2PP1/6R1 w - - 0 38', line: ['c2d3'] },
  { id: 'w1-05', kind: 'material', fen: '2r2rk1/pp1qbpp1/8/2p4R/P2pn3/BP2PQ1P/2PPNP2/R3K3 w Q - 3 20', line: ['f3e4'] },
  { id: 'w1-06', kind: 'material', fen: '8/4Q1bk/8/q4p2/5P2/1PPP3P/8/4K3 b - - 0 57', line: ['a5c3'] },
  { id: 'w1-07', kind: 'material', fen: '8/1bp5/6kp/3P4/2p1R3/8/7P/7K b - - 1 46', line: ['b7d5'] },
  { id: 'w1-08', kind: 'material', fen: 'rn1qkbnr/ppp2ppp/4p3/3p1bN1/8/P3P3/1PPP1PPP/RNBQKB1R b KQkq - 1 4', line: ['d8g5'] },
  { id: 'w1-09', kind: 'material', fen: 'rnbqk2r/pp2bppp/4pn2/2pp4/3PP3/3B1N1P/PPP2PP1/RNBQK2R b KQkq - 0 6', line: ['d5e4'] },
  { id: 'w1-10', kind: 'material', fen: 'r1br2k1/pp2bpp1/5n2/2p1p3/1PP1P3/2N1Bn1P/P3QPPR/2K2B2 b - - 1 16', line: ['f3h2'] },
  { id: 'm2-01', kind: 'mate2', fen: '4Q3/2B3pk/pp3R1p/8/8/8/PP4KP/R7 w - - 2 34', line: ['f6f8', 'a6a5', 'f8h8'] },
  { id: 'm2-02', kind: 'mate2', fen: 'r1b5/6R1/8/pp1P3R/4k3/4B3/PPP5/2K3N1 w - - 5 42', line: ['g7e7', 'c8e6', 'e7e6'] },
  { id: 'm2-03', kind: 'mate2', fen: '1rb1r3/5p2/1p2p3/p2pN1k1/PQ1PBR2/4P1P1/1P3PP1/RN2K3 w Q - 2 24', line: ['e5f7', 'g5h5', 'f4h4'] },
  { id: 'm2-04', kind: 'mate2', fen: '8/4np1p/5kp1/5b2/n7/6KP/8/5q2 b - - 5 44', line: ['f5h3', 'g3h4', 'e7f5'] },
  { id: 'm2-05', kind: 'mate2', fen: '2Q5/6k1/4pn2/3pN1P1/5p1P/P7/5P2/1R2KR2 w - - 1 45', line: ['b1b7', 'f6d7', 'b7d7'] },
  { id: 'm2-06', kind: 'mate2', fen: '5k2/8/p1R4n/4p3/1p5b/8/5q2/7K b - - 0 42', line: ['f2f1', 'h1h2', 'h6g4'] },
  { id: 'm2-07', kind: 'mate2', fen: '5k2/8/p5qn/4p3/1p5b/8/7K/8 b - - 1 46', line: ['h4f2', 'h2h3', 'g6g3'] },
  { id: 'm2-08', kind: 'mate2', fen: '4B3/7k/8/4B2p/pP5P/5R2/P4P1P/6K1 w - - 5 37', line: ['f3f8', 'a4a3', 'f8h8'] },
  { id: 'm2-09', kind: 'mate2', fen: '3rr3/8/2p2k2/2P1pP1P/6Q1/1p1p4/P5P1/2N3K1 w - - 2 48', line: ['g4g6', 'f6e7', 'g6g7'] },
  { id: 'm2-10', kind: 'mate2', fen: '8/8/2p5/2P2P1P/7Q/4k3/4N3/5K2 w - - 3 59', line: ['h4d4', 'e3f3', 'd4f4'] },
  { id: 'w3-01', kind: 'material', fen: '1rb2r1k/pp1pn2p/3q2p1/2nN4/1PP3P1/2N1P3/P5B1/R2QK2R b KQ - 2 19', line: ['d6g3', 'e1d2', 'g3g2'] },
  { id: 'w3-02', kind: 'material', fen: 'r1bqk2r/3nbppp/pp2pn2/3pN3/2PP4/1P1B2P1/PB1N1P1P/R2QK2R w KQkq - 2 12', line: ['e5c6', 'd8c7', 'c6e7'] },
  { id: 'w3-03', kind: 'material', fen: 'r4rk1/p3bppp/1pb2P2/2p1q3/5P2/1PPQP3/PB3N1P/2R2RK1 b - - 1 19', line: ['e5f6', 'f2g4', 'f6h4'] },
  { id: 'm3-01', kind: 'mate3', fen: 'r1b5/6R1/7R/pp1P1k2/8/4B3/PPP5/2K3N1 w - - 3 41', line: ['h6h5', 'f5e4', 'g7e7', 'c8e6', 'e7e6'] },
  { id: 'm3-02', kind: 'mate3', fen: '6k1/8/7R/1pP3P1/4B3/5P2/4NKP1/1q1R4 w - - 1 45', line: ['d1d8', 'g8f7', 'h6h7', 'f7e6', 'd8e8'] },
  { id: 'm3-03', kind: 'mate3', fen: '2n1kb1r/p1P2ppp/B3p2n/1P4B1/4q3/P4P2/7P/7K b k - 0 27', line: ['e4f3', 'h1g1', 'f8c5', 'g5e3', 'c5e3'] },
  { id: 'm3-04', kind: 'mate3', fen: '1k5r/p1p5/2Q1B2b/1p4pp/8/P6P/1PbN1PPK/R4R2 w - - 2 28', line: ['c6b5', 'b8a8', 'e6d5', 'c7c6', 'd5c6'] },
  { id: 'm3-05', kind: 'mate3', fen: '8/5p1p/p6P/2k1p3/3p1n2/5PK1/8/2rq4 b - - 1 47', line: ['d1c2', 'g3h4', 'c1h1', 'h4g3', 'c2g2'] },
  { id: 'm3-06', kind: 'mate3', fen: '8/8/pR4B1/P3k2p/8/1P1R4/5P1K/8 w - - 3 57', line: ['h2g3', 'h5h4', 'g3g4', 'h4h3', 'f2f4'] },
  { id: 'm3-07', kind: 'mate3', fen: '2kbQ3/8/8/3B1p1p/8/1P4r1/3B3P/4K3 w - - 8 43', line: ['h2g3', 'f5f4', 'd2f4', 'h5h4', 'e8e6'] },
  { id: 'm3-08', kind: 'mate3', fen: '4R2R/2N3k1/5p2/5p2/P4P2/7P/P5p1/6K1 w - - 4 52', line: ['c7e6', 'g7g6', 'e6d8', 'g6g7', 'e8g8'] },
  { id: 'm3-09', kind: 'mate3', fen: 'q5rr/1pn2k1p/p4b1B/5Q2/2pPN3/1PP3P1/P6P/1R3RK1 w - - 1 26', line: ['f5d7', 'f7g6', 'f1f6', 'g6h5', 'd7h3'] },
  { id: 'm3-10', kind: 'mate3', fen: '7R/5R2/2p5/3p1Pk1/Pp1P3p/1P1n1K1P/1B6/8 w - - 4 55', line: ['h8g8', 'g5h6', 'g8g6', 'h6h5', 'f7h7'] },
  { id: 'm3-11', kind: 'mate3', fen: 'r1b2k1r/p4p2/R4N2/2p1R3/8/2PK1P1p/3B3P/1N6 w - - 1 28', line: ['d2h6', 'h8h6', 'e5e8', 'f8g7', 'e8g8'] },
  /* PUZZLES:END */
];

export const puzzleById = (id: string): Puzzle | undefined => PUZZLES.find((p) => p.id === id);

/** The side that solves the puzzle (the side to move in its position). */
export const puzzleSide = (p: Puzzle): Color => (p.fen.split(' ')[1] === 'b' ? 'b' : 'w');

/** How many moves the solver makes. */
export const solverMoves = (p: Puzzle): number => Math.ceil(p.line.length / 2);

/**
 * Whether the solver's move `uci` at `ply` (moves played so far) is right: the line's move, or –
 * on the last move of a mate puzzle – any move that mates.
 */
export function puzzleAccepts(p: Puzzle, played: string[], uci: string): boolean {
  const ply = played.length;
  if (ply >= p.line.length || ply % 2 === 1) return false;
  if (uci === p.line[ply]) return true;
  if (p.kind === 'material' || ply !== p.line.length - 1) return false;
  const eng = new ChessEngine(p.fen);
  for (const m of played) eng.moveUci(m);
  return !!eng.moveUci(uci) && eng.gameOver()?.reason === 'checkmate';
}

/** The defender's scripted reply after the solver's move, or null once the line is done. */
export function puzzleReply(p: Puzzle, played: string[]): string | null {
  const ply = played.length;
  return ply % 2 === 1 && ply < p.line.length ? p.line[ply] : null;
}

/** Solved once the solver has played the line's last move. */
export const puzzleDone = (p: Puzzle, played: string[]): boolean => played.length >= p.line.length;

/** The local calendar day as a whole number (days since 1970-01-01), the key of the puzzle of the day. */
export function dayNumber(date = new Date()): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/** The puzzle of the day: the same one for everyone on a calendar day, a different one the next day. */
export function dailyPuzzle(day = dayNumber()): Puzzle {
  return PUZZLES[(((day * 7919) % PUZZLES.length) + PUZZLES.length) % PUZZLES.length];
}
