/**
 * Kale – the game's own chess engine (all code ours, no third-party engine).
 *
 * The same engine is written twice, line for line: here for the web game and the iOS / Android / Windows apps,
 * and in C# for Unity (unity/ChessCivilizations/Assets/Scripts/Core/Kale.cs). With the same position, depth and
 * seed both give the same move, score and node count; tests/fixtures/kale-bench.json holds those numbers and
 * both test suites check them.
 *
 * Board: 0x88 (a1 = 0, h8 = 119), pieces type | color (white 0, black 8): P1 N2 B3 R4 Q5 K6.
 * Search: iterative deepening, principal variation search, transposition table (Zobrist keys as two 32-bit
 * halves, so JavaScript and C# get the same numbers), check extension, null move, reverse futility, late move
 * reductions, killer and history ordering, quiescence on captures and promotions, repetition and 50-move draws.
 * Evaluation: material and piece-square tables tapered between middlegame and endgame, bishop pair, mobility,
 * pawn structure (doubled, isolated, passed), rooks on open files and the king's pawn shield.
 * Levels 1–8 (AI_LEVELS): the lower ones score every root move and pick with seeded noise, so they slip like
 * people do; the higher ones search deeper and longer. Everything is integer maths (no floating point), so both
 * languages agree.
 */

export const MATE = 32000;
const MATE_BOUND = MATE - 256;
const INF = 32767;
const MAX_PLY = 96;

const WHITE = 0, BLACK = 1;
const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;

// move = from | to << 7 | promo << 14 | flags << 17
const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;

const KNIGHT_D = [33, 31, 18, 14, -14, -18, -31, -33];
const KING_D = [17, 16, 15, 1, -1, -15, -16, -17];
const BISHOP_D = [17, 15, -15, -17];
const ROOK_D = [16, 1, -1, -16];

// ───────── evaluation tables ─────────
const MG_VALUE = [0, 100, 320, 330, 500, 950, 0];
const EG_VALUE = [0, 120, 300, 320, 540, 960, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];
/** Victim values for move ordering (MVV-LVA) and delta pruning. */
const ORDER_VALUE = [0, 100, 320, 330, 500, 950, 2000];

// piece-square tables from White's side, a8 first (row 0 = rank 8)
const PST_PAWN_MG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0];
const PST_PAWN_EG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  80, 80, 80, 80, 80, 80, 80, 80,
  50, 50, 50, 50, 50, 50, 50, 50,
  30, 30, 30, 30, 30, 30, 30, 30,
  15, 15, 15, 15, 15, 15, 15, 15,
  5, 5, 5, 5, 5, 5, 5, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0];
const PST_KNIGHT = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50];
const PST_BISHOP = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20];
const PST_ROOK = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0];
const PST_QUEEN = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20];
const PST_KING_MG = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20];
const PST_KING_EG = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50];
const PST_MG = [null, PST_PAWN_MG, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, PST_KING_MG];
const PST_EG = [null, PST_PAWN_EG, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, PST_KING_EG];

/** Passed pawn bonus by rank from the pawn's own side (0 = its first rank). */
const PASSED_MG = [0, 5, 10, 20, 35, 60, 100, 0];
const PASSED_EG = [0, 10, 20, 40, 70, 120, 180, 0];

// ───────── levels ─────────
export interface KaleLevel {
  /** Deepest iteration. */
  depth: number;
  /** Time cap for the search, ms. */
  timeMs: number;
  /** Noise added to each root move's score (± cp) before the pick; 0 = the best move. */
  noise: number;
}

/** The computer's eight levels (1 gentlest … 8 full strength). Levels 1–5 score every root move and pick with noise. */
export const KALE_LEVELS: readonly KaleLevel[] = [
  { depth: 1, timeMs: 300, noise: 0 }, // unused (index 0)
  { depth: 1, timeMs: 300, noise: 260 },
  { depth: 2, timeMs: 300, noise: 160 },
  { depth: 3, timeMs: 400, noise: 100 },
  { depth: 4, timeMs: 500, noise: 60 },
  { depth: 5, timeMs: 600, noise: 30 },
  { depth: 6, timeMs: 700, noise: 0 },
  { depth: 9, timeMs: 1000, noise: 0 },
  { depth: 64, timeMs: 1600, noise: 0 },
];

// ───────── Zobrist keys: xorshift32 from a fixed seed, two 32-bit halves each ─────────
let zSeed = 0x9e3779b9 | 0;
function zNext(): number {
  let x = zSeed;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  zSeed = x | 0;
  return zSeed;
}
const Z_PIECE_LO = new Int32Array(16 * 128), Z_PIECE_HI = new Int32Array(16 * 128);
for (let i = 0; i < 16 * 128; i++) { Z_PIECE_LO[i] = zNext(); Z_PIECE_HI[i] = zNext(); }
const Z_SIDE_LO = zNext(), Z_SIDE_HI = zNext();
const Z_CASTLE_LO = new Int32Array(16), Z_CASTLE_HI = new Int32Array(16);
for (let i = 0; i < 16; i++) { Z_CASTLE_LO[i] = zNext(); Z_CASTLE_HI[i] = zNext(); }
const Z_EP_LO = new Int32Array(8), Z_EP_HI = new Int32Array(8);
for (let i = 0; i < 8; i++) { Z_EP_LO[i] = zNext(); Z_EP_HI[i] = zNext(); }

