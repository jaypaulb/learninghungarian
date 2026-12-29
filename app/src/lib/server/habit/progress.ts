/** A learner's own numbers: the Today goal and weekly card, and the progress page. */
import { and, asc, eq, gte, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { parse } from 'yaml';
import skillsYaml from '../../../../content/skills.yaml?raw';
import { isSwitchedOff } from '#lib/features.ts';
import { dayOf, habit, mondayOf, plusDays } from '#lib/habit/days.ts';
import { getDb } from '#lib/server/db/index.ts';
import { drills, lessonProgress, lessons, modules, userDaily, userSkillState, userSrsState, userStoryProgress, srsItems, dictEntries } from '#lib/server/db/schema.ts';
import { CAN_DO, getTicks, publishedLessons } from '#lib/server/placement.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import { knownEntryIds } from '#lib/server/words/state.ts';

export const GOALS = [5, 10, 20, 30];
export const getGoal = (userId: string) => getSetting(userId, 'dailyGoalMinutes', 10);

/** The fewest answers for a grammar point to be ranked, as `weakest` in progress/skills.ts. */
const MIN_ATTEMPTS = 5;
const SKILL_NAMES = new Map((parse(skillsYaml) as { id: string; name: string }[]).map((s) => [s.id, s.name]));

/** The days with something done in them; a session that was only started is not one. */
const activeDays = (userId: string) =>
  getDb()
    .select({ day: userDaily.day, ms: userDaily.activeMs, stories: userDaily.stories })
    .from(userDaily)
    .where(and(eq(userDaily.userId, userId), sql`${userDaily.activeMs} > 0`));

const minutes = (rows: { ms: number }[]) => Math.floor(rows.reduce((sum, r) => sum + r.ms, 0) / 60_000);

/**
 * The grammar points with a drill and enough answers to mean something, weakest first. A weak one
 * links to its drill, unless that area is switched off.
 */
export async function grammarPoints(userId: string) {
  const db = getDb();
  const [scores, published] = await Promise.all([
    db
      .select({ tag: userSkillState.tag })
      .from(userSkillState)
      .where(and(eq(userSkillState.userId, userId), gte(userSkillState.attempts, MIN_ATTEMPTS)))
      .orderBy(asc(userSkillState.score), asc(userSkillState.tag)),
    db
      .select({ id: drills.id, skill: drills.skill })
      .from(drills)
      .where(and(ne(drills.status, 'draft'), isNull(drills.retiredAt)))
      .orderBy(asc(drills.level), asc(drills.id))
  ]);
  const linked = !isSwitchedOff('/practice');
  return scores.flatMap(({ tag }) => {
    const drill = published.find((d) => d.skill === tag);
    const name = SKILL_NAMES.get(tag);
    return drill && name ? [{ id: tag, name, href: linked ? `/practice/${drill.id}` : null }] : [];
  });
}

/** How many vocabulary cards were reviewed for the first time from `from` up to `to`, one per word. */
async function newWords(userId: string, from: string, to: string): Promise<number> {
  const { rows } = await getDb().execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM (
      SELECT min(r.reviewed_at) AS first FROM review_log r JOIN srs_items i ON i.id = r.srs_item_id
      WHERE r.user_id = ${userId} AND i.kind = 'vocab'
      GROUP BY coalesce(i.entry_id::text, i.id)
    ) met WHERE first >= ${`${from}T00:00:00Z`}::timestamptz AND first < ${`${to}T00:00:00Z`}::timestamptz`);
  return rows[0].n;
}

/**
 * Last week in numbers, with one thing to do in this one; on the first day of the week that the
 * learner comes, and for the rest of that day. Null when there is nothing to tell.
 */
export async function weekCard(userId: string, today: string) {
  const week = mondayOf(today);
  const seen = await getSetting<{ week: string; day: string } | null>(userId, 'weekCard', null);
  if (seen?.week === week && seen.day !== today) return null;
  // Kept with the day, not as "seen": a link preload or a reload must not use the card up.
  if (seen?.week !== week) await setSetting(userId, 'weekCard', { week, day: today });
  const from = plusDays(week, -7);
  const rows = (await activeDays(userId)).filter((r) => r.day >= from && r.day < week);
  if (!rows.length) return null;
  const [weakest] = await grammarPoints(userId);
  return {
    days: rows.length,
    minutes: minutes(rows),
    words: await newWords(userId, from, week),
    stories: rows.reduce((sum, r) => sum + r.stories, 0),
    suggestion: weakest ?? null
  };
}

/** What Today shows about the habit. */
export async function habitToday(userId: string, now = Date.now()) {
  const today = dayOf(now);
  const [goal, rows, week] = await Promise.all([getGoal(userId), activeDays(userId), weekCard(userId, today)]);
  return {
    goal,
    minutes: minutes(rows.filter((r) => r.day === today)),
    ...habit(rows.map((r) => r.day), today),
    week
  };
}

/** Everything on /progress. */
export async function progressOf(userId: string, now = Date.now()) {
  const db = getDb();
  const today = dayOf(now);
  const [known, inReview, completed, published, finished, rows, points, ticks] = await Promise.all([
    knownEntryIds(userId),
    db
      .selectDistinct({ id: dictEntries.id })
      .from(userSrsState)
      .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
      .innerJoin(dictEntries, eq(dictEntries.id, srsItems.entryId))
      .where(and(eq(userSrsState.userId, userId), isNull(dictEntries.retiredAt))),
    db
      .select({ tier: modules.tier })
      .from(lessonProgress)
      .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
      .innerJoin(modules, eq(modules.id, lessons.moduleId))
      .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.status, 'completed'), ne(lessons.status, 'draft'))),
    publishedLessons(),
    db.$count(userStoryProgress, and(eq(userStoryProgress.userId, userId), isNotNull(userStoryProgress.finishedAt))),
    activeDays(userId),
    grammarPoints(userId),
    getTicks(userId)
  ]);
  const weakest = points.slice(0, 3);
  return {
    words: { known: known.size, learning: inReview.filter((w) => !known.has(w.id)).length },
    levels: [...new Set(published.map((l) => l.tier))].map((level) => ({
      level,
      done: completed.filter((c) => c.tier === level).length,
      of: published.filter((l) => l.tier === level).length
    })),
    stories: finished,
    minutes: { week: minutes(rows.filter((r) => r.day >= mondayOf(today))), total: minutes(rows) },
    ...habit(rows.map((r) => r.day), today),
    // No point is both: the strongest are taken from those that are not among the weakest.
    weakest,
    strongest: points.slice(weakest.length).reverse().slice(0, 3),
    canDo: CAN_DO.flatMap(({ level, statements }) => {
      const ticked = statements.filter((s) => ticks.includes(s.id)).map((s) => s.text);
      return ticked.length ? [{ level, statements: ticked }] : [];
    })
  };
}
