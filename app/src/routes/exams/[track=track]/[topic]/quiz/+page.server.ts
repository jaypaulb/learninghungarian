import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { findTopic, rightAnswers } from '#lib/server/exams/cultural.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  const topic = findTopic(params.track, params.topic);
  if (!topic) error(404, 'No such topic');
  const right = locals.user ? await rightAnswers(locals.user.id, params.track) : new Set<string>();
  return {
    topic: { id: topic.id, title: topic.title, status: topic.status },
    questions: topic.questions.map((q) => ({ ...q, sources: q.sources.map((key) => topic.sources[key]) })),
    right: topic.questions.map((q) => q.id).filter((id) => right.has(id))
  };
};
