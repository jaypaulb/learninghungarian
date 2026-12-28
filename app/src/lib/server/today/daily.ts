import { eq, max, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { userDaily, users } from '$lib/server/db/schema';
import { ANSWER_MS, LATE_MS, REVIEW_MS } from '$lib/server/habit/activity';
import type { Tx } from '$lib/server/progress/attempt-log';
import type { Segment, Summary } from '$lib/session/session';

const DAY_MS = 864e5;

/** Sorted, and joined where they overlap or touch, so that no moment is in two of them. */
export function union(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const [from, to] of [...segments].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The parts between these two moments. */
export const clip = (segments: Segment[], start: number, end: number): Segment[] =>
  segments.flatMap(([from, to]) => {
    const part: Segment = [Math.max(from, start), Math.min(to, end)];
    return part[1] > part[0] ? [part] : [];
  });

const length = (segments: Segment[]) => segments.reduce((sum, [from, to]) => sum + to - from, 0);

/** What the site itself stored for this learner during these times. The browser's word is not asked. */
async function doneDuring(tx: Tx, userId: string, segments: Segment[]) {
  const list = (i: 0 | 1) => `{${segments.map((s) => new Date(s[i]).toISOString()).join(',')}}`;
  const during = (column: string) =>
    sql`EXISTS (SELECT 1 FROM unnest(${list(0)}::timestamptz[], ${list(1)}::timestamptz[]) AS w(f, t) WHERE ${sql.raw(column)} > w.f AND ${sql.raw(column)} <= w.t)`;
  const { rows } = await tx.execute<{ credit: number; reviews: number; exercises: number; stories: number; words: number }>(sql`
    SELECT
      (SELECT coalesce(sum(CASE a.source WHEN 'review' THEN ${REVIEW_MS}::int ELSE ${ANSWER_MS}::int END), 0)::int FROM attempt_log a
        WHERE a.user_id = ${userId} AND ${during('a.received_at')}
          -- an answer given long before and only sent now (offline) is no part of this time
          AND a.occurred_at > ${new Date((segments[0]?.[0] ?? 0) - LATE_MS).toISOString()}::timestamptz)
      + (SELECT coalesce(sum(t.minutes), 0)::int * 60000 FROM user_story_progress s JOIN stories t ON t.id = s.story_id
        WHERE s.user_id = ${userId} AND ${during('s.finished_at')}) AS credit,
      (SELECT count(*)::int FROM attempt_log a WHERE a.user_id = ${userId} AND a.source = 'review' AND ${during('a.received_at')}) AS reviews,
      (SELECT count(DISTINCT a.exercise_id)::int FROM attempt_log a
        WHERE a.user_id = ${userId} AND a.source IN ('lesson', 'story') AND ${during('a.received_at')}) AS exercises,
      (SELECT count(*)::int FROM user_story_progress s WHERE s.user_id = ${userId} AND ${during('s.finished_at')}) AS stories,
      (SELECT count(*)::int FROM (
        SELECT coalesce(i.entry_id::text, i.id) FROM review_log r
          JOIN attempt_log a ON a.user_id = r.user_id AND a.event_id = r.event_id
          JOIN srs_items i ON i.id = r.srs_item_id
          WHERE r.user_id = ${userId} AND i.kind = 'vocab' AND ${during('a.received_at')}
        UNION SELECT l.entry_id::text FROM user_lemma_state l WHERE l.user_id = ${userId} AND ${during('l.updated_at')}
      ) met) AS words`);
  return rows[0];
}

/**
 * Adds to the day's row what is new in these stretches of a session, all of them since it started, and
 * returns what the whole session comes to. Time already counted, here or in another tab, is not added
 * again. The stretches are the browser's word, so they are cut to the time this server saw pass since it
 * started the session at `startedAt`, and to the last day. With no stretches it records the start.
 */
export async function recordSession(userId: string, segments: Segment[], startedAt: number, now = Date.now()): Promise<Summary> {
  const mine = clip(union(segments), Math.max(startedAt, now - DAY_MS), now);
  return getDb().transaction(async (tx) => {
    // One at a time per learner, as logEvent does.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
    const [{ until }] = await tx.select({ until: max(userDaily.countedUntil) }).from(userDaily).where(eq(userDaily.userId, userId));
    const counted = until?.getTime() ?? 0;
    const today = Math.floor(now / DAY_MS) * DAY_MS;
    for (const start of [today - DAY_MS, today]) {
      const part = clip(mine, start, start + DAY_MS);
      const before = clip(part, 0, counted);
      if (start !== today && length(part) === length(before)) continue; // nothing new for yesterday
      const [all, old] = [await doneDuring(tx, userId, part), await doneDuring(tx, userId, before)];
      const end = part.at(-1)?.[1] ?? 0;
      // What was answered in these stretches is counted already (habit/activity.ts): only the time beyond it is added.
      // shortcut: a report with more answers than time adds nothing, so the day can come to a little more than was spent.
      const more = {
        activeMs: Math.max(0, length(part) - length(before) - (all.credit - old.credit)),
        reviews: all.reviews - old.reviews,
        exercises: all.exercises - old.exercises
      };
      await tx
        .insert(userDaily)
        .values({ userId, day: new Date(start).toISOString().slice(0, 10), ...more, countedUntil: end > counted ? new Date(end) : null })
        .onConflictDoUpdate({
          target: [userDaily.userId, userDaily.day],
          set: {
            activeMs: sql`${userDaily.activeMs} + excluded.active_ms`,
            reviews: sql`${userDaily.reviews} + excluded.reviews`,
            exercises: sql`${userDaily.exercises} + excluded.exercises`,
            countedUntil: sql`greatest(${userDaily.countedUntil}, excluded.counted_until)`
          }
        });
    }
    const { credit: _, ...done } = await doneDuring(tx, userId, mine);
    return { minutes: Math.floor(length(mine) / 60_000), ...done };
  });
}
