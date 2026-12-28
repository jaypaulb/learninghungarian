import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cleanEmail, emailError, passwordError, createUser } from '$lib/server/auth/credentials';
import { hashPassword } from '$lib/server/auth/password';
import { signedAge, signedTime } from '$lib/server/auth/signed-time';
import { createSession, decoySession } from '$lib/server/auth/session';
import { tooMany, record } from '$lib/server/auth/rate-limit';
import { isAdminEmail } from '$lib/server/feedback/admin';
import { SIGNUP_MIN_MS } from '$lib/signup';

export const load: PageServerLoad = async ({ locals }) => {
  if (locals.user) throw redirect(303, '/learn');
  return { shownAt: await signedTime('signup') };
};

/**
 * A script fills in the field that people cannot see, or answers faster than a person can type.
 * shortcut: a token can be reused and does not expire, add an expiry if scripts start to collect them.
 */
async function isScript(form: FormData): Promise<boolean> {
  const age = await signedAge('signup', String(form.get('shown_at') ?? ''));
  return form.get('subject') !== '' || age === null || age < SIGNUP_MIN_MS;
}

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
    if (await isScript(form)) {
      // Looks and takes as long as a sign-up that worked, so a script learns nothing.
      record(ipKey);
      await hashPassword(password);
      decoySession(cookies);
      throw redirect(303, '/learn');
    }
    // Admin addresses are never claimable from the form: nothing proves who owns an email.
    if (isAdminEmail(email)) return fail(400, { email, error: 'That email is already registered. Sign in instead.' });
    record(ipKey);
    const user = await createUser(email, password);
    if (!user) return fail(400, { email, error: 'That email is already registered. Sign in instead.' });
    await createSession(user.id, cookies);
    throw redirect(303, '/learn');
  }
};
