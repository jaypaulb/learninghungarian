/** The arithmetic of the study planner (/exams/plan). Dates are UTC days, as `2027-06-12`. */

import { english } from '#lib/translator.ts';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type Level = (typeof LEVELS)[number];

export const PLAN_EXAMS = {
  ecl: { name: 'ECL', levels: ['A2', 'B1', 'B2'] },
  origo: { name: 'Origó', levels: ['B1', 'B2'] },
  cultural: { name: 'Cultural knowledge exam', levels: LEVELS },
  citizenship: { name: 'Citizenship (constitutional basics) exam', levels: LEVELS }
} satisfies Record<string, { name: string; levels: readonly Level[] }>;
export type PlanExam = keyof typeof PLAN_EXAMS;

/** The written ECL dates of docs/exams/ecl.md. */
export const ECL_DATES: { date: string; levels: Level[] }[] = [
  { date: '2027-06-11', levels: ['A2', 'B1'] },
  { date: '2027-06-12', levels: ['B2'] },
  { date: '2027-11-19', levels: ['A2', 'B1'] },
  { date: '2027-11-20', levels: ['B2'] }
];

export const KINDS = ['lessons', 'stories', 'grammar', 'mocks'] as const;
export type Kind = (typeof KINDS)[number];
/** What the site has for a goal, how much of it is done, and the minutes the rest takes. */
export type Counts = Record<Kind, { total: number; done: number; minutesLeft: number }>;

/**
 * What is stored as the learner's setting `examPlan`. `done`: what was already done on `start`.
 * `from`: the starting level (the placement result) the lessons were counted from then, null without one.
 */
export type ExamPlan = { exam: PlanExam; level: Level; date: string; start: string; from: Level | null; done: Record<Kind, number> };

/** What is done now, as a plan stores it. */
export const doneOf = (counts: Counts) => Object.fromEntries(KINDS.map((k) => [k, counts[k].done])) as Record<Kind, number>;

export const TIGHT_MINUTES = 60;
const MOCK_DAYS = 14;

const DAY = 864e5;
// shortcut: days are UTC, so a plan can turn over some hours off the learner's midnight; store a time zone if that matters.
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => today(Date.parse(date) + days * DAY);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** True for a real day written as `2027-06-12`. */
export const isDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && today(Date.parse(s)) === s;

/** "12 June", with the year if it is not this year's or the next twelve months'. */
export function dayName(date: string, from?: string, lang = 'en-GB') {
  const far = from !== undefined && daysBetween(from, date) > 365;
  return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', ...(far && { year: 'numeric' }), timeZone: 'UTC' }).format(Date.parse(date));
}

/**
 * The last two weeks are for mock exams (longer if the mocks would not fit at an hour a day), while any
 * is left to sit. With less time than that, everything shares all the days.
 */
function spans(days: number, mockMinutes: number) {
  const window = mockMinutes ? Math.max(MOCK_DAYS, Math.ceil(mockMinutes / TIGHT_MINUTES)) : 0;
  const mockDays = days > window ? window : 0;
  return { window, mockDays, studyDays: days - mockDays };
}

/** How many of `total` items, spread over `length` days, are planned by the end of `day`. */
const due = (total: number, day: number, length: number) => Math.floor((total * Math.min(Math.max(day, 0), length)) / length);

export type Week = { from: string; counts: Record<Kind, number> };