/** Castling rights kept after a move touches the square (1 white short, 2 white long, 4 black short, 8 black long). */
const CASTLE_MASK = new Int32Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[4] = 12; CASTLE_MASK[7] = 14;
CASTLE_MASK[112] = 7; CASTLE_MASK[116] = 3; CASTLE_MASK[119] = 11;

/** A seeded xorshift32 (the same sequence in C#) for the lower levels' noise. */
export class KaleRandom {
  private s: number;
  constructor(seed: number) { this.s = (seed | 0) || 0x2545f491; }
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x | 0;
    return this.s >>> 0;
  }
  /** An integer in [-n, n]. */
  spread(n: number): number { return n <= 0 ? 0 : (this.next() % (2 * n + 1)) - n; }
}

export interface KaleResult {
  /** The move (UCI), or null when the side to move has none. */
  move: string | null;
  /** Score from the side to move, centipawns (mates near ±MATE). */
  score: number;
  /** Moves to mate (+ the side to move mates, − it is mated), or null. */
  mate: number | null;
  depth: number;
  nodes: number;
}

export interface KaleLimits {
  depth?: number;
  timeMs?: number;
  /** Stop after about this many nodes (deterministic, for tests). */
  nodes?: number;
}

const now: () => number = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();

export class Kale {
  // position
  private board = new Int8Array(128);
  private side = WHITE;
  private castle = 0;
  private ep = -1;
  private half = 0;
  private kings = new Int32Array(2);
  private hashLo = 0;
  private hashHi = 0;

  // undo stack and position keys since the root (repetitions)
  private sp = 0;
  private uMove = new Int32Array(1024);
  private uCap = new Int8Array(1024);
  private uCastle = new Int8Array(1024);
  private uEp = new Int16Array(1024);
  private uHalf = new Int16Array(1024);
  private uLo = new Int32Array(1024);
  private uHi = new Int32Array(1024);

  // move lists, one slice per ply
  private moves = new Int32Array(MAX_PLY * 256);
  private scores = new Int32Array(MAX_PLY * 256);

  // transposition table
  private readonly ttMask: number;
  private ttHi: Int32Array;
  private ttMove: Int32Array;
  private ttScore: Int16Array;
  private ttDepth: Int8Array;
  private ttFlag: Int8Array;

  // ordering
  private killers = new Int32Array(MAX_PLY * 2);
  private history = new Int32Array(2 * 128 * 128);

  // limits
  private nodes = 0;
  private nodeLimit = 0;
  private deadline = 0;
  private stopped = false;
  private rootBest = 0;

  constructor(ttBits = 18) {
    const size = 1 << ttBits;
    this.ttMask = size - 1;
    this.ttHi = new Int32Array(size);
    this.ttMove = new Int32Array(size);
    this.ttScore = new Int16Array(size);
    this.ttDepth = new Int8Array(size);
    this.ttFlag = new Int8Array(size);
    this.setFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  }

  /** Forgets everything learnt (table, killers, history): a new game, or a test that must not depend on the last one. */
  newGame(): void {
    this.ttHi.fill(0); this.ttMove.fill(0); this.ttScore.fill(0); this.ttDepth.fill(0); this.ttFlag.fill(0);
    this.history.fill(0);
    this.killers.fill(0);
  }

  // ───────── position ─────────

