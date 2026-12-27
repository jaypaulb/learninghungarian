import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { getDb } from '$lib/server/db';
import { attemptLog, users } from '$lib/server/db/schema';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type NewEvent = typeof attemptLog.$inferInsert;
export type EventSource = NewEvent['source'];

/**
 * What a client says about one answer. It is self-reported: a learner can invent ids, results and
 * times for their own account, so never treat an event as proof (statistics, streaks, exams).
 */
export type EventOptions = {
  eventId?: string;
  occurredAt?: Date;
  answerText?: string;
  durationMs?: number;
};

const MAX_AGE_MS = 30 * 864e5;
const MAX_ANSWER = 500;

/**
 * The optional event fields of a request body:
 * - `eventId`: made on the device, once per answer
 * - `accountId`: the account the answer was given in; another account must not store it
 * - `occurredAt`: when it was given, ISO 8601
 * - `answer`: what was answered
 * - `ms`: how long it took
 */
const wire = z.object({
  eventId: z.string().uuid().nullish(),
  accountId: z.string().uuid().nullish(),
  // zod accepts offsets such as +99:99, which are not a time
  occurredAt: z
    .string()
    .datetime({ offset: true })
    .refine((s) => Number.isFinite(Date.parse(s)))
    .nullish(),
  answer: z.string().nullish(),
  ms: z.number().int().min(0).max(2147483647).nullish() // a Postgres integer
});

/** Reads those fields for the signed-in user. Throws 400 if one is not valid, 409 if the answer is another account's. */
export function readEventOptions(body: unknown, userId: string): EventOptions {
  const { success, data } = wire.safeParse(body);
  if (!success) {
    throw error(400, 'eventId and accountId must be UUIDs, occurredAt an ISO date, answer a string, ms a whole number');
  }
  if (data.accountId && data.accountId.toLowerCase() !== userId) {
    throw error(409, { code: 'wrong_account', message: 'This answer was given in another account.' });
  }
  return {
    eventId: data.eventId ?? undefined,
    occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined,
    answerText: data.answer ?? undefined,
    durationMs: data.ms ?? undefined
  };
}

/** A device's clock can be wrong: keep the time between 30 days ago and now. */
export function clampOccurredAt(at: Date, now = new Date()): Date {
  return new Date(Math.min(now.getTime(), Math.max(now.getTime() - MAX_AGE_MS, at.getTime())));
}

/**
 * Store one answer. Call it first in the transaction that updates the totals, and change nothing
 * else if it returns false: this user's event is already stored.
 */
export async function logEvent(
  tx: Tx,
  userId: string,
  event: EventOptions & Pick<NewEvent, 'source' | 'result' | 'exerciseId' | 'ref'>
): Promise<boolean> {
  // One answer at a time per user, so that two arriving together cannot overwrite each other's totals.
  // "no key update" because the insert's foreign key takes a weaker lock on the same row.
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
  const inserted = await tx
    .insert(attemptLog)
    .values({
      ...event,
      userId,
      eventId: event.eventId ?? randomUUID(),
      occurredAt: clampOccurredAt(event.occurredAt ?? new Date()),
      answerText: event.answerText?.replaceAll('\0', '').slice(0, MAX_ANSWER) // Postgres refuses NUL
    })
    .onConflictDoNothing({ target: [attemptLog.userId, attemptLog.eventId] })
    .returning({ id: attemptLog.id });
  return inserted.length > 0;
}
