import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import type { getDb } from '#lib/server/db/index.ts';
import type { SelfGrade } from '#lib/engine/scheduler.ts';
import { attemptLog, users } from '#lib/server/db/schema.ts';
import { addToDay, answerMs } from '#lib/server/habit/activity.ts';

export type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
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
  /** A card the learner graded: how it went, when it was not simply "I knew it". */
  selfGraded?: SelfGrade;
};

const MAX_AGE_MS = 30 * 864e5;
const MAX_ANSWER = 500;

// Older clients can omit seconds or the colon in an offset. Zod 4 requires both.
const isoTime = z.iso.datetime({ offset: true });
export const eventTime = z.string().refine((value) => {
  const iso = value.replace(/(T\d\d:\d\d)(?=[Z+-])/, '$1:00').replace(/([+-]\d\d)(\d\d)$/, '$1:$2');
  return isoTime.safeParse(iso).success && Number.isFinite(Date.parse(value));
});

/**
 * The optional event fields of a request body:
 * - `eventId`: made on the device, once per answer
 * - `accountId`: the account the answer was given in; another account must not store it
 * - `occurredAt`: when it was given, ISO 8601
 * - `answer`: what was answered
 * - `ms`: how long it took
 * - `selfGraded`: `hard` or `easy`, for a card the learner knew
 */
const wire = z.object({
  eventId: z.guid().nullish(),
  accountId: z.guid().nullish(),
  occurredAt: eventTime.nullish(),
  answer: z.string().nullish(),
  ms: z.number().int().min(0).max(2147483647).nullish(), // a Postgres integer
  selfGraded: z.enum(['hard', 'easy']).nullish()
});

/** Reads those fields for the signed-in user. Throws 400 if one is not valid, 409 if the answer is another account's. */
export function readEventOptions(body: unknown, userId: string): EventOptions {
  const { success, data } = wire.safeParse(body);
  if (!success) {
    throw error(
      400,
      'eventId and accountId must be UUIDs, occurredAt an ISO date, answer a string, ms a whole number, selfGraded hard or easy'
    );
  }
  if (data.accountId && data.accountId.toLowerCase() !== userId) {
    throw error(409, 'This answer was given in another account.', { code: 'wrong_account' });
  }
  return {
    eventId: data.eventId ?? undefined,
    occurredAt: data.occurredAt ? new Date(data.occurredAt) : undefined,
    answerText: data.answer ?? undefined,
    durationMs: data.ms ?? undefined,
    selfGraded: data.selfGraded ?? undefined
  };
}

/** A device's clock can be wrong: keep the time between 30 days ago and now. */
export function clampOccurredAt(at: Date, now = new Date()): Date {
  return new Date(Math.min(now.getTime(), Math.max(now.getTime() - MAX_AGE_MS, at.getTime())));
}

/**
 * Store one answer, and return the id and time it was stored with. Call it first in the transaction
 * that updates the totals, and change nothing else if it returns null: this user's event is already stored.
 */
export async function logEvent(
  tx: Tx,
  userId: string,
  event: Omit<EventOptions, 'selfGraded'> & Pick<NewEvent, 'source' | 'result' | 'exerciseId' | 'ref'>
): Promise<{ eventId: string; occurredAt: Date } | null> {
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
    .returning({ eventId: attemptLog.eventId, occurredAt: attemptLog.occurredAt });
  if (inserted[0]) await addToDay(tx, userId, inserted[0].occurredAt, { activeMs: answerMs(event.source) });
  return inserted[0] ?? null;
}

/** Whether this user's event is stored already: a submission sent again. */
export async function isLogged(tx: Tx, userId: string, eventId: string): Promise<boolean> {
  const rows = await tx.select({ id: attemptLog.id }).from(attemptLog).where(and(eq(attemptLog.userId, userId), eq(attemptLog.eventId, eventId)));
  return rows.length > 0;
}
