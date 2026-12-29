/**
 * Audio Manager – piece and game sounds from the chosen sound pack, and the background music (music.ts).
 *
 * Sounds are rendered once per pack (see soundPacks.ts), in a worker as soon as the game stands or
 * the pack changes, so that the first tap does not wait for them; a sound asked for earlier is
 * rendered on the spot. Every play picks a random variant and nudges pitch and
 * level slightly, so a long game never repeats the exact same click.
 */
import { playerLevel } from '../profile/looks';
import { profiles } from '../profile/ProfileStore';
import { musicLevel, settings, sfxLevel } from '../settings/SettingsManager';
import { MusicPlayer, resolveTrack } from './music';
import { renderSound, SOUND_PACKS, SOUND_RATE, type SoundName, type SoundPackId } from './soundPacks';

export type { SoundName, SoundPackId };
export { SOUND_PACKS };

export class AudioManager {
  private ctx: AudioContext | null = null;
  /** The rendered variants of each sound, by "pack/sound", and the same as buffers of the running context. */
  private samples = new Map<string, Float32Array[]>();
  private buffers = new Map<string, AudioBuffer[]>();
  private asked = new Set<SoundPackId>();
  private worker: Worker | null = null;
  /** The background music (its track, its fades). */
  readonly music = new MusicPlayer();
  private lastVariant = new Map<SoundName, number>();
  /** Last sounds asked for (name + pack), for tests and debugging. */
  readonly log: { name: SoundName; pack: SoundPackId }[] = [];

  constructor() {
    settings.onChange((s) => {
      this.tuneMusic();
      if (this.asked.size) this.warm(s.soundPack);
    });
  }

  /** Has the pack's sounds made and the music chosen (call once at startup). */
  init(): void {
    this.warm(settings.get().soundPack);
    this.tuneMusic();
    profiles.onChange(() => this.tuneMusic()); // a civilization's own tracks play only for its players
  }

  /** The music as the settings, the civilization and the level have it now. */
  private tuneMusic(): void {
    const s = settings.get();
    const p = profiles.get();
    this.music.set(resolveTrack(s.menuMusic, p.civ, playerLevel(p.progress)).key, musicLevel(s), s.matchMusic);
  }

  /**
   * Browsers start audio only inside a user gesture, and phones are strict about which one: iOS
   * (Safari and the app's WKWebView) and Android (Chrome and the app's WebView) accept the end of
   * a touch (pointerup, touchend, click) but not its start (pointerdown/touchstart). A phone also
   * suspends audio when the game goes to the background, a call comes in or the screen locks
   * (iOS: "interrupted"). So every gesture tries again until audio runs, and returning to the game
   * resumes it.
   */
  listen(target: Window = window): void {
    const again = () => this.unlock();
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'])
      target.addEventListener(type, again, { capture: true, passive: true });
    target.document.addEventListener('visibilitychange', () => {
      if (target.document.visibilityState === 'visible' && this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    });
  }

  /** Create or resume the audio context (from a user gesture). Cheap when audio already runs. */
  unlock(): void {
    if (!this.ctx) {
      try {
        // older iOS Safari only has the prefixed constructor
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        this.ctx = Ctx ? new Ctx() : null;
      } catch {
        this.ctx = null;
      }
    }
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
      // iOS: a sound started inside the gesture completes the unlock (one silent sample)
      try {
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination);
        s.start(0);
      } catch {
        /* the resume above is enough where this is not needed */
      }
    }
    this.music.attach(ctx);
  }

  /** Has a pack's sounds rendered in the worker (once). */
  private warm(pack: SoundPackId): void {
    if (this.asked.has(pack)) return;
    this.asked.add(pack);
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./sounds.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<{ pack: SoundPackId; name: SoundName; variants: Float32Array[] }>) => {
          const key = `${e.data.pack}/${e.data.name}`;
          if (!this.samples.has(key)) this.samples.set(key, e.data.variants);
        };
      }
      this.worker.postMessage(pack);
    } catch {
      /* without workers each sound is rendered when it is first played */
    }
  }

  private variants(ctx: AudioContext, name: SoundName, pack: SoundPackId): AudioBuffer[] {
    const key = `${pack}/${name}`;
    let list = this.buffers.get(key);
    if (!list) {
      const samples = this.samples.get(key) ?? renderSound(pack, name, SOUND_RATE);
      this.samples.set(key, []); // a late answer of the worker is not needed any more
      list = samples.map((data) => {
        const b = ctx.createBuffer(1, data.length, SOUND_RATE);
        b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        return b;
      });
      this.buffers.set(key, list);
    }
    return list;
  }

  play(name: SoundName, pack: SoundPackId = settings.get().soundPack): void {
    this.log.push({ name, pack });
    if (this.log.length > 50) this.log.shift();
    const vol = sfxLevel(settings.get());
    const ctx = this.ctx;
    if (vol <= 0 || !ctx) return;
    if (ctx.state !== 'running') {
      // suspended by the phone (background, call, lock): try to resume and play if it comes back at once;
      // a sound that would arrive late is dropped rather than played out of step with the board
      const asked = performance.now();
      void ctx
        .resume()
        .then(() => ctx.state === 'running' && performance.now() - asked < 250 && this.start(ctx, name, pack, vol))
        .catch(() => {});
      return;
    }
    this.start(ctx, name, pack, vol);
  }

  private start(ctx: AudioContext, name: SoundName, pack: SoundPackId, vol: number): void {
    const variants = this.variants(ctx, name, pack);
    if (!variants.length) return;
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
