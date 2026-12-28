import { and, asc, count, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import { isSwitchedOff } from '$lib/features';
import { startHere } from '$lib/read/library';
import { getDb } from '$lib/server/db';
import { attemptLog, contentBlocks, exerciseProgress, exercises, lessonProgress, lessons, modules } from '$lib/server/db/schema';
import { dueSrsItems } from '$lib/server/progress/record-attempt';
import { levelEstimate } from '$lib/server/progress/skills';
import { getSetting } from '$lib/server/settings';
import { speechAvailable } from '$lib/server/speech/stt';
import { listStories } from '$lib/server/stories/stories';
import type { Step } from '$lib/session/session';
import { currentLesson } from './current-lesson';

// Estimates, in seconds.
const REVIEW = 15;
const EXERCISE = 90;
const BLOCK = 30; // one teaching block of a lesson
const REVIEW_SHARE = 0.4;
const MIN_EXERCISES = 3;
/** Reviews a day, unless the learner's setting `reviewCap` (issue #153) says otherwise. */
const REVIEW_CAP = 30;

/** Those done since midnight UTC, in a session or not. */
async function reviewsToday(userId: string): Promise<number> {
  const [{ done }] = await getDb()
    .select({ done: count() })
    .from(attemptLog)
    .where(and(eq(attemptLog.userId, userId), eq(attemptLog.source, 'review'), gte(attemptLog.occurredAt, new Date(new Date().setUTCHours(0, 0, 0, 0)))));
  return done;
}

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

/** The current lesson, or the first one in course order that has something left to answer. */
async function lessonToDo(userId: string, speech: boolean) {
  const current = await currentLesson(getDb(), userId);
  if (!current) return null;
  const work = await unanswered(userId, current.id, speech);
  if (work.open.length) return { ...current, ...work };
  const [next] = await getDb()
    .select({ id: lessons.id, title: lessons.title })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(
      and(
        ne(lessons.status, 'draft'),
        sql`EXISTS (SELECT 1 FROM exercises e WHERE e.lesson_id = ${lessons.id} AND e.retired_at IS NULL AND (${speech} OR e.type <> 'speaking')
          AND NOT EXISTS (SELECT 1 FROM exercise_progress p WHERE p.exercise_id = e.id AND p.user_id = ${userId}))`
      )
    )
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position))
    .limit(1);
  return next ? { ...next, ...(await unanswered(userId, next.id, speech)) } : null;
}

/** "exercises 6 to 10", or how many and from where if some in between are done. */
function range(numbers: number[]): string {
  const [first, last] = [numbers[0], numbers.at(-1)!];
  if (numbers.length === 1) return `exercise ${first}`;
  if (last - first === numbers.length - 1) return `exercises ${first} to ${last}`;
  return `${numbers.length} exercises, from number ${first}`;
}

/**
 * What matters most for this learner now, in order, within `minutes`: reviews that are due, the next
 * part of the current lesson, a story, and a speaking exercise. What has nothing to offer is left out,
 * and its time goes to what follows.
 */
export async function composeSession(userId: string, minutes = 20): Promise<Step[]> {
  let left = minutes * 60;
  const steps: Step[] = [];
  const add = (seconds: number, step: Omit<Step, 'minutes'>) => {
    steps.push({ ...step, minutes: seconds / 60 });
    left -= seconds;
  };
  const speech = speechAvailable();

  const allowance = Math.max(0, (await getSetting(userId, 'reviewCap', REVIEW_CAP)) - (await reviewsToday(userId)));
  const due = (await dueSrsItems(userId, Math.min(allowance, Math.floor((left * REVIEW_SHARE) / REVIEW)))).rows.length;
  if (due) add(due * REVIEW, { kind: 'review', name: `${due} review${due === 1 ? '' : 's'}`, href: `/review?limit=${due}` });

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
        name: `Lesson: ${lesson.title}, ${blocks ? 'the explanation and ' : ''}${range(numbers)}`,
        href: `/learn/${lesson.id}?from=next`
      });
  }

  if (!isSwitchedOff('/read')) {
    const level = (await levelEstimate(userId)) ?? 'A1';
    // The finished ones stay in the list: they tell which series the learner is in.
    const story = startHere((await listStories(userId)).filter((s) => s.finishedAt || (s.level === level && s.minutes * 60 <= left)));
    if (story) add(story.minutes * 60, { kind: 'story', name: 'Story:', hu: story.title, en: story.titleEn, href: `/read/${story.id}` });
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
    if (phrase) add(EXERCISE, { kind: 'speaking', name: `Speaking: a phrase from ${phrase.title}`, href: `/learn/${phrase.lessonId}#${phrase.id}` });
  }
  return steps;
}
