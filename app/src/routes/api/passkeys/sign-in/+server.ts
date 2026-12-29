import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { assertionOptions, hasPasskey, userIdForPasskey } from '#lib/server/auth/passkeys.ts';
import { record, tooMany, unrecord } from '#lib/server/auth/rate-limit.ts';
import { createSession } from '#lib/server/auth/session.ts';

const TOO_MANY = 'Too many attempts. Wait 15 minutes and try again.';

/** Starts signing in with a passkey. Anyone may ask, and each time stores a row, so it has a limit too. */
export const POST: RequestHandler = async ({ getClientAddress }) => {
  const key = `passkey:ip:${getClientAddress()}`;
  if (tooMany(key, 30)) throw error(429, TOO_MANY);
  record(key);
  return json(await assertionOptions(null));
};

/** Finishes it. Failures count towards the same limit as wrong passwords. */
export const PUT: RequestHandler = async ({ request, cookies, getClientAddress }) => {
  const key = `login:ip:${getClientAddress()}`;
  if (tooMany(key)) throw error(429, TOO_MANY);
  record(key); // before the check, as for passwords
  const body = await request.json().catch(() => null);
  const userId = await userIdForPasskey(body?.response, null);
  const ok = userId && (await createSession(userId, cookies, (_, tx) => hasPasskey(tx, userId, body.response.id)));
  if (!ok) throw error(400, /* i18n */ 'That passkey did not work here. Use your password or a recovery code.');
  unrecord(key);
  return json({ ok: true });
};
