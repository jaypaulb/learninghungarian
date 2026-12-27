import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { recordAttempt } from '$lib/server/progress/record-attempt';
import { parseEventOptions } from '$lib/server/progress/attempt-log';

const VALID = new Set(['correct', 'accent', 'wrong']);

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body || typeof body.exerciseId !== 'string' || !VALID.has(body.result)) {
    throw error(400, 'expected { exerciseId: string, result: correct|accent|wrong }');
  }
  const event = parseEventOptions(body);
  if (!event) throw error(400, 'eventId must be a UUID, occurredAt an ISO date, answer a string, ms a whole number');
  await recordAttempt(locals.user.id, body.exerciseId, body.result, event);
  return json({ ok: true });
};
