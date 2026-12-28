import { and, eq, lte, sql } from 'drizzle-orm';
import { userSrsState } from '$lib/server/db/schema';
import { notSetAside } from '$lib/server/progress/schedule-review';
import type { TodayCardSource } from '..';

export default {
  area: 'review',
  order: 20,
  async load(db, userId) {
    const [row] = await db
      .select({ due: sql<number>`count(*)` })
      .from(userSrsState)
      .where(and(eq(userSrsState.userId, userId), lte(userSrsState.dueAt, new Date()), notSetAside(userId, userSrsState.srsItemId)));
    const due = Number(row.due);
    if (due === 0) return null;
    return { title: `${due} word${due === 1 ? '' : 's'} due for review`, action: 'Review now', href: '/review' };
  }
} satisfies TodayCardSource;
