import { redirect } from '@sveltejs/kit';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  return { aiAvailable: await aiAvailable('tutor_chat') };
};
