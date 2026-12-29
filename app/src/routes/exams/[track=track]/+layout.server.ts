import { error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { topicsOf } from '#lib/server/exams/cultural.ts';

// A track without a published topic does not exist yet.
export const load: LayoutServerLoad = ({ params }) => {
  if (!topicsOf(params.track).length) error(404, 'Not found');
  return { track: params.track };
};
