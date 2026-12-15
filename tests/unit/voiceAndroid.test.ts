/** Check calls in the Android app: its WebView has no speechSynthesis, so the system engine speaks. */
import { beforeAll, describe, expect, it, vi } from 'vitest';

const spoken: Record<string, unknown>[] = [];
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true } }));
vi.mock('@capacitor-community/text-to-speech', () => ({
  TextToSpeech: {
    // the engine lists tags the Android way; Arabic is not installed on this phone
    getSupportedLanguages: async () => ({ languages: ['en-US', 'tr-TR', 'ja_JP', 'it-IT'] }),
    stop: async () => {},
    speak: async (o: Record<string, unknown>) => void spoken.push(o),
  },
}));

let voice: typeof import('../../src/audio/voice').voice;
beforeAll(async () => {
  ({ voice } = await import('../../src/audio/voice'));
  await new Promise((r) => setTimeout(r, 0)); // the language list arrives
});

describe('check calls in the Android app', () => {
  it('finds the installed language for each civilization (exact tag or the same language)', () => {
    expect(voice.androidLang('turkish')).toBe('tr-TR');
    expect(voice.androidLang('japanese')).toBe('ja-JP');
    expect(voice.androidLang('roman')).toBe('it-IT');
    expect(voice.androidLang('egyptian')).toBeNull();
  });

  it('speaks "Şah!" in Turkish through the system engine', async () => {
    const ev = voice.check('turkish');
    await new Promise((r) => setTimeout(r, 0));
    expect(ev).toMatchObject({ via: 'speech', voice: 'android:tr-TR' });
    expect(spoken.at(-1)).toMatchObject({ text: 'Şah!', lang: 'tr-TR' });
  });

  it('shows the caption only when the language is not installed (never another language)', async () => {
    const before = spoken.length;
    const ev = voice.check('egyptian');
    await new Promise((r) => setTimeout(r, 0));
    expect(ev?.via).toBe('caption');
    expect(spoken.length).toBe(before);
  });
});
