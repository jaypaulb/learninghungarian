import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bounded, wordRequest } from '#lib/server/words/request.ts';
import { recordReveal } from '#lib/server/words/state.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  const { userId, word, senseKey, eventId } = await wordRequest(locals, request);
  await bounded(recordReveal(userId, word.id, senseKey, eventId));
  return json({ ok: true });
};
