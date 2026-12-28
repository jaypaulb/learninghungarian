import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { dueSrsItems } from '$lib/server/progress/record-attempt';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.user) throw redirect(303, '/login');
  // `?limit=12`: a Today session asks for as many as fit in it.
  const limit = Number(url.searchParams.get('limit'));
  const due = await dueSrsItems(locals.user.id, Number.isInteger(limit) && limit > 0 ? limit : undefined);
  return {
    due: due.rows.map((r) => ({
      srsItemId: r.srs_item_id as string,
      skill: r.skill as string,
      modality: r.modality as string,
      direction: r.direction as string,
      payload: r.payload as { front: string; back: string; audioUrl?: string; oneVoice?: boolean }
    }))
  };
};
