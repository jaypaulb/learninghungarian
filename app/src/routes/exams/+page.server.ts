import type { PageServerLoad } from './$types';
import { TRACKS, type TrackSlug } from '#lib/exams/tracks.ts';
import { listExams } from '#lib/server/exams/index.ts';
import { topicsOf } from '#lib/server/exams/cultural.ts';

export const load: PageServerLoad = async () => ({
  exams: await listExams(),
  tracks: (Object.keys(TRACKS) as TrackSlug[]).filter((slug) => topicsOf(slug).length)
});
