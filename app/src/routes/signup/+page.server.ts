import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cleanEmail, emailError, passwordError, createUser } from '$lib/server/auth/credentials';
import { createSession } from '$lib/server/auth/session';
import { tooMany, record } from '$lib/server/auth/rate-limit';
import { isAdminEmail } from '$lib/server/feedback/admin';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.user) throw redirect(303, '/learn');
};

export const actions: Actions = {
  default: async ({ request, cookies, getClientAddress }) => {
    const form = await request.formData();
    const email = cleanEmail(form.get('email'));
    const password = String(form.get('password') ?? '');
    const ipKey = `signup:${getClientAddress()}`;
    if (tooMany(ipKey, 20, 60 * 60_000)) {
      return fail(429, { email, error: 'Too many sign-ups from here. Try again in an hour.' });
    }
    const bad = emailError(email) ?? passwordError(password);
    if (bad) return fail(400, { email, error: bad });
    // Admin addresses are never claimable from the form: nothing proves who owns an email.
    if (isAdminEmail(email)) return fail(400, { email, error: 'That email is already registered. Sign in instead.' });
    record(ipKey);
    const user = await createUser(email, password);
    if (!user) return fail(400, { email, error: 'That email is already registered. Sign in instead.' });
    await createSession(user.id, cookies);
    throw redirect(303, '/learn');
  }
};
