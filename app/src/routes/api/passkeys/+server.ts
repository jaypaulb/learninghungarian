import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { addPasskey, registrationOptions } from '#lib/server/auth/passkeys.ts';
import { hasProof } from '#lib/server/auth/session.ts';

const CONFIRM = 'Confirm that it is you first.';

/** Starts adding a passkey: what the browser needs to make one. */
export const POST: RequestHandler = async ({ locals, cookies }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  if (!(await hasProof('confirmed', cookies))) throw error(403, CONFIRM);
  return json(await registrationOptions(locals.user));
};

/** Finishes it: checks and stores what the browser made. */
export const PUT: RequestHandler = async ({ locals, request, cookies }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  if (!(await hasProof('confirmed', cookies))) throw error(403, CONFIRM);
  const body = await request.json().catch(() => null);
  if (typeof body?.name !== 'string' || !body.response) throw error(400, 'expected { name, response }');
  const name = body.name.replaceAll('\0', '').trim().slice(0, 60) || 'Passkey';
  if (!(await addPasskey(locals.user, cookies, name, body.response))) throw error(400, 'That passkey could not be added. Try again.');
  return json({ ok: true });
};
