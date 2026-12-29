import { describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { exerciseFields, blockFields, interfaceTexts, mistakes, notes, translatable, translated, usable } from '../../../scripts/i18n.mjs';
import { check, languages, wanted } from '../../../scripts/i18n-check.mjs';
import { around, english, translator } from '$lib/i18n';
import { passwordError } from './auth/credentials';
import { PASSWORD_MIN } from './auth/password';
import { chosenLanguage, contentTexts, courseTexts, languageChoice, pageLanguage, titlesOf, translatorFor } from './i18n';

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

  it('gives the English for an entry that is empty, as `add` writes it, or has no form for the number', () => {
    const t = translator('xx', { Send: null, Back: '', '{n} words': { one: '{n} W' }, '{n} days': { one: null, other: null }, Odd: 3 } as never);
    expect([t('Send'), t('Back'), t('{n} words', { n: 1 }), t('{n} words', { n: 5 }), t('{n} days', { n: 2 }), t('Odd')]).toEqual(['Send', 'Back', '1 W', '5 words', '2 days', 'Odd']);
  });

  it('gives the two sides of a text in another language', () => {
    const t = translator('xx', { 'Read {what} aloud {n} times': '{n}x laut: {what}' });
    expect(around(t, 'Read {what} aloud {n} times', 'what', { n: 2 })).toEqual(['2x laut: ', '']);
    expect(around(english, 'Read {what} aloud {n} times', 'what', { n: 2 })).toEqual(['Read ', ' aloud 2 times']);
  });

  it('finds the texts in the sources', () => {
    const source = `{$t('It\\'s on')} {$t("a", { n })} const x = [/* i18n */ 'b']; set('no'); $t(\n  'c'\n)`;
    expect(interfaceTexts(source)).toEqual(["It's on", 'a', 'b', 'c']);
  });
});

