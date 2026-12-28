import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getDrill } from '$lib/server/drills/hub';
import { buildRound } from '$lib/server/drills/round';

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  depends('drill:round');
  const drill = await getDrill(params.drillId);
  if (!drill) error(404, 'Drill not found');
  return { drill, items: await buildRound(drill.id, locals.user?.id ?? null, drill.sounds ? 20 : 10) };
};
