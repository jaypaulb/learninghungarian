import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireReviewer } from '$lib/server/reviews/access';
import { confirmedToday, nextItem, recordReview } from '$lib/server/reviews/queue';

/** The ids passed over, from the address: nothing is stored about a skipped sentence. */
const skipped = (url: URL) =>
  (url.searchParams.get('skip') ?? '')
    .split('.')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31)
    .slice(-200);

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireReviewer(locals.user);
  const skip = skipped(url);
  return { item: await nextItem(skip), skip, confirmedToday: await confirmedToday(user.id) };
};

const MESSAGES = {
  'no-item': 'Ez a mondat közben megváltozott. (This sentence has changed in the meantime.)',
  empty: 'Írja be a javított mondatot vagy egy megjegyzést. (Write the corrected sentence or a note.)',
  bad: 'Nem sikerült menteni a szöveget, mert túl hosszú vagy hibás. (The text could not be saved because it is too long or invalid.)'
};

export const actions: Actions = {
  review: async ({ locals, request, url }) => {
    const user = requireReviewer(locals.user);
    const form = await request.formData();
    const result = await recordReview(user.id, {
      itemId: Number(form.get('item')),
      verdict: String(form.get('verdict')),
      correction: form.get('correction'),
      note: form.get('note')
    });
    if (result !== 'saved') return fail(result === 'no-item' ? 409 : 400, { error: MESSAGES[result] });
    const skip = skipped(url);
    throw redirect(303, skip.length ? `/review-queue?skip=${skip.join('.')}` : '/review-queue');
  }
};
