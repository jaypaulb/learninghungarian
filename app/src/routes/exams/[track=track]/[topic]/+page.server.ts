import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { findTopic, topicReaders, topicWords } from '#lib/server/exams/cultural.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  const topic = findTopic(params.track, params.topic);
  if (!topic) error(404, 'No such topic');
  const [words, readers] = await Promise.all([topicWords(topic, locals.user?.id), topicReaders(locals.user?.id)]);
  return { topic: { id: topic.id, title: topic.title, status: topic.status }, words, readers: readers.get(topic.id) ?? [] };
};
