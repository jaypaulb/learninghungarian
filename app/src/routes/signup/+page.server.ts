import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { translatorFor } from '#lib/server/i18n.ts';
import { cleanEmail, passwordError, createUser } from '#lib/server/auth/credentials.ts';
import { newEmailError } from '../../../scripts/email-address.mjs';
import { signedAge, signedTime } from '#lib/server/auth/signed-time.ts';
import { createSession } from '#lib/server/auth/session.ts';
import { tooMany, record } from '#lib/server/auth/rate-limit.ts';
import { isAdminEmail } from '#lib/server/feedback/admin.ts';
import { SIGNUP_MAX_MS, SIGNUP_MIN_MS } from '#lib/signup.ts';

export const load: PageServerLoad = async ({ locals }) => {
  if (locals.user) throw redirect(303, '/learn');
  return { shownAt: await signedTime('signup') };
};

/** A script fills in the field that people cannot see, answers faster than a person can type, or reuses an old form. */
async function isScript(form: FormData): Promise<boolean> {
  const age = await signedAge('signup', String(form.get('shown_at') ?? ''));
  return form.get('subject') !== '' || age === null || age < SIGNUP_MIN_MS || age > SIGNUP_MAX_MS;
}

export const actions: Actions = {
  default: async ({ request, cookies, locals, getClientAddress }) => {
    const form = await request.formData();
    const email = cleanEmail(form.get('email'));
    const password = String(form.get('password') ?? '');
    const ipKey = `signup:${getClientAddress()}`;
    if (tooMany(ipKey, 20, 60 * 60_000)) {
      return fail(429, { email, error: /* i18n */ 'Too many sign-ups from here. Try again in an hour.' });
    }
    const bad = newEmailError(email) ?? passwordError(password, await translatorFor(locals.lang));
    if (bad) return fail(400, { email, error: bad });
    if (await isScript(form)) {
      // A person can end up here too (no scripts yet, a password manager), so say that nothing was made,
      // but not why. The page comes back with a new stamp.
      record(ipKey);
      return fail(400, { email, error: /* i18n */ 'That did not go through. Please try again.' });
    }
    // Admin addresses are never claimable from the form: nothing proves who owns an email.
    if (isAdminEmail(email)) return fail(400, { email, error: /* i18n */ 'That email is already registered. Sign in instead.' });
    record(ipKey);
    const user = await createUser(email, password);
    if (!user) return fail(400, { email, error: /* i18n */ 'That email is already registered. Sign in instead.' });
    await createSession(user.id, cookies, (now) => now.passwordHash === user.passwordHash);
    throw redirect(303, '/learn');
  }
};
