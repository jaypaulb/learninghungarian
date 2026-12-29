/** The owner's numbers. Counts only: no query here selects anything that says who somebody is. */
import { sql } from 'drizzle-orm';
import { dayOf, mondayOf, plusDays } from '#lib/habit/days.ts';
import { getDb } from '#lib/server/db/index.ts';

export const WEEKS = 12;
/** Active again "in days 7 to 13" and "in days 30 to 36" after the day of sign-up: a week from each of these. */
export const RETURN_AFTER = [7, 30] as const;

export type WeekStats = {
  week: string;
  signups: number;
  /** For each of RETURN_AFTER: how many of the sign-ups came back; null until all of them have had the chance. */
  back: (number | null)[];
  medianMinutes: number | null;
  lessons: number;
  stories: number;
  drills: number;
};

export async function ownerStats(now = Date.now()): Promise<WeekStats[]> {
  const db = getDb();
  const today = dayOf(now);
  const first = plusDays(mondayOf(today), -7 * (WEEKS - 1));
  // Days and weeks are UTC, as `user_daily` keeps them.
  const back = (n: number) => sql`count(*) FILTER (WHERE EXISTS (SELECT 1 FROM user_daily d WHERE d.user_id = u.id
    AND d.active_ms > 0 AND d.day BETWEEN u.day + ${n}::int AND u.day + ${n + 6}::int))::int`;
  // shortcut: reads every row of user_daily in the twelve weeks; fine up to some tens of thousands of rows,
  // add an index on `day` when the page gets slow.
  const [accounts, activity] = await Promise.all([
    db.execute<{ week: string; signups: number; back7: number; back30: number }>(sql`
      SELECT to_char(date_trunc('week', u.day), 'YYYY-MM-DD') AS week, count(*)::int AS signups,
        ${back(RETURN_AFTER[0])} AS back7, ${back(RETURN_AFTER[1])} AS back30
      FROM (SELECT id, (created_at AT TIME ZONE 'UTC')::date AS day FROM users) u
      WHERE u.day >= ${first}::date GROUP BY 1`),
    db.execute<{ week: string; median: number | null; lessons: number; stories: number; drills: number }>(sql`
      SELECT to_char(date_trunc('week', day), 'YYYY-MM-DD') AS week,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY active_ms) FILTER (WHERE active_ms > 0) / 60000 AS median,
        sum(lessons)::int AS lessons, sum(stories)::int AS stories, sum(drills)::int AS drills
      FROM user_daily WHERE day >= ${first}::date GROUP BY 1`)
  ]);
  return Array.from({ length: WEEKS }, (_, i) => {
    const week = plusDays(mondayOf(today), -7 * i);
    const a = accounts.rows.find((r) => r.week === week);
    const d = activity.rows.find((r) => r.week === week);
    // The last day of the window of the week's last sign-up must be over.
    const complete = (n: number) => plusDays(week, 6 + n + 6) < today;
    return {
      week,
      signups: a?.signups ?? 0,
      back: RETURN_AFTER.map((n, j) => (a && complete(n) ? [a.back7, a.back30][j] : null)),
      medianMinutes: d?.median == null ? null : Math.round(d.median * 10) / 10,
      lessons: d?.lessons ?? 0,
      stories: d?.stories ?? 0,
      drills: d?.drills ?? 0
    };
  });
}
