import { env } from '$env/dynamic/private';
import { and, eq, inArray, or } from 'drizzle-orm';
import { parse } from 'yaml';
import type { z } from 'zod';
import { isSwitchedOff } from '$lib/features';
import { getDb } from '$lib/server/db';
import { srsItems, userSrsState } from '$lib/server/db/schema';
import type { EndingItem } from '$lib/server/stories/ending';
import { listStories } from '$lib/server/stories/stories';
import { addCard } from '$lib/server/words/state';
import type { culturalSchema } from '../../../../scripts/content-schema.mjs';

type Topic = z.infer<typeof culturalSchema>;

// Read when the app is built. The content type `cultural` checks the files, so not again here.
const files: Record<string, string> = import.meta.glob('../../../../content/cultural/*.yaml', { query: '?raw', import: 'default', eager: true });

/** The six topics of the cultural knowledge exam, in the exam's own order. Drafts are served only in development and tests. */
export const TOPICS: Topic[] = ['symbols', 'history', 'literature-music', 'institutions', 'rights-duties', 'everyday-life'].flatMap((id) => {
  const text = files[`../../../../content/cultural/${id}.yaml`];
  const topic: Topic | undefined = text && parse(text);
  return topic && (topic.status !== 'draft' || env.IMPORT_DRAFTS) ? [topic] : [];
});
export const findTopic = (id: string) => TOPICS.find((t) => t.id === id);

/** The card of a topic's word: the importer writes it under this id. */
const cardOf = (hu: string) => `vocab:cultural:${hu}`;

/** The topic's words. A word whose dictionary entry has a card in the learner's review already counts as in it. */
export async function topicWords(topic: Topic, userId?: string): Promise<EndingItem[]> {
  const db = getDb();
  const cards = await db
    .select({ id: srsItems.id, entryId: srsItems.entryId })
    .from(srsItems)
    .where(inArray(srsItems.id, topic.words.map((w) => cardOf(w.hu))));
  const entries = cards.flatMap((c) => c.entryId ?? []);
  const held = userId
    ? await db
        .select({ id: srsItems.id, entryId: srsItems.entryId })
        .from(userSrsState)
        .innerJoin(srsItems, eq(srsItems.id, userSrsState.srsItemId))
        .where(and(eq(userSrsState.userId, userId), or(inArray(srsItems.id, cards.map((c) => c.id)), inArray(srsItems.entryId, entries))))
    : [];
  return topic.words.map(({ hu, en }) => {
    const card = cards.find((c) => c.id === cardOf(hu));
    return { hu, en, cardId: card?.id ?? null, inReview: !!card && held.some((h) => h.id === card.id || (h.entryId !== null && h.entryId === card.entryId)) };
  });
}

/** Puts one of the topic's words, or all of them, in the learner's review. False if the topic has no such card. */
export async function addTopicWords(userId: string, topic: Topic, cardId?: string): Promise<boolean> {
  const wanted = (await topicWords(topic, userId)).filter((w) => w.cardId && (cardId === undefined || w.cardId === cardId));
  if (cardId !== undefined && !wanted.length) return false;
  await getDb().transaction(async (tx) => {
    for (const word of wanted) if (!word.inReview) await addCard(tx, userId, word.cardId!);
  });
  return true;
}

/** The readers about each topic, by its id; none while Read is switched off. */
export async function topicReaders(userId?: string) {
  if (isSwitchedOff('/read')) return new Map<string, never[]>();
  const readers = (await listStories(userId)).filter((s) => s.examTopic !== null);
  return Map.groupBy(
    readers.map(({ id, title, titleEn, level, examTopic, progress }) => ({ id, title, titleEn, level, topic: examTopic as string, read: progress === 'finished' })),
    (r) => r.topic
  );
}
