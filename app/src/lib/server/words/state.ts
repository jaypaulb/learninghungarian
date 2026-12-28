/**
 * What a learner has met and knows of the dictionary's words. Exposures alone never make a word known.
 * Retired words are never found, added or counted.
 */
import { and, count, eq, gte, isNotNull, isNull, like, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { NEW_CARD } from '$lib/engine/scheduler';
import { getDb } from '$lib/server/db';
import { dictEntries, srsItems, userLemmaState, users, userSrsState } from '$lib/server/db/schema';
import { liveEntries } from '$lib/server/dict/live';
import type { Tx } from '$lib/server/progress/attempt-log';

/** A review card this far out counts as known. */
export const KNOWN_INTERVAL_DAYS = 21;
/** Bounds on what one learner can create: far above any real vocabulary. */
export const MAX_WORD_ROWS = 30_000;
export const MAX_DECK_WORDS = 5_000;

export class TooManyWords extends Error {}

/** A live dictionary word, or nothing. */
export const liveWord = async (entryId: number) => (await liveEntries(eq(dictEntries.id, entryId)))[0];

/** One write at a time per user, so that the bounds hold (as logEvent does). */
const lockUser = (tx: Tx, userId: string) => tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');

const rowWhere = (userId: string, entryId: number, senseKey: string) =>
  and(eq(userLemmaState.userId, userId), eq(userLemmaState.entryId, entryId), eq(userLemmaState.senseKey, senseKey));

/** Change the learner's row for a word and sense, making it first if there is none. */
async function write(
  userId: string,
  entryId: number,
  senseKey: string,
  set: PgUpdateSetSource<typeof userLemmaState>
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockUser(tx, userId);
    const where = rowWhere(userId, entryId, senseKey);
    if (!(await tx.select({ entryId: userLemmaState.entryId }).from(userLemmaState).where(where)).length) {
      const [{ n }] = await tx.select({ n: count() }).from(userLemmaState).where(eq(userLemmaState.userId, userId));
      if (n >= MAX_WORD_ROWS) throw new TooManyWords();
      await tx.insert(userLemmaState).values({ userId, entryId, senseKey });
    }
    await tx.update(userLemmaState).set({ ...set, updatedAt: new Date() }).where(where);
  });
}

/** The learner met the word. */
export const recordExposure = (userId: string, entryId: number, senseKey = '') =>
  write(userId, entryId, senseKey, { exposures: sql`${userLemmaState.exposures} + 1` });

/** The learner asked what the word means, so they did not know it: the count of meetings starts again. */
export const recordReveal = (userId: string, entryId: number, senseKey = '') =>
  write(userId, entryId, senseKey, { exposures: 0, reveals: sql`${userLemmaState.reveals} + 1` });

/** The learner's own word for it. Taking it back clears every sense. */
export async function markKnown(userId: string, entryId: number, known: boolean): Promise<void> {
  if (known) return write(userId, entryId, '', { markedKnownAt: new Date() });
  await getDb()
    .update(userLemmaState)
    .set({ markedKnownAt: null, updatedAt: new Date() })
    .where(and(eq(userLemmaState.userId, userId), eq(userLemmaState.entryId, entryId), isNotNull(userLemmaState.markedKnownAt)));
}

/** Words marked known, and words with a review card of this learner's that is KNOWN_INTERVAL_DAYS or more out. */
export async function knownEntryIds(userId: string): Promise<Set<number>> {
  const db = getDb();
  const marked = db
    .select({ id: userLemmaState.entryId })
    .from(userLemmaState)
    .innerJoin(dictEntries, eq(dictEntries.id, userLemmaState.entryId))
    .where(and(eq(userLemmaState.userId, userId), isNotNull(userLemmaState.markedKnownAt), isNull(dictEntries.retiredAt)));
  const reviewed = db
    .select({ id: dictEntries.id })
    .from(userSrsState)
    .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
    .innerJoin(dictEntries, eq(dictEntries.id, srsItems.entryId))
    .where(and(eq(userSrsState.userId, userId), gte(userSrsState.intervalDays, KNOWN_INTERVAL_DAYS), isNull(dictEntries.retiredAt)));
  return new Set((await marked.union(reviewed)).map((r) => r.id));
}

/** What the word's two buttons show. */
export async function wordState(userId: string, entryId: number): Promise<{ marked: boolean; inReview: boolean }> {
  const db = getDb();
  const [marked, cards] = await Promise.all([
    db
      .select({ id: userLemmaState.entryId })
      .from(userLemmaState)
      .where(and(eq(userLemmaState.userId, userId), eq(userLemmaState.entryId, entryId), isNotNull(userLemmaState.markedKnownAt)))
      .limit(1),
    db
      .select({ id: srsItems.id })
      .from(userSrsState)
      .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
      .where(and(eq(userSrsState.userId, userId), eq(srsItems.entryId, entryId)))
      .limit(1)
  ]);
  return { marked: marked.length > 0, inReview: cards.length > 0 };
}

/**
 * Give the learner a review card for the word, due now. The card's item (`dict:<entryId>`) is shared
 * by all learners. Calling it again changes nothing. `word` is a live entry with at least one meaning.
 */
export async function addToDeck(userId: string, word: typeof dictEntries.$inferSelect): Promise<void> {
  const srsItemId = `dict:${word.id}`;
  await getDb().transaction(async (tx) => {
    await lockUser(tx, userId);
    await tx
      .insert(srsItems)
      .values({ id: srsItemId, kind: 'vocab', payload: { front: word.lemma, back: word.glosses[0] }, entryId: word.id })
      .onConflictDoNothing();
    const mine = and(eq(userSrsState.userId, userId), eq(userSrsState.srsItemId, srsItemId));
    if ((await tx.select({ id: userSrsState.srsItemId }).from(userSrsState).where(mine)).length) return;
    const [{ n }] = await tx
      .select({ n: count() })
      .from(userSrsState)
      .where(and(eq(userSrsState.userId, userId), like(userSrsState.srsItemId, 'dict:%')));
    if (n >= MAX_DECK_WORDS) throw new TooManyWords();
    await tx.insert(userSrsState).values({
      userId,
      srsItemId,
      skill: 'reading',
      modality: 'text',
      direction: 'recognition',
      ...NEW_CARD,
      scheduler: 'fsrs'
    });
  });
}
