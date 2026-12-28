import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collector, exerciseStrings } from '../../../../scripts/content-strings.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import {
  checkAnswerKeys,
  checkConsistency,
  checkNumerals,
  checkRecognition,
  checkSpelling,
  checkTranslations,
  parseAllowlist,
  words
} from '../../../../scripts/qa-checks.mjs';

const item = (type: string, payload: object, id?: string, file = 'a.yaml') => ({ file, at: 'x', type, id, payload });
const text = (t: string, kind: 'answer' | 'option' = 'answer') => ({ file: 'a.yaml', at: 'x', text: t, kind });

describe('content checks', () => {
  it.each([
    ['tiles that cannot build the answer', 'sentence_build', { words: ['van', 'Itt'], answer: 'Itt volt' }],
    ['a correctIndex outside the options', 'mcq', { options: ['a', 'b'], correctIndex: 2 }],
    ['two options that read the same', 'mcq', { options: ['Ház', 'ház.'], correctIndex: 0 }],
    ['a meaning question with a repeated option', 'listening', { mode: 'meaning', options: ['a', 'a'], correctIndex: 0 }],
    ['a correct that is no option', 'dropdown', { options: ['a', 'b'], correct: 'c' }],
    ['a prompt without a blank', 'fill_blank', { prompt: 'Itt van.', answer: 'van' }],
    ['a prompt with two blanks', 'fill_blank', { prompt: '___ ___', answer: 'van' }]
  ])('reports %s', (_, type, payload) => {
    expect(checkAnswerKeys([item(type, payload)])).toMatchObject([{ severity: 'error', check: 'answer-key' }]);
  });

  it('takes tiles in any order, and warns about a comma', () => {
    expect(checkAnswerKeys([item('sentence_build', { words: ['van.', 'Itt', 'egy ház'], answer: 'Itt egy ház van.' })])).toEqual([]);
    expect(checkAnswerKeys([item('transform', { answer: 'Nem, hanem' })])).toMatchObject([{ severity: 'warning' }]);
  });

  it('reports one srs id with two payloads', () => {
    const a = item('srs', { front: 'ház', back: 'house' }, 'vocab:haz');
    expect(checkConsistency([a, item('srs', { back: 'house', front: 'ház' }, 'vocab:haz', 'b.yaml')])).toEqual([]);
    expect(checkConsistency([a, item('srs', { front: 'ház', back: 'home' }, 'vocab:haz', 'b.yaml')])).toMatchObject([
      { severity: 'error', file: 'b.yaml' }
    ]);
  });

  it('warns about an example without English', () => {
    expect(checkTranslations([item('example', { hungarian: 'Szia!' })])).toMatchObject([{ severity: 'warning' }]);
  });

  it('splits words, without endings, numbers or blanks', () => {
    expect(words('A ház___ban -ben 3-kor e-mailt, BudapestEN ___')).toEqual(['A', 'e-mailt', 'Budapesten']);
  });

  it('reports unknown spellings unless allowlisted, and wants a reason', async () => {
    const spell = async (list: string[]) => ({ unknown: list.filter((w) => w === 'hazz' || w === 'Paul') });
    const allow = parseAllowlist('# names\nPaul # a name\nhazz\n');
    expect(allow.errors).toMatchObject([{ severity: 'error', at: 'line 3' }]);
    expect(await checkSpelling([text('Paul hazz van')], spell, allow.words)).toMatchObject([{ severity: 'error', word: 'hazz' }]);
  });

  it('only warns about a word the dictionary lacks, and tries its lemma first', async () => {
    const known = async (list: string[]) => new Set(list.filter((w) => w === 'könyv' || w === 'van'));
    const lemmas = async () => new Map([['könyvemet', 'könyv']]);
    const strings = [text('könyvemet van blabla')];
    expect(await checkRecognition(strings, known, lemmas)).toMatchObject([{ severity: 'warning', word: 'blabla' }]);
    expect(await checkRecognition(strings, known, null)).toHaveLength(2);
  });

  it('warns about a plural after a numeral, not about possessives or wrong options', async () => {
    const forms = async () => [
      { form: 'házak', tags: ['nominative', 'pl'] },
      { form: 'napjai', tags: ['pl', 'poss-3sg'] },
      { form: 'napjai', tags: ['nominative', 'pl'] }
    ];
    expect(await checkNumerals([text('három házak'), text('25 házak')], forms)).toHaveLength(2);
    expect(await checkNumerals([text('a hét napjai'), text('két házak', 'option'), text('sok házak')], forms)).toEqual([]);
  });

  it('reads an exercise as the learner completes it', () => {
    const c = collector('a.yaml');
    exerciseStrings(c, { type: 'dropdown', payload: { prompt: 'Budapest___ élek. (I live.)', options: ['-en', '-ban'], correct: '-en' } }, 'a');
    exerciseStrings(c, { type: 'dialogue', payload: { gaps: [{ before: 'Jól', answer: 'vagyok', after: ', köszönöm.' }] } }, 'b');
    exerciseStrings(c, { type: 'mcq', payload: { prompt: "'Hány óra?' means:", options: ['What time is it?', 'Which house?'], correctIndex: 0 } }, 'c');
    expect(c.list.map((s) => s.text)).toEqual(['Budapesten élek.', 'Jól vagyok, köszönöm.', 'Hány óra']);
  });

  it('covers every content type, and the content has no structural fault', () => {
    const found = contentTypes.map((type) => ({ type, docs: type.discover('content', { includeDrafts: true }) }));
    for (const { type, docs } of found) expect(type.hungarianStrings?.(docs), type.name).toBeDefined();
    const items = found.flatMap(({ type, docs }) => type.items?.(docs) ?? []);
    expect(items.some((i) => i.file.endsWith('placement.yaml'))).toBe(true);
    expect([...checkAnswerKeys(items), ...checkConsistency(items)].filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('fails the command on a bad key and says when the result is partial', () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-qa-'));
    mkdirSync(join(dir, 'exams'));
    writeFileSync(
      join(dir, 'placement.yaml'),
      'items:\n  - { id: x, type: dropdown, payload: { prompt: "___ van.", options: [Itt, Ott], correct: Hol } }\n'
    );
    const env = { ...process.env, CONTENT_DIR: dir, NLP_BASE_URL: '', DATABASE_URL: '' };
    let out = '';
    try {
      execFileSync('node', ['scripts/content-qa.mjs'], { env, encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      const failed = e as { status: number; stdout: string; stderr: string };
      expect(failed.status).toBe(1);
      out = failed.stdout + failed.stderr;
    }
    expect(out).toContain('"Hol" is not one of the options');
    expect(out).toContain('spelling was NOT checked');
    expect(out).toContain('words and numerals were NOT checked');
  }, 60_000);
});
