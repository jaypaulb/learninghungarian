import { error, fail, redirect } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { deleteUserById } from '$lib/server/auth/user-repo';
import { endSessionCookie } from '$lib/server/auth/session';
import { listPasskeys, removePasskey } from '$lib/server/auth/passkeys';
import { createRecoveryCodes, unusedRecoveryCodes } from '$lib/server/auth/recovery-codes';
import { record, tooMany } from '$lib/server/auth/rate-limit';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const { id, email, displayName, createdAt } = locals.user;
  return {
    user: { id, email, displayName, createdAt: createdAt.toISOString() },
    passkeys: await listPasskeys(id),
    codesLeft: await unusedRecoveryCodes(id)
  };
};

export const actions: Actions = {
  // GDPR right to erasure: the account, its progress and its sessions are removed.
  delete: async ({ locals, cookies }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    await deleteUserById(locals.user.id); // sessions cascade
    endSessionCookie(cookies);
    throw redirect(303, '/');
  },
  removePasskey: async ({ locals, request }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const id = String((await request.formData()).get('id') ?? '');
    if (!(await removePasskey(locals.user.id, id))) {
      return fail(400, {
        passkeyError: 'This account has no password, so this passkey is the only way to sign in. Add another passkey first.'
      });
    }
  },
  recoveryCodes: async ({ locals }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const key = `recovery-codes:${locals.user.id}`;
    if (tooMany(key)) return fail(429, { codesError: 'Too many new sets of codes. Wait 15 minutes and try again.' });
    record(key);
    return { codes: await createRecoveryCodes(locals.user.id) };
  }
};
