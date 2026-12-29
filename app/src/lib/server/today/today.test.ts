import { describe, expect, it } from 'vitest';
import { destinationsFor } from '#lib/features.ts';
import { pickSources, type TodayCardSource } from './index';

const source = (area: TodayCardSource['area'], order: number): TodayCardSource => ({ area, order, load: async () => null });
const ids = (sources: Record<string, TodayCardSource>, features = '') =>
  pickSources(sources, destinationsFor(features)).map((s) => s.id);

describe('Today cards', () => {
  it('leaves out cards whose area is switched off', () => {
    const sources = { story: source('read', 5), lesson: source('learn', 10) };
    expect(ids(sources)).toEqual(['lesson']);
    expect(ids(sources, 'read')).toEqual(['story', 'lesson']);
  });

  it('sorts by order, then by id, whatever order the files are found in', () => {
    expect(ids({ b: source('learn', 20), c: source('learn', 10), a: source('review', 20) })).toEqual(['c', 'a', 'b']);
  });
});
