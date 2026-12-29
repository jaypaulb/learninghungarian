import { and, eq, isNotNull } from 'drizzle-orm';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { userSrsState } from '#lib/server/db/schema.ts';
import { ratingFor } from '#lib/engine/scheduler.ts';
import { logEvent, readEventOptions } from '#lib/server/progress/attempt-log.ts';
import { cardWhere, scheduleReview } from '#lib/server/progress/schedule-review.ts';

/**
 * Grade a due card from the review session: self-graded, or a typed or chosen answer the page checked.
 * The daily cap is not checked here: it limits what is served, not what is accepted, because an answer
 * kept without a connection arrives late and must not be lost. `setAside` tells the page that the word
 * has left review, so that it drops the word's other cards.
 */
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
  const setAside = await getDb().transaction(async (tx) => {
    const stored = await logEvent(tx, userId, {
      ...event,
      source: 'review',
      ref: `srs:${key.skill}:${key.direction}:${body.srsItemId}`,
      result: body.result
    });
    // Any of the word's cards: set aside is per word.
    const isSetAside = async () =>
      (await tx.select({ id: userSrsState.srsItemId }).from(userSrsState).where(and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, body.srsItemId), isNotNull(userSrsState.suspendedAt))).limit(1)).length > 0;
    if (!stored) return isSetAside();
    const where = cardWhere(userId, body.srsItemId, key);
    const card = await tx.select({ dueAt: userSrsState.dueAt }).from(userSrsState).where(where);
    if (card.length === 0) throw error(404, 'no such SRS state'); // rolls the event back
    // A page loaded earlier: the attempt is kept, and the card neither comes back nor moves.
    if (await isSetAside()) return true;
    const rating = ratingFor(body.result, selfGraded);
    await scheduleReview(tx, userId, body.srsItemId, key, rating, stored.eventId, stored.occurredAt);
    return isSetAside();
  });
  return json({ ok: true, setAside });
};
