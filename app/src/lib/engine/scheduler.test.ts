import { describe, it, expect } from 'vitest';
import { exerciseTypes } from '../../../scripts/content-schema.mjs';
import { convertFromSm2, NEW_CARD, PRACTISES, ratingFor, schedule, type ReviewRating } from './scheduler';

const DAY = 864e5;
const now = new Date('2026-12-28T10:00:00Z');
const sm2Row = (over: Partial<Parameters<typeof convertFromSm2>[0]> = {}) => ({
  ease: 2.5,
  intervalDays: 6,
  reps: 2,
  lapses: 0,
  dueAt: now,
  ...over
});

describe('ratingFor', () => {
  it('maps answers and self-grades', () => {
    expect(ratingFor('wrong')).toBe(1);
    expect(ratingFor('accent')).toBe(2);
    expect(ratingFor('correct')).toBe(3);
    expect(ratingFor('correct', 'hard')).toBe(2);
    expect(ratingFor('correct', 'easy')).toBe(4);
    expect(ratingFor('wrong', 'easy')).toBe(1); // wrong stays wrong
  });
});

describe('PRACTISES', () => {
  it('lists every exercise type', () => {
    expect(Object.keys(PRACTISES).sort()).toEqual([...exerciseTypes].sort());
  });
  it('knows audio and recognition', () => {
    const having = (value: string) =>
      Object.keys(PRACTISES).filter((type) => Object.values(PRACTISES[type]).includes(value as never));
    expect(having('audio').sort()).toEqual(['listening', 'speaking']);
    expect(having('recognition').sort()).toEqual(['card_flip', 'mcq']);
  });
});

describe('convertFromSm2', () => {
  it('takes stability from the interval and the last review from the due date', () => {
    const card = convertFromSm2(sm2Row({ intervalDays: 15.6, reps: 3, lapses: 1 }));
    expect(card).toMatchObject({ stability: 15.6, fsrsState: 2, intervalDays: 15.6, reps: 3, lapses: 1 });
    expect(card.lastReviewAt).toEqual(new Date(now.getTime() - 15.6 * DAY));
  });

  it.each([
    [2.5, 5],
    [1.3, 9],
    [1.9, 7],
    [3.7, 1],
    [5, 1], // clamped
    [0.5, 10] // clamped
  ])('ease %d is difficulty %d', (ease, difficulty) => {
    expect(convertFromSm2(sm2Row({ ease })).difficulty).toBeCloseTo(difficulty, 5);
  });

  it('treats a row without an interval as a new card, and keeps its lapses', () => {
    const untouched = convertFromSm2(sm2Row({ intervalDays: 0, reps: 0 }));
    expect(untouched).toMatchObject({ stability: 0.5, fsrsState: 0, lastReviewAt: null });
    const lapsed = convertFromSm2(sm2Row({ intervalDays: 0, reps: 0, lapses: 3 }));
    expect(lapsed).toMatchObject({ stability: 0.5, fsrsState: 0, lapses: 3, lastReviewAt: now });
  });

  it('keeps an endless interval within what FSRS accepts', () => {
    const card = convertFromSm2(sm2Row({ intervalDays: 90000, reps: 14 }));
    expect(card.stability).toBe(36500);
    expect(schedule(card, 3, now).card.intervalDays).toBe(365);
  });
});

describe('schedule', () => {
  it('starts a new card with the FSRS-6 defaults', () => {
    const days = ([1, 2, 3, 4] as ReviewRating[]).map((rating) => schedule(NEW_CARD, rating, now).card.intervalDays);
    expect(days).toEqual([0, 1, 2, 8]);
  });

  it('makes a wrong answer due at once and counts the lapse', () => {
    const known = schedule(NEW_CARD, 3, now).card;
    const { card, dueAt } = schedule(known, 1, new Date(now.getTime() + 2 * DAY));
    expect(card).toMatchObject({ intervalDays: 0, reps: 0, lapses: 1, fsrsState: 2 });
    expect(card.stability).toBeLessThan(known.stability);
    expect(dueAt).toEqual(new Date(now.getTime() + 2 * DAY));
    expect(schedule(card, 3, dueAt).card).toMatchObject({ intervalDays: 1, reps: 1, lapses: 1 });
  });

  it('gives a converted card at least its old interval after "good" (up to the ceiling), for any ease, on time or late', () => {
    for (const intervalDays of [1, 6, 15.6, 41.3, 97.3, 365, 3000]) {
      for (const ease of [1.3, 1.9, 2.5, 3.2]) {
        for (const late of [0, 1, 20, 400]) {
          const dueAt = new Date(now.getTime() - late * DAY);
          const next = schedule(convertFromSm2(sm2Row({ intervalDays, ease, dueAt })), 3, now);
          expect(next.card.intervalDays, `${intervalDays} d, ease ${ease}, ${late} d late`).toBeGreaterThanOrEqual(
            Math.min(intervalDays, 365)
          );
        }
      }
    }
  });

  it('never waits longer than a year, and still tracks how well the card is known', () => {
    const mature = convertFromSm2(sm2Row({ intervalDays: 585, reps: 8 }));
    for (const rating of [2, 3, 4] as const) {
      const { card, dueAt } = schedule(mature, rating, now);
      expect(card.intervalDays).toBe(365);
      expect(card.stability).toBeGreaterThan(585);
      expect(dueAt).toEqual(new Date(now.getTime() + 365 * DAY));
    }
  });

  it('does not stretch the interval much for more answers on the same day', () => {
    const once = schedule(NEW_CARD, 3, now).card;
    const often = [1, 2, 3, 4].reduce((card, minutes) => schedule(card, 3, new Date(now.getTime() + minutes * 6e4)).card, once);
    expect(often.intervalDays).toBeLessThanOrEqual(once.intervalDays + 1);
  });
});
