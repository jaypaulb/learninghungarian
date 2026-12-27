import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { userSrsState } from '$lib/server/db/schema';
import { and, eq } from 'drizzle-orm';
import { sm2, qualityFor, nextDue, type SrsState } from '$lib/engine/sm2';
import { logEvent, parseEventOptions } from '$lib/server/progress/attempt-log';

/** Grade a due SRS item from the review session (self-graded card). */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body?.srsItemId || !['correct', 'wrong'].includes(body.result)) {
    throw error(400, 'expected { srsItemId, skill, direction, result }');
  }
  const event = parseEventOptions(body);
  if (!event) throw error(400, 'eventId must be a UUID, occurredAt an ISO date, answer a string, ms a whole number');
  const userId = locals.user.id;
  const skill = body.skill ?? 'reading';
  const direction = body.direction ?? 'recognition';
  const key = and(
    eq(userSrsState.userId, userId),
    eq(userSrsState.srsItemId, body.srsItemId),
    eq(userSrsState.skill, skill),
    eq(userSrsState.modality, 'text'),
    eq(userSrsState.direction, direction)
  );
  await getDb().transaction(async (tx) => {
    const isNew = await logEvent(tx, userId, {
      ...event,
      source: 'review',
      ref: `srs:${skill}:${direction}:${body.srsItemId}`,
      result: body.result
    });
    if (!isNew) return;
    const row = (await tx.select().from(userSrsState).where(key))[0];
    if (!row) throw error(404, 'no such SRS state'); // rolls the event back
    const prev: SrsState = { ease: row.ease, intervalDays: row.intervalDays, reps: row.reps, lapses: row.lapses };
    const next = sm2(prev, qualityFor(body.result, true));
    await tx
      .update(userSrsState)
      .set({
        ease: next.ease,
        intervalDays: next.intervalDays,
        reps: next.reps,
        lapses: next.lapses,
        dueAt: nextDue(new Date(), next.intervalDays)
      })
      .where(key);
  });
  return json({ ok: true });
};