/** What is left, spread evenly from `from` to the day before `date`, which must be later than `from`. */
export function schedule(counts: Counts, from: string, date: string) {
  const days = daysBetween(from, date);
  const left = (k: Kind) => Math.max(0, counts[k].total - counts[k].done);
  const mockMinutes = counts.mocks.minutesLeft;
  const studyMinutes = counts.lessons.minutesLeft + counts.stories.minutesLeft + counts.grammar.minutesLeft;
  const { window, mockDays, studyDays } = spans(days, mockMinutes);

  const phases: { start: number; length: number; kinds: readonly Kind[] }[] = mockDays
    ? [
        { start: 0, length: studyDays, kinds: ['lessons', 'stories', 'grammar'] },
        { start: studyDays, length: mockDays, kinds: ['mocks'] }
      ]
    : [{ start: 0, length: days, kinds: KINDS }];

  const weeks: Week[] = phases.flatMap(({ start, length, kinds }) =>
    Array.from({ length: Math.ceil(length / 7) }, (_, i) => {
      const counts = { lessons: 0, stories: 0, grammar: 0, mocks: 0 };
      for (const kind of kinds) counts[kind] = due(left(kind), (i + 1) * 7, length) - due(left(kind), i * 7, length);
      return { from: addDays(from, start + i * 7), counts };
    })
  );

  const perDay = Math.ceil(mockDays ? Math.max(studyMinutes / studyDays, mockMinutes / mockDays) : (studyMinutes + mockMinutes) / days);
  const tight = perDay > TIGHT_MINUTES;
  /** The first date at which an hour a day is enough. */
  const earliest = addDays(from, Math.max(1, Math.ceil(studyMinutes / TIGHT_MINUTES)) + window);
  return { weeks, perDay, tight, earliest };
}

const NAMES: Record<Kind, [one: string, many: string]> = {
  lessons: [/* i18n */ 'lesson', /* i18n */ 'lessons'],
  stories: [/* i18n */ 'story', /* i18n */ 'stories'],
  grammar: [/* i18n */ 'grammar page', /* i18n */ 'grammar pages'],
  mocks: [/* i18n */ 'mock exam', /* i18n */ 'mock exams']
};
const WORDS = [/* i18n */ 'no', /* i18n */ 'one', /* i18n */ 'two', /* i18n */ 'three', /* i18n */ 'four', /* i18n */ 'five', /* i18n */ 'six', /* i18n */ 'seven', /* i18n */ 'eight', /* i18n */ 'nine', /* i18n */ 'ten'];
export const named = (n: number, kind: Kind) => `${n} ${NAMES[kind][n === 1 ? 0 : 1]}`;

/**
 * "On pace for 12 June", or "About two lessons behind for 12 June". Compared once a week: with what the
 * plan had in the weeks that are over since it was made. Of several kinds behind, the one with the most
 * minutes is named. Null from the day of the exam on.
 */
export function paceLine(plan: ExamPlan, counts: Counts, now: string, t = english): string | null {
  const days = daysBetween(plan.start, plan.date);
  if (daysBetween(now, plan.date) <= 0) return null;
  const elapsed = daysBetween(plan.start, now);
  const perItem = (k: Kind) => counts[k].minutesLeft / Math.max(1, counts[k].total - counts[k].done);
  const mocks = counts.mocks;
  const { mockDays, studyDays } = spans(days, mocks.total * perItem('mocks'));

  let worst: { kind: Kind; behind: number; minutes: number } | undefined;
  for (const kind of KINDS) {
    const [start, length] = !mockDays ? [0, days] : kind === 'mocks' ? [studyDays, mockDays] : [0, studyDays];
    const day = elapsed - start;
    const weeksOver = day < length ? Math.floor(day / 7) * 7 : length;
    // Never more than there is now: content leaves, and an area that is switched off counts nothing.
    const before = Math.min(plan.done[kind], counts[kind].total);
    const expected = before + due(counts[kind].total - before, weeksOver, length);
    const behind = expected - counts[kind].done;
    const minutes = behind * perItem(kind);
    if (behind > 0 && (!worst || minutes > worst.minutes)) worst = { kind, behind, minutes };
  }
  const date = dayName(plan.date, now, t.lang === 'en' ? undefined : t.lang);
  if (!worst) return t('On pace for {date}', { date });
  const { kind, behind } = worst;
  const number = WORDS[behind] ? t(WORDS[behind]) : behind;
  return t('About {what} behind for {date}', { what: `${number} ${t(NAMES[kind][behind === 1 ? 0 : 1])}`, date });
}
