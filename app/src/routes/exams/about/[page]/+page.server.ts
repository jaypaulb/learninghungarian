import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { ABOUT_PAGES } from '$lib/exams/about';

export const load: PageServerLoad = async ({ params }) => {
  const about = ABOUT_PAGES.find((p) => p.slug === params.page);
  if (!about) error(404, 'Not found');
  return { about };
};
