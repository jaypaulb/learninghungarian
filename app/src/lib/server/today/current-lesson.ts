import { and, asc, desc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { getDb } from '$lib/server/db';
import { lessonProgress, lessons, modules } from '$lib/server/db/schema';

type Lesson = { id: string; title: string };

/**
 * The lesson to go on with: the one visited last, if it is not finished; otherwise the last one with
 * answers in it that is not finished (a finished lesson can be visited again, for a speaking exercise);
 * otherwise the first in course order that is not finished. `started` is false for a learner who has
 * opened no lesson yet.
 */
export async function currentLesson(db: ReturnType<typeof getDb>, userId: string): Promise<(Lesson & { started: boolean }) | null> {
  const lastVisited = (where = sql`true`) =>
    db
      .select({ id: lessons.id, title: lessons.title, status: lessonProgress.status })
      .from(lessonProgress)
      .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
      .where(and(eq(lessonProgress.userId, userId), ne(lessons.status, 'draft'), where))
      .orderBy(desc(lessonProgress.lastVisitedAt))
      .limit(1);
  const [latest] = await lastVisited();
  const [open] =
    latest?.status === 'completed'
      ? await lastVisited(and(eq(lessonProgress.status, 'in_progress'), isNotNull(lessonProgress.firstAccuracy)))
      : [latest];
  if (open) return { id: open.id, title: open.title, started: true };
  const [first] = await db
    .select({ id: lessons.id, title: lessons.title })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(
      and(
        ne(lessons.status, 'draft'),
        sql`${lessons.id} NOT IN (SELECT lesson_id FROM lesson_progress WHERE user_id = ${userId} AND status = 'completed')`
      )
    )
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position))
    .limit(1);
  return first ? { ...first, started: !!latest } : null;
}
