/**
 * Audio Manager – sound effects and optional background music.
 *
 * If a file exists in assets/sounds/ (select, move, capture, check, victory,
 * defeat, draw, music) it is used; otherwise effects are synthesized with the
 * Web Audio API so the game always has basic audio feedback.
 */
import { assets } from '../assets/AssetManager';
import { settings } from '../settings/SettingsManager';

export type SoundName = 'select' | 'move' | 'capture' | 'check' | 'victory' | 'defeat' | 'draw';

type Note = { f: number; t: number; d: number; type?: OscillatorType; g?: number };

const SYNTH: Record<SoundName, Note[]> = {
  select: [{ f: 880, t: 0, d: 0.06, type: 'triangle', g: 0.25 }],
  move: [
    { f: 220, t: 0, d: 0.08, type: 'triangle', g: 0.5 },
    { f: 330, t: 0.02, d: 0.06, type: 'sine', g: 0.2 },
  ],
  capture: [
    { f: 180, t: 0, d: 0.1, type: 'square', g: 0.25 },
    { f: 120, t: 0.05, d: 0.12, type: 'triangle', g: 0.45 },
  ],
  check: [
    { f: 660, t: 0, d: 0.12, type: 'sawtooth', g: 0.18 },
    { f: 990, t: 0.12, d: 0.16, type: 'sawtooth', g: 0.18 },
  ],
  victory: [
    { f: 523, t: 0, d: 0.18, type: 'triangle' },
    { f: 659, t: 0.16, d: 0.18, type: 'triangle' },
    { f: 784, t: 0.32, d: 0.18, type: 'triangle' },
    { f: 1047, t: 0.48, d: 0.4, type: 'triangle' },
  ],
  defeat: [
    { f: 392, t: 0, d: 0.25, type: 'sine' },
    { f: 330, t: 0.22, d: 0.25, type: 'sine' },
    { f: 262, t: 0.44, d: 0.5, type: 'sine' },
  ],
  draw: [
    { f: 440, t: 0, d: 0.2, type: 'sine' },
    { f: 440, t: 0.25, d: 0.3, type: 'sine' },
  ],
};

export class AudioManager {
  private ctx: AudioContext | null = null;
  private files = new Map<SoundName, HTMLAudioElement | null>();
  private music: HTMLAudioElement | null = null;
  private musicRequested = false;

  constructor() {
    settings.onChange((s) => {
      if (this.music) this.music.volume = s.musicVolume;
      if (this.music && s.musicVolume === 0) this.music.pause();
      else if (this.music && this.musicRequested && this.music.paused) void this.music.play().catch(() => {});
    });
  }

  /** Resolve optional sound files (call once at startup). */
  async init(): Promise<void> {
    const names = Object.keys(SYNTH) as SoundName[];
    await Promise.all(
      names.map(async (n) => {
        const url = await assets.sound(n);
        this.files.set(n, url ? new Audio(url) : null);
      }),
    );
    const musicUrl = await assets.sound('music');
    if (musicUrl) {
      this.music = new Audio(musicUrl);
      this.music.loop = true;
      this.music.volume = settings.get().musicVolume;
    }
  }

  /** Browsers require a user gesture before audio can start. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        this.ctx = null;
      }
    }
    void this.ctx?.resume();
    this.startMusic();
  }

  startMusic(): void {
    this.musicRequested = true;
    if (this.music && settings.get().musicVolume > 0 && this.music.paused) {
      void this.music.play().catch(() => {});
    }
  }

  play(name: SoundName): void {
    const vol = settings.get().sfxVolume;
    if (vol <= 0) return;
    const file = this.files.get(name);
    if (file) {
      const a = file.cloneNode(true) as HTMLAudioElement;
      a.volume = vol;
      void a.play().catch(() => {});
      return;
    }
    this.synth(SYNTH[name], vol);
  }

  private synth(notes: Note[], vol: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type ?? 'sine';
      osc.frequency.value = n.f;
      const peak = (n.g ?? 0.3) * vol * 0.6;
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.exponentialRampToValueAtTime(peak, now + n.t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.02);
    }
  }
}

export const audio = new AudioManager();
