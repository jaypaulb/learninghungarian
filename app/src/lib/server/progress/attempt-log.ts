import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { getDb } from '$lib/server/db';
import { attemptLog, users } from '$lib/server/db/schema';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type NewEvent = typeof attemptLog.$inferInsert;
export type EventSource = NewEvent['source'];

export type EventOptions = {
  eventId?: string;
  occurredAt?: Date;
  answerText?: string;
  durationMs?: number;
};

const MAX_AGE_MS = 30 * 864e5;
const MAX_ANSWER = 500;

const wire = z.object({
  eventId: z.string().uuid().nullish(),
  occurredAt: z.string().datetime({ offset: true }).nullish(),
  answer: z.string().nullish(),
  ms: z.number().int().min(0).max(2147483647).nullish() // a Postgres integer
});

/** The optional event fields of a request body, or null if one of them is not valid. */
export function parseEventOptions(body: unknown): EventOptions | null {
  const { success, data } = wire.safeParse(body);
  if (!success) return null;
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
