import { error } from '@sveltejs/kit';
import { monthBudget } from '#lib/server/ai/budget.ts';
import { callsByJob } from '#lib/server/ai/metering.ts';
import { JOBS, routeFor } from '#lib/server/ai/routes.ts';
import { isAdminEmail } from '#lib/server/feedback/admin.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user || !isAdminEmail(locals.user.email)) throw error(403, 'Admins only');
  const budget = await monthBudget();
  const calls = await callsByJob(budget.month);
  const jobs = JOBS.map((job) => {
    const route = routeFor(job);
    // Never the address or the key.
    return { job, model: route && `${route.provider} · ${route.model}`, calls: calls[job] ?? 0 };
  });
  return { budget, jobs };
};
