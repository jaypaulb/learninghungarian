import { error, fail, redirect } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { deleteUserById } from '#lib/server/auth/user-repo.ts';
import { endSessionCookie, grantProof, hasProof } from '#lib/server/auth/session.ts';
import { verifyPassword } from '#lib/server/auth/password.ts';
import { listPasskeys, removePasskey } from '#lib/server/auth/passkeys.ts';
import { createRecoveryCodes, unusedRecoveryCodes } from '#lib/server/auth/recovery-codes.ts';
import { record, tooMany, unrecord } from '#lib/server/auth/rate-limit.ts';
import { GOALS, getGoal } from '#lib/server/habit/progress.ts';
import { setSetting } from '#lib/server/settings.ts';
import { getReviewCap, MAX_REVIEW_CAP, parseCap } from '#lib/server/progress/review-cap.ts';

const CONFIRM_AGAIN = 'That was a while ago. Confirm that it is you again.';

export const load: PageServerLoad = async ({ locals, cookies }) => {
  if (!locals.user) throw redirect(303, '/login');
  const { id, email, displayName, createdAt, passwordHash } = locals.user;
  return {
    user: { id, email, displayName, createdAt: createdAt.toISOString() },
    hasPassword: passwordHash !== null,
    confirmed: await hasProof('confirmed', cookies),
    passkeys: await listPasskeys(id),
    codesLeft: await unusedRecoveryCodes(id),
    reviewCap: await getReviewCap(id),
    goals: GOALS,
    goal: await getGoal(id)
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
  reviewCap: async ({ locals, request }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const cap = parseCap((await request.formData()).get('cap'));
    if (cap === null) return fail(400, { capError: `Give a whole number from 0 to ${MAX_REVIEW_CAP}.` });
    await setSetting(locals.user.id, 'reviewCap', cap);
    return { capSaved: cap };
  },
  goal: async ({ locals, request }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const minutes = Number((await request.formData()).get('minutes'));
    if (!GOALS.includes(minutes)) return fail(400);
    await setSetting(locals.user.id, 'dailyGoalMinutes', minutes);
    return { goalSaved: minutes };
  },
  // Before any change to how the account signs in. A passkey does the same at /api/passkeys/confirm.
  confirm: async ({ locals, request, cookies, getClientAddress }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    const password = String((await request.formData()).get('password') ?? '');
    const keys = [`confirm:user:${locals.user.id}`, `confirm:ip:${getClientAddress()}`];
    if (keys.some((k) => tooMany(k))) return fail(429, { confirmError: 'Too many attempts. Wait 15 minutes and try again.' });
    keys.forEach(record); // before the check, or a burst of guesses would all get past the limit
    if (!(await verifyPassword(password, locals.user.passwordHash))) return fail(400, { confirmError: 'That password is not right.' });
    keys.forEach(unrecord);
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
    const codes = await createRecoveryCodes(locals.user.id, cookies);
    if (!codes) throw redirect(303, '/login');
    return { codes };
  }
};
