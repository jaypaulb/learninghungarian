import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { signInOptions, userIdForPasskey } from '$lib/server/auth/passkeys';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { createSession } from '$lib/server/auth/session';

const TOO_MANY = 'Too many attempts. Wait 15 minutes and try again.';

/** Starts signing in with a passkey. Anyone may ask, and each time stores a row, so it has a limit too. */
export const POST: RequestHandler = async ({ getClientAddress }) => {
  const key = `passkey:ip:${getClientAddress()}`;
  if (tooMany(key, 30)) throw error(429, TOO_MANY);
  record(key);
  return json(await signInOptions());
};

/** Finishes it. Failures count towards the same limit as wrong passwords. */
export const PUT: RequestHandler = async ({ request, cookies, getClientAddress }) => {
  const key = `login:ip:${getClientAddress()}`;
  if (tooMany(key)) throw error(429, TOO_MANY);
  const body = await request.json().catch(() => null);
  const userId = /^[\w-]+$/.test(body?.response?.id) ? await userIdForPasskey(body.response) : null;
  if (!userId) {
    record(key);
    throw error(400, 'That passkey did not work here. Use your password or a recovery code.');
  }
  await createSession(userId, cookies);
  return json({ ok: true });
};
