import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { DrillItem } from '$lib/drills/types';
import { getDb } from '$lib/server/db';
import { attemptLog } from '$lib/server/db/schema';
import { drillItems, shuffle } from './items';

const LOOK_BACK_MS = 30 * 864e5;

/** The refs of this drill whose latest answer, within 30 days, was wrong. */
async function recentlyWrong(userId: string, drillId: string): Promise<Set<string | null>> {
  const latest = await getDb()
    .selectDistinctOn([attemptLog.ref], { ref: attemptLog.ref, result: attemptLog.result })
    .from(attemptLog)
    .where(
      and(
        eq(attemptLog.userId, userId),
        eq(attemptLog.source, 'drill'),
        gte(attemptLog.occurredAt, new Date(Date.now() - LOOK_BACK_MS)),
        sql`starts_with(${attemptLog.ref}, ${`drill:${drillId}:`})`
      )
    )
    .orderBy(attemptLog.ref, desc(attemptLog.occurredAt), desc(attemptLog.id));
  return new Set(latest.filter((a) => a.result === 'wrong').map((a) => a.ref));
}

/**
 * Up to `size` different items of a drill in random order, first of all those the learner last got
 * wrong. `userId` is null for a visitor. Empty if the drill has nothing to ask.
 */
export async function buildRound(drillId: string, userId: string | null, size = 10): Promise<DrillItem[]> {
  const items = shuffle(await drillItems(drillId));
  const wrong = userId ? await recentlyWrong(userId, drillId) : new Set();
  const preferred = [...items.filter((i) => wrong.has(i.ref)), ...items.filter((i) => !wrong.has(i.ref))];
  return shuffle(preferred.slice(0, size));
}
