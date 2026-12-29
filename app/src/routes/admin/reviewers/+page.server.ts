import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/reviews/access.ts';
import { listReviewers, setRole } from '#lib/server/reviews/reviewers.ts';

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.user);
  return { reviewers: await listReviewers() };
};

async function change(request: Request, role: 'learner' | 'reviewer') {
  const email = String((await request.formData()).get('email') ?? '').trim();
  if (!(await setRole(email, role))) {
    return fail(400, { email, error: 'There is no account with that address. The person has to sign up first.' });
  }
  return { done: role === 'reviewer' ? `${email} can now review.` : `${email} can no longer review.` };
}

export const actions: Actions = {
  grant: async ({ locals, request }) => {
    requireAdmin(locals.user);
    return change(request, 'reviewer');
  },
  remove: async ({ locals, request }) => {
    requireAdmin(locals.user);
    return change(request, 'learner');
  }
};
