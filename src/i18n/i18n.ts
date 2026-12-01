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

export function getLanguage(): Lang {
  return lang;
}

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}
