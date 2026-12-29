import { eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { exerciseProgress, exercises } from '#lib/server/db/schema.ts';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { recordAttemptIn } from './record-attempt';
import type { SelfGrade } from '#lib/engine/scheduler.ts';

export type MergeEvent = { exerciseId: string; result: AnswerClass; eventId: string; occurredAt: Date; selfGraded?: SelfGrade };

/** Whether this account has any answer of its own. Opening a lesson does not count. */
export async function hasProgress(userId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ id: exerciseProgress.exerciseId })
    .from(exerciseProgress)
    .where(eq(exerciseProgress.userId, userId))
    .limit(1);
  return rows.length > 0;
}

/**
 * Record one batch of answers that were given without an account, oldest first, in one transaction.
 * Returns how many were new, or null, having done nothing, if a merge into this account is running.
 * An exercise that no longer exists is left out, so that it cannot block the other answers. So is an
 * answer given after its exercise was retired, in a page that was still open, as in `recordAttempt`.
 */
export async function mergeEvents(userId: string, events: MergeEvent[]): Promise<number | null> {
  // one after another: the order decides first and best results, scores and review dates
  const ordered = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  return getDb().transaction(async (tx) => {
    // tried, not waited for: waiting merges would each hold one of the few database connections
    const { rows } = await tx.execute<{ free: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`merge:${userId}`}, 0)) AS free`
    );
    if (!rows[0].free) return null;
    const known = new Map(
      (
        await tx
          .select({ id: exercises.id, retiredAt: exercises.retiredAt })
          .from(exercises)
          .where(inArray(exercises.id, [...new Set(events.map((e) => e.exerciseId))]))
      ).map((e) => [e.id, e.retiredAt])
    );
    let added = 0;
    for (const { exerciseId, result, ...event } of ordered) {
      const retiredAt = known.get(exerciseId);
      if (retiredAt === undefined || (retiredAt && event.occurredAt >= retiredAt)) continue;
      if (await recordAttemptIn(tx, userId, exerciseId, result, event)) added++;
    }
    return added;
  });
}
