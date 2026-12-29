import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/reviews/access.ts';
import { answered, askAgain, coverage, estimate, flagged, settle, type Place } from '#lib/server/reviews/coverage.ts';

/** The page on the site that shows a place, if there is one. Stories get theirs with the reader. */
function href({ kind, ownerId, file }: Place): string | null {
  if (kind === 'lesson') return `${file?.endsWith('_assessment.yaml') ? '/assess' : '/learn'}/${ownerId}`;
  const area: Record<string, string> = { grammar: '/grammar', drills: '/practice', audio: '/practice', exams: '/exams', scenarios: '/speak', writing: '/write' };
  if (kind === 'placement') return '/placement';
  return area[kind] ? `${area[kind]}/${ownerId}` : null;
}

export const load: PageServerLoad = async ({ locals, url }) => {
  requireAdmin(locals.user);
  const counts = await coverage();
  const search = (url.searchParams.get('q') ?? '').replaceAll('\0', '').slice(0, 200);
  return {
    ...counts,
    search,
    answered: await answered(search),
    minutesLeft: await estimate(counts.total.remaining),
    flagged: (await flagged()).map((f) => ({ ...f, places: f.places.map((p) => ({ ...p, href: href(p) })) }))
  };
};

export const actions: Actions = {
  again: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const form = await request.formData();
    const hash = String(form.get('hash') ?? '');
    if (!/^[0-9a-f-]{1,64}$/.test(hash)) return fail(400, { error: 'bad form' });
    if (!(await askAgain(hash, String(form.get('state') ?? ''))))
      return fail(409, { error: 'This sentence has been answered again since the page was loaded. Reload the page and look before asking again.' });
    throw redirect(303, '/admin/reviews');
  },
  settle: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const id = Number((await request.formData()).get('id'));
    if (!Number.isInteger(id) || id < 1 || id > 2 ** 31 - 1) return fail(400, { error: 'bad form' });
    await settle(id);
    throw redirect(303, '/admin/reviews');
  }
};
