/**
 * What a learner has met and knows of the dictionary's words. Exposures alone never make a word known.
 * Retired words are never found, added or counted.
 */
import { and, count, eq, gte, inArray, isNotNull, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { NEW_CARD } from '#lib/engine/scheduler.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, srsItems, userLemmaState, users, userSrsState } from '#lib/server/db/schema.ts';
import { liveEntries } from '#lib/server/dict/live.ts';
import type { Tx } from '#lib/server/progress/attempt-log.ts';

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

/** Change the learner's row for a word and sense, making it first if there is none. `only`: a condition it must also meet. */
async function write(
  userId: string,
  entryId: number,
  senseKey: string,
  set: PgUpdateSetSource<typeof userLemmaState>,
  only?: SQL
): Promise<void> {
  await getDb().transaction(async (tx) => {
    await lockUser(tx, userId);
    const where = rowWhere(userId, entryId, senseKey);
    if (!(await tx.select({ entryId: userLemmaState.entryId }).from(userLemmaState).where(where)).length) {
      const [{ n }] = await tx.select({ n: count() }).from(userLemmaState).where(eq(userLemmaState.userId, userId));
      if (n >= MAX_WORD_ROWS) throw new TooManyWords();
      await tx.insert(userLemmaState).values({ userId, entryId, senseKey });
    }
    await tx.update(userLemmaState).set({ ...set, updatedAt: new Date() }).where(and(where, only));
  });
}

export type Met = { entryId: number; senseKey: string; times: number };

/**
 * The learner met these words. No word and sense may be in the list twice. An account that is full
 * keeps counting the words it has: only new ones beyond the limit are left out. Returns how many were.
 */
export async function recordExposures(tx: Tx, userId: string, met: Met[]): Promise<number> {
  if (!met.length) return 0;
  await lockUser(tx, userId);
  const mine = eq(userLemmaState.userId, userId);
  const has = await tx
    .select({ entryId: userLemmaState.entryId, senseKey: userLemmaState.senseKey })
    .from(userLemmaState)
    .where(and(mine, inArray(userLemmaState.entryId, met.map((m) => m.entryId))));
  const isNew = (m: Met) => !has.some((h) => h.entryId === m.entryId && h.senseKey === m.senseKey);
  const [{ n }] = await tx.select({ n: count() }).from(userLemmaState).where(mine);
  let room = MAX_WORD_ROWS - n;
  const kept = met.filter((m) => !isNew(m) || room-- > 0);
  if (kept.length)
    await tx
      .insert(userLemmaState)
      .values(kept.map(({ entryId, senseKey, times }) => ({ userId, entryId, senseKey, exposures: times })))
      .onConflictDoUpdate({
        target: [userLemmaState.userId, userLemmaState.entryId, userLemmaState.senseKey],
        set: { exposures: sql`${userLemmaState.exposures} + excluded.exposures`, updatedAt: new Date() }
      });
  return met.length - kept.length;
}

/** The learner met the word. */
export const recordExposure = (userId: string, entryId: number, senseKey = '') =>
  getDb().transaction(async (tx) => {
    if (await recordExposures(tx, userId, [{ entryId, senseKey, times: 1 }])) throw new TooManyWords();
  });

/** The learner asked what the word means, so they did not know it: the count of meetings starts again. The same `eventId` again counts nothing. */
export const recordReveal = (userId: string, entryId: number, senseKey = '', eventId?: string) =>
  write(
    userId,
    entryId,
    senseKey,
    { exposures: 0, reveals: sql`${userLemmaState.reveals} + 1`, lastRevealId: eventId ?? null },
    eventId ? sql`${userLemmaState.lastRevealId} is distinct from ${eventId}` : undefined
  );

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

export type WordState = { marked: boolean; inReview: boolean };

/** What each word's two buttons show. */
export async function wordStates(userId: string, entryIds: number[]): Promise<Record<number, WordState>> {
  const db = getDb();
  const [marked, cards] = await Promise.all([
    db
      .select({ id: userLemmaState.entryId })
      .from(userLemmaState)
      .where(and(eq(userLemmaState.userId, userId), inArray(userLemmaState.entryId, entryIds), isNotNull(userLemmaState.markedKnownAt))),
    db
      .select({ id: srsItems.entryId })
      .from(userSrsState)
      .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
      .where(and(eq(userSrsState.userId, userId), inArray(srsItems.entryId, entryIds)))
  ]);
  const has = (rows: { id: number | null }[], id: number) => rows.some((r) => r.id === id);
  return Object.fromEntries(entryIds.map((id) => [id, { marked: has(marked, id), inReview: has(cards, id) }]));
}

type Word = typeof dictEntries.$inferSelect;

/** The card item of a dictionary word, made if it is not there. It is shared by all learners. */
export async function deckItem(word: Word, db: Tx | ReturnType<typeof getDb> = getDb()): Promise<string> {
  const id = `dict:${word.id}`;
  await db
    .insert(srsItems)
    .values({ id, kind: 'vocab', payload: { front: word.lemma, back: word.glosses[0] }, entryId: word.id })
    .onConflictDoNothing();
  return id;
}

/** Cards of dictionary words: ours, and those conversations made before them. */
const isDictionaryCard = (srsItemId: string) => /^(vocab:)?dict:/.test(srsItemId);

/**
 * Give the learner a card, due now: the only way one of a dictionary word is added, so that
 * MAX_DECK_WORDS holds. If the learner has it, or another card of the same dictionary word, nothing changes. Other cards (a story's phrases) are not
 * counted: there are only as many as the content has.
 */
export async function addCard(tx: Tx, userId: string, srsItemId: string): Promise<void> {
  await lockUser(tx, userId);
  // Asked under the lock: another tab may have just added the same word from another list.
  const sameWord = eq(srsItems.entryId, sql`(SELECT entry_id FROM srs_items WHERE id = ${srsItemId})`);
  const held = await tx
    .select({ id: srsItems.id })
    .from(userSrsState)
    .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
    .where(and(eq(userSrsState.userId, userId), or(eq(srsItems.id, srsItemId), sameWord)));
  if (held.length) return;
  if (isDictionaryCard(srsItemId)) {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(userSrsState)
      .where(and(eq(userSrsState.userId, userId), or(like(userSrsState.srsItemId, 'dict:%'), like(userSrsState.srsItemId, 'vocab:dict:%'))));
    if (n >= MAX_DECK_WORDS) throw new TooManyWords();
  }
  await tx.insert(userSrsState).values({
    userId,
    srsItemId,
    skill: 'reading',
    modality: 'text',
    direction: 'recognition',
    ...NEW_CARD,
    scheduler: 'fsrs'
  });
}

/** `word` is a live entry with at least one meaning. */
export async function addToDeck(userId: string, word: Word): Promise<void> {
  await getDb().transaction(async (tx) => addCard(tx, userId, await deckItem(word, tx)));
}
