// What follows a story: its questions, and its new words and phrases with their review cards.
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { dictEntries, exercises, srsItems, stories, storyLemmas, userSrsState } from '$lib/server/db/schema';
import { addCard, deckItem, wordStates, type WordState } from '$lib/server/words/state';
import { entryFor, live, sentencesOf } from './stories';

/** `cardId` is null where there is nothing to review: the dictionary lacks the word, or its meaning. */
export type EndingItem = { cardId: string | null; hu: string; en: string | null; inReview: boolean };

/** The words and phrases, and the dictionary's word behind each word; undefined if there is no such story, or it is retired. */
async function itemsOf(storyId: string, userId?: string) {
  const db = getDb();
  const [story] = await db.select({ newWords: stories.newWords, phrases: stories.phrases }).from(stories).where(and(eq(stories.id, storyId), live));
  if (!story) return;
  const [sentences, rows, cards] = await Promise.all([
    sentencesOf(storyId),
    db
      .select({ entry: dictEntries, lemma: dictEntries.lemma, pos: dictEntries.pos })
      .from(storyLemmas)
      .innerJoin(dictEntries, eq(dictEntries.id, storyLemmas.entryId))
      .where(and(eq(storyLemmas.storyId, storyId), isNull(dictEntries.retiredAt)))
      .orderBy(sql`${dictEntries.freqRank} NULLS LAST`, asc(dictEntries.id)),
    db
      .select({ id: srsItems.id, hu: sql<string>`${srsItems.payload}->>'front'` })
      .from(srsItems)
      .where(sql`starts_with(${srsItems.id}, ${`phrase:${storyId}:`})`)
  ]);
  const tokens = sentences.flatMap((s) => s.tokens);
  const found = story.newWords.map((hu) => {
    const uses = tokens.filter((t) => t.lemma === hu && !t.name && !t.sound);
    const entry = uses[0] && entryFor(rows, uses[0])?.entry;
    // Without the dictionary, only the English of the bare word fits: `kávét` is "coffee (object)".
    return { hu, entry: entry?.glosses[0] ? entry : undefined, en: entry?.glosses[0] ?? uses.find((t) => t.t.toLowerCase() === hu.toLowerCase())?.g ?? null };
  });
  const phrases = story.phrases.map(({ hu, en }) => ({ hu, en, cardId: cards.find((c) => c.hu === hu)?.id ?? null }));

  const [states, held]: [Record<number, WordState>, { id: string }[]] = userId
    ? await Promise.all([
        wordStates(userId, found.flatMap((w) => w.entry?.id ?? [])),
        db
          .select({ id: userSrsState.srsItemId })
          .from(userSrsState)
          .where(and(eq(userSrsState.userId, userId), inArray(userSrsState.srsItemId, phrases.flatMap((p) => p.cardId ?? []))))
      ])
    : [{}, []];
  return {
    entries: found.flatMap((w) => w.entry ?? []),
    words: found.map(({ hu, en, entry }): EndingItem => ({ hu, en, cardId: entry ? `dict:${entry.id}` : null, inReview: !!entry && states[entry.id]?.inReview === true })),
    phrases: phrases.map((p): EndingItem => ({ ...p, inReview: held.some((h) => h.id === p.cardId) }))
  };
}

/** Undefined if there is no such story, or it is retired. */
export async function storyEnding(storyId: string, userId?: string) {
  const items = await itemsOf(storyId, userId);
  if (!items) return;
  const questions = await getDb()
    .select({ id: exercises.id, type: exercises.type, payload: exercises.payload })
    .from(exercises)
    .where(and(eq(exercises.storyId, storyId), isNull(exercises.retiredAt)))
    .orderBy(asc(exercises.position));
  return { questions, words: items.words, phrases: items.phrases };
}
export type StoryEnding = NonNullable<Awaited<ReturnType<typeof storyEnding>>>;

/**
 * Put one of the story's words and phrases, or all of them, in the learner's review. What is there
 * already, also as a card of a lesson, is left as it is. False if there is no such story or card.
 */
export async function addToReview(userId: string, storyId: string, cardId?: string): Promise<boolean> {
  const items = await itemsOf(storyId, userId);
  if (!items) return false;
  const wanted = [...items.words, ...items.phrases].filter((i) => i.cardId && (cardId === undefined || i.cardId === cardId));
  if (cardId !== undefined && !wanted.length) return false;
  const missing = wanted.filter((i) => !i.inReview).map((i) => i.cardId!);
  // Before the transaction: these rows are shared, and holding them while waiting for the learner's lock could deadlock.
  for (const entry of items.entries) if (missing.includes(`dict:${entry.id}`)) await deckItem(entry);
  await getDb().transaction(async (tx) => {
    for (const id of missing) await addCard(tx, userId, id);
  });
  return true;
}
