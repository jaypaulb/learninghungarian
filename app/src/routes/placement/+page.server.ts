import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getPlacement, PLACEMENT_ITEMS, placementServed, publishedLessons } from '#lib/server/placement.ts';

export const load: PageServerLoad = async ({ locals }) => {
  if (!placementServed) error(404, 'Not found');
  const firstLesson: Record<string, string> = {};
  for (const lesson of await publishedLessons()) firstLesson[lesson.tier] ??= lesson.id;
  return {
    items: PLACEMENT_ITEMS,
    firstLesson,
    saved: locals.user ? await getPlacement(locals.user.id) : null
  };
};
