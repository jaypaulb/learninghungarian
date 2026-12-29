import * as env from '$app/env/private';
import { and, asc, eq, inArray, like, or } from 'drizzle-orm';
import { parse } from 'yaml';
import type { z } from 'zod';
import type { Item } from '#lib/engine/exam-rules.ts';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { TRACKS, type TrackExam, type TrackSlug } from '#lib/exams/tracks.ts';
import { isSwitchedOff } from '#lib/features.ts';
import { getDb } from '#lib/server/db/index.ts';
import { attemptLog, scenarios, srsItems, userSrsState } from '#lib/server/db/schema.ts';
import { logEvent, type EventOptions } from '#lib/server/progress/attempt-log.ts';
import type { EndingItem } from '#lib/server/stories/ending.ts';
import { listStories } from '#lib/server/stories/stories.ts';
import { addCard } from '#lib/server/words/state.ts';
import type { culturalSchema } from '../../../../scripts/content-schema.mjs';

type Topic = Omit<z.infer<typeof culturalSchema>, 'questions'> & { questions: (Item & { sources: string[] })[] };

// Read when the app is built. The content type `cultural` checks the files, so not again here.
const files: Record<string, string> = import.meta.glob(
  ['../../../../content/cultural/*.yaml', '../../../../content/citizenship/*.yaml'],
  { query: '?raw', import: 'default', eager: true }
);
const load = (exam: TrackExam, ids: string[]): Topic[] =>
  ids.flatMap((id) => {
    const text = files[`../../../../content/${exam}/${id}.yaml`];
    const topic: Topic | undefined = text && parse(text);
    return topic && (topic.status !== 'draft' || env.IMPORT_DRAFTS) ? [topic] : [];
  });

/** The topics of each track, in the exam's own order. Drafts are served only in development and tests. */
export const TOPICS: Record<TrackExam, Topic[]> = {
  cultural: load('cultural', ['symbols', 'history', 'literature-music', 'institutions', 'rights-duties', 'everyday-life']),
  citizenship: load('citizenship', ['europe', 'emblems', 'turning-points', 'arts-sciences', 'literature', 'state-institutions', 'administration', 'civic-rights', 'citizenship'])
};
export const topicsOf = (slug: string) => TOPICS[TRACKS[slug as TrackSlug].exam];
export const findTopic = (slug: string, id: string) => topicsOf(slug).find((t) => t.id === id);

/** The card of a topic's word: the importer writes it under this id. A word of both tracks has one card. */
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

/** The readers about each topic, by its id, for all tracks; none while Read is switched off. A topic names its readers, or a reader its topic. */
export async function topicReaders(userId?: string) {
  if (isSwitchedOff('/read')) return new Map<string, never[]>();
  const all = (await listStories(userId)).map(({ id, title, titleEn, level, examTopic, progress }) => ({ id, title, titleEn, level, topic: examTopic as string | null, read: progress === 'finished' }));
  return new Map(
    Object.values(TOPICS).flat().map((t) => [t.id as string, t.readers ? t.readers.flatMap((id) => all.find((r) => r.id === id) ?? []) : all.filter((r) => r.topic === t.id)])
  );
}

/** The practice conversations for the oral part of the citizenship exam; none while Speak is switched off. */
export const oralPractice = async (slug: string) =>
  slug !== 'citizenship' || isSwitchedOff('/speak')
    ? []
    : getDb()
        .select({ id: scenarios.id, title: scenarios.title })
        .from(scenarios)
        .where(like(scenarios.id, 'citizenship-oral-%'))
        .orderBy(asc(scenarios.id));

const examOf = (ref: string) => ref.split(':')[0] as TrackExam;
/** True for the `ref` of a topic quiz's question. */
export const isQuizRef = (ref: string) => Object.hasOwn(TOPICS, examOf(ref));

/** Records one answer of a topic quiz; `ref` is `<exam>:<question id>`. False if there is no such question. */
export async function recordQuizAnswer(userId: string, ref: string, result: AnswerClass, { selfGraded: _, ...event }: EventOptions = {}): Promise<boolean> {
  const exam = examOf(ref);
  if (!TOPICS[exam].some((t) => t.questions.some((q) => ref === `${exam}:${q.id}`))) return false;
  await getDb().transaction((tx) => logEvent(tx, userId, { ...event, source: 'exam', ref, result }));
  return true;
}

/** The quiz questions this learner has answered right at least once, by id. */
export async function rightAnswers(userId: string, slug: string): Promise<Set<string>> {
  const prefix = `${TRACKS[slug as TrackSlug].exam}:`;
  const rows = await getDb()
    .selectDistinct({ ref: attemptLog.ref })
    .from(attemptLog)
    .where(and(eq(attemptLog.userId, userId), eq(attemptLog.source, 'exam'), eq(attemptLog.result, 'correct'), like(attemptLog.ref, `${prefix}%`)));
  return new Set(rows.map((r) => r.ref!.slice(prefix.length)));
}
