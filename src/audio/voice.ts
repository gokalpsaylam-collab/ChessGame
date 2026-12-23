/**
 * Check calls – when a side gives check, its army says "Check!" in the language of its
 * civilization, and only that: no taunts or extra words. Against the computer both sides
 * call it (the opponent's army when it checks the player).
 *
 *   Turkish → Turkish "Şah!"        Japan → Japanese "王手！" (Ōte!)
 *   Rome  → Italian "Scacco!"     Egypt → Arabic "كش ملك!" (Kish malik!)
 *   (no living voice speaks Latin, and Latin has no word for check: Rome uses Italian)
 *
 * Playback order:
 *   1. a recorded file listed in RECORDED below (assets/voices/<civ>/…)
 *   2. the device's speech for that language: the browser's voices (Web Speech API); in the Android app,
 *      whose WebView has no Web Speech API, Android's own text-to-speech engine (Capacitor plugin)
 *   3. caption only, when the device has no voice for the language
 * A voice of a different language is never used – it would mangle the word.
 */
import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import type { CivilizationId } from '../civ/CivilizationManager';
import { settings, sfxLevel } from '../settings/SettingsManager';

/** The Android app speaks through the system engine (its WebView has no speechSynthesis). */
const ANDROID_TTS = Capacitor.getPlatform() === 'android';
/** Languages the Android engine has installed (lower case, '-' separated); null until it answers. */
let androidLangs: string[] | null = null;
if (ANDROID_TTS) {
  TextToSpeech.getSupportedLanguages()
    .then((r) => (androidLangs = r.languages.map((l) => l.toLowerCase().replace('_', '-'))))
    .catch(() => (androidLangs = []));
}

export interface VoiceLine {
  text: string;
  /** How the word is read, for the caption when the script is not Latin. */
  reading?: string;
}

interface CivVoice {
  /** BCP-47 language tags to look for, best first. */
  langs: string[];
  /** Language name, in the language itself. */
  language: string;
  pitch: number;
  rate: number;
  /** The one call: "Check!" in the civilization's language. */
  check: VoiceLine;
}

export const CIV_VOICES: Record<CivilizationId, CivVoice> = {
  turkish: { langs: ['tr-TR', 'tr'], language: 'Türkçe', pitch: 0.8, rate: 0.95, check: { text: 'Şah!' } },
  japanese: { langs: ['ja-JP', 'ja'], language: '日本語', pitch: 0.85, rate: 1, check: { text: '王手！', reading: 'Ōte!' } },
  roman: { langs: ['it-IT', 'it'], language: 'Italiano', pitch: 0.75, rate: 0.9, check: { text: 'Scacco!' } },
  egyptian: { langs: ['ar-EG', 'ar-SA', 'ar'], language: 'العربية', pitch: 0.8, rate: 0.9, check: { text: 'كش ملك!', reading: 'Kish malik!' } },
};

/**
 * Recorded check calls (null or absent = use speech).
 * Put the file in public/assets/voices/<civ>/ and name it here, e.g.  turkish: 'check.mp3',
 */
const RECORDED: Partial<Record<CivilizationId, string | null>> = {};
const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/voices/';

export interface VoiceEvent {
  civ: CivilizationId;
  line: VoiceLine;
  /** How it was voiced: a recorded file, a speech voice, or caption only. */
  via: 'file' | 'speech' | 'caption';
  voice?: string;
}

class VoiceManager {
  readonly log: VoiceEvent[] = [];

  /** The best installed speech voice for a civilization's language, if any. */
  speechVoice(civ: CivilizationId): SpeechSynthesisVoice | null {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = speechSynthesis.getVoices();
    for (const tag of CIV_VOICES[civ].langs) {
      const exact = voices.filter((v) => v.lang.toLowerCase().replace('_', '-') === tag.toLowerCase());
      const loose = voices.filter((v) => v.lang.toLowerCase().startsWith(tag.toLowerCase().split('-')[0]) && tag.length === 2);
      const pick = [...exact, ...loose];
      if (pick.length) return pick.find((v) => v.localService) ?? pick[0];
    }
    return null;
  }

  /** The Android engine's language for a civilization (exact tag, else the same language), if installed. */
  androidLang(civ: CivilizationId): string | null {
    if (!ANDROID_TTS || !androidLangs) return null;
    for (const tag of CIV_VOICES[civ].langs) {
      const want = tag.toLowerCase();
      if (androidLangs.includes(want)) return tag;
      const base = want.split('-')[0];
      const same = androidLangs.find((l) => l === base || l.startsWith(base + '-'));
      if (same) return same;
    }
    return null;
  }

  /** Says "Check!" in the civilization's language; returns what was said. */
  check(civ: CivilizationId): VoiceEvent | null {
    const s = settings.get();
    if (!s.voiceLines) return null;
    const line = CIV_VOICES[civ].check;
    const ev: VoiceEvent = { civ, line, via: 'caption' };
    const vol = sfxLevel(s);
    const rec = RECORDED[civ];
    const file = rec ? `${BASE}${civ}/${rec}` : null;
    if (vol > 0 && file) {
      const a = new Audio(file);
      a.volume = Math.min(1, vol * 1.1);
      void a.play().catch(() => {});
      ev.via = 'file';
    } else if (vol > 0 && ANDROID_TTS) {
      const lang = this.androidLang(civ);
      if (lang) {
        const v = CIV_VOICES[civ];
        void TextToSpeech.stop()
          .catch(() => {})
          .then(() => TextToSpeech.speak({ text: line.text, lang, rate: v.rate, pitch: v.pitch, volume: Math.min(1, vol * 1.1), category: 'ambient' }))
          .catch(() => {});
        ev.via = 'speech';
        ev.voice = `android:${lang}`;
      }
    } else if (vol > 0) {
      const voice = this.speechVoice(civ);
      if (voice) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(line.text);
        try {
          u.voice = voice;
        } catch {
          /* the language tag below still selects a matching voice */
        }
        u.lang = voice.lang;
        u.pitch = CIV_VOICES[civ].pitch;
        u.rate = CIV_VOICES[civ].rate;
        u.volume = Math.min(1, vol * 1.1);
        speechSynthesis.speak(u);
        ev.via = 'speech';
        ev.voice = voice.name;
      }
    }
    this.log.push(ev);
    if (this.log.length > 20) this.log.shift();
    return ev;
  }
}

export const voice = new VoiceManager();

/**
 * iOS speaks only after a first utterance started inside a user gesture; the check calls come later,
 * after a move. One silent, empty utterance on the first tap or click opens speech for the session.
 */
let speechPrimed = false;
export function primeSpeech(): void {
  if (speechPrimed || typeof speechSynthesis === 'undefined') return;
  speechPrimed = true;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  } catch {
    /* no speech on this device: the check calls stay silent */
  }
}

// Some browsers load their voice list late; ask once so it is ready by the first check.
if (typeof speechSynthesis !== 'undefined') {
  speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices());
}
