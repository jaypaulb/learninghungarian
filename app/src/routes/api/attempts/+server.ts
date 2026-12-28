import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '$lib/features';
import { recordDrillAnswer } from '$lib/server/drills/record';
import { recordAttempt } from '$lib/server/progress/record-attempt';
import { readEventOptions } from '$lib/server/progress/attempt-log';

const VALID = new Set(['correct', 'accent', 'wrong']);

/** One answer to an exercise of a lesson or checkpoint (`exerciseId`), or to a drill item (`ref`). */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body || typeof (body.exerciseId ?? body.ref) !== 'string' || !VALID.has(body.result)) {
    throw error(400, 'expected { exerciseId or ref: string, result: correct|accent|wrong }');
  }
  const event = readEventOptions(body, locals.user.id);
  if (body.exerciseId === undefined || body.exerciseId === null) {
    if (isSwitchedOff('/practice') || !(await recordDrillAnswer(locals.user.id, body.ref, body.result, event))) throw error(404, 'no such drill item');
    return json({ ok: true });
  }
  await recordAttempt(locals.user.id, body.exerciseId, body.result, event);
  return json({ ok: true });
};
