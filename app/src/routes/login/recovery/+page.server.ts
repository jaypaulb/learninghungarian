import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cleanEmail, findByEmail } from '$lib/server/auth/credentials';
import { useRecoveryCode } from '$lib/server/auth/recovery-codes';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { createSession } from '$lib/server/auth/session';
import { allowNewPassword } from '$lib/server/auth/new-password';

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
      return fail(429, { email, error: 'Too many attempts. Wait 15 minutes and try again.' });
    }
    keys.forEach(record); // before the check, because each try costs eight hashes
    const user = await findByEmail(email);
    if (!(await useRecoveryCode(user?.id, String(form.get('code') ?? ''))) || !user) {
      return fail(400, { email, error: 'Email or recovery code is not right, or the code was used before.' });
    }
    await createSession(user.id, cookies);
    await allowNewPassword(user.id, cookies);
    throw redirect(303, '/account/password');
  }
};
