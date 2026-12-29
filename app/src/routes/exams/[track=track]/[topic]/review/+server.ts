import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addTopicWords, findTopic } from '#lib/server/exams/cultural.ts';
import { bounded, jsonBody } from '#lib/server/words/request.ts';

/** `{ cardId }` adds that word of the topic to the learner's review; `{}` adds them all. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
  const topic = findTopic(params.track, params.topic);
  if (!topic) error(404, 'No such topic');
  if (!locals.user) error(401, 'Sign in to keep your words');
  const body = await jsonBody(request);
  if (!body || typeof body !== 'object' || (body.cardId !== undefined && typeof body.cardId !== 'string'))
    error(400, 'expected { cardId?: string }');
  const { id } = locals.user;
  await bounded(
    (async () => {
      if (!(await addTopicWords(id, topic, body.cardId))) error(404, 'This is no longer one of the topic’s words');
    })()
  );
  return json({ ok: true });
};
