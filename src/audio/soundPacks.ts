/**
 * Sound packs – every piece sound is synthesized (no recorded or third-party audio).
 *
 * A piece landing on the board is modelled as a short excitation (a filtered noise
 * click) driving a few damped resonant modes: the piece body, the board and a low
 * "thud". Each pack has its own material (wood, marble, felt), and every sound is
 * rendered in several slightly different variants so repeated moves never sound
 * identical.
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
  modes: Mode[];
  /** Noise click: duration (s), brightness (0 = dull … 1 = bright), level. */
  click: { d: number; bright: number; a: number };
  /** Low board thud. */
  thud: Mode;
  /** Chime voice for check / promotion / game events. */
  chime: 'marimba' | 'bell' | 'soft';
  gain: number;
}

const MATERIALS: Record<SoundPackId, Material> = {
  // Classic: boxwood pieces on a wooden board – short, warm "tock".
  wood: {
    modes: [
      { f: 610, d: 0.035, a: 1 },
      { f: 1290, d: 0.022, a: 0.55 },
      { f: 2360, d: 0.014, a: 0.3 },
      { f: 3720, d: 0.008, a: 0.16 },
    ],
    click: { d: 0.004, bright: 0.3, a: 0.5 },
    thud: { f: 150, d: 0.05, a: 0.45 },
    chime: 'marimba',
    gain: 0.9,
  },
  // Marble: stone pieces on a stone board – bright "clack" with a short ring.
  marble: {
    modes: [
      { f: 1650, d: 0.06, a: 1 },
      { f: 3080, d: 0.045, a: 0.6 },
      { f: 4920, d: 0.03, a: 0.38 },
      { f: 7150, d: 0.018, a: 0.2 },
    ],
    click: { d: 0.0025, bright: 0.9, a: 0.6 },
    thud: { f: 240, d: 0.03, a: 0.25 },
    chime: 'bell',
    gain: 0.55,
  },
  // Felt: weighted pieces with felt bases – soft, muted "thup".
  felt: {
    modes: [
      { f: 330, d: 0.026, a: 1 },
      { f: 760, d: 0.012, a: 0.35 },
      { f: 1400, d: 0.006, a: 0.12 },
    ],
    click: { d: 0.007, bright: 0.12, a: 0.45 },
    thud: { f: 105, d: 0.06, a: 0.7 },
    chime: 'soft',
    gain: 1.1,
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

/** One piece impact starting at `t` seconds; `hard` > 1 for captures, < 1 for soft touches. */
function impact(m: Material, t: number, pitch = 1, hard = 1): Writer {
  return (buf, sr, rand) => {
    const start = Math.floor(t * sr);
    const jitter = () => 1 + (rand() - 0.5) * 0.06;
    const modes = [...m.modes.map((md) => ({ ...md, f: md.f * pitch * jitter(), a: md.a * (0.8 + rand() * 0.4) })), { ...m.thud, f: m.thud.f * jitter() }];
    const len = Math.min(buf.length - start, Math.floor(0.35 * sr));
    // excitation: one-pole low-passed noise burst
    const clickLen = Math.floor(m.click.d * sr * (0.8 + rand() * 0.4));
    // one-pole low-pass: dull materials keep only the low part of the click
    const lp = 0.03 + m.click.bright * 0.5;
    let y = 0;
    for (let i = 0; i < clickLen && start + i < buf.length; i++) {
      y += lp * ((rand() * 2 - 1) - y);
      buf[start + i] += y * m.click.a * hard * (1 - i / clickLen);
    }
    for (const md of modes) {
      const w = (2 * Math.PI * md.f) / sr;
      const k = Math.exp(-1 / (md.d * sr * (hard > 1 ? 0.85 : 1)));
      const phase = rand() * Math.PI * 2;
      let env = md.a * hard * 0.5;
      for (let i = 0; i < len; i++) {
        // short attack avoids a digital click
        const att = i < 24 ? i / 24 : 1;
        buf[start + i] += Math.sin(w * i + phase) * env * att;
        env *= k;
        if (env < 1e-5) break;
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

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, A4 = 440, F4 = 349.23, D5 = 587.33, B4 = 493.88;

/** What each event is made of, per material. Lengths in seconds. */
function recipe(name: SoundName, m: Material): { len: number; parts: Writer[] } {
  switch (name) {
    case 'select':
      return { len: 0.1, parts: [impact(m, 0, 1.35, 0.25)] };
    case 'move':
      return { len: 0.35, parts: [impact(m, 0, 1, 1)] };
    case 'moveOpponent':
      return { len: 0.35, parts: [impact(m, 0, 0.9, 0.9)] };
    case 'capture':
      // the taken piece is knocked, the capturing piece lands hard
      return { len: 0.4, parts: [impact(m, 0, 1.25, 0.55), impact(m, 0.045, 0.96, 1.45)] };
    case 'castle':
      return { len: 0.45, parts: [impact(m, 0, 1, 0.95), impact(m, 0.1, 1.08, 0.85)] };
    case 'check':
      return { len: 0.6, parts: [impact(m, 0, 1, 1.1), note(m, E5, 0.03, 0.5, 0.22), note(m, B4 * 2, 0.03, 0.45, 0.12)] };
    case 'promote':
      return { len: 0.9, parts: [impact(m, 0, 1, 1), note(m, C5, 0.06, 0.5, 0.22), note(m, G5, 0.18, 0.7, 0.24)] };
    case 'illegal':
      // two dull, low knocks: the piece is put back
      return { len: 0.32, parts: [impact(m, 0, 0.55, 0.55), impact(m, 0.085, 0.5, 0.45)] };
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

export const VARIANTS = 4;

/** Renders all variants of one event for a pack into raw sample arrays. */
export function renderSound(pack: SoundPackId, name: SoundName, sampleRate: number): Float32Array[] {
  const m = MATERIALS[pack];
  const out: Float32Array[] = [];
  const count = ['victory', 'defeat', 'draw', 'gameStart'].includes(name) ? 1 : VARIANTS;
  for (let v = 0; v < count; v++) {
    const { len, parts } = recipe(name, m);
    const buf = new Float32Array(Math.ceil(len * sampleRate));
    const rand = rng(1 + v * 7919 + name.length * 131 + pack.length * 17);
    for (const p of parts) p(buf, sampleRate, rand);
    // normalise to a pack-specific loudness, soft-clip, fade the tail
    let peak = 0;
    for (const s of buf) peak = Math.max(peak, Math.abs(s));
    const g = peak > 0 ? (0.8 / peak) * m.gain * (name === 'select' ? 0.35 : name === 'illegal' ? 0.6 : 1) : 0;
    const tail = Math.floor(0.01 * sampleRate);
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i] * g;
      buf[i] = Math.tanh(x) * (i > buf.length - tail ? (buf.length - i) / tail : 1);
    }
    out.push(buf);
  }
  return out;
}
