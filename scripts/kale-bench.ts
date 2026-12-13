// Writes tests/fixtures/kale-bench.json: Kale's exact answers (move, score, nodes) for fixed positions, depths,
// levels and seeds. The web tests (tests/unit/ai.test.ts) and the Unity tests (unity/CoreTests) both check them,
// so the TypeScript and C# engines stay the same engine. Run after any change to the engine:  npx tsx scripts/kale-bench.ts
import { writeFileSync } from 'node:fs';
import { Kale } from '../src/ai/kale';

const POSITIONS = [
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  'r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1',
  '8/8/4k3/8/2p5/8/B2K4/8 w - - 0 1',
  'rnbqkb1r/pp1p1pPp/8/2p1pP2/1P1P4/3P3P/P1P1P3/RNBQKBNR w KQkq e6 0 1',
];
const PERFT: [string, number][] = [
  [POSITIONS[0], 4], [POSITIONS[2], 3], [POSITIONS[4], 5],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3],
];

const k = new Kale();
const perft = PERFT.map(([fen, depth]) => { k.setFen(fen); return { fen, depth, nodes: k.perft(depth) }; });
const keys = POSITIONS.map((fen) => { k.setFen(fen); return { fen, key: k.key() }; });
const search = POSITIONS.flatMap((fen) => [3, 6].map((depth) => {
  k.newGame();
  const r = k.best(fen, { depth });
  return { fen, depth, move: r.move, score: r.score, mate: r.mate, nodes: r.nodes };
}));
const levels = POSITIONS.slice(0, 5).flatMap((fen) => [1, 2, 3, 4, 5, 6].map((level) => {
  k.newGame();
  const r = k.choose(fen, level, 12345);
  return { fen, level, seed: 12345, move: r.move, score: r.score };
}));
const evals = POSITIONS.map((fen) => { k.setFen(fen); return { fen, eval: k.evaluate() }; });
// the dead-position walk (src/core/rules.ts): [white, black] = true / false / null, at both limits
const REACH = [
  '8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/8 w - - 0 1',
  '8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/5B2 w - - 0 1',
  '3b4/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/5B2 w - - 0 1',
  '8/8/1k6/p1p1p1p1/P1P1P1P1/8/3K4/2B5 w - - 0 1',
  '7r/8/1k6/p1p1p1p1/PpPpPpPp/1P1P1P1P/3K4/R7 w - - 0 1',
  '8/8/8/p1p1p1p1/P1P1P1P1/8/3K4/1k6 w - - 0 1',
];
const reach = REACH.flatMap((fen) => [60000, 200000].map((cap) => { k.setFen(fen); return { fen, cap, result: k.mateReach(cap) }; }));
writeFileSync(new URL('../tests/fixtures/kale-bench.json', import.meta.url), JSON.stringify({ perft, keys, evals, search, levels, reach }, null, 1) + '\n');
console.log(`perft ${perft.length}, keys ${keys.length}, evals ${evals.length}, search ${search.length}, levels ${levels.length}, reach ${reach.length}`);
