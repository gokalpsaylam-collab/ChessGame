/**
 * Quick phrases for online matches. Players never type free text: they pick one of these, the server accepts
 * only these ids and passes the id (never any text) to the opponent, whose game shows it in their own language.
 * The order is the order of the picker. Shared by the server (validate.ts) and the game; the Unity port keeps
 * the same ids (Core/Online.cs, checked by CoreTests).
 */
export const QUICK_PHRASES = ['hello', 'good_luck', 'nice_move', 'thanks', 'oops', 'thinking', 'well_played', 'rematch'] as const;
export type QuickPhrase = (typeof QUICK_PHRASES)[number];

export const isQuickPhrase = (v: unknown): v is QuickPhrase => typeof v === 'string' && (QUICK_PHRASES as readonly string[]).includes(v);

/** At most one phrase per player in this many milliseconds (the server enforces it; the picker waits too). */
export const PHRASE_GAP_MS = 3000;

/** What the computer says back (its own answers are not in the players' picker; the Unity port: AiPhrases). */
export type AiAnswer = QuickPhrase | 'ai_welcome' | 'ai_happens' | 'ai_take_time' | 'ai_finish_first' | 'ai_gladly' | 'ai_you_too' | 'ai_learned';
export function aiAnswer(phrase: QuickPhrase, over: boolean, aiWon: boolean): AiAnswer {
  switch (phrase) {
    case 'good_luck': return 'ai_you_too';
    case 'nice_move': return 'thanks';
    case 'thanks': return 'ai_welcome';
    case 'oops': return 'ai_happens';
    case 'thinking': return 'ai_take_time';
    case 'well_played': return !over ? 'thanks' : aiWon ? 'well_played' : 'ai_learned';
    case 'rematch': return over ? 'ai_gladly' : 'ai_finish_first';
    default: return 'hello';
  }
}