describe('a translation of an exercise', () => {
  const payload = { prompt: 'Which?', options: ['one', 'two'], correct: 'two', lang: { prompt: 'en', options: 'en' } };
  const entries = { 'exercises[ex1].prompt': { en: 'Which?', to: 'P' }, 'exercises[ex1].options': { en: ['one', 'two'], to: ['A', 'B'] } };
  const inIt = (p: object, all: object = entries, id = 'ex1') => translated(p, exerciseFields({ type: 'dropdown', payload: p }, `exercises[${id}]`), all as typeof entries, `exercises[${id}]`);

  it('replaces its texts, with the right answer of a drop-down, and leaves the original alone', () => {
    expect(inIt(payload)).toEqual({ ...payload, prompt: 'P', options: ['A', 'B'], correct: 'B' });
    expect(payload.correct).toBe('two');
    expect(inIt(payload, entries, 'ex10')).toBeNull();
  });

  it('is left out as a whole once one of its texts has changed, is new, or has no usable translation', () => {
    const { 'exercises[ex1].options': _, ...noChoices } = entries;
    const hint = { 'exercises[ex1].hint': { en: 'Think.', to: 'H' } };
    expect(inIt({ ...payload, prompt: 'Which one?' })).toBeNull();
    expect(inIt(payload, noChoices)).toBeNull();
    expect(inIt({ ...payload, hint: 'Think.' })).toBeNull();
    expect(inIt({ ...payload, hint: 'Think.' }, { ...entries, ...hint })).toMatchObject({ hint: 'H', options: ['A', 'B'] });
    expect(inIt(payload, { ...entries, 'exercises[ex1].options': { en: ['one', 'two'], to: ['A', 'A'] } })).toBeNull();
    expect(inIt(payload, { ...entries, ...hint })).not.toBeNull(); // of a hint that is gone
  });

  it('is the whole of a table or none of it', () => {
    const table = { headers: ['Word', 'Meaning'], rows: [['ház (house)', 'house'], ['kert', 'garden']], lang: ['hu', 'en'] };
    const headers = { 'blocks[0].headers': { en: table.headers, to: ['Wort', 'Bedeutung'] } };
    const rows = (...to: string[][]) => ({ 'blocks[0].rows': { en: table.rows, to } });
    const german = (all: object) => translated(table, blockFields({ type: 'table', payload: table }, 'blocks[0]'), all as never, 'blocks[0]');
    expect(german({ ...headers, ...rows(['ház (Haus)', 'Haus'], ['kert', 'Garten']) })).toMatchObject({ headers: ['Wort', 'Bedeutung'], rows: [['ház (Haus)', 'Haus'], ['kert', 'Garten']] });
    expect(german(headers)).toBeNull();
    expect(german(rows(['ház (Haus)', 'Haus'], ['kert', 'Garten']))).toBeNull();
    expect(german({ ...headers, ...rows(['ház (Haus)', 'Haus'], ['kert', '']) })).toBeNull();
    expect(german({ ...headers, ...rows(['ház (Haus)', 'Haus']) })).toBeNull();
    expect(german({ ...headers, ...rows(['haz (Haus)', 'Haus'], ['kert', 'Garten']) })).toBeNull();
  });

  it('counts only if it was made from the English there is now', () => {
    expect([usable('New', { en: 'Old', to: 'X' }), usable('New', undefined), usable('New', { en: 'New', to: 'X' })]).toEqual([false, false, true]);
  });

  it('tells the notes in Hungarian from the Hungarian', () => {
    expect(notes('ház (house), kert (garden)')).toEqual(['ház ', '(house)', ', kert ', '(garden)', '']);
    expect(notes('Egyetértek (veled).')).toEqual(['Egyetértek (veled).']);
    expect(notes('(1) ház')).toEqual(['(1) ház']);
  });

  it('keeps the Hungarian in brackets of the lessons as it is', () => {
    const fields = wanted();
    const rows = (block: number) => fields.get('lessons/a1-greetings')!.find((f) => f.path === `blocks[${block}].rows`)!;
    for (const [{ en, hu }, word] of [[rows(0), 'kívánok'], [rows(1), 'szépen']] as const) {
      expect(JSON.stringify(en)).toContain(`(${word})`);
      expect(mistakes(en, en, hu)).toEqual([]);
      expect(mistakes(en, JSON.parse(JSON.stringify(en).replaceAll(`(${word})`, '(X)')), hu).join(), word).toContain('the Hungarian of');
    }
    // Review, exercise 7: what the answer is made with. Nothing in it to translate, and a translation of it is not used.
    expect(fields.get('lessons/a1-review')!.map((f) => f.path).filter((p) => p.startsWith('exercises[ex7]'))).toEqual(['exercises[ex7].instruction', 'exercises[ex7].translation']);
    expect(mistakes('(Anna, magyar)', '(Anna, Ungarin)', () => true)).toHaveLength(1);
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
  // What is missing or out of date is shown in English and only reported, so that nobody needs German to correct a lesson.
  it.each(languages())('%s has no mistakes', (lang) => expect(check(lang, wanted()).errors).toEqual([]));

  it('says so when a lesson has no translation', async () => {
    expect(await contentTexts('de', 'lessons', 'a2-modal-verbs')).toBeNull();
    expect(await contentTexts('de', 'lessons', 'a1-numbers')).not.toBeNull();
  });

  it('says of each part of a lesson what it is in', async () => {
    const texts = (await contentTexts('de', 'lessons', 'a1-numbers'))!;
    const plain = { type: 'prose', position: 0, payload: { text: 'Never translated.' } };
    expect(texts.blocks([plain])).toEqual([plain]); // no textLang
    expect(texts.list('objectives', ['Never translated.'])).toEqual({ texts: ['Never translated.'] });
  });
});

describe('what a German page gets from the server', () => {
  it('has the length of a password in German, with its number', async () => {
    const t = await translatorFor('de');
    expect(passwordError('x', t)).toBe(`Nimm mindestens ${PASSWORD_MIN} Zeichen.`);
    expect(passwordError('x'.repeat(5000), t)).toMatch(/^Nimm höchstens \d+ Zeichen\.$/);
    expect(passwordError('x')).toBe(`Use at least ${PASSWORD_MIN} characters.`);
  });

  it('has the names of skills in German, for the start page', async () => {
    expect((await courseTexts('de'))('skills[vowel-harmony].name', 'Vowel harmony')).toEqual({ text: 'Vokalharmonie', textLang: 'de' });
    expect((await courseTexts('en'))('skills[vowel-harmony].name', 'Vowel harmony')).toEqual({ text: 'Vowel harmony' });
  });
});

describe('the language that goes with a page', () => {
  it('is sent when the browser asks for data only, and to a reader of English without a text', async () => {
    const page = (lang: string, isDataRequest: boolean) => pageLanguage({ locals: { lang }, isDataRequest } as never);
    expect(await page('de', false)).toEqual({});
    expect(await page('de', true)).toMatchObject({ lang: 'de', messages: { Learn: 'Lernen' } });
    expect(await page('en', true)).toEqual({ lang: 'en', messages: undefined }); // in place of the layout's German
  });

  it('is the only one that lesson titles come in, beside English', async () => {
    const lesson = { id: 'a1-numbers', title: 'Numbers 0–100' };
    const course = (await courseTexts('de'))('lessons[a1-numbers].title', lesson.title);
    expect(await titlesOf(lesson, 'en')).toEqual({ en: lesson.title });
    expect(await titlesOf(lesson, 'de')).toEqual({ en: lesson.title, de: course.textLang ? course.text : null });
    expect(await titlesOf({ id: 'a2-modal-verbs', title: 'x' }, 'de')).toEqual({ en: 'x', de: null });
  });
});

describe('the choice of a visitor', () => {
  const cookies = (lang?: string) => ({ get: () => lang }) as unknown as Cookies;
  it('is what the cookie says, if there is such a language', async () => {
    expect(languageChoice).toEqual([{ id: 'en', name: 'English' }, { id: 'de', name: 'Deutsch' }]);
    expect([await chosenLanguage(undefined, cookies('de')), await chosenLanguage(undefined, cookies('../en')), await chosenLanguage(undefined, cookies())]).toEqual(['de', 'en', 'en']);
  });
});