  /** Sets the position from a FEN; false if it cannot be read (the position is then left empty). */
  setFen(fen: string): boolean {
    this.board.fill(0);
    this.side = WHITE; this.castle = 0; this.ep = -1; this.half = 0; this.sp = 0;
    this.kings[0] = this.kings[1] = -1;
    const parts = fen.trim().split(/\s+/);
    const rows = (parts[0] ?? '').split('/');
    if (rows.length !== 8) return false;
    for (let r = 0; r < 8; r++) {
      let file = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') { file += ch.charCodeAt(0) - 48; continue; }
        const t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1;
        if (t === 0 || file > 7) return false;
        const color = ch === ch.toLowerCase() ? BLACK : WHITE;
        const sq = (7 - r) * 16 + file;
        this.board[sq] = t | (color << 3);
        if (t === KING) this.kings[color] = sq;
        file++;
      }
      if (file !== 8) return false;
    }
    if (this.kings[0] < 0 || this.kings[1] < 0) return false;
    this.side = parts[1] === 'b' ? BLACK : WHITE;
    const c = parts[2] ?? '-';
    if (c.includes('K') && this.board[4] === KING && this.board[7] === ROOK) this.castle |= 1;
    if (c.includes('Q') && this.board[4] === KING && this.board[0] === ROOK) this.castle |= 2;
    if (c.includes('k') && this.board[116] === (KING | 8) && this.board[119] === (ROOK | 8)) this.castle |= 4;
    if (c.includes('q') && this.board[116] === (KING | 8) && this.board[112] === (ROOK | 8)) this.castle |= 8;
    const e = parts[3] ?? '-';
    if (/^[a-h][36]$/.test(e)) this.ep = (e.charCodeAt(1) - 49) * 16 + (e.charCodeAt(0) - 97);
    this.half = Math.max(0, Math.min(200, Number(parts[4]) || 0));
    this.computeHash();
    return true;
  }

  private computeHash(): void {
    let lo = 0, hi = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = this.board[sq];
      if (p) { lo ^= Z_PIECE_LO[p * 128 + sq]; hi ^= Z_PIECE_HI[p * 128 + sq]; }
    }
    if (this.side === BLACK) { lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI; }
    lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
    if (this.ep >= 0) { lo ^= Z_EP_LO[this.ep & 7]; hi ^= Z_EP_HI[this.ep & 7]; }
    this.hashLo = lo; this.hashHi = hi;
  }

  /** The key of the current position (two 32-bit halves joined, for tests). */
  key(): string { return (this.hashHi >>> 0).toString(16) + ':' + (this.hashLo >>> 0).toString(16); }

  // ───────── attacks ─────────

  /** Whether `by` attacks the square. */
  private attacked(sq: number, by: number): boolean {
    const b = this.board, c = by << 3;
    if (by === WHITE) {
      let s = sq - 15; if (!(s & 0x88) && b[s] === PAWN) return true;
      s = sq - 17; if (!(s & 0x88) && b[s] === PAWN) return true;
    } else {
      let s = sq + 15; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
      s = sq + 17; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const s = sq + KNIGHT_D[i];
      if (!(s & 0x88) && b[s] === (KNIGHT | c)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const s = sq + KING_D[i];
      if (!(s & 0x88) && b[s] === (KING | c)) return true;
    }
    for (let i = 0; i < 4; i++) {
      const d = BISHOP_D[i];
      let s = sq + d;
      while (!(s & 0x88)) {
        const p = b[s];
        if (p) { if (p === (BISHOP | c) || p === (QUEEN | c)) return true; break; }
        s += d;
      }
    }
    for (let i = 0; i < 4; i++) {
      const d = ROOK_D[i];
      let s = sq + d;
      while (!(s & 0x88)) {
        const p = b[s];
        if (p) { if (p === (ROOK | c) || p === (QUEEN | c)) return true; break; }
        s += d;
      }
    }
    return false;
  }

  inCheck(): boolean { return this.attacked(this.kings[this.side], this.side ^ 1); }

  // ───────── move generation ─────────

  /** Pseudo-legal moves into the slice at `base`; returns the count. Captures and promotions only when `quiet` is false. */
  private generate(base: number, quiet: boolean): number {
    const b = this.board, us = this.side, them = us ^ 1, mv = this.moves;
    let n = base;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p || (p >> 3) !== us) continue;
      const t = p & 7;
      if (t === PAWN) {
        const fwd = us === WHITE ? 16 : -16;
        const startRank = us === WHITE ? 1 : 6, lastRank = us === WHITE ? 7 : 0;
        const to = sq + fwd;
        if (!(to & 0x88) && b[to] === 0) {
          if ((to >> 4) === lastRank) {
            for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) if (quiet || pr === QUEEN) mv[n++] = sq | (to << 7) | (pr << 14);
          } else if (quiet) {
            mv[n++] = sq | (to << 7);
            const to2 = to + fwd;
            if ((sq >> 4) === startRank && b[to2] === 0) mv[n++] = sq | (to2 << 7) | (F_DOUBLE << 17);
          }
        }
        for (const d of us === WHITE ? [15, 17] : [-17, -15]) {
          const c = sq + d;
          if (c & 0x88) continue;
          const q = b[c];
          if (q && (q >> 3) === them) {
            if ((c >> 4) === lastRank) {
              for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) mv[n++] = sq | (c << 7) | (pr << 14) | (F_CAPTURE << 17);
            } else mv[n++] = sq | (c << 7) | (F_CAPTURE << 17);
          } else if (c === this.ep) mv[n++] = sq | (c << 7) | ((F_CAPTURE | F_EP) << 17);
        }
        continue;
      }
      if (t === KNIGHT || t === KING) {
        const ds = t === KNIGHT ? KNIGHT_D : KING_D;
        for (let i = 0; i < 8; i++) {
          const to = sq + ds[i];
          if (to & 0x88) continue;
          const q = b[to];
          if (!q) { if (quiet) mv[n++] = sq | (to << 7); } else if ((q >> 3) === them) mv[n++] = sq | (to << 7) | (F_CAPTURE << 17);
        }
        if (t === KING && quiet) {
          if (us === WHITE && sq === 4) {
            if ((this.castle & 1) && !b[5] && !b[6] && !this.attacked(4, them) && !this.attacked(5, them)) mv[n++] = 4 | (6 << 7) | (F_CASTLE << 17);
            if ((this.castle & 2) && !b[3] && !b[2] && !b[1] && !this.attacked(4, them) && !this.attacked(3, them)) mv[n++] = 4 | (2 << 7) | (F_CASTLE << 17);
          } else if (us === BLACK && sq === 116) {
            if ((this.castle & 4) && !b[117] && !b[118] && !this.attacked(116, them) && !this.attacked(117, them)) mv[n++] = 116 | (118 << 7) | (F_CASTLE << 17);
            if ((this.castle & 8) && !b[115] && !b[114] && !b[113] && !this.attacked(116, them) && !this.attacked(115, them)) mv[n++] = 116 | (114 << 7) | (F_CASTLE << 17);
          }
        }
        continue;
      }
      const dirs = t === BISHOP ? BISHOP_D : t === ROOK ? ROOK_D : KING_D;
      for (let i = 0; i < dirs.length; i++) {
        const d = dirs[i];
        let to = sq + d;
        while (!(to & 0x88)) {
          const q = b[to];
          if (!q) { if (quiet) mv[n++] = sq | (to << 7); } else { if ((q >> 3) === them) mv[n++] = sq | (to << 7) | (F_CAPTURE << 17); break; }
          to += d;
        }
      }
    }
    return n - base;
  }

  // ───────── make / unmake ─────────

  /** Plays a pseudo-legal move; false (and taken back) if it leaves the own king in check. */
  private make(m: number): boolean {
    const b = this.board;
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
    const piece = b[from], us = this.side;
    const i = this.sp++;
    this.uMove[i] = m; this.uCastle[i] = this.castle; this.uEp[i] = this.ep; this.uHalf[i] = this.half;
    this.uLo[i] = this.hashLo; this.uHi[i] = this.hashHi;
    let lo = this.hashLo, hi = this.hashHi;

    let cap = 0;
    if (flags & F_EP) {
      const cs = to + (us === WHITE ? -16 : 16);
      cap = b[cs]; b[cs] = 0;
      lo ^= Z_PIECE_LO[cap * 128 + cs]; hi ^= Z_PIECE_HI[cap * 128 + cs];
    } else if (flags & F_CAPTURE) {
      cap = b[to];
      lo ^= Z_PIECE_LO[cap * 128 + to]; hi ^= Z_PIECE_HI[cap * 128 + to];
    }
    this.uCap[i] = cap;
    const placed = promo ? promo | (us << 3) : piece;
    b[from] = 0; b[to] = placed;
    lo ^= Z_PIECE_LO[piece * 128 + from] ^ Z_PIECE_LO[placed * 128 + to];
    hi ^= Z_PIECE_HI[piece * 128 + from] ^ Z_PIECE_HI[placed * 128 + to];
    if (flags & F_CASTLE) {
      let rf: number, rt: number;
      if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; } else if (to === 118) { rf = 119; rt = 117; } else { rf = 112; rt = 115; }
      const r = b[rf]; b[rf] = 0; b[rt] = r;
      lo ^= Z_PIECE_LO[r * 128 + rf] ^ Z_PIECE_LO[r * 128 + rt];
      hi ^= Z_PIECE_HI[r * 128 + rf] ^ Z_PIECE_HI[r * 128 + rt];
    }
    if ((piece & 7) === KING) this.kings[us] = to;
    lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
    this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    lo ^= Z_CASTLE_LO[this.castle]; hi ^= Z_CASTLE_HI[this.castle];
    if (this.ep >= 0) { lo ^= Z_EP_LO[this.ep & 7]; hi ^= Z_EP_HI[this.ep & 7]; }
    this.ep = flags & F_DOUBLE ? (from + to) >> 1 : -1;
    if (this.ep >= 0) { lo ^= Z_EP_LO[this.ep & 7]; hi ^= Z_EP_HI[this.ep & 7]; }
    this.half = (piece & 7) === PAWN || cap ? 0 : this.half + 1;
    this.side = us ^ 1;
    lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI;
    this.hashLo = lo; this.hashHi = hi;
    if (this.attacked(this.kings[us], us ^ 1)) { this.unmake(); return false; }
    return true;
  }

  private unmake(): void {
    const i = --this.sp;
    const m = this.uMove[i];
    const b = this.board;
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
    const us = this.side ^ 1;
    this.side = us;
    const moved = b[to];
    b[from] = promo ? PAWN | (us << 3) : moved;
    b[to] = 0;
    const cap = this.uCap[i];
    if (flags & F_EP) b[to + (us === WHITE ? -16 : 16)] = cap;
    else if (cap) b[to] = cap;
    if (flags & F_CASTLE) {
      let rf: number, rt: number;
      if (to === 6) { rf = 7; rt = 5; } else if (to === 2) { rf = 0; rt = 3; } else if (to === 118) { rf = 119; rt = 117; } else { rf = 112; rt = 115; }
      b[rf] = b[rt]; b[rt] = 0;
    }
    if ((moved & 7) === KING) this.kings[us] = from;
    this.castle = this.uCastle[i]; this.ep = this.uEp[i]; this.half = this.uHalf[i];
    this.hashLo = this.uLo[i]; this.hashHi = this.uHi[i];
  }

  private makeNull(): void {
    const i = this.sp++;
    this.uMove[i] = 0; this.uCap[i] = 0; this.uCastle[i] = this.castle; this.uEp[i] = this.ep; this.uHalf[i] = this.half;
    this.uLo[i] = this.hashLo; this.uHi[i] = this.hashHi;
    if (this.ep >= 0) { this.hashLo ^= Z_EP_LO[this.ep & 7]; this.hashHi ^= Z_EP_HI[this.ep & 7]; }
    this.ep = -1;
    this.half = 0; // a null move ends the repetition chain
    this.side ^= 1;
    this.hashLo ^= Z_SIDE_LO; this.hashHi ^= Z_SIDE_HI;
  }

  private unmakeNull(): void {
    const i = --this.sp;
    this.side ^= 1;
    this.ep = this.uEp[i]; this.half = this.uHalf[i];
    this.hashLo = this.uLo[i]; this.hashHi = this.uHi[i];
  }

  // ───────── perft (move generator check) ─────────

  perft(depth: number, ply = 0): number {
    if (depth === 0) return 1;
    const base = ply * 256;
    const n = this.generate(base, true);
    let total = 0;
    for (let k = 0; k < n; k++) {
      if (!this.make(this.moves[base + k])) continue;
      total += this.perft(depth - 1, ply + 1);
      this.unmake();
    }
    return total;
  }

  /** The legal moves (UCI), in generation order. */
  legalMoves(): string[] { return this.legal().map(uci); }

  private legal(): number[] {
    const n = this.generate(0, true);
    const out: number[] = [];
    for (let k = 0; k < n; k++) {
      const m = this.moves[k];
      if (!this.make(m)) continue;
      this.unmake();
      out.push(m);
    }
    return out;
  }

  // ───────── can anyone still mate? (dead positions, FIDE 5.2.2 / 6.9) ─────────

  /**
   * Which sides can still give checkmate by some series of legal moves?
   *
   * Walks, breadth first, every position reachable from this one in which no pawn moves and
   * nothing is captured. Such moves are reversible, so the walk is the whole closed set of
   * positions the game can reach while its material and pawns stay as they are. A checkmate
   * found on the way proves that side can mate. If the walk ends without ever meeting a pawn
   * move or a capture, every reachable position has been seen, and a side without a mate
   * in it cannot mate at all. A pawn move or capture anywhere, or more than `cap` positions,
   * leaves the question open.
   *
   * Returns [white, black]: true = a mate exists, false = proven impossible, null = not decided.
   */
  mateReach(cap: number): [boolean | null, boolean | null] {
    const b = this.board;
    const found: [boolean | null, boolean | null] = [null, null];
    // the pieces that may move: everything but pawns (their squares never change in the walk)
    const code: number[] = [];
    const cur: number[] = [];
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (p && (p & 7) !== PAWN) { code.push(p); cur.push(sq); }
    }
    const n = code.length, w = n + 2;
    const states = new Uint8Array((cap + 1) * w);
    let size = 1;
    while (size < cap * 2) size <<= 1;
    const mask = size - 1;
    const seenLo = new Int32Array(size), seenHi = new Int32Array(size), used = new Uint8Array(size);
    const insert = (lo: number, hi: number): boolean => {
      let i = lo & mask;
      while (used[i]) {
        if (seenLo[i] === lo && seenHi[i] === hi) return false;
        i = (i + 1) & mask;
      }
      used[i] = 1; seenLo[i] = lo; seenHi[i] = hi;
      return true;
    };
    const root = { side: this.side, castle: this.castle, ep: this.ep, half: this.half, sp: this.sp, lo: this.hashLo, hi: this.hashHi, squares: cur.slice() };
    states[0] = this.side; states[1] = this.castle;
    for (let j = 0; j < n; j++) states[2 + j] = cur[j];
    insert(this.hashLo, this.hashHi);
    let count = 1, open = false;
    const next = new Array<number>(n);
    outer: for (let s = 0; s < count; s++) {
      if (s > 0) {
        // load state s (the root is already on the board, en passant right included)
        for (let j = 0; j < n; j++) b[cur[j]] = 0;
        const o = s * w;
        for (let j = 0; j < n; j++) {
          const sq = states[o + 2 + j];
          cur[j] = sq; b[sq] = code[j];
          if ((code[j] & 7) === KING) this.kings[code[j] >> 3] = sq;
        }
        this.side = states[o]; this.castle = states[o + 1]; this.ep = -1;
        this.computeHash();
      }
      const total = this.generate(0, true);
      let legal = false;
      for (let k = 0; k < total; k++) {
        const m = this.moves[k];
        const from = m & 127, to = (m >> 7) & 127, flags = m >> 17;
        const pawn = (b[from] & 7) === PAWN;
        if (!this.make(m)) continue;
        legal = true;
        if (pawn || (flags & F_CAPTURE)) { this.unmake(); open = true; break outer; }
        if (insert(this.hashLo, this.hashHi)) {
          if (count > cap) { this.unmake(); open = true; break outer; }
          for (let j = 0; j < n; j++) next[j] = cur[j] === from ? to : cur[j];
          if (flags & F_CASTLE) {
            const rf = to === 6 ? 7 : to === 2 ? 0 : to === 118 ? 119 : 112;
            const rt = to === 6 ? 5 : to === 2 ? 3 : to === 118 ? 117 : 115;
            for (let j = 0; j < n; j++) if (next[j] === rf && (code[j] & 7) === ROOK) next[j] = rt;
          }
          const o = count * w;
          states[o] = this.side; states[o + 1] = this.castle;
          for (let j = 0; j < n; j++) states[o + 2 + j] = next[j];
          count++;
        }
        this.unmake();
      }
      if (!legal && this.inCheck()) {
        found[this.side ^ 1] = true;
        if (found[0] && found[1]) break;
      }
    }
    // put the starting position back
    for (let j = 0; j < n; j++) b[cur[j]] = 0;
    for (let j = 0; j < n; j++) {
      b[root.squares[j]] = code[j];
      if ((code[j] & 7) === KING) this.kings[code[j] >> 3] = root.squares[j];
    }
    this.side = root.side; this.castle = root.castle; this.ep = root.ep; this.half = root.half; this.sp = root.sp;
    this.hashLo = root.lo; this.hashHi = root.hi;
    const rest = open ? null : false;
    return [found[0] ?? rest, found[1] ?? rest];
  }

  // ───────── evaluation ─────────

  /** Static evaluation from the side to move, centipawns. */
  evaluate(): number {
    const b = this.board;
    let mg = 0, eg = 0, phase = 0;
    let wBishops = 0, bBishops = 0;
    // pawns per file, the most advanced black and least advanced white per file (passed pawns)
    const wPawns = [0, 0, 0, 0, 0, 0, 0, 0], bPawns = [0, 0, 0, 0, 0, 0, 0, 0];
    const wMin = [8, 8, 8, 8, 8, 8, 8, 8], bMax = [-1, -1, -1, -1, -1, -1, -1, -1];
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (p === PAWN) { const f = sq & 7, r = sq >> 4; wPawns[f]++; if (r < wMin[f]) wMin[f] = r; }
      else if (p === (PAWN | 8)) { const f = sq & 7, r = sq >> 4; bPawns[f]++; if (r > bMax[f]) bMax[f] = r; }
    }

    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p) continue;
      const t = p & 7, color = p >> 3, sign = color === WHITE ? 1 : -1;
      const file = sq & 7, rank = sq >> 4;
      const idx = color === WHITE ? (7 - rank) * 8 + file : rank * 8 + file;
      let m = MG_VALUE[t] + PST_MG[t]![idx];
      let e = EG_VALUE[t] + PST_EG[t]![idx];
      phase += PHASE_W[t];
      if (t === PAWN) {
        const own = color === WHITE ? wPawns : bPawns;
        if (own[file] > 1) { m -= 10; e -= 20; }
        const left = file > 0 ? own[file - 1] : 0, right = file < 7 ? own[file + 1] : 0;
        if (left === 0 && right === 0) { m -= 12; e -= 15; }
        let passed = true;
        for (let f = file - 1; f <= file + 1; f++) {
          if (f < 0 || f > 7) continue;
          if (color === WHITE ? bMax[f] > rank : wMin[f] < rank) { passed = false; break; }
        }
        if (passed) {
          const rel = color === WHITE ? rank : 7 - rank;
          m += PASSED_MG[rel]; e += PASSED_EG[rel];
        }
      } else if (t === KNIGHT) {
        let mob = 0;
        for (let i = 0; i < 8; i++) { const s = sq + KNIGHT_D[i]; if (!(s & 0x88) && (b[s] === 0 || (b[s] >> 3) !== color)) mob++; }
        m += (mob - 4) * 4; e += (mob - 4) * 4;
      } else if (t === BISHOP || t === ROOK || t === QUEEN) {
        if (t === BISHOP) { if (color === WHITE) wBishops++; else bBishops++; }
        const dirs = t === BISHOP ? BISHOP_D : t === ROOK ? ROOK_D : KING_D;
        let mob = 0;
        for (let i = 0; i < dirs.length; i++) {
          let s = sq + dirs[i];
          while (!(s & 0x88)) {
            const q = b[s];
            if (q) { if ((q >> 3) !== color) mob++; break; }
            mob++;
            s += dirs[i];
          }
        }
        if (t === BISHOP) { m += (mob - 7) * 5; e += (mob - 7) * 5; }
        else if (t === ROOK) {
          m += (mob - 7) * 2; e += (mob - 7) * 4;
          const own = color === WHITE ? wPawns : bPawns, opp = color === WHITE ? bPawns : wPawns;
          if (own[file] === 0) { if (opp[file] === 0) { m += 25; e += 10; } else { m += 12; e += 6; } }
        } else { m += mob - 14; e += (mob - 14) * 2; }
      } else if (t === KING) {
        // pawn shield in front of a castled king (middlegame only)
        const fwd = color === WHITE ? 16 : -16;
        const homeRank = color === WHITE ? 0 : 7;
        if (rank === homeRank && (file <= 2 || file >= 5)) {
          for (let f = file - 1; f <= file + 1; f++) {
            if (f < 0 || f > 7) continue;
            const s1 = sq + fwd + (f - file), s2 = s1 + fwd;
            const pawn = PAWN | (color << 3);
            if (b[s1] === pawn) m += 12;
            else if (!(s2 & 0x88) && b[s2] === pawn) m += 6;
            else m -= 12;
            const own = color === WHITE ? wPawns : bPawns;
            if (own[f] === 0) m -= 10;
          }
        }
      }
      mg += sign * m; eg += sign * e;
    }
    if (wBishops >= 2) { mg += 30; eg += 50; }
    if (bBishops >= 2) { mg -= 30; eg -= 50; }
    mg += this.side === WHITE ? 10 : -10;
    if (phase > 24) phase = 24;
    let score = ((mg * phase + eg * (24 - phase)) / 24) | 0;
    // a side without pawns and only a minor piece more cannot win
    if (score > 0 && this.pawnless(WHITE) && this.material(WHITE) - this.material(BLACK) < 400) score = (score / 8) | 0;
    else if (score < 0 && this.pawnless(BLACK) && this.material(BLACK) - this.material(WHITE) < 400) score = (score / 8) | 0;
    return this.side === WHITE ? score : -score;
  }

  private pawnless(color: number): boolean {
    const pawn = PAWN | (color << 3);
    for (let sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } if (this.board[sq] === pawn) return false; }
    return true;
  }

  private material(color: number): number {
    let v = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = this.board[sq];
      if (p && (p >> 3) === color) v += MG_VALUE[p & 7];
    }
    return v;
  }

  /** Bare kings, or a king and one minor piece against a bare king. */
  private insufficient(): boolean {
    let minors = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const t = this.board[sq] & 7;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT || t === BISHOP) minors++;
    }
    return minors <= 1;
  }

  private hasPieces(color: number): boolean {
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = this.board[sq];
      if (p && (p >> 3) === color) { const t = p & 7; if (t !== PAWN && t !== KING) return true; }
    }
    return false;
  }

  private repetition(): boolean {
    const stop = Math.max(0, this.sp - this.half);
    for (let i = this.sp - 2; i >= stop; i -= 2) if (this.uLo[i] === this.hashLo && this.uHi[i] === this.hashHi) return true;
    return false;
  }

  // ───────── search ─────────

  private checkLimits(): void {
    if ((this.nodes & 1023) !== 0) return;
    if (this.nodeLimit > 0 && this.nodes >= this.nodeLimit) this.stopped = true;
    else if (this.deadline > 0 && now() >= this.deadline) this.stopped = true;
  }

  /** Orders the slice: TT move, captures (MVV-LVA), queen promotions, killers, history. */
  private scoreMoves(base: number, n: number, ttMove: number, ply: number): void {
    const b = this.board, mv = this.moves, sc = this.scores;
    const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
    for (let k = base; k < base + n; k++) {
      const m = mv[k];
      if (m === ttMove) { sc[k] = 2000000; continue; }
      const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, flags = m >> 17;
      if (flags & F_CAPTURE) {
        const victim = flags & F_EP ? PAWN : b[to] & 7;
        sc[k] = 1000000 + ORDER_VALUE[victim] * 8 - (b[from] & 7) + (promo === QUEEN ? 5000 : 0);
      } else if (promo === QUEEN) sc[k] = 950000;
      else if (m === k1) sc[k] = 900000;
      else if (m === k2) sc[k] = 890000;
      else if (promo) sc[k] = -100000 + promo;
      else sc[k] = this.history[(this.side * 128 + from) * 128 + to];
    }
  }

  /** Brings the best-scored remaining move to position k (first of equals wins). */
  private pick(k: number, end: number): number {
    const mv = this.moves, sc = this.scores;
    let best = k;
    for (let j = k + 1; j < end; j++) if (sc[j] > sc[best]) best = j;
    if (best !== k) {
      const m = mv[k]; mv[k] = mv[best]; mv[best] = m;
      const s = sc[k]; sc[k] = sc[best]; sc[best] = s;
    }
    return mv[k];
  }

  private quiesce(alpha: number, beta: number, ply: number): number {
    this.nodes++;
    this.checkLimits();
    if (this.stopped) return 0;
    if (ply >= MAX_PLY - 1) return this.evaluate();
    const inCheck = this.inCheck();
    let best = -INF;
    let stand = 0;
    if (!inCheck) {
      stand = this.evaluate();
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    }
    const base = ply * 256;
    const n = this.generate(base, inCheck);
    this.scoreMoves(base, n, 0, ply);
    let legal = 0;
    for (let k = base; k < base + n; k++) {
      const m = this.pick(k, base + n);
      const flags = m >> 17;
      if (!inCheck && (flags & F_CAPTURE) && !((m >> 14) & 7)) {
        const victim = flags & F_EP ? PAWN : this.board[(m >> 7) & 127] & 7;
        if (stand + ORDER_VALUE[victim] + 200 < alpha) continue; // delta pruning
      }
      if (!this.make(m)) continue;
      legal++;
      const score = -this.quiesce(-beta, -alpha, ply + 1);
      this.unmake();
      if (this.stopped) return 0;
      if (score > best) {
        best = score;
        if (score > alpha) { alpha = score; if (score >= beta) return score; }
      }
    }
    if (inCheck && legal === 0) return -MATE + ply;
    return best;
  }

  private search(depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    const pv = beta - alpha > 1;
    if (ply > 0) {
      if (this.half >= 100 || this.repetition() || this.insufficient()) return 0;
      // mate distance pruning
      const ma = Math.max(alpha, -MATE + ply), mb = Math.min(beta, MATE - ply - 1);
      if (ma >= mb) return ma;
      alpha = ma; beta = mb;
      if (ply >= MAX_PLY - 1) return this.evaluate();
    }
    const inCheck = this.inCheck();
    if (inCheck) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);
    this.nodes++;
    this.checkLimits();
    if (this.stopped) return 0;

    // transposition table
    const slot = this.hashLo & this.ttMask;
    let ttMove = 0;
    if (this.ttHi[slot] === this.hashHi && this.ttFlag[slot] !== 0) {
      ttMove = this.ttMove[slot];
      if (ply > 0 && !pv && this.ttDepth[slot] >= depth) {
        let s = this.ttScore[slot];
        if (s > MATE_BOUND) s -= ply; else if (s < -MATE_BOUND) s += ply;
        const f = this.ttFlag[slot];
        if (f === 1 || (f === 2 && s >= beta) || (f === 3 && s <= alpha)) return s;
      }
    }

    if (!inCheck && !pv && ply > 0) {
      const ev = this.evaluate();
      // reverse futility: far above beta near the leaves
      if (depth <= 3 && ev - 120 * depth >= beta && Math.abs(beta) < MATE_BOUND) return ev;
      // null move
      if (allowNull && depth >= 3 && ev >= beta && this.hasPieces(this.side)) {
        const r = depth >= 6 ? 3 : 2;
        this.makeNull();
        const s = -this.search(depth - 1 - r, -beta, -beta + 1, ply + 1, false);
        this.unmakeNull();
        if (this.stopped) return 0;
        if (s >= beta) return s >= MATE_BOUND ? beta : s;
      }
    }

    const base = ply * 256;
    const n = this.generate(base, true);
    this.scoreMoves(base, n, ttMove, ply);
    const alpha0 = alpha;
    let best = -INF, bestMove = 0, legal = 0;
    for (let k = base; k < base + n; k++) {
      const m = this.pick(k, base + n);
      if (!this.make(m)) continue;
      legal++;
      const flags = m >> 17;
      const quiet = !(flags & F_CAPTURE) && !((m >> 14) & 7);
      const givesCheck = this.inCheck();
      let score: number;
      if (legal === 1) score = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        let r = 0;
        if (depth >= 3 && legal > 3 && quiet && !inCheck && !givesCheck) r = legal > 8 && depth >= 6 ? 2 : 1;
        score = -this.search(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && r > 0) score = -this.search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      }
      this.unmake();
      if (this.stopped) return 0;
      if (score > best) {
        best = score; bestMove = m;
        if (ply === 0) this.rootBest = m;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) {
            if (quiet) {
              if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m; }
              const h = (this.side * 128 + (m & 127)) * 128 + ((m >> 7) & 127);
              this.history[h] += depth * depth;
              if (this.history[h] > 800000) for (let i = 0; i < this.history.length; i++) this.history[i] >>= 1;
            }
            break;
          }
        }
      }
    }
    if (legal === 0) return inCheck ? -MATE + ply : 0;

    // store (replace when deeper, or a different position)
    if (this.ttHi[slot] !== this.hashHi || depth >= this.ttDepth[slot] || this.ttFlag[slot] === 0) {
      let s = best;
      if (s > MATE_BOUND) s += ply; else if (s < -MATE_BOUND) s -= ply;
      this.ttHi[slot] = this.hashHi;
      this.ttMove[slot] = bestMove;
      this.ttScore[slot] = s;
      this.ttDepth[slot] = depth > 127 ? 127 : depth;
      this.ttFlag[slot] = best >= beta ? 2 : best > alpha0 ? 1 : 3;
    }
    return best;
  }

  private begin(limits: KaleLimits): void {
    this.nodes = 0;
    this.stopped = false;
    this.nodeLimit = limits.nodes ?? 0;
    this.deadline = limits.timeMs ? now() + limits.timeMs : 0;
    this.killers.fill(0);
  }

  /** The best move for the current position within the limits (depth, time, nodes). */
  think(limits: KaleLimits): KaleResult {
    const maxDepth = Math.max(1, Math.min(64, limits.depth ?? 64));
    this.begin(limits);
    const roots = this.legal();
    if (roots.length === 0) return { move: null, score: this.inCheck() ? -MATE : 0, mate: this.inCheck() ? 0 : null, depth: 0, nodes: 0 };
    let bestMove = 0, bestScore = 0, done = 0;
    for (let d = 1; d <= maxDepth; d++) {
      this.rootBest = 0;
      const s = this.search(d, -INF, INF, 0, false);
      if (this.stopped && d > 1) break;
      if (this.rootBest) { bestMove = this.rootBest; bestScore = s; done = d; }
      if (this.stopped) break;
      if (Math.abs(s) > MATE_BOUND && d >= 2 && MATE - Math.abs(s) < d) break; // a forced mate inside the horizon
    }
    if (!bestMove) bestMove = roots[0];
    return this.result(bestMove, bestScore, done);
  }

  private result(m: number, score: number, depth: number): KaleResult {
    let mate: number | null = null;
    if (Math.abs(score) > MATE_BOUND) {
      const plies = MATE - Math.abs(score);
      mate = score > 0 ? (plies + 1) >> 1 : -((plies + 1) >> 1);
    }
    return { move: m ? uci(m) : null, score, mate, depth, nodes: this.nodes };
  }

  /**
   * Every root move scored to `depth` (full window), best first by search order; the lower levels pick from these.
   * Returns [move, score] pairs in generation order.
   */
  private rootScores(depth: number): [number, number][] {
    const out: [number, number][] = [];
    const n = this.generate(0, true);
    const list: number[] = [];
    for (let k = 0; k < n; k++) list.push(this.moves[k]);
    for (const m of list) {
      if (!this.make(m)) continue;
      const s = -this.search(depth - 1, -INF, INF, 1, true);
      this.unmake();
      out.push([m, s]);
      if (this.stopped) break;
    }
    return out;
  }

  /** The move a level (1–8) plays. Levels with noise score every root move and pick the best after noise. */
  choose(fen: string, level: number, seed: number, timeMs?: number): KaleResult {
    if (!this.setFen(fen)) return { move: null, score: 0, mate: null, depth: 0, nodes: 0 };
    const lv = KALE_LEVELS[Math.max(1, Math.min(8, Math.floor(level) || 1))];
    if (lv.noise === 0) return this.think({ depth: lv.depth, timeMs: timeMs ?? lv.timeMs });
    this.begin({ nodes: 3_000_000 });
    let scored: [number, number][] = [];
    for (let d = 1; d <= lv.depth; d++) {
      const s = this.rootScores(d);
      if (this.stopped && scored.length > 0) break;
      scored = s;
      if (this.stopped) break;
    }
    if (scored.length === 0) return { move: null, score: this.inCheck() ? -MATE : 0, mate: null, depth: 0, nodes: this.nodes };
    const rng = new KaleRandom(seed);
    let pickMove = scored[0][0], pickScore = scored[0][1], pickKey = -INF * 4;
    for (const [m, s] of scored) {
      // a mate in hand is never thrown away, and a mate against is never walked into on purpose
      const key = Math.abs(s) > MATE_BOUND ? s * 2 : s + rng.spread(lv.noise);
      if (key > pickKey) { pickKey = key; pickMove = m; pickScore = s; }
    }
    return this.result(pickMove, pickScore, lv.depth);
  }

  /** Full strength within the limits (hints and analysis). */
  best(fen: string, limits: KaleLimits): KaleResult {
    if (!this.setFen(fen)) return { move: null, score: 0, mate: null, depth: 0, nodes: 0 };
    return this.think(limits);
  }
}

/** UCI text of an encoded move. */
function uci(m: number): string {
  const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7;
  const sq = (s: number) => String.fromCharCode(97 + (s & 7)) + String.fromCharCode(49 + (s >> 4));
  return sq(from) + sq(to) + (promo ? ' pnbrq'[promo] : '');
}
