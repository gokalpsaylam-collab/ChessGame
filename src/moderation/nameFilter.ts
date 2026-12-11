/**
 * Language filter for player names (Turkish and English): the onboarding and profile forms refuse
 * a name it flags, the server never stores one, and names already stored are shown masked.
 * Shared by the web game, the server (server/app.ts) and, generated, the Unity game
 * (Core/NameFilterData.cs via scripts/gen-unity-data.ts).
 *
 * Evasions it sees through: case, Turkish letters (ı ş ğ ü ö ç → i s g u o c), other accents,
 * look-alike digits and signs (0 → o, 1 → i, 3 → e, 4 → a, 5 → s, 7 → t, @ → a, $ → s …),
 * repeated letters ("siiiik"), separators between letters ("f.u.c.k", "s i k") and words written
 * together ("dalyarak").
 *
 * Two lists: WORDS are matched as whole words (short or ambiguous ones, so names such as Işık,
 * Musiki, Amina, Scunthorpe, Cockburn, Fukuoka or Torpedo stay allowed); STEMS are long and
 * unambiguous and match anywhere in the name. A word list is never complete: it stops the common
 * cases, and the server masks a stored name the moment a later list flags it.
 */

/** Whole-word matches (written as typed; normalized when loaded). */
export const BLOCKED_WORDS: readonly string[] = [
  // Turkish
  'amk', 'amq', 'aq', 'oç', 'oc', 'piç', 'pic', 'puşt', 'göt', 'götlek', 'sik', 'sikik', 'sikim', 'sikem', 'siker', 'sikiyim', 'sokam',
  'yarak', 'yarrak', 'yarram', 'yarrağım', 'taşak', 'taşşak', 'daşşak', 'kaltak', 'fahişe', 'sürtük', 'şerefsiz', 'haysiyetsiz',
  'gerizekalı', 'dangalak', 'gavat', 'kevaşe', 'kaşar', 'pezo',
  // English
  'ass', 'arse', 'cunt', 'cunts', 'dick', 'dicks', 'cock', 'cocks', 'fag', 'fags', 'twat', 'tits', 'piss', 'rape', 'rapist', 'nazi',
  'nazis', 'kkk', 'sex', 'sexy', 'cum', 'jizz', 'prick', 'hoe', 'hoes', 'chink', 'spic', 'kike', 'gook', 'tranny', 'fuk', 'pedo',
];

/** Matches anywhere in the name, letters only (normalized when loaded). Only stems no ordinary word or name contains. */
export const BLOCKED_STEMS: readonly string[] = [
  // Turkish
  'orospu', 'orspu', 'orosbu', 'amcık', 'aminakoy', 'amınako', 'ananısik', 'bacınısik', 'siktir', 'sikiş', 'sikerim', 'sikeyim',
  'dalyarak', 'pezevenk', 'yavşak', 'kahpe', 'ibne', 'ipne', 'götveren', 'kerhane', 'kancık', 'şıllık', 'sıçayım',
  // English
  'fuck', 'fck', 'shit', 'bitch', 'biatch', 'whore', 'slut', 'bastard', 'asshole', 'arsehole', 'dickhead', 'motherf', 'nigger',
  'nigga', 'faggot', 'fagot', 'retard', 'pussy', 'wank', 'blowjob', 'porn', 'hitler', 'cocksuck', 'dildo', 'penis', 'vagina',
  'boob', 'horny', 'milf', 'incest', 'paedo',
];

/** Names that pretend to be the game's staff. */
export const RESERVED_WORDS: readonly string[] = [
  'admin', 'administrator', 'moderator', 'mod', 'yönetici', 'yonetici', 'sistem', 'system', 'support', 'destek', 'official', 'resmi',
  'staff', 'yetkili', 'chesscivilizations', 'chessciv',
];

export const LOOK_ALIKE: Record<string, string> = {
  ı: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c',
  '0': 'o', '1': 'i', '2': 'z', '3': 'e', '4': 'a', '5': 's', '6': 'g', '7': 't', '8': 'b', '9': 'g',
  '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e', '£': 'l', '+': 't',
};

/** Lower case, Turkish and accented letters to plain a–z, look-alikes to letters; every other sign becomes a space. */
export function normalizeText(s: string): string {
  let out = '';
  for (const ch of s.toLocaleLowerCase('tr').normalize('NFKD')) {
    if (/\p{M}/u.test(ch)) continue; // a combining accent (é → e)
    const c = LOOK_ALIKE[ch] ?? ch;
    out += /^[a-z]$/.test(c) ? c : ' ';
  }
  return out;
}

/** Runs of the same letter shrink to `max` ("siiiik" → "sik" with 1, "yarrrrak" → "yarrak" with 2). */
const squeeze = (s: string, max: 1 | 2) => s.replace(max === 1 ? /([a-z])\1+/g : /([a-z])\1{2,}/g, max === 1 ? '$1' : '$1$1');

// the lists keep their own double letters ("boob" is not "bob", "kkk" is not "k")
const prepare = (list: readonly string[]) => new Set(list.map((w) => normalizeText(w).replace(/ /g, '')).filter(Boolean));
const WORDS = prepare(BLOCKED_WORDS);
const STEMS = [...prepare(BLOCKED_STEMS)];
const RESERVED = prepare(RESERVED_WORDS);

/** The three lists in the form the filter compares (for the Unity port's generated data). */
export const preparedLists = () => ({ words: [...WORDS], stems: STEMS, reserved: [...RESERVED] });

/** The words of a name as the filter reads them; single letters in a row are read together ("s i k" → "sik"). */
export function nameWords(name: string): string[] {
  const words: string[] = [];
  let run = '';
  for (const p of normalizeText(name).split(' ').filter(Boolean)) {
    if (p.length === 1) run += p;
    else {
      if (run) words.push(run);
      run = '';
      words.push(p);
    }
  }
  if (run) words.push(run);
  return words;
}

export type NameProblem = 'offensive' | 'reserved';

/** Why a name may not be used, or null when it is fine. Each word (and the name written together) is
 *  compared as written, with long runs of a letter cut to two, and with every run cut to one. */
export function nameProblem(name: string): NameProblem | null {
  const words = nameWords(name);
  if (!words.length) return null;
  const forms = (w: string) => [w, squeeze(w, 2), squeeze(w, 1)];
  const joined = forms(words.join(''));
  const each = words.flatMap(forms);
  if (each.some((w) => WORDS.has(w)) || joined.some((w) => WORDS.has(w))) return 'offensive';
  if (joined.some((j) => STEMS.some((st) => j.includes(st)))) return 'offensive';
  if (each.some((w) => RESERVED.has(w)) || joined.some((w) => RESERVED.has(w))) return 'reserved';
  return null;
}

/** The name to show for a player: a flagged name is replaced by `fallback`. */
export function publicName(name: string, fallback: string): string {
  return nameProblem(name) ? fallback : name;
}
