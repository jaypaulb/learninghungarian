import type { PageServerLoad } from './$types';
import { TRACKS, type TrackSlug } from '$lib/exams/tracks';
import { listExams } from '$lib/server/exams';
import { topicsOf } from '$lib/server/exams/cultural';

export const load: PageServerLoad = async () => ({
  exams: await listExams(),
  tracks: (Object.keys(TRACKS) as TrackSlug[]).filter((slug) => topicsOf(slug).length)
});
