/** Settings Manager – persisted user preferences (localStorage, best-effort). */
import type { Lang } from '../i18n/i18n';

export interface Settings {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  showLegalMoves: boolean;
  animations: boolean;
  language: Lang;
}

const KEY = 'chess-civilizations.settings.v1';

function defaultLanguage(): Lang {
  try {
    return navigator.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  } catch {
    return 'en';
  }
}

export const DEFAULT_SETTINGS: Settings = {
  musicVolume: 0.4,
  sfxVolume: 0.7,
  showLegalMoves: true,
  animations: true,
  language: defaultLanguage(),
};

type Listener = (s: Settings) => void;

export class SettingsManager {
  private current: Settings;
  private listeners = new Set<Listener>();

  constructor() {
    this.current = { ...DEFAULT_SETTINGS, ...this.load() };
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
