import type { PageServerLoad } from './$types';
import { getDb } from '$lib/server/db';
import { lessonProgress, lessons } from '$lib/server/db/schema';
import { todayCards } from '$lib/server/today';
import { eq, and, sql } from 'drizzle-orm';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) return { user: null, today: null };
  const db = getDb();

  const [{ completed }] = await db
    .select({ completed: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, locals.user.id), eq(lessonProgress.status, 'completed')));

  const [{ total }] = await db.select({ total: sql<number>`count(*)` }).from(lessons);

  return {
    user: { email: locals.user.email },
    today: { cards: await todayCards(locals.user.id), completed: Number(completed), total: Number(total) }
  };
};
