import type { PageServerLoad } from './$types';
import { getPlacement, PLACEMENT_ITEMS, publishedLessons } from '$lib/server/placement';

export const load: PageServerLoad = async ({ locals }) => {
  const firstLesson: Record<string, string> = {};
  for (const lesson of await publishedLessons()) firstLesson[lesson.tier] ??= lesson.id;
  return {
    description: 'Know some Hungarian already? A short, free test suggests the level to start the course at.',
    items: PLACEMENT_ITEMS,
    firstLesson,
    saved: locals.user ? await getPlacement(locals.user.id) : null
  };
};
