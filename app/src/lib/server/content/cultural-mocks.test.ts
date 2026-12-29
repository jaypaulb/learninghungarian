import { describe, expect, it } from 'vitest';
import { EXAM_TOPICS } from '../../../../scripts/content-schema.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const papers = contentTypes.find((t) => t.name === 'exams')!.discover('content', { includeDrafts: false });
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
});
