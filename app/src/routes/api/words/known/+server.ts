import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bounded, wordRequest } from '#lib/server/words/request.ts';
import { markKnown } from '#lib/server/words/state.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  const { userId, word, known } = await wordRequest(locals, request);
  if (typeof known !== 'boolean') error(400, '`known` is true or false');
  await bounded(markKnown(userId, word.id, known));
  return json({ ok: true });
};
