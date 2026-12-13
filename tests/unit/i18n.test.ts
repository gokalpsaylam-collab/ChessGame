/** The translation helper: placeholders and the English singular ("+1 game point"). */
import { afterEach, describe, expect, it } from 'vitest';
import { t, setLanguage } from '../../src/i18n/i18n';
import { en } from '../../src/i18n/en';
import { tr } from '../../src/i18n/tr';

const lang = (l: 'en' | 'tr') => {
  (globalThis as { document?: unknown }).document ??= { documentElement: {} };
  setLanguage(l);
};

describe('i18n', () => {
  afterEach(() => lang('en'));
  it('uses the singular for one in English', () => {
    lang('en');
    expect(t('reward.game', { n: 1 })).toBe('+1 game point');
    expect(t('reward.game', { n: 2 })).toBe('+2 game points');
    expect(t('reward.ach', { n: 1 })).toBe('+1 achievement point');
    expect(t('account.movesN', { n: 1 })).toBe('1 move');
    expect(t('account.movesN', { n: 0 })).toBe('0 moves');
  });
  it('Turkish keeps its single form', () => {
    lang('tr');
    expect(t('reward.game', { n: 1 })).toBe(tr['reward.game'].replace('{n}', '1'));
  });
  it('every singular has its plural, and every English key a Turkish one', () => {
    for (const k of Object.keys(en).filter((k) => k.endsWith('.one'))) expect(en[k.slice(0, -4)]).toBeDefined();
    const missing = Object.keys(en).filter((k) => !k.endsWith('.one') && !(k in tr));
    expect(missing).toEqual([]);
  });
});
