import { expect, test } from 'vitest';
import { addDays, isDate, paceLine, schedule, type Counts, type ExamPlan } from './plan';

const none = { total: 0, done: 0, minutesLeft: 0 };
const counts = (lessons: number, done = 0): Counts => ({
  lessons: { total: lessons, done, minutesLeft: (lessons - done) * 20 },
  stories: none,
  grammar: none,
  mocks: none
});
/** The same with a mock to sit, which keeps the last two weeks for it. */
const withMock = (lessons: number, done = 0): Counts => ({ ...counts(lessons, done), mocks: { total: 1, done: 0, minutesLeft: 180 } });
const START = '2027-01-04';
const DATE = addDays(START, 84); // ten weeks of study, then two for mocks

test('a fixed amount left is spread over ten weeks, with the last two for mocks', () => {
  const c = { ...counts(25, 5), mocks: { total: 2, done: 0, minutesLeft: 240 } };
  const { weeks, perDay, tight } = schedule(c, START, DATE);
  expect(weeks.map((w) => w.counts.lessons)).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 0, 0]);
  expect(weeks.map((w) => w.counts.mocks)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
  expect(weeks[10].from).toBe(addDays(START, 70));
  expect(perDay).toBe(18); // 240 mock minutes over 14 days; the lessons are 400 over 70
  expect(tight).toBe(false);
});

test('every item is planned once when the weeks do not divide evenly', () => {
  for (const [items, days] of [[7, 100], [53, 33], [3, 9], [1, 1]]) {
    const { weeks } = schedule(counts(items), START, addDays(START, days));
    expect(weeks.reduce((sum, w) => sum + w.counts.lessons, 0)).toBe(items);
  }
});

test('more than 60 minutes a day is tight, and the date it offers is not', () => {
  const c = { ...counts(200), mocks: { total: 6, done: 0, minutesLeft: 1080 } };
  const tight = schedule(c, START, addDays(START, 30));
  expect(tight.tight).toBe(true);
  expect(tight.perDay).toBeGreaterThan(60);
  const later = schedule(c, START, tight.earliest);
  expect(later.tight).toBe(false);
  expect(schedule(c, START, addDays(tight.earliest, -1)).tight).toBe(true);
});

const plan: ExamPlan = { exam: 'ecl', level: 'B2', date: DATE, start: START, from: null, done: { lessons: 0, stories: 0, grammar: 0, mocks: 0 } };

test('the pace line', () => {
  const at = (days: number, done: number) => paceLine(plan, withMock(20, done), addDays(START, days));
  expect(at(6, 0)).toBe('On pace for 29 March'); // the first week is not over
  expect(at(14, 4)).toBe('On pace for 29 March');
  expect(at(14, 9)).toBe('On pace for 29 March'); // ahead is on pace
  expect(at(14, 2)).toBe('About two lessons behind for 29 March');
  expect(at(14, 3)).toBe('About one lesson behind for 29 March');
  expect(at(84, 0)).toBeNull(); // the exam day
});

test('content that arrives later is part of the plan', () => {
  expect(paceLine(plan, withMock(40, 4), addDays(START, 14))).toBe('About four lessons behind for 29 March');
});

test('no days are kept for mock exams when none is left', () => {
  const c = counts(30); // 600 minutes
  expect(schedule(c, START, addDays(START, 15)).perDay).toBe(40);
  expect(schedule(c, START, addDays(START, 14)).perDay).toBe(43);
  expect(schedule(c, START, addDays(START, 5)).earliest).toBe(addDays(START, 10));
  const sat = { ...c, mocks: { total: 2, done: 2, minutesLeft: 0 } };
  expect(schedule(sat, START, addDays(START, 15)).perDay).toBe(40);
  // The pace line spreads over all the days too: half of them over, half of the lessons due.
  expect(paceLine({ ...plan, date: addDays(START, 28) }, sat, addDays(START, 14))).toContain('About 15 lessons behind');
});

test('the week list and the pace line agree', () => {
  const short: ExamPlan = { ...plan, date: addDays(START, 14) };
  const first = schedule(counts(3), START, short.date).weeks[0].counts.lessons;
  expect(paceLine(short, counts(3, first), addDays(START, 7))).toMatch(/^On pace/);
  expect(paceLine(short, counts(3, first - 1), addDays(START, 7))).toMatch(/^About one lesson behind/);
});

test('a starting count for something no longer counted is not owed', () => {
  const saved: ExamPlan = { ...plan, done: { ...plan.done, grammar: 5 } };
  expect(paceLine(saved, counts(0), addDays(START, 14))).toMatch(/^On pace/);
});

test('isDate takes only real days', () => {
  expect(isDate('2027-02-28')).toBe(true);
  for (const s of ['2027-02-30', '2027-2-3', '', 'tomorrow', '2027-13-01']) expect(isDate(s), s).toBe(false);
});
