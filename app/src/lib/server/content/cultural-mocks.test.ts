import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CITIZENSHIP_TOPICS, EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const type = contentTypes.find((t) => t.name === 'exams')!;
const papers = type.discover('content', { includeDrafts: false });
type Mock = { id: string; exam: string; passRule: unknown; sections: { parts: { items: { id: string; points: number }[] }[] }[] };
const items = (mock: Mock) => mock.sections[0].parts[0].items;

// The cultural numbers are the official ones (docs/exams/cultural-knowledge-exam.md); of the citizenship
// numbers only the 60 minutes are (docs/exams/citizenship.md).
describe.each([
  { exam: 'cultural', topics: EXAM_TOPICS, points: 30, minPoints: 16 },
  { exam: 'citizenship', topics: CITIZENSHIP_TOPICS, points: 45, minPoints: 27 }
])('the $exam mocks', ({ exam, topics, points, minPoints }) => {
  const mocks: Mock[] = papers.filter((p: Mock) => p.exam === exam);

  it('are five, all in the same format', () => {
    expect(mocks).toHaveLength(5);
    for (const mock of mocks) {
      expect(mock.sections, mock.id).toMatchObject([{ minutes: 60, points }]);
      expect(mock.passRule, mock.id).toMatchObject([{ minPoints }]);
      expect(items(mock), mock.id).toHaveLength(topics.length * 2);
      expect(items(mock).reduce((n, i) => n + i.points, 0), mock.id).toBe(points);
      for (const topic of topics) expect(items(mock).filter((i) => i.id.startsWith(`${topic}-`)), `${mock.id} ${topic}`).toHaveLength(2);
    }
  });

  it('share no question', () => {
    const ids = mocks.flatMap((m) => items(m).map((i) => i.id));
    expect(new Set(ids).size).toBe(topics.length * 10);
  });
});

it('the oral practice covers both questions of all 20 published pairs', () => {
  const oral: { id: string; goals: string[]; sources: string[] }[] = contentTypes
    .find((t) => t.name === 'scenarios')!
    .discover('content', { includeDrafts: false })
    .filter((s: { id: string }) => s.id.startsWith('citizenship-oral-'));
  for (const { id, goals } of oral) expect(goals, id).toHaveLength(4);
  const pairs = oral.flatMap(({ sources }) => sources[0].match(/pairs (\d+) and (\d+)/)!.slice(1).map(Number));
  expect(pairs.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
});

describe('mocks', () => {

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
