import { createHash } from 'node:crypto';
import { and, eq, sql, type SQLWrapper } from 'drizzle-orm';
import { reviewLog, srsItems, userSrsState } from '$lib/server/db/schema';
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

/** A card with this many wrong answers, ever, is set aside at the next one. */
export const LEECH_LAPSES = 8;
/** A word held this long in writing gets a card by ear too. */
const HEAR_AFTER_DAYS = 7;

/** True unless one of this learner's cards of the item is set aside. */
export const notSetAside = (userId: string, srsItemId: SQLWrapper) =>
  sql`not exists (select 1 from user_srs_state aside where aside.user_id = ${userId} and aside.srs_item_id = ${srsItemId} and aside.suspended_at is not null)`;

/**
 * Whether the item's recording says its text and no more: a story phrase may have only the recording of
 * its whole sentence, and typing what was heard would then be marked wrong. A recording is named by the
 * hash of its text (audioId in scripts/audio-lib.mjs, which the app cannot import).
 */
export function heardAsWritten(payload: unknown): boolean {
  const { front, audioUrl } = payload as { front?: string; audioUrl?: string };
  return !!front && !!audioUrl?.split('?')[0].endsWith(`/${createHash('sha1').update(front.trim()).digest('hex').slice(0, 20)}.mp3`);
}

/** The item's first card by ear, due tomorrow: heard right after it was read, it would teach nothing. */
async function addAudioCard(tx: Tx, userId: string, srsItemId: string, from: Date): Promise<void> {
  const [item] = await tx.select({ payload: srsItems.payload }).from(srsItems).where(eq(srsItems.id, srsItemId));
  if (!item || !heardAsWritten(item.payload)) return;
  const heard = await tx
    .select({ id: userSrsState.srsItemId })
    .from(userSrsState)
    .where(and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, srsItemId), eq(userSrsState.modality, 'audio')))
    .limit(1);
  if (heard.length) return;
  await tx.insert(userSrsState).values({
    userId,
    srsItemId,
    skill: 'listening',
    modality: 'audio',
    direction: 'recognition',
    ...NEW_CARD,
    dueAt: new Date(from.getTime() + 864e5),
    scheduler: 'fsrs'
  });
}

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

  const leech = rating === 1 && card.lapses >= LEECH_LAPSES;
  // Left out otherwise, so that a right answer in a lesson does not bring a set-aside card back.
  const next = { ...card, dueAt, scheduler: 'fsrs' as const, ...(leech && { suspendedAt: occurredAt }) };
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
  if (key.modality === 'text' && card.intervalDays >= HEAR_AFTER_DAYS) await addAudioCard(tx, userId, srsItemId, now);
}
