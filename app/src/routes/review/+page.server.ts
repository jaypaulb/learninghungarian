import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { bringBack, reviewQueue, setAsideWords } from '#lib/server/progress/review-queue.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.user) throw redirect(303, '/login');
  // `?limit=12`: a Today session asks for as many as fit in it.
  const limit = Number(url.searchParams.get('limit'));
  const { cards, today, waiting, remaining } = await reviewQueue(locals.user.id, Number.isInteger(limit) && limit > 0 ? limit : undefined);
  return { due: cards, today, waiting, remaining, setAside: await setAsideWords(locals.user.id), dictionary: !isSwitchedOff('/dictionary') };
};

export const actions: Actions = {
  retry: async ({ locals, request }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    await bringBack(locals.user.id, String((await request.formData()).get('id') ?? ''));
    throw redirect(303, '/review'); // the word is in the queue again
  }
};
