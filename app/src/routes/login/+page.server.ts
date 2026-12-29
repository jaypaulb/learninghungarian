import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cleanEmail } from '#lib/server/auth/credentials.ts';
import { findByEmail } from '#lib/server/auth/credentials.ts';
import { verifyPassword } from '#lib/server/auth/password.ts';
import { createSession } from '#lib/server/auth/session.ts';
import { tooMany, record, unrecord } from '#lib/server/auth/rate-limit.ts';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.user) throw redirect(303, '/learn');
};

export const actions: Actions = {
  default: async ({ request, cookies, getClientAddress }) => {
    const form = await request.formData();
    const email = cleanEmail(form.get('email'));
    const password = String(form.get('password') ?? '');
    const keys = [`login:ip:${getClientAddress()}`, `login:email:${email}`];
    if (keys.some((k) => tooMany(k))) {
      return fail(429, { email, error: /* i18n */ 'Too many attempts. Wait 15 minutes and try again.' });
    }
    keys.forEach(record); // before the check, or a burst of guesses would all get past the limit
    const user = await findByEmail(email);
    const ok =
      (await verifyPassword(password, user?.passwordHash ?? null)) &&
      user &&
      (await createSession(user.id, cookies, (now) => now.passwordHash === user.passwordHash));
    if (!ok) {
      return fail(400, { email, error: /* i18n */ 'Email or password is not right.' });
    }
    keys.forEach(unrecord);
    throw redirect(303, '/learn');
  }
};
