import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { destinationsFor, isSwitchedOff } from '$lib/features';

const type = contentTypes.find((t) => t.name === 'cultural')!;
const word = (n: number) => ({ hu: `szó${n}`, en: `word ${n}` });
const topic = (change: object = {}) => ({
  id: 'symbols',
  title: { en: 'T', hu: 'T' },
  version: 1,
  status: 'reviewed',
  words: Array.from({ length: 30 }, (_, i) => word(i)),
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
