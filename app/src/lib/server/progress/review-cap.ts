// The most reviews a learner is asked in a day: the setting `reviewCap`, counted since midnight UTC.
import { and, count, eq, gte } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { attemptLog } from '$lib/server/db/schema';
import { getSetting } from '$lib/server/settings';

export const REVIEW_CAP = 30;
export const MAX_REVIEW_CAP = 500;

/** What the account form sent, or null if it is not a whole number in range. */
export function parseCap(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,3}$/.test(value)) return null;
  return Number(value) <= MAX_REVIEW_CAP ? Number(value) : null;
}

export const getReviewCap = (userId: string) => getSetting<number>(userId, 'reviewCap', REVIEW_CAP);

/** Those done since midnight UTC, in a session or not. */
async function reviewsToday(userId: string): Promise<number> {
  const [{ done }] = await getDb()
    .select({ done: count() })
    .from(attemptLog)
    .where(and(eq(attemptLog.userId, userId), eq(attemptLog.source, 'review'), gte(attemptLog.occurredAt, new Date(new Date().setUTCHours(0, 0, 0, 0)))));
  return done;
}

export const reviewsLeft = async (userId: string) => Math.max(0, (await getReviewCap(userId)) - (await reviewsToday(userId)));
