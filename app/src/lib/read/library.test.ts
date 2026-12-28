import { describe, expect, it } from 'vitest';
import { address, inOrder, matches, readFilters, startHere } from './library';

type Story = Parameters<typeof startHere>[0][number];
const story = (id: string, more: Partial<Story> = {}): Story => ({ id, level: 'A1', series: 'bedtime', position: 1, minutes: 2, finishedAt: null, ...more });
const day = (n: number) => new Date(2026, 0, n);
const filters = (query: string) => readFilters(new URLSearchParams(query));
const none = { level: null, series: null, max: null };

describe('the filters in the address', () => {
  it('reads what it can mean and ignores the rest', () => {
    expect(filters('level=A1&series=bedtime&max=5')).toEqual({ level: 'A1', series: 'bedtime', max: 5 });
    for (const query of ['', 'level=Z9&series=nope&max=abc', 'level=a1&series=toString&max=-1', 'max=0', 'max=121', 'max=1e2', 'max=5.5', 'max=99999999999999999999'])
      expect(filters(query), query).toEqual(none);
  });

  it('keeps the stories that fit all of them', () => {
    const fits = (query: string) => matches(story('a', { minutes: 5 }), filters(query));
    expect([fits(''), fits('level=A1&series=bedtime&max=5')]).toEqual([true, true]);
    expect([fits('level=A2'), fits('series=budapest'), fits('max=4')]).toEqual([false, false, false]);
  });

  it('writes the address of a view', () => {
    expect(address(none)).toBe('/read');
    expect(address({ level: 'A1', series: 'bedtime', max: 5 })).toBe('/read?level=A1&series=bedtime&max=5');
  });
});

describe('start here', () => {
  const shelf = () =>
    inOrder([
      story('b1', { level: 'B1', series: 'classics', position: 3 }),
      story('a-single', { series: 'single' }),
      story('bed2', { position: 2 }),
      story('bed1'),
      story('bed3', { position: 3 }),
      story('pest', { series: 'budapest' })
    ]);
  const chosen = (finished: Record<string, number>) =>
    startHere(shelf().map((s) => ({ ...s, finishedAt: finished[s.id] ? day(finished[s.id]) : null })))?.id ?? null;

  it('is the first story of the lowest level for a learner who has read none', () => {
    expect(shelf().map((s) => s.id)).toEqual(['bed1', 'bed2', 'bed3', 'pest', 'a-single', 'b1']);
    expect(chosen({})).toBe('bed1');
  });

  it('goes on in the series read last, then back to what was left out, then anywhere', () => {
    expect(chosen({ bed1: 1 })).toBe('bed2');
    expect(chosen({ bed1: 1, pest: 2 })).toBe('bed2'); // nothing left in budapest
    expect(chosen({ b1: 1, bed2: 2 })).toBe('bed3');
    expect(chosen({ bed3: 2 })).toBe('bed1');
    expect(chosen({ 'a-single': 1 })).toBe('bed1');
  });

  it('is nothing when all are read', () => {
    expect(chosen({ bed1: 1, bed2: 2, bed3: 3, pest: 4, 'a-single': 5, b1: 6 })).toBeNull();
    expect(startHere([])).toBeNull();
  });
});
