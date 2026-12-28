import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { wordOf } from '$lib/server/words/request';
import { wordState } from '$lib/server/words/state';

/** `?entryId=`: whether the signed-in learner has the word in review, or marked it known. */
export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.user) error(401, 'Sign in to keep your words');
  const word = await wordOf(Number(url.searchParams.get('entryId')));
  return json(await wordState(locals.user.id, word.id));
};
