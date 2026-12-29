import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isAdminEmail } from '#lib/server/feedback/admin.ts';
import { ownerStats } from '#lib/server/habit/stats.ts';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user || !isAdminEmail(locals.user.email)) error(403, 'Admins only');
  return { weeks: await ownerStats() };
};
