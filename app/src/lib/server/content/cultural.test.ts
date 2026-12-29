import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CITIZENSHIP_TOPICS, EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { destinationsFor, isSwitchedOff } from '#lib/features.ts';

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
function discover(files: Record<string, object>, includeDrafts = true, citizenship: Record<string, object> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cultural-'));
  for (const [exam, docs] of Object.entries({ cultural: files, citizenship })) {
    mkdirSync(join(dir, exam));
    for (const [name, doc] of Object.entries(docs)) writeFileSync(join(dir, exam, `${name}.yaml`), JSON.stringify(doc));
  }
  return type.discover(dir, { includeDrafts });
}

describe('the topics of the exams with a study track', () => {
  it('are all there, checked: six and nine', () => {
    const ids = type.discover('content', { includeDrafts: false }).map((t: { id: string }) => t.id);
    expect(ids.sort()).toEqual([...EXAM_TOPICS, ...CITIZENSHIP_TOPICS].sort());
  });

  it('name only published stories as readers', () => {
    // Two lines of each file: reading every story in full took most of the time a test may take.
    const published = new Set(
      readdirSync('content/stories', { recursive: true, encoding: 'utf8' })
        .filter((f) => !f.startsWith('_') && f.endsWith('.yaml'))
        .map((f) => readFileSync(join('content/stories', f), 'utf8'))
        .filter((story) => /^status: (?!draft$)\w+$/m.test(story))
        .map((story) => story.match(/^id: "?([\w-]+)"?$/m)?.[1])
    );
    const readers = type.discover('content', { includeDrafts: false }).flatMap((t: { readers?: string[] }) => t.readers ?? []);
    expect(readers.length).toBeGreaterThan(0);
    expect(readers.filter((id: string) => !published.has(id))).toEqual([]);
  });

  // What is printed right beside a gap would come twice in the sentence: "a ___" with "a nép", "___-ben" with "1950-ben".
  it('accept no answer to a citizenship question that repeats the word printed beside its gap', () => {
    type Question = { id: string; payload: { prompt: string; answer?: string; accept?: string[]; correct?: string } };
    const topics: { exam: string; questions: Question[] }[] = type.discover('content', { includeDrafts: false });
    const repeats = topics
      .filter((t) => t.exam === 'citizenship')
      .flatMap((t) => t.questions)
      .flatMap(({ id, payload: { prompt, answer, accept = [], correct } }) => {
        const [before, after] = prompt.toLowerCase().split('___');
        if (after === undefined) return [];
        const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];
        const left = before.match(/([\p{L}\p{N}]+)[\s„"]*$/u)?.[1];
        const right = after.match(/^\s*([\p{L}\p{N}]+)/u)?.[1];
        const ending = after.match(/^-(\p{L}+)/u)?.[1];
        return [answer, correct, ...accept]
          .filter((given) => given !== undefined)
          .filter((given) => {
            const own = words(given.toLowerCase());
            return own[0] === left || own.at(-1) === (ending ?? right) || (ending && own.at(-1)!.endsWith(ending));
          })
          .map((given) => `${id}: ${given}`);
      });
    expect(repeats).toEqual([]);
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

  it('of the two exams share a word if it means the same, and keep to their own folder', () => {
    const europe = (words = topic().words) => ({ europe: topic({ id: 'europe', words, readers: ['story-x'] }) });
    expect(discover({ symbols: topic() }, true, europe())).toHaveLength(2);
    expect(() => discover({ symbols: topic() }, true, europe([{ hu: 'szó0', en: 'other' }, ...topic().words.slice(1)]))).toThrow(/"szó0" is "word 0" in/);
    const again = { ...europe(), emblems: topic({ id: 'emblems' }) };
    expect(() => discover({ symbols: topic() }, true, again)).toThrow(/"szó0" is in .*emblems.yaml already/);
    expect(() => discover(europe())).toThrow(/europe is not a topic of this exam/);
    expect(() => discover({}, true, { symbols: topic() })).toThrow(/symbols is not a topic of this exam/);
  });

  it('import a word of both exams as one card', async () => {
    const ids: unknown[] = [];
    const topics = discover({ symbols: topic() }, true, { europe: topic({ id: 'europe' }) });
    await type.importAll({ query: async (_: string, [id]: unknown[]) => void ids.push(id) } as never, topics);
    expect(ids).toHaveLength(30);
  });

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
