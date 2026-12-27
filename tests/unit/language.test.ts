import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectLanguage, firstLanguage, SettingsManager } from '../../src/settings/SettingsManager';

const TURKISH = { languages: ['tr-TR', 'tr', 'en-US'], language: 'tr-TR' };

describe('first launch', () => {
  afterEach(() => vi.unstubAllGlobals());
  const browser = (saved: Record<string, string>) => {
    vi.stubGlobal('navigator', TURKISH);
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => void (saved[k] = v) });
    return saved;
  };
  const S = 'chess-civilizations.settings.v1';
  const P = 'chess-civilizations.profile.v1';

  it('is in English whatever the browser says', () => {
    expect(firstLanguage(false, TURKISH)).toBe('en');
    browser({});
    expect(new SettingsManager().get().language).toBe('en');
  });
  it('stays in English at the next launch, with a profile made meanwhile', () => {
    const saved = browser({});
    new SettingsManager();
    saved[P] = JSON.stringify({ onboarded: true });
    expect(new SettingsManager().get().language).toBe('en');
  });
  it('keeps the language of a player from before, and every saved choice', () => {
    const old = browser({ [P]: JSON.stringify({ onboarded: true }) });
    expect(new SettingsManager().get().language).toBe('tr');
    expect(JSON.parse(old[S]).language).toBe('tr');
    browser({ [S]: JSON.stringify({ language: 'tr', sfxVolume: 0.2 }) });
    expect(new SettingsManager().get()).toMatchObject({ language: 'tr', sfxVolume: 0.2 });
  });
});

describe('the browser language (players from before)', () => {
  it('opens Turkish on a Turkish browser', () => {
    expect(detectLanguage({ languages: ['tr-TR', 'tr', 'en-US'], language: 'tr-TR' })).toBe('tr');
    expect(detectLanguage({ language: 'tr' })).toBe('tr');
  });
  it('takes the first supported language in the preference list', () => {
    expect(detectLanguage({ languages: ['de-DE', 'tr-TR', 'en'] })).toBe('tr');
    expect(detectLanguage({ languages: ['fr', 'en-GB', 'tr'] })).toBe('en');
  });
  it('falls back to English', () => {
    expect(detectLanguage({ languages: ['de-DE', 'ja'], language: 'de-DE' })).toBe('en');
    expect(detectLanguage({})).toBe('en');
  });
  it('falls back to English when there is no browser language', () => {
    // Node also exposes the host OS locale via navigator.
    vi.stubGlobal('navigator', undefined);
    try {
      expect(detectLanguage()).toBe('en');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
