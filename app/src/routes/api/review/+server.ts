import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { userSrsState } from '$lib/server/db/schema';
import { ratingFor } from '$lib/engine/scheduler';
import { logEvent, readEventOptions } from '$lib/server/progress/attempt-log';
import { cardWhere, scheduleReview } from '$lib/server/progress/schedule-review';

/** Grade a due card from the review session: self-graded, or a typed or chosen answer the page checked. */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body?.srsItemId || !['correct', 'accent', 'wrong'].includes(body.result)) {
    throw error(400, 'expected { srsItemId, skill, modality, direction, result: correct|accent|wrong }');
  }
  const { selfGraded, ...event } = readEventOptions(body, locals.user.id);
  const userId = locals.user.id;
  const key = {
    skill: body.skill ?? 'reading',
    modality: body.modality ?? 'text',
    direction: body.direction ?? 'recognition'
  };
  await getDb().transaction(async (tx) => {
    const stored = await logEvent(tx, userId, {
      ...event,
      source: 'review',
      ref: `srs:${key.skill}:${key.direction}:${body.srsItemId}`,
      result: body.result
    });
    if (!stored) return;
    const where = cardWhere(userId, body.srsItemId, key);
    const card = await tx.select({ dueAt: userSrsState.dueAt }).from(userSrsState).where(where);
    if (card.length === 0) throw error(404, 'no such SRS state'); // rolls the event back
    const rating = ratingFor(body.result, selfGraded);
    await scheduleReview(tx, userId, body.srsItemId, key, rating, stored.eventId, stored.occurredAt);
  });
  return json({ ok: true });
};
