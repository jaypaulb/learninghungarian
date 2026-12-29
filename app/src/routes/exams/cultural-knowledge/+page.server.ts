import type { PageServerLoad } from './$types';
import { TOPICS, topicReaders } from '$lib/server/exams/cultural';

export const load: PageServerLoad = async ({ locals }) => {
  const readers = await topicReaders(locals.user?.id);
  return { topics: TOPICS.map(({ id, title, words }) => ({ id, title, words: words.length, readers: readers.get(id) ?? [] })) };
};
