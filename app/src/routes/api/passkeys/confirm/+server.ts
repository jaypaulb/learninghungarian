import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertionOptions, userIdForPasskey } from '#lib/server/auth/passkeys.ts';
import { grantProof } from '#lib/server/auth/session.ts';

/** Starts confirming, with a passkey, that the person signed in is the owner of the account. */
export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  return json(await assertionOptions(locals.user));
};

/** Finishes it. The password does the same through the form on the account page. */
export const PUT: RequestHandler = async ({ locals, request, cookies }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!(await userIdForPasskey(body?.response, locals.user))) throw error(400, 'That passkey did not work here. Use your password.');
  await grantProof('confirmed', cookies);
  return json({ ok: true });
};
