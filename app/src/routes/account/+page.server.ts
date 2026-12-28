import { error, fail, redirect } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { deleteUserById } from '$lib/server/auth/user-repo';
import { endSessionCookie, grantProof, hasProof } from '$lib/server/auth/session';
import { verifyPassword } from '$lib/server/auth/password';
import { listPasskeys, removePasskey } from '$lib/server/auth/passkeys';
import { createRecoveryCodes, unusedRecoveryCodes } from '$lib/server/auth/recovery-codes';
import { record, tooMany } from '$lib/server/auth/rate-limit';

const CONFIRM_AGAIN = 'That was a while ago. Confirm that it is you again.';

export const load: PageServerLoad = async ({ locals, cookies }) => {
  if (!locals.user) throw redirect(303, '/login');
  const { id, email, displayName, createdAt, passwordHash } = locals.user;
  return {
    user: { id, email, displayName, createdAt: createdAt.toISOString() },
    hasPassword: passwordHash !== null,
    confirmed: await hasProof('confirmed', cookies),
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
  // Before any change to how the account signs in. A passkey does the same at /api/passkeys/confirm.
  confirm: async ({ locals, request, cookies }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const key = `confirm:${locals.user.id}`;
    if (tooMany(key)) return fail(429, { confirmError: 'Too many attempts. Wait 15 minutes and try again.' });
    const password = String((await request.formData()).get('password') ?? '');
    if (!(await verifyPassword(password, locals.user.passwordHash))) {
      record(key);
      return fail(400, { confirmError: 'That password is not right.' });
    }
    await grantProof('confirmed', cookies);
  },
  removePasskey: async ({ locals, request, cookies }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    if (!(await hasProof('confirmed', cookies))) return fail(403, { confirmError: CONFIRM_AGAIN });
    const id = String((await request.formData()).get('id') ?? '');
    if (!(await removePasskey(locals.user.id, id))) {
      return fail(400, {
        passkeyError: 'This account has no password, so this passkey is the only way to sign in. Add another passkey first.'
      });
    }
  },
  recoveryCodes: async ({ locals, cookies }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    if (!(await hasProof('confirmed', cookies))) return fail(403, { confirmError: CONFIRM_AGAIN });
    const key = `recovery-codes:${locals.user.id}`;
    if (tooMany(key)) return fail(429, { codesError: 'Too many new sets of codes. Wait 15 minutes and try again.' });
    record(key);
    return { codes: await createRecoveryCodes(locals.user.id) };
  }
};
