import { and, asc, desc, eq, gte, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { getDb } from '#lib/server/db/index.ts';
import { lessonProgress, lessons, modules } from '#lib/server/db/schema.ts';
import { getPlacement, type PlacementResult } from '#lib/server/placement.ts';

type Lesson = { id: string; title: string };

/** The lessons from the learner's starting point (the placement result) on; all of them without one. */
export const fromStart = (placed: PlacementResult | null) => (placed ? gte(modules.tier, placed.level) : undefined);

/** The first published lesson in course order, from the starting point on, that meets `where`. */
export async function firstFromStart(db: ReturnType<typeof getDb>, userId: string, where: SQL): Promise<Lesson | undefined> {
  const [first] = await db
    .select({ id: lessons.id, title: lessons.title })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(and(ne(lessons.status, 'draft'), fromStart(await getPlacement(userId)), where))
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position))
    .limit(1);
  return first;
}

/**
 * The lesson to go on with: the one visited last, if it is not finished; otherwise the last one with
 * answers in it that is not finished (a finished lesson can be visited again, for a speaking exercise);
 * otherwise the first in course order that is not finished. A lesson below the starting point counts
 * only while the learner is in it: visited last, and since the placement test. `started` is false for
 * a learner who has opened no lesson that counts.
 */
export async function currentLesson(db: ReturnType<typeof getDb>, userId: string): Promise<(Lesson & { started: boolean }) | null> {
  const placed = await getPlacement(userId);
  const lastVisited = (where: SQL | undefined) =>
    db
      .select({ id: lessons.id, title: lessons.title, status: lessonProgress.status })
      .from(lessonProgress)
      .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
      .innerJoin(modules, eq(modules.id, lessons.moduleId))
      .where(and(eq(lessonProgress.userId, userId), ne(lessons.status, 'draft'), where))
      .orderBy(desc(lessonProgress.lastVisitedAt))
      .limit(1);
  const [latest] = await lastVisited(placed ? or(fromStart(placed), gte(lessonProgress.lastVisitedAt, new Date(placed.date))) : undefined);
  const [open] =
    latest?.status === 'completed'
      ? await lastVisited(and(fromStart(placed), eq(lessonProgress.status, 'in_progress'), isNotNull(lessonProgress.firstAccuracy)))
      : [latest];
  if (open) return { id: open.id, title: open.title, started: true };
  const first = await firstFromStart(
    db,
    userId,
    sql`${lessons.id} NOT IN (SELECT lesson_id FROM lesson_progress WHERE user_id = ${userId} AND status = 'completed')`
  );
  return first ? { ...first, started: !!latest } : null;
}
