import { describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { interfaceTexts, mistakes, translatable, translated, translatedText } from '../../../scripts/i18n.mjs';
import { check, languages, wanted } from '../../../scripts/i18n-check.mjs';
import { english, translator } from '$lib/i18n';
import { chosenLanguage, contentTexts, languageChoice } from './i18n';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FEATURES: 'languages' } }));

describe('the interface', () => {
  const t = translator('xx', { Send: 'S!', 'Step {n} of {total}': '{total}/{n}', '{n} reviews': { one: '{n} one', other: '{n} many' } });

  it('gives the translation, and the English where there is none', () => {
    expect([t('Send'), t('Not there {n}', { n: 2 }), t('toString')]).toEqual(['S!', 'Not there 2', 'toString']);
    expect(english('Step {n} of {total}', { n: 1, total: 3 })).toBe('Step 1 of 3');
  });

  it('fills in the values and chooses the plural form', () => {
    expect([t('Step {n} of {total}', { n: 1, total: 3 }), t('{n} reviews', { n: 1 }), t('{n} reviews', { n: 5 })]).toEqual(['3/1', '1 one', '5 many']);
  });

  it('finds the texts in the sources', () => {
    const source = `{$t('It\\'s on')} {$t("a", { n })} const x = [/* i18n */ 'b']; set('no'); $t(\n  'c'\n)`;
    expect(interfaceTexts(source)).toEqual(["It's on", 'a', 'b', 'c']);
  });
});

describe('a translation of an exercise', () => {
  const payload = { prompt: 'Which?', options: ['one', 'two'], correct: 'two', hint: 'Think.' };
  const entries = { 'exercises[ex1].prompt': { en: 'Which?', to: 'P' }, 'exercises[ex1].options': { en: ['one', 'two'], to: ['A', 'B'] } };

  it('replaces its texts, with the right answer of a drop-down, and leaves the original alone', () => {
    expect(translated(payload, entries, 'exercises[ex1]')).toEqual({ prompt: 'P', options: ['A', 'B'], correct: 'B', hint: 'Think.' });
    expect(payload.correct).toBe('two');
    expect(translated(payload, entries, 'exercises[ex10]')).toBe(payload);
  });

  it('is left out as a whole once one of its English texts has changed', () => {
    expect(translated({ ...payload, prompt: 'Which one?' }, entries, 'exercises[ex1]')).toEqual({ ...payload, prompt: 'Which one?' });
    expect(translatedText('New', { en: 'Old', to: 'X' })).toBe('New');
    expect(translatedText('New', undefined)).toBe('New');
  });

  it('must keep gaps, choices and the Hungarian', () => {
    expect(mistakes('a ház___ (in the house)', 'a ház___ (im Haus)', () => true)).toEqual([]);
    expect(mistakes('a ház___ (in the house)', 'a haz___ (im Haus)', () => true)).toHaveLength(1);
    expect(mistakes('Fill ___ in', 'Ohne')).toHaveLength(1);
    expect(mistakes(['a', 'b'], ['x', 'x'])).toEqual(['two items became the same']);
    expect(mistakes(['a', 'b'], ['x'])).toHaveLength(1);
    expect(mistakes("The opposite of 'drága':", 'Das Gegenteil von „draga“:')).toHaveLength(1);
  });

  it('never offers a sentence that is only Hungarian', () => {
    const fields = translatable({ exercises: [{ id: 'ex1', type: 'fill_blank', payload: { prompt: 'Hol ___?', translation: 'Where are you?' } }] });
    expect(fields.map((f) => f.path)).toEqual(['exercises[ex1].translation']);
  });
});

describe('the files in app/i18n', () => {
  const all = wanted();
  it.each(languages())('%s has no mistakes and nothing left over', (lang) => {
    const { errors, unused } = check(lang, all);
    expect([...errors, ...unused]).toEqual([]);
  });

  it('has the whole of A1 in German', () => {
    const { missing, stale } = check('de', all);
    expect([...missing, ...stale].filter((line) => /a1-/.test(line))).toEqual([]);
  });

  it('says so when a lesson has no translation', async () => {
    expect(await contentTexts('de', 'lessons', 'a2-modal-verbs')).toBeNull();
    expect(await contentTexts('de', 'lessons', 'a1-numbers')).not.toBeNull();
  });
});

describe('the choice of a visitor', () => {
  const cookies = (lang?: string) => ({ get: () => lang }) as unknown as Cookies;
  it('is what the cookie says, if there is such a language', async () => {
    expect(languageChoice).toEqual([{ id: 'en', name: 'English' }, { id: 'de', name: 'Deutsch' }]);
    expect([await chosenLanguage(undefined, cookies('de')), await chosenLanguage(undefined, cookies('../en')), await chosenLanguage(undefined, cookies())]).toEqual(['de', 'en', 'en']);
  });
});
