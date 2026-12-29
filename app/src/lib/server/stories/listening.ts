/** Dictation and shadowing: a story's sentences that have audio, and the record of a dictated one. */
import { error } from '@sveltejs/kit';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { getDb } from '#lib/server/db/index.ts';
import { stories, storySentences } from '#lib/server/db/schema.ts';
import { logEvent, type EventOptions } from '#lib/server/progress/attempt-log.ts';
import { getStory, live } from './stories';

/** A 404 if there is no such story. Only its sentences with a clip are offered, which may be none. */
export async function listeningStory(id: string) {
  const story = await getStory(id);
  const sentences = story?.sentences.flatMap(({ sid, hu, en, audioUrl }) => (audioUrl ? [{ sid, hu, en, audioUrl }] : []));
  if (!story || !sentences) error(404, 'Story not found');
  const { title, titleEn, level, series } = story;
  return { id, title, titleEn, level, series, sentences };
}

/**
 * Stores one dictated sentence (`ref` is `story:<story id>:<sentence id>`) as an event, and nothing
 * else: no lesson progress, score or review card changes. Returns false if there is no such sentence.
 */
export async function recordDictation(userId: string, ref: string, result: AnswerClass, { selfGraded: _, endsRound: __, ...event }: EventOptions & { endsRound?: boolean } = {}): Promise<boolean> {
  const [, storyId, sid] = /^story:([a-z0-9-]+):([a-z0-9-]+)$/.exec(ref) ?? [];
  if (!sid) return false;
  const [sentence] = await getDb()
    .select({ sid: storySentences.sid })
    .from(storySentences)
    .innerJoin(stories, eq(stories.id, storySentences.storyId))
    .where(and(eq(stories.id, storyId), live, eq(storySentences.sid, sid), isNotNull(storySentences.audioUrl)));
  if (!sentence) return false;
  await getDb().transaction((tx) => logEvent(tx, userId, { ...event, source: 'story', ref, result }));
  return true;
}
