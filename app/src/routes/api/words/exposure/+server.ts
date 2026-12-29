import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { bounded, wordRequest } from '#lib/server/words/request.ts';
import { recordExposure } from '#lib/server/words/state.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  const { userId, word, senseKey } = await wordRequest(locals, request);
  await bounded(recordExposure(userId, word.id, senseKey));
  return json({ ok: true });
};
