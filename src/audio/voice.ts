/**
 * Voice lines – when the player gives check, a short call in the language of the
 * civilization they play, plus an on-board caption with an English translation.
 *
 *   Türks  → Turkish     Japan → Japanese
 *   Rome   → Latin (read by an Italian voice; no Latin voices exist)
 *   Egypt  → Arabic (spoken Egyptian today; Ancient Egyptian pronunciation is unknown)
 *
 * Playback order:
 *   1. recorded files listed in RECORDED below (assets/voices/<civ>/…)
 *   2. the browser's own speech voices for that language (Web Speech API)
 *   3. caption only, when the device has no voice for the language
 * A voice of a different language is never used – it would mangle the words.
 */
import type { CivilizationId } from '../civ/CivilizationManager';
import { settings } from '../settings/SettingsManager';

export interface VoiceLine {
  text: string;
  /** English translation for the caption. */
  en: string;
}

interface CivVoice {
  /** BCP-47 language tags to look for, best first. */
  langs: string[];
  /** Language name shown in the caption. */
  language: string;
  pitch: number;
  rate: number;
  check: VoiceLine[];
}

export const CIV_VOICES: Record<CivilizationId, CivVoice> = {
  turkish: {
    langs: ['tr-TR', 'tr'],
    language: 'Türkçe',
    pitch: 0.8,
    rate: 0.95,
    check: [
      { text: 'Şah!', en: 'Check!' },
      { text: 'Şahın tehlikede!', en: 'Your king is in danger!' },
      { text: 'Kaçacak yerin kalmadı!', en: 'You have nowhere left to run!' },
    ],
  },
  japanese: {
    langs: ['ja-JP', 'ja'],
    language: '日本語',
    pitch: 0.85,
    rate: 1,
    check: [
      { text: '王手！', en: 'Check! (Ōte!)' },
      { text: '王手だ！', en: 'That is check! (Ōte da!)' },
      { text: '覚悟せよ！', en: 'Prepare yourself! (Kakugo seyo!)' },
    ],
  },
  roman: {
    langs: ['la', 'it-IT', 'it'],
    language: 'Latina',
    pitch: 0.75,
    rate: 0.85,
    check: [
      { text: 'Cave, rex!', en: 'Beware, king!' },
      { text: 'Rex in periculo est!', en: 'The king is in danger!' },
      { text: 'Ad regem!', en: 'At the king!' },
    ],
  },
  egyptian: {
    langs: ['ar-EG', 'ar-SA', 'ar'],
    language: 'العربية',
    pitch: 0.8,
    rate: 0.9,
    check: [
      { text: 'كش ملك!', en: 'Check! (Kish malik!)' },
      { text: 'الملك في خطر!', en: 'The king is in danger! (al-malik fī khaṭar!)' },
      { text: 'احذر يا ملك!', en: 'Beware, O king! (iḥdhar yā malik!)' },
    ],
  },
};

/**
 * Recorded voice files, one per line in CIV_VOICES order (null = use speech).
 * Put the files in public/assets/voices/<civ>/ and list them here, e.g.
 *   turkish: ['check-1.mp3', 'check-2.mp3', 'check-3.mp3'],
 */
const RECORDED: Partial<Record<CivilizationId, (string | null)[]>> = {};
const BASE = (import.meta.env?.BASE_URL ?? './') + 'assets/voices/';

export interface VoiceEvent {
  civ: CivilizationId;
  line: VoiceLine;
  /** How it was voiced: a recorded file, a speech voice, or caption only. */
  via: 'file' | 'speech' | 'caption';
  voice?: string;
}

class VoiceManager {
  private last = new Map<CivilizationId, number>();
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

  /** Speaks one check line of the civilization; returns what was said. */
  check(civ: CivilizationId): VoiceEvent | null {
    const s = settings.get();
    if (!s.voiceLines) return null;
    const lines = CIV_VOICES[civ].check;
    // a different line than last time
    let i = Math.floor(Math.random() * lines.length);
    if (lines.length > 1 && i === this.last.get(civ)) i = (i + 1) % lines.length;
    this.last.set(civ, i);
    const line = lines[i];
    const ev: VoiceEvent = { civ, line, via: 'caption' };
    const vol = s.sfxVolume;
    const rec = RECORDED[civ]?.[i];
    const file = rec ? `${BASE}${civ}/${rec}` : null;
    if (vol > 0 && file) {
      const a = new Audio(file);
      a.volume = Math.min(1, vol * 1.1);
      void a.play().catch(() => {});
      ev.via = 'file';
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

// Some browsers load their voice list late; ask once so it is ready by the first check.
if (typeof speechSynthesis !== 'undefined') {
  speechSynthesis.getVoices();
  speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices());
}
