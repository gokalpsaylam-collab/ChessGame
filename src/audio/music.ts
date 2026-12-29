/**
 * Background music: the chosen track (Settings) loops through the whole game, softer during a match so that the pieces
 * and the check calls stay in front, and silent under the opening film and while the page is hidden.
 *
 * Phones decide much of how it is built:
 * - one <audio> element for every track: iOS lets an element play without a tap only after a tap has started that element;
 * - its sound runs through a gain node: on iOS an element's own `volume` cannot be set, the slider would do nothing;
 * - a start that the browser refuses (no tap yet) is tried again on the next one (AudioManager.unlock).
 * The files (assets/music/<key>.mp3) are streamed: the service worker neither stores nor answers them.
 *
 * The list is the same as the Unity game's (Core/Catalog.cs MenuMusic): nine tracks for everyone and two for each
 * civilization, heard only by its players, from the level that opens them.
 */
import type { CivilizationId } from '../civ/CivilizationManager';

export interface Track {
  key: string;
  /** The title; the first four have a Turkish name too (i18n `music.<key>`). */
  name: string;
  civ?: CivilizationId;
  level?: number;
}

/** Player levels that open a civilization's two tracks. */
export const CIV_MUSIC_LEVELS = [6, 12] as const;
export const DEFAULT_TRACK = 'amber';

export const TRACKS: readonly Track[] = [
  { key: 'amber', name: 'Amber' },
  { key: 'deep-lake', name: 'Deep Lake' },
  { key: 'sleepy-valley', name: 'Sleepy Valley' },
  { key: 'stone-arch', name: 'Stone Arch' },
  { key: 'lanternlight', name: 'Lanternlight' },
  { key: 'silent-atlas', name: 'Silent Atlas' },
  { key: 'silk-road', name: 'Silk Road' },
  { key: 'jade-garden', name: 'Jade Garden' },
  { key: 'marble-hall', name: 'Marble Hall' },
  { key: 'turkish-drum-of-the-sky', name: 'Drum of the Sky', civ: 'turkish', level: CIV_MUSIC_LEVELS[0] },
  { key: 'turkish-winds-of-orkhon', name: 'Winds of Orkhon', civ: 'turkish', level: CIV_MUSIC_LEVELS[1] },
  { key: 'rome-the-gilded-kithara', name: 'The Gilded Kithara', civ: 'roman', level: CIV_MUSIC_LEVELS[0] },
  { key: 'rome-bronze-at-dawn', name: 'Bronze at Dawn', civ: 'roman', level: CIV_MUSIC_LEVELS[1] },
  { key: 'egypt-lotus-on-the-nile', name: 'Lotus on the Nile', civ: 'egyptian', level: CIV_MUSIC_LEVELS[0] },
  { key: 'egypt-echoes-of-hathor', name: 'Echoes of Hathor', civ: 'egyptian', level: CIV_MUSIC_LEVELS[1] },
  { key: 'japan-rain-on-the-koto', name: 'Rain on the Koto', civ: 'japanese', level: CIV_MUSIC_LEVELS[0] },
  { key: 'japan-the-phoenix-court', name: 'The Phoenix Court', civ: 'japanese', level: CIV_MUSIC_LEVELS[1] },
];

/** The tracks a civilization's player sees: the shared ones and its own, open or not. */
export const shownTracks = (civ: CivilizationId): Track[] => TRACKS.filter((x) => !x.civ || x.civ === civ);

export const trackOpen = (x: Track, civ: CivilizationId, level: number): boolean => !x.civ || (x.civ === civ && level >= (x.level ?? 0));

/** What plays: the saved pick while it is open to this civilization and level, else the default (the pick stays saved). */
export function resolveTrack(key: string, civ: CivilizationId, level: number): Track {
  const x = TRACKS.find((o) => o.key === key);
  return x && trackOpen(x, civ, level) ? x : TRACKS[0];
}

/** The civilization's tracks that a rise from level `before` to `after` opened. */
export const tracksOpenedBy = (civ: CivilizationId, before: number, after: number): Track[] =>
  TRACKS.filter((x) => x.civ === civ && x.level! > before && x.level! <= after);

