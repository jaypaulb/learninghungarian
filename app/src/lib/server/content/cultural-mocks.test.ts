import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const type = contentTypes.find((t) => t.name === 'exams')!;
const papers = type.discover('content', { includeDrafts: false });
type Mock = { id: string; exam: string; passRule: unknown; sections: { parts: { items: { id: string; points: number }[] }[] }[] };
const mocks: Mock[] = papers.filter((p: Mock) => p.exam === 'cultural');
const items = (mock: Mock) => mock.sections[0].parts[0].items;

describe('the cultural knowledge mocks', () => {
  it('are five', () => expect(mocks).toHaveLength(5));

  // The numbers are the official ones: docs/exams/cultural-knowledge-exam.md.
  it.each(mocks)('$id has the real format', (mock) => {
    expect(mock.sections).toMatchObject([{ minutes: 60, points: 30 }]);
    expect(mock.passRule).toMatchObject([{ minPoints: 16 }]);
    expect(items(mock)).toHaveLength(12);
    expect(items(mock).reduce((n, i) => n + i.points, 0)).toBe(30);
    for (const topic of EXAM_TOPICS) expect(items(mock).filter((i) => i.id.startsWith(`${topic}-`)), topic).toHaveLength(2);
  });

  it('share no question', () => {
    const ids = mocks.flatMap((m) => items(m).map((i) => i.id));
    expect(new Set(ids).size).toBe(60);
  });

  it.each([
    ['citizenship', 'symbols-11', 'cultural'],
    ['cultural', 'europe-11', 'citizenship']
  ])('of the %s exam are refused with the question %s of the other', (exam, question, other) => {
    const dir = mkdtempSync(join(tmpdir(), 'mock-'));
    mkdirSync(join(dir, `exams/${exam}`), { recursive: true });
    mkdirSync(join(dir, other));
    const id = question.slice(0, -3);
    const topic = { ...parse(readFileSync('content/cultural/symbols.yaml', 'utf8')), id };
    topic.questions = topic.questions.map((q: { id: string }) => ({ ...q, id: q.id.replace('symbols', id) }));
    writeFileSync(join(dir, other, `${id}.yaml`), JSON.stringify(topic));
    writeFileSync(join(dir, `exams/${exam}/x.yaml`), JSON.stringify({ exam, sections: [{ id: 'questions', fromBank: [question] }] }));
    expect(() => type.discover(dir, { includeDrafts: true })).toThrow(`no question ${question} in content/${exam}`);
  });

  it('are refused with questions of their own beside those of the bank', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mock-'));
    mkdirSync(join(dir, 'exams/cultural'), { recursive: true });
    writeFileSync(join(dir, 'exams/cultural/x.yaml'), JSON.stringify({ sections: [{ id: 'questions', fromBank: ['symbols-11'], parts: [] }] }));
    expect(() => type.discover(dir, { includeDrafts: true })).toThrow(/x\.yaml: section questions has both fromBank and parts/);
  });
});
