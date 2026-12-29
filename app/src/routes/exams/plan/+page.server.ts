import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { addDays, dayName, doneOf, ECL_DATES, isDate, paceLine, PLAN_EXAMS, schedule, today, type ExamPlan, type Level, type PlanExam } from '#lib/exams/plan.ts';
import { getPlan, goalCounts } from '#lib/server/exams/plan.ts';
import { getPlacement } from '#lib/server/placement.ts';
import { setSetting } from '#lib/server/settings.ts';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  const now = today();
  const plan = await getPlan(locals.user.id);
  const counts = plan && (await goalCounts(locals.user.id, plan.exam, plan.level));
  return {
    now,
    plan,
    counts,
    pace: plan && counts ? paceLine(plan, counts, now) : null,
    ahead: plan && counts && plan.date > now ? schedule(counts, now, plan.date) : null,
    eclDates: ECL_DATES.filter((d) => d.date > now)
  };
};

export const actions: Actions = {
  save: async ({ locals, request }) => {
    if (!locals.user) error(401, 'Not signed in');
    const form = await request.formData();
    const field = (name: string) => String(form.get(name) ?? '');
    const exam = field('exam') as PlanExam;
    const level = field('level') as Level;
    const eclDate = exam === 'ecl' ? field('eclDate') : '';
    const date = eclDate || field('date');
    const refuse = (message: string) => fail(400, { message, values: { exam: field('exam'), level: field('level'), date: field('date') } });

    if (!Object.hasOwn(PLAN_EXAMS, exam)) return refuse('Choose an exam.');
    const { name, levels } = PLAN_EXAMS[exam];
    if (!(levels as readonly string[]).includes(level)) return refuse(`For ${name}, choose level ${levels.join(', ')}.`);
    const listed = ECL_DATES.find((d) => d.date === eclDate);
    if (eclDate && !listed?.levels.includes(level)) return refuse(`That ECL date is not for level ${level}.`);
    const now = today();
    if (!isDate(date)) return refuse('Choose a date.');
    if (date <= now || date > addDays(now, 3 * 365)) return refuse(`Choose a date after ${dayName(now)}, at most 1,095 days (three years) ahead.`);

    const from = (await getPlacement(locals.user.id))?.level ?? null;
    const done = doneOf(await goalCounts(locals.user.id, exam, level));
    await setSetting(locals.user.id, 'examPlan', { exam, level, date, start: now, from, done } satisfies ExamPlan);
  },
  remove: async ({ locals }) => {
    if (!locals.user) error(401, 'Not signed in');
    await setSetting(locals.user.id, 'examPlan', null);
  }
};
