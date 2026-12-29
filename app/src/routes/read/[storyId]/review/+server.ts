import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addToReview } from '#lib/server/stories/ending.ts';
import { bounded, jsonBody } from '#lib/server/words/request.ts';

/** `{ cardId }` adds that word or phrase of the story to the learner's review; `{}` adds them all. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Sign in to keep your words');
  const body = await jsonBody(request);
  if (!body || typeof body !== 'object' || (body.cardId !== undefined && typeof body.cardId !== 'string'))
    error(400, 'expected { cardId?: string }');
  const { id } = locals.user;
  await bounded(
    (async () => {
      if (!(await addToReview(id, params.storyId, body.cardId))) error(404, 'This is no longer part of the story');
    })()
  );
  return json({ ok: true });
};
