import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cleanEmail, findByEmail } from '#lib/server/auth/credentials.ts';
import { useRecoveryCode } from '#lib/server/auth/recovery-codes.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { createSession, grantProof } from '#lib/server/auth/session.ts';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.user) throw redirect(303, '/learn');
};

export const actions: Actions = {
  default: async ({ request, cookies, getClientAddress }) => {
    const form = await request.formData();
    const email = cleanEmail(form.get('email'));
    // Not the keys of the password form: someone who has just failed there needs this one.
    const keys = [`recovery:ip:${getClientAddress()}`, `recovery:email:${email}`];
    if (keys.some((k) => tooMany(k))) {
      return fail(429, { email, error: /* i18n */ 'Too many attempts. Wait 15 minutes and try again.' });
    }
    keys.forEach(record); // before the check, because each try costs eight hashes
    const user = await findByEmail(email);
    const ok =
      (await useRecoveryCode(user?.id, String(form.get('code') ?? ''))) &&
      user &&
      // a reset always changes this, and removes the codes
      (await createSession(user.id, cookies, (now) => now.passwordHash === user.passwordHash));
    if (!ok) {
      return fail(400, { email, error: /* i18n */ 'Email or recovery code is not right, or the code was used before.' });
    }
    await grantProof('new_password', cookies);
    throw redirect(303, '/account/password');
  }
};
