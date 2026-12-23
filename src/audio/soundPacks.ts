/**
 * Sound packs – every piece sound is synthesized (no recorded or third-party audio).
 *
 * A piece set down on a real board makes a short "tok": the base touches the board for about
 * a millisecond, and that knock rings the board (low, wide, longer modes) and the piece itself
 * (higher, short modes). The model follows that:
 *   - contact: a half-sine force pulse (a felt base touches for longer, so it sounds darker)
 *     with a little surface grain;
 *   - the pulse drives two banks of damped resonators – the board and the piece – so the tone
 *     comes out of the knock instead of being added as pure sine waves;
 *   - the piece rocks once on its base (a smaller second knock a few ms later);
 *   - a few soft early reflections place it in a room.
 * A capture first knocks the taken piece (a hard piece-on-piece clack with no board), then
 * the capturing piece lands. Castling is two landings, king then rook. Each sound is rendered
 * in several variants (where on the board, how hard, which piece) so repeats never match.
 *
 * Events follow what online chess players expect: own move, opponent move, capture,
 * castle, check, promotion, illegal move, game start / end and a soft UI tick.
 */

export type SoundPackId = 'wood' | 'marble' | 'felt';
export const SOUND_PACKS: SoundPackId[] = ['wood', 'marble', 'felt'];

export type SoundName =
  | 'select'
  | 'move'
  | 'moveOpponent'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promote'
  | 'illegal'
  | 'gameStart'
  | 'victory'
  | 'defeat'
  | 'draw';

interface Mode {
  f: number; // Hz
  d: number; // decay time constant (s)
  a: number; // amplitude
}

interface Material {
  /** Contact time of the base on the board (s): longer = softer, darker knock. */
  contact: number;
  /** Surface grain mixed into the contact (0 = smooth). */
  grain: number;
  /** Board modes (fixed by the board; which ones ring depends on where the piece lands). */
  board: Mode[];
  /** Piece modes (scaled by the piece's pitch). */
  piece: Mode[];
  /** Level of the second knock as the piece rocks on its base (0 = none). */
  bounce: number;
  /** Chime voice for check / promotion / game events. */
  chime: 'marimba' | 'bell' | 'soft';
  gain: number;
}

const MATERIALS: Record<SoundPackId, Material> = {
  // Classic: weighted boxwood pieces with felt bases on a solid wooden board – a round "tok".
  wood: {
    contact: 0.0008,
    grain: 0.12,
    board: [
      { f: 118, d: 0.05, a: 0.45 },
      { f: 187, d: 0.045, a: 0.7 },
      { f: 268, d: 0.04, a: 1 },
      { f: 405, d: 0.03, a: 0.85 },
      { f: 590, d: 0.022, a: 0.55 },
      { f: 840, d: 0.015, a: 0.3 },
    ],
    piece: [
      { f: 1260, d: 0.012, a: 0.45 },
      { f: 1790, d: 0.009, a: 0.32 },
      { f: 2620, d: 0.006, a: 0.18 },
      { f: 3700, d: 0.004, a: 0.08 },
    ],
    bounce: 0.18,
    chime: 'marimba',
    gain: 1,
  },
  // Marble: stone pieces on a stone board – a hard, bright "clack" with a longer ring.
  marble: {
    contact: 0.00035,
    grain: 0.25,
    board: [
      { f: 230, d: 0.06, a: 0.45 },
      { f: 350, d: 0.055, a: 0.65 },
      { f: 530, d: 0.05, a: 0.8 },
      { f: 790, d: 0.042, a: 1 },
      { f: 1120, d: 0.034, a: 0.75 },
    ],
    piece: [
      { f: 1950, d: 0.028, a: 0.55 },
      { f: 2780, d: 0.022, a: 0.42 },
      { f: 3950, d: 0.016, a: 0.28 },
      { f: 5300, d: 0.011, a: 0.16 },
    ],
    bounce: 0.28,
    chime: 'bell',
    gain: 0.8,
  },
  // Felt: club pieces on a roll-up mat over a table – a soft, deep "thup".
  felt: {
    contact: 0.0022,
    grain: 0.04,
    board: [
      { f: 92, d: 0.05, a: 0.7 },
      { f: 152, d: 0.04, a: 1 },
      { f: 232, d: 0.03, a: 0.7 },
      { f: 345, d: 0.02, a: 0.4 },
    ],
    piece: [
      { f: 880, d: 0.008, a: 0.24 },
      { f: 1380, d: 0.005, a: 0.12 },
    ],
    bounce: 0,
    chime: 'soft',
    gain: 1.15,
  },
};

