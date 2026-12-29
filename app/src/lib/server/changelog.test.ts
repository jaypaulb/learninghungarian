import { expect, it } from 'vitest';
import { isDate } from '#lib/exams/plan.ts';
import { changelog, whatsNew } from './changelog';

it('changelog.yaml has one dated entry per release, newest first', () => {
  expect(changelog.length).toBeGreaterThan(0);
  for (const [i, entry] of changelog.entries()) {
    expect(entry.release).toBe(changelog.length - 1 - i);
    expect(isDate(entry.date)).toBe(true);
    if (i) expect(entry.date <= changelog[i - 1].date).toBe(true);
    expect(entry.title).toMatch(/\S/);
    expect(Array.isArray(entry.points)).toBe(true);
    expect(entry.points.length).toBeGreaterThan(0);
    for (const point of entry.points) expect(point).toMatch(/\S/);
  }
});

it('links the newest release from its UTC date through day seven', () => {
  const entries = [{ ...changelog[0], date: '2026-12-28' }];
  expect(whatsNew(entries, '2026-12-27')).toBeNull();
  expect(whatsNew(entries, '2026-12-28')).toBe(entries[0].release);
  expect(whatsNew(entries, '2027-01-04')).toBe(entries[0].release);
  expect(whatsNew(entries, '2027-01-05')).toBeNull();
  expect(whatsNew([], '2026-12-28')).toBeNull();
});
