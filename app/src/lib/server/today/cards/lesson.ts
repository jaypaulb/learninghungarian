import { desc, eq, sql } from 'drizzle-orm';
import { lessonProgress, lessons } from '$lib/server/db/schema';
import type { TodayCardSource } from '..';

export default {
  area: 'learn',
  order: 10,
  async load(db, userId) {
    const [latest] = await db
      .select({ lessonId: lessonProgress.lessonId, status: lessonProgress.status, title: lessons.title })
      .from(lessonProgress)
      .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
      .where(eq(lessonProgress.userId, userId))
      .orderBy(desc(lessonProgress.lastVisitedAt))
      .limit(1);

    // Next lesson: latest in-progress one, or the first not-yet-completed lesson.
    let next: { id: string; title: string } | null = null;
    if (latest && latest.status === 'in_progress') {
      next = { id: latest.lessonId, title: latest.title };
    } else {
      const [firstOpen] = await db
        .select({ id: lessons.id, title: lessons.title })
        .from(lessons)
        .where(
          sql`${lessons.id} NOT IN (SELECT lesson_id FROM lesson_progress WHERE user_id = ${userId} AND status = 'completed')`
        )
        .orderBy(lessons.position)
        .limit(1);
      if (firstOpen) next = firstOpen;
    }

    return (
      next && {
        title: latest ? 'Continue where you left off' : 'Kezdjük! (Let’s begin!)',
        action: next.title,
        href: `/learn/${next.id}`
      }
    );
  }
} satisfies TodayCardSource;
