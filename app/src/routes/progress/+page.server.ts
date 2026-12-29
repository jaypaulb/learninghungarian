import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { progressOf } from '#lib/server/habit/progress.ts';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) redirect(303, '/login');
  return { progress: await progressOf(locals.user.id) };
};
