import { and, eq, lte, ne, sql } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { doneOf, paceLine, today, type Counts, type ExamPlan, type Level, type PlanExam } from '#lib/exams/plan.ts';
import type { Translate } from '#lib/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { examAttempts, exams, examSections, grammarTopics, lessonProgress, lessons, modules, stories, userSettings, userStoryProgress } from '#lib/server/db/schema.ts';
import { getPlacement, type PlacementResult } from '#lib/server/placement.ts';
import { getSetting } from '#lib/server/settings.ts';
import { published } from '#lib/server/stories/stories.ts';
import { fromStart } from '#lib/server/today/current-lesson.ts';

// Where a lesson or a grammar page names no time of its own.
const LESSON_MINUTES = 20;
const GRAMMAR_MINUTES = 10;

const none = { total: 0, done: 0, minutesLeft: 0 };

/** `done` and `minutes` are expressions for one row of the query's table. */
const tally = (done: ReturnType<typeof sql>, minutes: ReturnType<typeof sql>) => ({
  total: sql<number>`count(*)::int`,
  done: sql<number>`(count(*) FILTER (WHERE ${done}))::int`,
  minutesLeft: sql<number>`coalesce(sum(${minutes}) FILTER (WHERE NOT (${done})), 0)::float8`
});

/**
 * What the site has for this goal, counted now, and how much of it this learner has done: published
 * lessons from where Today starts this learner up to the level, stories at the level, grammar pages up to the level (done once their drill
 * has an answer) and the mock papers for this exam. Areas that are switched off count nothing (grammar also needs practice).
 * `placed`: the placement result to count from, for a caller that has read it already.
 */
export async function goalCounts(userId: string, exam: PlanExam, level: Level, placed?: PlacementResult | null): Promise<Counts> {
  const db = getDb();
  if (placed === undefined) placed = await getPlacement(userId);

  const [lessonRow] = await db
    .select(tally(sql`${lessonProgress.status} IS NOT DISTINCT FROM 'completed'`, sql`coalesce(${lessons.estimatedMinutes}, ${LESSON_MINUTES})`))
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .leftJoin(lessonProgress, and(eq(lessonProgress.lessonId, lessons.id), eq(lessonProgress.userId, userId)))
    .where(and(ne(lessons.status, 'draft'), fromStart(placed), lte(modules.tier, level)));

  const [storyRow] = isSwitchedOff('/read')
    ? [none]
    : await db
        .select(tally(sql`${userStoryProgress.finishedAt} IS NOT NULL`, sql`${stories.minutes}`))
        .from(stories)
        .leftJoin(userStoryProgress, and(eq(userStoryProgress.storyId, stories.id), eq(userStoryProgress.userId, userId)))
        .where(and(published, eq(stories.level, level)));

  // The drill that marks a page as done is served and recorded only where practice is on too.
  const [grammarRow] = isSwitchedOff('/grammar') || isSwitchedOff('/practice')
    ? [none]
    : await db
        .select(
          tally(
            sql`EXISTS (SELECT 1 FROM attempt_log a WHERE a.user_id = ${userId} AND a.source = 'drill' AND starts_with(a.ref, 'drill:' || ${grammarTopics.drillId} || ':'))`,
            sql`${GRAMMAR_MINUTES}::int`
          )
        )
        .from(grammarTopics)
        .where(and(eq(grammarTopics.retired, false), ne(grammarTopics.status, 'draft'), lte(grammarTopics.level, level)));

  // Our papers are for the two exams with a track and in the style of ECL: there is none for Origó.
  const [mockRow] =
    exam !== 'origo'
      ? await db
          .select(
            tally(
              sql`EXISTS (SELECT 1 FROM ${examAttempts} a WHERE a.user_id = ${userId} AND a.exam_id = ${exams.id} AND a.finished_at IS NOT NULL)`,
              sql`(SELECT coalesce(sum(s.minutes), 0) FROM ${examSections} s WHERE s.exam_id = ${exams.id})`
            )
          )
          .from(exams)
          .where(and(eq(exams.exam, exam), ne(exams.status, 'draft'), exam === 'ecl' ? eq(exams.level, level) : undefined))
      : [none];

  return { lessons: lessonRow, stories: storyRow, grammar: grammarRow, mocks: mockRow };
}

export const getPlan = (userId: string) => getSetting<ExamPlan | null>(userId, 'examPlan', null);

/**
 * A new starting level changes which lessons count, so the weekly comparison starts again from today.
 * Called after every placement result and safe to call again: it does nothing once the plan is counted
 * from the current level, and it writes only while the plan and the placement result are still the ones
 * it read: a plan changed or removed meanwhile is left alone, and so is one a newer result has to restart.
 */
export async function restartPlan(userId: string): Promise<void> {
  const plan = await getPlan(userId);
  if (!plan) return;
  const placed = await getPlacement(userId);
  const from = placed?.level ?? null;
  if ((plan.from ?? null) === from) return;
  const done = doneOf(await goalCounts(userId, plan.exam, plan.level, placed));
  const next = JSON.stringify({ ...plan, from, start: today(), done } satisfies ExamPlan);
  await getDb()
    .update(userSettings)
    .set({ data: sql`jsonb_set(${userSettings.data}, '{examPlan}', ${next}::jsonb)` })
    .where(
      and(
        eq(userSettings.userId, userId),
        sql`${userSettings.data} -> 'examPlan' = ${JSON.stringify(plan)}::jsonb`,
        sql`${userSettings.data} -> 'placement' ->> 'level' IS NOT DISTINCT FROM ${from}`
      )
    );
}

/** The line of the Today page; null without a plan, after its date, or while the exams are switched off. */
export async function todayPace(userId: string, t: Translate): Promise<string | null> {
  if (isSwitchedOff('/exams')) return null;
  const plan = await getPlan(userId);
  return plan && paceLine(plan, await goalCounts(userId, plan.exam, plan.level), today(), t);
}
