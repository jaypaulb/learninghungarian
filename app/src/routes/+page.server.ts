import { today } from '#lib/exams/plan.ts';
import { changelog, whatsNew } from '#lib/server/changelog.ts';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { todayPace } from '#lib/server/exams/plan.ts';
import { lessonProgress, lessons } from '#lib/server/db/schema.ts';
import { courseTexts, pageLanguage, translatorFor } from '#lib/server/i18n.ts';
import { habitToday } from '#lib/server/habit/progress.ts';
import { getSetting, setSetting } from '#lib/server/settings.ts';
import { todayCards } from '#lib/server/today/index.ts';
import { composeSession } from '#lib/server/today/compose.ts';
import { getPlacement } from '#lib/server/placement.ts';
import { LENGTHS } from '#lib/session/session.ts';
import { eq, and, sql } from 'drizzle-orm';

export const load: PageServerLoad = async (event) => {
  const { locals } = event;
  if (!locals.user) return { today: null, latestRelease: null, pace: null, habit: null };
  const db = getDb();

  const [{ completed }] = await db
    .select({ completed: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, locals.user.id), eq(lessonProgress.status, 'completed')));

  const [{ total }] = await db.select({ total: sql<number>`count(*)` }).from(lessons);

  const t = await translatorFor(locals.lang);
  const minutes = await getSetting(locals.user.id, 'sessionMinutes', 20);
  const [cards, steps] = await Promise.all([todayCards(locals.user.id, t), composeSession(locals.user.id, minutes, locals.lang)]);
  const habit = await habitToday(locals.user.id);
  const weak = habit.week?.suggestion;
  const suggestion = weak && { ...(await courseTexts(locals.lang))(`skills[${weak.id}].name`, weak.name), href: weak.href };
  // No lesson to go on with, for a placed learner: everything from that level on is finished.
  const doneFrom = cards.some((card) => card.id === 'lesson') ? undefined : (await getPlacement(locals.user.id))?.level;
  return {
    ...(await pageLanguage(event)),
    pace: await todayPace(locals.user.id, t),
    latestRelease: whatsNew(changelog, today()),
    habit: { ...habit, week: habit.week && { ...habit.week, suggestion } },
    today: { cards, steps, minutes, completed: Number(completed), total: Number(total), doneFrom }
  };
};

export const actions: Actions = {
  minutes: async ({ locals, request }) => {
    if (!locals.user) error(401, 'Not signed in');
    const minutes = Number((await request.formData()).get('minutes'));
    if (!LENGTHS.includes(minutes)) return fail(400);
    await setSetting(locals.user.id, 'sessionMinutes', minutes);
  }
};
