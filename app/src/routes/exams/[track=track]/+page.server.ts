import type { PageServerLoad } from './$types';
import { listExams } from '#lib/server/exams/index.ts';
import { TRACKS } from '#lib/exams/tracks.ts';
import { oralPractice, topicReaders, topicsOf } from '#lib/server/exams/cultural.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  const [readers, exams, oral] = await Promise.all([topicReaders(locals.user?.id), listExams(), oralPractice(params.track)]);
  return {
    oral,
    mocks: exams.filter((e) => e.exam === TRACKS[params.track].exam).map(({ id, title }) => ({ id, title })),
    topics: topicsOf(params.track).map(({ id, title, words }) => ({ id, title, words: words.length, readers: readers.get(id) ?? [] }))
  };
};
