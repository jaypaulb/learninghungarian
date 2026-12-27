import { and, eq } from 'drizzle-orm';
import { reviewLog, userSrsState } from '$lib/server/db/schema';
import { convertFromSm2, NEW_CARD, schedule, type CardState, type ReviewRating } from '$lib/engine/scheduler';
import type { Tx } from './attempt-log';

/** With the user and the item, this names one card. */
export type CardKey = { skill: string; modality: string; direction: string };

export const cardWhere = (userId: string, srsItemId: string, key: CardKey) =>
  and(
    eq(userSrsState.userId, userId),
    eq(userSrsState.srsItemId, srsItemId),
    eq(userSrsState.skill, key.skill),
    eq(userSrsState.modality, key.modality),
    eq(userSrsState.direction, key.direction)
  );

function cardState(row: typeof userSrsState.$inferSelect): CardState {
  if (row.scheduler === 'sm2') return convertFromSm2(row);
  // Whatever writes `fsrs` writes these three too.
  return { ...row, stability: row.stability!, difficulty: row.difficulty!, fsrsState: row.fsrsState! };
}

/**
 * Review one card, creating it if this is its first time: the only way a due date changes. Call it
 * after logEvent, in the same transaction: that locks the user, so two reviews cannot overwrite
 * each other. An event that already reviewed this card changes nothing.
 */
export async function scheduleReview(
  tx: Tx,
  userId: string,
  srsItemId: string,
  key: CardKey,
  rating: ReviewRating,
  eventId: string,
  occurredAt: Date
): Promise<void> {
  const row = (await tx.select().from(userSrsState).where(cardWhere(userId, srsItemId, key)))[0];
  const previous = row ? cardState(row) : NEW_CARD;
  const last = previous.lastReviewAt;
  // An answer given earlier can arrive after a later one. The schedule never goes back in time.
  const now = last && last > occurredAt ? last : occurredAt;
  const { card, dueAt } = schedule(previous, rating, now);

  const logged = await tx
    .insert(reviewLog)
    .values({
      userId,
      srsItemId,
      ...key,
      rating,
      eventId,
      reviewedAt: occurredAt,
      elapsedDays: last && (now.getTime() - last.getTime()) / 864e5,
      scheduledDays: card.intervalDays
    })
    .onConflictDoNothing()
    .returning({ id: reviewLog.id });
  if (logged.length === 0) return;

  const next = { ...card, dueAt, scheduler: 'fsrs' as const };
  await tx
    .insert(userSrsState)
    .values({ userId, srsItemId, ...key, ...next })
    .onConflictDoUpdate({
      target: [
        userSrsState.userId,
        userSrsState.srsItemId,
        userSrsState.skill,
        userSrsState.modality,
        userSrsState.direction
      ],
      set: next
    });
}
