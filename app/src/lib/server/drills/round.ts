import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { DrillItem } from '#lib/drills/types.ts';
import { getDb } from '#lib/server/db/index.ts';
import { attemptLog } from '#lib/server/db/schema.ts';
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

/** The clips of a sound pair item; none for any other item. */
const pairClips = ({ exercise }: DrillItem) => {
  const { oneVoice, audioUrl, secondUrl } = exercise.payload as { oneVoice?: boolean; audioUrl?: string; secondUrl?: string };
  return oneVoice ? [audioUrl, secondUrl].filter((url) => url !== undefined) : [];
};

/**
 * `size` items from the few pairs that may be asked: round them again, with voices drawn anew, until
 * there are enough. No clip is heard in two questions running, and every question comes before any comes again.
 */
async function goRound(drillId: string, first: DrillItem[], size: number): Promise<DrillItem[]> {
  const round: DrillItem[] = [];
  let left = first;
  while (round.length < size) {
    const last = round.length ? pairClips(round[round.length - 1]) : [];
    const next = left.findIndex((item) => !pairClips(item).some((clip) => last.includes(clip)));
    if (next >= 0) {
      round.push(...left.splice(next, 1));
      continue;
    }
    const drawn = shuffle(await drillItems(drillId));
    if (!drawn.length) break; // a confirmation was withdrawn meanwhile
    // The questions still owed, in other voices: with three voices a word, some draw always fits. None owed: all of them again.
    const owed = drawn.filter((item) => left.some((l) => l.ref === item.ref));
    left = owed.length ? owed : drawn;
  }
  return round;
}

/**
 * Up to `size` different items of a drill in random order, first of all those the learner last got
 * wrong. `userId` is null for a visitor. Empty if the drill has nothing to ask. Sound pairs come
 * again until there are `size`.
 */
export async function buildRound(drillId: string, userId: string | null, size = 10): Promise<DrillItem[]> {
  const items = shuffle(await drillItems(drillId));
  const wrong = userId ? await recentlyWrong(userId, drillId) : new Set();
  const preferred = [...items.filter((i) => wrong.has(i.ref)), ...items.filter((i) => !wrong.has(i.ref))];
  const round = shuffle(preferred.slice(0, size));
  return round.some((item) => pairClips(item).length) ? goRound(drillId, round, size) : round;
}
