import type { PageServerLoad } from './$types';
import { listExams } from '$lib/server/exams';
import { TOPICS, topicReaders } from '$lib/server/exams/cultural';

export const load: PageServerLoad = async ({ locals }) => {
  const [readers, exams] = await Promise.all([topicReaders(locals.user?.id), listExams()]);
  return {
    mocks: exams.filter((e) => e.exam === 'cultural').map(({ id, title }) => ({ id, title })),
    topics: TOPICS.map(({ id, title, words }) => ({ id, title, words: words.length, readers: readers.get(id) ?? [] }))
  };
};