/** Deterministic pseudo-random numbers, so variants are stable between sessions. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

type Writer = (buf: Float32Array, sr: number, rand: () => number) => void;

/** Adds the response of a damped resonator bank driven by `x` (from sample `start`). */
function ring(buf: Float32Array, x: Float32Array, start: number, modes: Mode[], sr: number): void {
  const len = Math.min(buf.length - start, Math.floor(0.4 * sr));
  for (const md of modes) {
    const w = (2 * Math.PI * md.f) / sr;
    if (w >= Math.PI) continue;
    const r = Math.exp(-1 / (md.d * sr));
    const c1 = 2 * r * Math.cos(w);
    const c2 = -r * r;
    const g = md.a * Math.sin(w); // unit impulse → peak ≈ md.a
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < len; i++) {
      const y = g * (i < x.length ? x[i] : 0) + c1 * y1 + c2 * y2;
      buf[start + i] += y;
      y2 = y1;
      y1 = y;
      if (i > x.length && Math.abs(y) < 1e-6 && Math.abs(y2) < 1e-6) break;
    }
  }
}

/**
 * One knock starting at `t` seconds. `pitch` scales the piece modes (bigger piece = lower),
 * `hard` > 1 for a firm landing, < 1 for a soft touch. A `clack` is piece against piece: no board.
 */
function impact(m: Material, t: number, pitch = 1, hard = 1, clack = false): Writer {
  return (buf, sr, rand) => {
    const start = Math.floor(t * sr);
    if (start >= buf.length) return;
    const jit = (amt: number) => 1 + (rand() - 0.5) * amt;
    // contact force: a half-sine pulse with a little grain; harder landings touch for less time
    const tc = (clack ? m.contact * 0.4 : m.contact) * jit(0.4) / Math.sqrt(Math.max(hard, 0.2));
    const n = Math.max(2, Math.round(tc * sr));
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = hard * Math.sin((Math.PI * (i + 0.5)) / n) * (1 + m.grain * (rand() * 2 - 1));
    // where the piece lands decides which board modes ring
    const board = clack ? [] : m.board.map((md) => ({ f: md.f * jit(0.05), d: md.d * jit(0.25), a: md.a * (0.45 + rand() * 0.9) }));
    const piece = m.piece.map((md) => ({ f: md.f * pitch * jit(0.07), d: md.d * (clack ? 1.4 : 1) * jit(0.25), a: md.a * (clack ? 2.6 : 1) * (0.7 + rand() * 0.6) }));
    ring(buf, x, start, [...board, ...piece], sr);
    // the piece rocks once on its base
    if (!clack && m.bounce > 0) {
      const at = start + Math.floor((0.006 + rand() * 0.009) * sr);
      if (at < buf.length) {
        const k = m.bounce * (0.6 + rand() * 0.8);
        ring(buf, x.map((v) => v * k), at, [...board.map((md) => ({ ...md, a: md.a * (0.5 + rand()) })), ...piece], sr);
      }
    }
  };
}

/** Musical note in the pack's chime voice. */
function note(m: Material, freq: number, t: number, dur: number, level = 0.35): Writer {
  return (buf, sr) => {
    const start = Math.floor(t * sr);
    const len = Math.min(buf.length - start, Math.floor(dur * sr));
    const partials =
      m.chime === 'bell'
        ? [[1, 1, 1.4], [2.0, 0.5, 0.9], [2.76, 0.35, 0.6], [5.4, 0.12, 0.3]]
        : m.chime === 'marimba'
          ? [[1, 1, 0.55], [3.93, 0.28, 0.12], [9.2, 0.06, 0.04]]
          : [[1, 1, 0.5], [2, 0.18, 0.25]];
    for (const [ratio, amp, decay] of partials) {
      const w = (2 * Math.PI * freq * ratio) / sr;
      const k = Math.exp(-1 / (decay * sr));
      let env = amp * level;
      for (let i = 0; i < len; i++) {
        const att = i < 60 ? i / 60 : 1;
        const fade = i > len - 200 ? (len - i) / 200 : 1;
        buf[start + i] += Math.sin(w * i) * env * att * fade;
        env *= k;
      }
    }
  };
}

// one octave lower than concert pitch names suggest: warmer, less piercing chimes
const C5 = 261.63, E5 = 329.63, G5 = 392.0, C6 = 523.25, A4 = 220, F4 = 174.61, D5 = 293.66, B4 = 246.94;

