import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireReviewer } from '#lib/server/reviews/access.ts';
import { confirmedToday, lastAnswer, nextItem, recordReview, undoReview } from '#lib/server/reviews/queue.ts';

/** The ids passed over, from the address: nothing is stored about a skipped sentence. */
const skipped = (url: URL) =>
  (url.searchParams.get('skip') ?? '')
    .split('.')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31)
    .slice(-200);

function filter(url: URL) {
  const kind = url.searchParams.get('kind');
  return kind === 'audio' || kind === 'usual' ? kind : undefined;
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireReviewer(locals.user);
  const skip = skipped(url);
  const last = await lastAnswer(user.id);
  const kind = filter(url);
  return {
    item: await nextItem(skip, undefined, kind),
    kind,
    skip,
    confirmedToday: await confirmedToday(user.id),
    last: last && { id: last.id, hu: last.hu, verdict: last.verdict, choice: last.kind === 'usual' ? last.correction ?? 'Right order' : null }
  };
};

const MESSAGES = {
  'no-item': 'Ez a mondat közben megváltozott. (This sentence has changed in the meantime.)',
  stale: 'Erre a mondatra közben más válasz érkezett, ezért a válasza nem lett elmentve. (The answers to this sentence have changed in the meantime, so yours was not saved.)',
  empty: 'Írja be a javított mondatot vagy egy megjegyzést. (Write the corrected sentence or a note.)',
  bad: 'Nem sikerült menteni a szöveget, mert túl hosszú vagy hibás. (The text could not be saved because it is too long or invalid.)'
};

function answer(result: keyof typeof MESSAGES | 'saved' | 'forbidden', url: URL) {
  if (result === 'forbidden') error(403, 'Reviewers only');
  const moved = result === 'no-item' || result === 'stale';
  if (result !== 'saved') return fail(moved ? 409 : 400, { error: MESSAGES[result], moved });
  const skip = skipped(url);
  const kind = filter(url);
  const query = [...(kind ? [`kind=${kind}`] : []), ...(skip.length ? [`skip=${skip.join('.')}`] : [])].join('&');
  redirect(303, `/review-queue${query && `?${query}`}`);
}

async function read({ locals, request }: RequestEvent) {
  return { user: requireReviewer(locals.user), form: await request.formData() };
}

export const actions: Actions = {
  review: async (event) => {
    const { user, form } = await read(event);
    const result = await recordReview(user.id, {
      itemId: Number(form.get('item')),
      state: String(form.get('state')),
      verdict: String(form.get('verdict')),
      correction: form.get('correction'),
      note: form.get('note')
    });
    return answer(result, event.url);
  },
  undo: async (event) => {
    const { user, form } = await read(event);
    return answer(await undoReview(user.id, Number(form.get('id'))), event.url);
  }
};
