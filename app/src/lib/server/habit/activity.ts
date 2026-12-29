/**
 * What counts as activity, for every learner and every day (UTC): an answered exercise is a minute,
 * a review a quarter of one, a finished story its own length. The one place that says so. Each
 * function runs in the transaction that stored what happened, so nothing sent twice counts twice.
 */
import { eq, sql } from 'drizzle-orm';
import { dayOf } from '#lib/habit/days.ts';
import { stories, userDaily } from '#lib/server/db/schema.ts';
import type { EventSource, Tx } from '#lib/server/progress/attempt-log.ts';

export const ANSWER_MS = 60_000;
export const REVIEW_MS = 15_000;
export const answerMs = (source: EventSource) => (source === 'review' ? REVIEW_MS : ANSWER_MS);
type More = { activeMs?: number; lessons?: number; drills?: number; stories?: number };

export async function addToDay(tx: Tx, userId: string, at: Date, { activeMs = 0, lessons = 0, drills = 0, stories = 0 }: More) {
  await tx
    .insert(userDaily)
    .values({ userId, day: dayOf(at.getTime()), activeMs, lessons, drills, stories })
    .onConflictDoUpdate({
      target: [userDaily.userId, userDaily.day],
      set: {
        activeMs: sql`${userDaily.activeMs} + excluded.active_ms`,
        lessons: sql`${userDaily.lessons} + excluded.lessons`,
        drills: sql`${userDaily.drills} + excluded.drills`,
        stories: sql`${userDaily.stories} + excluded.stories`
      }
    });
}

/** A story finished for the first time. */
export async function countStory(tx: Tx, userId: string, storyId: string, at: Date) {
  const [story] = await tx.select({ minutes: stories.minutes }).from(stories).where(eq(stories.id, storyId));
  await addToDay(tx, userId, at, { activeMs: story.minutes * 60_000, stories: 1 });
}
