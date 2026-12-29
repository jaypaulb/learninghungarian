import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { startHere } from '#lib/read/library.ts';
import { titlesOf } from '#lib/server/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { contentBlocks, exerciseProgress, exercises, lessonProgress, lessons } from '#lib/server/db/schema.ts';
import { dueToday } from '#lib/server/progress/review-cap.ts';
import { levelEstimate } from '#lib/server/progress/skills.ts';
import { speechAvailable } from '#lib/server/speech/stt.ts';
import { listStories } from '#lib/server/stories/stories.ts';
import type { Step, StepName } from '#lib/session/session.ts';
import { currentLesson, firstFromStart } from './current-lesson';

// Estimates, in seconds.
const REVIEW = 15;
const EXERCISE = 90;
const BLOCK = 30; // one teaching block of a lesson
const REVIEW_SHARE = 0.4;
const MIN_EXERCISES = 3;
/** The live exercises of a lesson that this learner has not answered, with their number on the page. */
async function unanswered(userId: string, lessonId: string, speech: boolean) {
  const rows = await getDb()
    .select({ type: exercises.type, answered: exerciseProgress.exerciseId })
    .from(exercises)
    .leftJoin(exerciseProgress, and(eq(exerciseProgress.exerciseId, exercises.id), eq(exerciseProgress.userId, userId)))
    .where(and(eq(exercises.lessonId, lessonId), isNull(exercises.retiredAt)))
    .orderBy(asc(exercises.position));
  return {
    untouched: rows.every((r) => !r.answered),
    open: rows.flatMap((r, i) => (r.answered || (r.type === 'speaking' && !speech) ? [] : [i + 1]))
  };
}

/** The current lesson, or the first one from the starting point that has something left to answer. */
async function lessonToDo(userId: string, speech: boolean) {
  const current = await currentLesson(getDb(), userId);
  if (!current) return null;
  const work = await unanswered(userId, current.id, speech);
  if (work.open.length) return { ...current, ...work };
  const next = await firstFromStart(
    getDb(),
    userId,
    sql`EXISTS (SELECT 1 FROM exercises e WHERE e.lesson_id = ${lessons.id} AND e.retired_at IS NULL AND (${speech} OR e.type <> 'speaking')
      AND NOT EXISTS (SELECT 1 FROM exercise_progress p WHERE p.exercise_id = e.id AND p.user_id = ${userId}))`
  );
  return next ? { ...next, ...(await unanswered(userId, next.id, speech)) } : null;
}

/**
 * What matters most for this learner now, in order, within `minutes`, with titles in `lang`: reviews that are due, the next
 * part of the current lesson, a story, and a speaking exercise. What has nothing to offer is left out,
 * and its time goes to what follows.
 */
export async function composeSession(userId: string, minutes = 20, lang = 'en'): Promise<Step[]> {
  let left = minutes * 60;
  const steps: Step[] = [];
  const add = (seconds: number, step: StepName & { href: string }) => {
    steps.push({ ...step, minutes: seconds / 60 });
    left -= seconds;
  };
  const speech = await speechAvailable();

  const { today } = await dueToday(userId);
  const due = Math.min(today, Math.floor((left * REVIEW_SHARE) / REVIEW));
  if (due) add(due * REVIEW, { kind: 'review', reviews: due, more: due < today, href: `/review?limit=${due}` });

  const lesson = await lessonToDo(userId, speech);
  if (lesson) {
    // With no answer given yet, the explanation comes first.
    const [{ blocks }] = lesson.untouched
      ? await getDb().select({ blocks: count() }).from(contentBlocks).where(eq(contentBlocks.lessonId, lesson.id))
      : [{ blocks: 0 }];
    const reading = blocks * BLOCK;
    const fit = (seconds: number) => Math.floor((seconds - reading) / EXERCISE);
    // The minimum gives way only when it would not fit in the session at all.
    const numbers = lesson.open.slice(0, Math.max(0, fit(left / 2), Math.min(MIN_EXERCISES, fit(left))));
    if (numbers.length)
      add(reading + numbers.length * EXERCISE, {
        kind: 'lesson',
        titles: await titlesOf(lesson, lang),
        explanation: blocks > 0,
        exercises: { n: numbers.length, first: numbers[0], last: numbers.at(-1)! },
        href: `/learn/${lesson.id}?from=next`
      });
  }

  if (!isSwitchedOff('/read')) {
    const level = (await levelEstimate(userId)) ?? 'A1';
    // The finished ones stay in the list: they tell which series the learner is in.
    const story = startHere((await listStories(userId)).filter((s) => s.finishedAt || (s.level === level && s.minutes * 60 <= left)));
    if (story) add(story.minutes * 60, { kind: 'story', hu: story.title, en: story.titleEn, href: `/read/${story.id}` });
  }

  if (speech && left >= EXERCISE) {
    const [phrase] = await getDb()
      .select({ id: exercises.id, lessonId: lessons.id, title: lessons.title })
      .from(exercises)
      .innerJoin(lessons, eq(lessons.id, exercises.lessonId))
      .innerJoin(lessonProgress, and(eq(lessonProgress.lessonId, lessons.id), eq(lessonProgress.userId, userId)))
      .leftJoin(exerciseProgress, and(eq(exerciseProgress.exerciseId, exercises.id), eq(exerciseProgress.userId, userId)))
      .where(and(eq(exercises.type, 'speaking'), isNull(exercises.retiredAt), ne(lessons.status, 'draft'), eq(lessonProgress.status, 'completed')))
      .orderBy(sql`${exerciseProgress.lastAttemptAt} NULLS FIRST`, asc(exercises.id)) // the one said longest ago
      .limit(1);
    if (phrase) add(EXERCISE, { kind: 'speaking', titles: await titlesOf({ id: phrase.lessonId, title: phrase.title }, lang), href: `/learn/${phrase.lessonId}#${phrase.id}` });
  }
  return steps;
}
