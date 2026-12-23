/**
 * Audio Manager – piece and game sounds from the chosen sound pack, plus optional music.
 *
 * Sounds are rendered once per pack into AudioBuffers (see soundPacks.ts) when audio is
 * unlocked or the pack changes. Every play picks a random variant and nudges pitch and
 * level slightly, so a long game never repeats the exact same click.
 * Background music is used only if assets/sounds/music.* exists.
 */
import { assets } from '../assets/AssetManager';
import { musicLevel, settings, sfxLevel } from '../settings/SettingsManager';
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
      if (this.music) this.music.volume = musicLevel(s);
      if (this.music && musicLevel(s) === 0) this.music.pause();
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
      this.music.volume = musicLevel(settings.get());
    }
  }

  /** Whether a music track is installed (the music volume is offered only then). */
  get hasMusic(): boolean {
    return this.music !== null;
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
    this.prepare(settings.get().soundPack);
    if (this.music?.paused) this.startMusic();
  }

  startMusic(): void {
    this.musicRequested = true;
    if (this.music && musicLevel(settings.get()) > 0 && this.music.paused) {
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
