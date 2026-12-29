import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { destinationsFor, isSwitchedOff } from '$lib/features';

const type = contentTypes.find((t) => t.name === 'cultural')!;
const word = (n: number) => ({ hu: `szó${n}`, en: `word ${n}` });
const question = (id: string, change: object = {}) => ({
  id,
  type: 'fill_blank',
  points: 2,
  sources: ['law'],
  explanation: 'Because.',
  payload: { prompt: 'Ez ___.', translation: 'This is ___.', answer: 'az' },
  ...change
});
const questions = (topic: string, first: object = {}) =>
  Array.from({ length: 20 }, (_, i) => question(`${topic}-${String(i + 1).padStart(2, '0')}`, i ? {} : first));
const law = { title: 'The law', url: 'https://example.com/law' };
const topic = (change: { id?: string } & Record<string, unknown> = {}) => ({
  id: 'symbols',
  title: { en: 'T', hu: 'T' },
  version: 1,
  status: 'reviewed',
  words: Array.from({ length: 30 }, (_, i) => word(i)),
  sources: { law },
  questions: questions(change.id ?? 'symbols'),
  ...change
});
/** What the type makes of these files (JSON is YAML too). */
function discover(files: Record<string, object>, includeDrafts = true) {
  const dir = mkdtempSync(join(tmpdir(), 'cultural-'));
  mkdirSync(join(dir, 'cultural'));
  for (const [name, doc] of Object.entries(files)) writeFileSync(join(dir, 'cultural', `${name}.yaml`), JSON.stringify(doc));
  return type.discover(dir, { includeDrafts });
}

describe('the topics of the cultural knowledge exam', () => {
  it('are all six there, checked', () => {
    const topics = type.discover('content', { includeDrafts: false });
    expect(topics.map((t: { id: string }) => t.id).sort()).toEqual([...EXAM_TOPICS].sort());
  });

  it.each([
    ['too few words', { symbols: topic({ words: [word(1)] }) }, /30/],
    ['a wrong file name', { history: topic() }, /must be named symbols.yaml/],
    ['a word in two topics', { history: topic({ id: 'history' }), symbols: topic() }, /"szó0" is in .*history.yaml already/],
    ['too few questions', { symbols: topic({ questions: questions('symbols').slice(1) }) }, /20/],
    ['a question with another id', { symbols: topic({ questions: questions('symbols', { id: 'symbols-21' }) }) }, /must have the id symbols-01/],
    ['a question without a source', { symbols: topic({ questions: questions('symbols', { sources: [] }) }) }, /sources/],
    ['a question with a source that is not listed', { symbols: topic({ questions: questions('symbols', { sources: ['blog'] }) }) }, /symbols-01: no source blog/],
    ['a source no question uses', { symbols: topic({ sources: { law, blog: law } }) }, /source blog is not used/],
    ['a question without its English', { symbols: topic({ questions: questions('symbols', { payload: { prompt: 'Ez ___.', answer: 'az' } }) }) }, /symbols-01: no translation/],
    ['an unbalanced Hungarian mark', { symbols: topic({ questions: questions('symbols', { explanation: 'It is the `Himnusz.' }) }) }, /unbalanced/],
    ['an empty Hungarian mark', { symbols: topic({ questions: questions('symbols', { explanation: 'It is ``.' }) }) }, /marks nothing/],
    ['an unknown topic', { sport: topic({ id: 'sport' }) }, /id/]
  ])('are refused with %s', (_, files, message) => expect(() => discover(files)).toThrow(message));

  it('leave drafts out of a production import', () => {
    const files = { symbols: topic({ status: 'draft' }) };
    expect(discover(files)).toHaveLength(1);
    expect(discover(files, false)).toEqual([]);
  });

  it('are switched on and off with the exams', () => {
    const page = '/exams/cultural-knowledge/symbols';
    expect(isSwitchedOff(page, destinationsFor('exams'))).toBe(false);
    expect(isSwitchedOff(page, destinationsFor('read'))).toBe(true);
  });
});
