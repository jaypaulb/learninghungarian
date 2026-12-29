import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bounded, wordRequest } from '#lib/server/words/request.ts';
import { addToDeck } from '#lib/server/words/state.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  const { userId, word } = await wordRequest(locals, request);
  if (!word.glosses[0]) error(422, 'We have no meaning for this word, so it cannot be reviewed');
  await bounded(addToDeck(userId, word));
  return json({ ok: true });
};