/** What each event is made of, per material. Lengths in seconds. */
function recipe(name: SoundName, m: Material): { len: number; parts: Writer[] } {
  switch (name) {
    case 'select':
      // lifting a piece: a faint brush of the base
      return { len: 0.12, parts: [impact(m, 0, 1.3, 0.22)] };
    case 'move':
      return { len: 0.42, parts: [impact(m, 0, 1, 1)] };
    case 'moveOpponent':
      return { len: 0.42, parts: [impact(m, 0, 0.92, 0.85)] };
    case 'capture':
      // the taken piece is knocked (piece on piece), then the capturing piece lands firmly
      return { len: 0.5, parts: [impact(m, 0, 1.15, 0.7, true), impact(m, 0.07, 0.97, 1.35)] };
    case 'castle':
      // king first, then the rook beside it
      return { len: 0.6, parts: [impact(m, 0, 0.95, 1), impact(m, 0.17, 1.06, 0.85)] };
    case 'check':
      return { len: 0.6, parts: [impact(m, 0, 1, 1.1), note(m, E5, 0.03, 0.5, 0.22), note(m, B4 * 2, 0.03, 0.45, 0.12)] };
    case 'promote':
      return { len: 0.9, parts: [impact(m, 0, 1, 1), note(m, C5, 0.06, 0.5, 0.22), note(m, G5, 0.18, 0.7, 0.24)] };
    case 'illegal':
      // the piece is put back on its square: two soft, low knocks
      return { len: 0.4, parts: [impact(m, 0, 0.7, 0.5), impact(m, 0.1, 0.68, 0.4)] };
    case 'gameStart':
      return { len: 0.9, parts: [note(m, G5, 0, 0.5, 0.2), note(m, C6, 0.13, 0.75, 0.22)] };
    case 'victory':
      return { len: 1.6, parts: [note(m, C5, 0, 0.5), note(m, E5, 0.15, 0.5), note(m, G5, 0.3, 0.5), note(m, C6, 0.45, 1.1, 0.4)] };
    case 'defeat':
      return { len: 1.6, parts: [note(m, A4, 0, 0.6), note(m, F4, 0.25, 0.6), note(m, D5 / 2, 0.5, 1.0, 0.35)] };
    case 'draw':
      return { len: 1.2, parts: [note(m, G5 / 2 * 1.5, 0, 0.6), note(m, G5 / 2 * 1.5, 0.3, 0.8)] };
  }
}

export const VARIANTS = 6;

export const ALL_SOUNDS: SoundName[] = ['select', 'move', 'moveOpponent', 'capture', 'castle', 'check', 'promote', 'illegal', 'gameStart', 'victory', 'defeat', 'draw'];

/** Sounds are rendered at this rate before the device's own is known; the browser converts where it differs. */
export const SOUND_RATE = 48000;

const musicalNames: SoundName[] = ['victory', 'defeat', 'draw', 'gameStart'];

/** A few soft, darkened early reflections, as from a table and the walls of a room. */
function room(buf: Float32Array, sr: number): void {
  const dry = buf.slice();
  for (const [ms, g] of [[7, 0.16], [13, 0.11], [21, 0.07], [34, 0.045]] as const) {
    const d = Math.floor((ms / 1000) * sr);
    let lp = 0;
    for (let i = d; i < buf.length; i++) {
      lp += 0.35 * (dry[i - d] - lp);
      buf[i] += lp * g;
    }
  }
}

/** Renders all variants of one event for a pack into raw sample arrays. */
export function renderSound(pack: SoundPackId, name: SoundName, sampleRate: number): Float32Array[] {
  const m = MATERIALS[pack];
  const out: Float32Array[] = [];
  const count = musicalNames.includes(name) ? 1 : VARIANTS;
  for (let v = 0; v < count; v++) {
    const { len, parts } = recipe(name, m);
    const buf = new Float32Array(Math.ceil(len * sampleRate));
    const rand = rng(1 + v * 7919 + name.length * 131 + pack.length * 17);
    for (const p of parts) p(buf, sampleRate, rand);
    if (!musicalNames.includes(name)) room(buf, sampleRate);
    // normalise to a pack-specific loudness, soft-clip, fade the tail
    let peak = 0;
    for (const s of buf) peak = Math.max(peak, Math.abs(s));
    const g = peak > 0 ? (0.7 / peak) * m.gain * (name === 'select' ? 0.35 : name === 'illegal' ? 0.6 : 1) : 0;
    const tail = Math.floor(0.01 * sampleRate);
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i] * g;
      buf[i] = Math.tanh(x) * (i > buf.length - tail ? (buf.length - i) / tail : 1);
    }
    out.push(buf);
  }
  return out;
}
