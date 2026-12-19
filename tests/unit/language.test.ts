import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../../src/settings/SettingsManager';

describe('first-run language', () => {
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
    expect(detectLanguage(undefined)).toBe('en');
  });
});
