import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { ABOUT_PAGES } from '#lib/exams/about.ts';
import { isTrack } from '#lib/exams/is-track.ts';
import { TRACKS } from '#lib/exams/tracks.ts';
import { topicsOf } from '#lib/server/exams/cultural.ts';

export const load: PageServerLoad = async ({ params }) => {
  const about = ABOUT_PAGES.find((p) => p.slug === params.page);
  if (!about) error(404, 'Not found');
  return { about, study: isTrack(about.slug) && topicsOf(about.slug).length ? TRACKS[about.slug].count : null };
};
