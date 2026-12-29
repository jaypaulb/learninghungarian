/**
 * When a review card comes back (pure). FSRS decides; app/src/lib/server/progress/schedule-review.ts
 * stores the result. No other code may compute a due date.
 *
 * The FSRS-6 model is named on purpose: FSRS-7, the library's default, needs a second stability
 * value that user_srs_state does not hold.
 */
import { Rating } from 'ts-fsrs';
import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from 'ts-fsrs/models/fsrs-6';
import type { AnswerClass } from './validate';

export const LEECH_LAPSES = 8;
const DAY_MS = 864e5;
const TARGET_RETENTION = 0.9;
// Learners work towards an exam: a word not seen for years is as good as dropped.
const MAX_INTERVAL_DAYS = 365;
const model = FSRS6Model.create({
  config: { weights: FSRS6_DEFAULT_WEIGHTS, enableShortTerm: true, numRelearningSteps: 0 }
});

export type ReviewRating = 1 | 2 | 3 | 4; // again, hard, good, easy

/** What a learner says about a card they knew, when it was not simply "I knew it". */
export type SelfGrade = 'hard' | 'easy';

export function ratingFor(result: AnswerClass, selfGraded?: SelfGrade): ReviewRating {
  if (result === 'wrong') return Rating.Again;
  if (result === 'accent' || selfGraded === 'hard') return Rating.Hard;
  return selfGraded === 'easy' ? Rating.Easy : Rating.Good;
}

/**
 * What each exercise type practises. An item without audio gets a text card all the same (see
 * record-attempt.ts). Rows of user_srs_state from before FSRS all say `text`, also
 * those that listening and speaking exercises wrote. They mix both kinds of practice, cannot be
 * separated after the fact, and stay as they are.
 */
export const PRACTISES: Record<string, { modality: 'text' | 'audio'; direction: 'recognition' | 'production' }> = {
  card_flip: { modality: 'text', direction: 'recognition' },
  mcq: { modality: 'text', direction: 'recognition' },
  fill_blank: { modality: 'text', direction: 'production' },
  dropdown: { modality: 'text', direction: 'production' },
  sentence_build: { modality: 'text', direction: 'production' },
  transform: { modality: 'text', direction: 'production' },
  dialogue: { modality: 'text', direction: 'production' },
  listening: { modality: 'audio', direction: 'production' },
  speaking: { modality: 'audio', direction: 'production' }
};

export const CARD_NEW = 0;
export const CARD_REVIEW = 2; // the library's numbers; its learning steps (1 and 3) are not used

export interface CardState {
  stability: number; // days until recall drops to 90%
  difficulty: number; // 1 to 10
  fsrsState: number;
  lastReviewAt: Date | null;
  intervalDays: number;
  reps: number; // successes in a row
  lapses: number; // wrong answers, ever
}

export const NEW_CARD: CardState = {
  stability: 0,
  difficulty: 0,
  fsrsState: CARD_NEW,
  lastReviewAt: null,
  intervalDays: 0,
  reps: 0,
  lapses: 0
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** An SM-2 row as FSRS state. Its due date is not part of this: conversion never moves it. */
export function convertFromSm2(row: {
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  dueAt: Date;
}): CardState {
  return {
    stability: clamp(row.intervalDays, 0.5, model.bounds.sMax),
    difficulty: clamp(5 + ((2.5 - row.ease) * 4) / 1.2, 1, 10), // ease 2.5 is 5, ease 1.3 is 9
    fsrsState: row.reps > 0 ? CARD_REVIEW : CARD_NEW,
    // Without a success or a lapse the card was never reviewed.
    lastReviewAt: row.reps > 0 || row.lapses > 0 ? new Date(row.dueAt.getTime() - row.intervalDays * DAY_MS) : null,
    intervalDays: row.intervalDays,
    reps: row.reps,
    lapses: row.lapses
  };
}

/** FSRS counts whole calendar days (UTC); several reviews on one day are "short-term" reviews. */
const calendarDays = (from: Date, to: Date) =>
  Math.max(0, Math.floor(to.getTime() / DAY_MS) - Math.floor(from.getTime() / DAY_MS));

export function schedule(card: CardState, rating: ReviewRating, now: Date): { card: CardState; dueAt: Date } {
  const { stability, difficulty } = model.step({
    memoryState: card.fsrsState === CARD_NEW ? null : { stability: card.stability, difficulty: card.difficulty },
    rating,
    elapsedDays: card.lastReviewAt ? calendarDays(card.lastReviewAt, now) : 0
  });
  const wrong = rating === Rating.Again;
  // A wrong answer is due again at once, until the learner knows it.
  const intervalDays = wrong ? 0 : Math.min(MAX_INTERVAL_DAYS, model.nextInterval({ stability, difficulty }, TARGET_RETENTION));
  return {
    card: {
      stability,
      difficulty,
      fsrsState: CARD_REVIEW,
      lastReviewAt: now,
      intervalDays,
      reps: wrong ? 0 : card.reps + 1,
      lapses: card.lapses + (wrong ? 1 : 0)
    },
    dueAt: new Date(now.getTime() + intervalDays * DAY_MS)
  };
}
