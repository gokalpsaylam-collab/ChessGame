/**
 * Audio Manager – piece and game sounds from the chosen sound pack, plus optional music.
 *
 * Sounds are rendered once per pack into AudioBuffers (see soundPacks.ts) when audio is
 * unlocked or the pack changes. Every play picks a random variant and nudges pitch and
 * level slightly, so a long game never repeats the exact same click.
 * Background music is used only if assets/sounds/music.* exists.
 */
import { assets } from '../assets/AssetManager';
import { settings } from '../settings/SettingsManager';
import { renderSound, SOUND_PACKS, type SoundName, type SoundPackId } from './soundPacks';

export type { SoundName, SoundPackId };
export { SOUND_PACKS };

const ALL: SoundName[] = ['select', 'move', 'moveOpponent', 'capture', 'castle', 'check', 'promote', 'illegal', 'gameStart', 'victory', 'defeat', 'draw'];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SoundPackId, Map<SoundName, AudioBuffer[]>>();
  private music: HTMLAudioElement | null = null;
  private musicRequested = false;
  private lastVariant = new Map<SoundName, number>();
  /** Last sounds asked for (name + pack), for tests and debugging. */
  readonly log: { name: SoundName; pack: SoundPackId }[] = [];

  constructor() {
    settings.onChange((s) => {
      if (this.music) this.music.volume = s.musicVolume;
      if (this.music && s.musicVolume === 0) this.music.pause();
      else if (this.music && this.musicRequested && this.music.paused) void this.music.play().catch(() => {});
      this.prepare(s.soundPack);
    });
  }

  /** Resolve the optional music file (call once at startup). */
  async init(): Promise<void> {
    const musicUrl = await assets.sound('music');
    if (musicUrl) {
      this.music = new Audio(musicUrl);
      this.music.loop = true;
      this.music.volume = settings.get().musicVolume;
    }
  }

  /** Whether a music track is installed (the music volume is offered only then). */
  get hasMusic(): boolean {
    return this.music !== null;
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
    this.prepare(settings.get().soundPack);
    this.startMusic();
  }

  startMusic(): void {
    this.musicRequested = true;
    if (this.music && settings.get().musicVolume > 0 && this.music.paused) {
      void this.music.play().catch(() => {});
    }
  }

  /** Renders a pack's sounds (once). */
  private prepare(pack: SoundPackId): void {
    const ctx = this.ctx;
    if (!ctx || this.buffers.has(pack)) return;
    const map = new Map<SoundName, AudioBuffer[]>();
    for (const name of ALL) {
      map.set(
        name,
        renderSound(pack, name, ctx.sampleRate).map((data) => {
          const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
          b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
          return b;
        }),
      );
    }
    this.buffers.set(pack, map);
  }

  play(name: SoundName, pack: SoundPackId = settings.get().soundPack): void {
    this.log.push({ name, pack });
    if (this.log.length > 50) this.log.shift();
    const vol = settings.get().sfxVolume;
    const ctx = this.ctx;
    if (vol <= 0 || !ctx || ctx.state !== 'running') return;
    this.prepare(pack);
    const variants = this.buffers.get(pack)?.get(name);
    if (!variants?.length) return;
    // a different variant than last time
    let i = Math.floor(Math.random() * variants.length);
    if (variants.length > 1 && i === this.lastVariant.get(name)) i = (i + 1) % variants.length;
    this.lastVariant.set(name, i);
    const src = ctx.createBufferSource();
    src.buffer = variants[i];
    const musical = name === 'victory' || name === 'defeat' || name === 'draw' || name === 'gameStart';
    if (!musical) src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.05;
    const gain = ctx.createGain();
    gain.gain.value = vol * (musical ? 0.7 : 0.85 + Math.random() * 0.15);
    src.connect(gain).connect(ctx.destination);
    src.start();
  }

  /** A short demo of a pack: move, opponent move, capture, check. */
  preview(pack: SoundPackId): void {
    const seq: [SoundName, number][] = [['move', 0], ['moveOpponent', 380], ['capture', 760], ['check', 1180]];
    for (const [n, t] of seq) setTimeout(() => this.play(n, pack), t);
  }
}

export const audio = new AudioManager();
