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
  // Classic: heavy boxwood pieces on a thick wooden board – a deep, round "tok".
  wood: {
    modes: [
      { f: 300, d: 0.055, a: 1 },
      { f: 640, d: 0.032, a: 0.5 },
      { f: 1150, d: 0.018, a: 0.22 },
      { f: 1900, d: 0.009, a: 0.08 },
    ],
    click: { d: 0.005, bright: 0.1, a: 0.4 },
    thud: { f: 120, d: 0.06, a: 0.5 },
    chime: 'marimba',
    gain: 1,
  },
  // Marble: weighted stone pieces – a firm "clack", fuller and lower than glass.
  marble: {
    modes: [
      { f: 620, d: 0.07, a: 1 },
      { f: 1180, d: 0.05, a: 0.5 },
      { f: 2050, d: 0.028, a: 0.22 },
      { f: 3200, d: 0.014, a: 0.08 },
    ],
    click: { d: 0.004, bright: 0.28, a: 0.45 },
    thud: { f: 160, d: 0.045, a: 0.45 },
    chime: 'bell',
    gain: 0.85,
  },
  // Felt: weighted pieces with felt bases – a soft, deep "thup".
  felt: {
    modes: [
      { f: 240, d: 0.04, a: 1 },
      { f: 520, d: 0.02, a: 0.45 },
      { f: 900, d: 0.008, a: 0.12 },
    ],
    click: { d: 0.008, bright: 0.03, a: 0.35 },
    thud: { f: 95, d: 0.07, a: 0.55 },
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
    let y2 = 0;
    for (let i = 0; i < clickLen && start + i < buf.length; i++) {
      y += lp * ((rand() * 2 - 1) - y);
      y2 += lp * (y - y2); // second pole: a darker attack
      buf[start + i] += y2 * 2 * m.click.a * hard * (1 - i / clickLen);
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

// one octave lower than concert pitch names suggest: warmer, less piercing chimes
const C5 = 261.63, E5 = 329.63, G5 = 392.0, C6 = 523.25, A4 = 220, F4 = 174.61, D5 = 293.66, B4 = 246.94;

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