/** How loud the music is during a match, next to the menus. */
const MATCH_LEVEL = 0.7;
const FADE_IN = 1.5;
const FADE_OUT = 0.6;
/** A track that could not be fetched (offline) is asked for again after this long, not on every tap. */
const RETRY_MS = 15000;

const url = (key: string) => `${import.meta.env?.BASE_URL ?? './'}assets/music/${key}.mp3`;

export class MusicPlayer {
  private el: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private key = DEFAULT_TRACK;
  private level = 0;
  private match = false;
  private inMatches = true;
  private held = false;
  private timer = 0;
  private failedAt = 0;

  /** From the first tap on: the element, wired to the game's audio context. */
  attach(ctx: AudioContext | null): void {
    if (this.el) return this.sync();
    this.el = new Audio();
    this.el.loop = true;
    this.el.preload = 'none';
    this.el.addEventListener('error', () => (this.failedAt = Date.now()));
    if (ctx) {
      try {
        const gain = ctx.createGain();
        gain.gain.value = 0;
        ctx.createMediaElementSource(this.el).connect(gain).connect(ctx.destination);
        this.gain = gain;
        this.ctx = ctx;
      } catch {
        /* no such node here: the element's own volume is used */
      }
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.el!.pause(); // a phone would play on behind other apps
      else this.sync();
    });
    this.sync();
  }

  /** The track, its volume (0 = off) and whether matches have it, as the settings and the profile have them now. */
  set(key: string, level: number, inMatches: boolean): void {
    this.key = key;
    this.level = level;
    this.inMatches = inMatches;
    this.sync();
  }

  /** On the board the music steps back; `on` false: in the menus. */
  setMatch(on: boolean): void {
    if (this.match === on) return;
    this.match = on;
    this.sync();
  }

  /** The opening film has a sound of its own. */
  hold(on: boolean): void {
    this.held = on;
    this.sync();
  }

  /** For tests and debugging: what is heard. */
  get state(): { playing: boolean; key: string | null; volume: number; time: number } {
    return { playing: !!this.el && !this.el.paused, key: this.el?.dataset.key ?? null, volume: this.target, time: this.el?.currentTime ?? 0 };
  }

  private get target(): number {
    if (this.held || (this.match && !this.inMatches)) return 0;
    return this.level * (this.match ? MATCH_LEVEL : 1);
  }

  private fade(to: number, seconds: number): void {
    this.shown = to;
    const g = this.gain?.gain;
    if (!g || !this.ctx) {
      this.el!.volume = to;
      return;
    }
    const now = this.ctx.currentTime;
    const from = g.value;
    g.cancelScheduledValues(now);
    g.setValueAtTime(from, now);
    g.linearRampToValueAtTime(to, now + seconds);
  }

  /** Brings what is heard in line with what is wanted. Cheap when nothing changed: every tap calls it. */
  private sync(): void {
    const el = this.el;
    if (!el || document.hidden) return;
    const want = this.target;
    if (want <= 0) {
      if (el.paused || this.timer) return;
      this.fade(0, FADE_OUT);
      this.later(() => (this.target > 0 ? this.sync() : el.pause()));
      return;
    }
    if (this.timer) return; // a fade-out is on its way; it ends here again
    if (el.dataset.key !== this.key && !el.paused) {
      this.fade(0, FADE_OUT);
      this.later(() => this.start(el));
      return;
    }
    if (el.dataset.key !== this.key || el.paused || el.error) return this.start(el);
    if (want !== this.shown) this.fade(want, 0.3);
  }

  /** The level the last fade went to. */
  private shown = 0;

  private later(run: () => void): void {
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      run();
    }, FADE_OUT * 1000);
  }

  private start(el: HTMLAudioElement): void {
    if (this.target <= 0) return el.pause();
    if (el.dataset.key !== this.key || el.error) {
      if (el.dataset.key === this.key && Date.now() - this.failedAt < RETRY_MS) return;
      el.dataset.key = this.key;
      el.src = url(this.key);
    }
    void el.play().catch(() => {}); // refused before the first tap: the next one tries again
    this.fade(this.target, FADE_IN);
  }
}
