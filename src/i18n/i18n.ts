/** Minimal i18n: flat key → string dictionaries with {placeholder} support. */
import { tr } from './tr';
import { en } from './en';

export type Lang = 'tr' | 'en';
export type Dict = Record<string, string>;

const DICTS: Record<Lang, Dict> = { tr, en };
let lang: Lang = 'en';

export function setLanguage(l: Lang): void {
  lang = l;
  document.documentElement.lang = l;
}

/** Each language named in itself, as a language picker shows it. */
export const LANGUAGE_NAMES: Record<Lang, string> = { en: 'English', tr: 'Türkçe' };

/** Switch the interface language and the document title with it. */
export function applyLanguage(l: Lang): void {
  setLanguage(l);
  document.title = t('app.title');
}

export function getLanguage(): Lang {
  return lang;
}

export function t(key: string, vars: Record<string, string | number> = {}): string {
  // English singular: a `key.one` entry is used when n is 1 ("+1 game point", not "points")
  const one = vars.n === 1 ? DICTS[lang][`${key}.one`] ?? (lang === 'en' ? DICTS.en[`${key}.one`] : undefined) : undefined;
  const s = one ?? DICTS[lang][key] ?? DICTS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

/** The text for `key` in the current language, or `fallback` when that language has none. */
export function tOr(key: string, fallback: string): string {
  return DICTS[lang][key] ?? fallback;
}
