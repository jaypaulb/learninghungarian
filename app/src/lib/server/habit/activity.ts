/**
 * What counts as activity, for every learner and every day (UTC): an answered exercise is a minute,
 * a review a quarter of one, a finished story its own length. The one place that says so. Each
 * function runs in the transaction that stored what happened, so nothing sent twice counts twice.
 */
import { and, count, eq, gte, lt, sql } from 'drizzle-orm';
import { dayOf, plusDays } from '$lib/habit/days';
import { attemptLog, stories, userDaily } from '$lib/server/db/schema';
import type { EventSource, Tx } from '$lib/server/progress/attempt-log';

export const ANSWER_MS = 60_000;
export const REVIEW_MS = 15_000;
export const answerMs = (source: EventSource) => (source === 'review' ? REVIEW_MS : ANSWER_MS);
/** Sent this long after it was done, it was done without a connection. */
export const LATE_MS = 5 * 60_000;
/** As many answers as a drill's round has (drills/round.ts). */
export const DRILL_ROUND = 10;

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

/** Call after a drill answer is stored: every tenth of one drill in a day completes a round. */
export async function countDrillRound(tx: Tx, userId: string, drillId: string, at: Date) {
  const day = dayOf(at.getTime());
  const [{ n }] = await tx
    .select({ n: count() })
    .from(attemptLog)
    .where(
      and(
        eq(attemptLog.userId, userId),
        eq(attemptLog.source, 'drill'),
        gte(attemptLog.occurredAt, new Date(day)),
        lt(attemptLog.occurredAt, new Date(plusDays(day, 1))),
        sql`starts_with(${attemptLog.ref}, ${`drill:${drillId}:`})`
      )
    );
  if (n % DRILL_ROUND === 0) await addToDay(tx, userId, at, { drills: 1 });
}
