/** Settings Manager – persisted user preferences (localStorage, best-effort). */
import type { Lang } from '../i18n/i18n';
import type { SoundPackId } from '../audio/soundPacks';

export interface Settings {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  /** The menu's Sound button: off silences everything and keeps the volumes. */
  soundOn: boolean;
  showLegalMoves: boolean;
  animations: boolean;
  language: Lang;
  /** Piece sound pack. */
  soundPack: SoundPackId;
  /** Spoken call in the civilization's language when the player gives check. */
  voiceLines: boolean;
  /** Moving menu backgrounds (animated wallpapers and their effects) play; off shows a still frame. */
  backgroundMotion: boolean;
  /** Online: show the quick phrases the opponent sends (off hides them; yours still go out). */
  opponentPhrases: boolean;
  /** The opening film plays when the game starts (once per launch). */
  introVideo: boolean;
}

const KEY = 'chess-civilizations.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  musicVolume: 0.4,
  sfxVolume: 0.7,
  soundOn: true,
  showLegalMoves: true,
  animations: true,
  language: 'en',
  soundPack: 'wood',
  voiceLines: true,
  backgroundMotion: true,
  opponentPhrases: true,
  introVideo: true,
};

/** The first supported language in the browser's preference list, else English. */
export function detectLanguage(
  nav: { languages?: readonly string[]; language?: string } | undefined = typeof navigator === 'undefined' ? undefined : navigator,
): Lang {
  const list = [...(nav?.languages ?? []), nav?.language ?? ''];
  for (const tag of list) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === 'tr' || base === 'en') return base;
  }
  return 'en';
}

/** The volumes as heard now. */
export const sfxLevel = (s: Settings): number => (s.soundOn ? s.sfxVolume : 0);
export const musicLevel = (s: Settings): number => (s.soundOn ? s.musicVolume : 0);

type Listener = (s: Settings) => void;

export class SettingsManager {
  private current: Settings;
  private listeners = new Set<Listener>();

  constructor() {
    const saved = this.load();
    this.current = { ...DEFAULT_SETTINGS, ...saved };
    // A first launch (no saved choice) follows the browser: Turkish browsers open in Turkish.
    if (saved.language !== 'tr' && saved.language !== 'en') this.current.language = detectLanguage();
    if (!['wood', 'marble', 'felt'].includes(this.current.soundPack)) this.current.soundPack = DEFAULT_SETTINGS.soundPack;
  }

  get(): Readonly<Settings> {
    return this.current;
  }

  update(patch: Partial<Settings>): void {
    this.current = { ...this.current, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.current));
    } catch {
      /* storage unavailable – keep in memory only */
    }
    this.listeners.forEach((l) => l(this.current));
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private load(): Partial<Settings> {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Partial<Settings>) : {};
    } catch {
      return {};
    }
  }
}

export const settings = new SettingsManager();
