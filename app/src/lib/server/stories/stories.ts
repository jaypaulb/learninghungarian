import { and, asc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { headword, senseKey, wordKey } from '$lib/engine/reader';
import type { StoryToken } from '$lib/engine/story';
import { getDb } from '$lib/server/db';
import { dictEntries, stories, storyLemmas, storySentences, userLemmaState, userStoryProgress } from '$lib/server/db/schema';
import { recordExposures, TooManyWords, type Met } from '$lib/server/words/state';

/** Stories a visitor of the live site can open. Drafts are imported only for development and tests. */
export const published = ne(stories.status, 'draft');

const summary = {
  id: stories.id,
  title: stories.title,
  titleEn: stories.titleEn,
  level: stories.level,
  status: stories.status,
  minutes: stories.minutes
};

export const listStories = () =>
  getDb().select(summary).from(stories).orderBy(asc(stories.level), asc(stories.series), asc(stories.position), asc(stories.id));

/** The story after this one in its series; none for a story on its own. A published story never leads to a draft. */
async function nextInSeries(story: typeof stories.$inferSelect) {
  if (story.series === 'single') return null;
  const [next] = await getDb()
    .select({ id: stories.id, title: stories.title, titleEn: stories.titleEn })
    .from(stories)
    .where(
      and(
        eq(stories.series, story.series),
        or(gt(stories.position, story.position), and(eq(stories.position, story.position), gt(stories.id, story.id))),
        story.status === 'draft' ? undefined : published
      )
    )
    .orderBy(asc(stories.position), asc(stories.id))
    .limit(1);
  return next ?? null;
}

const sentencesOf = (storyId: string) =>
  getDb()
    .select({ sid: storySentences.sid, hu: storySentences.hu, en: storySentences.en, speaker: storySentences.speaker, tokens: storySentences.tokens })
    .from(storySentences)
    .where(eq(storySentences.storyId, storyId))
    .orderBy(asc(storySentences.position));

/** A story as the reader shows it; undefined if there is none. */
export async function getStory(id: string) {
  const [story] = await getDb().select().from(stories).where(eq(stories.id, id));
  if (!story) return;
  const { title, titleEn, level, status, minutes } = story;
  const [sentences, next] = await Promise.all([sentencesOf(id), nextInSeries(story)]);
  return { id, title, titleEn, level, status, minutes, sentences, next };
}

export type StoryWords = Record<string, { entryId: number; exposures: number }>;

/**
 * The dictionary word of each `wordKey` in the story, and how often the learner has met it in that
 * meaning. The words are those the import found (story_lemmas), chosen as it chooses them. A word the
 * dictionary lacks, or has retired, is left out: nothing can be kept about it.
 */
export async function learnerWords(userId: string, storyId: string, tokens: StoryToken[]): Promise<StoryWords> {
  const rows = await getDb()
    .select({
      entryId: dictEntries.id,
      lemma: dictEntries.lemma,
      pos: dictEntries.pos,
      sense: userLemmaState.senseKey,
      exposures: userLemmaState.exposures
    })
    .from(storyLemmas)
    .innerJoin(dictEntries, eq(dictEntries.id, storyLemmas.entryId))
    .leftJoin(userLemmaState, and(eq(userLemmaState.entryId, dictEntries.id), eq(userLemmaState.userId, userId)))
    .where(and(eq(storyLemmas.storyId, storyId), isNull(dictEntries.retiredAt)))
    .orderBy(sql`${dictEntries.freqRank} NULLS LAST`, asc(dictEntries.id));
  const words: StoryWords = {};
  for (const token of tokens) {
    const key = wordKey(token);
    if (!key || Object.hasOwn(words, key)) continue;
    const entry = rows.find((r) => r.lemma === headword(token) && (!token.pos || r.pos === token.pos));
    if (!entry) continue;
    const met = rows.find((r) => r.entryId === entry.entryId && r.sense === senseKey(token.g));
    words[key] = { entryId: entry.entryId, exposures: met?.exposures ?? 0 };
  }
  return words;
}

export async function storyProgress(userId: string, storyId: string) {
  const [row] = await getDb()
    .select({ status: userStoryProgress.status, lastPosition: userStoryProgress.lastPosition })
    .from(userStoryProgress)
    .where(and(eq(userStoryProgress.userId, userId), eq(userStoryProgress.storyId, storyId)));
  return row ?? null;
}

type Reading = {
  /** The furthest sentence reached. */
  position: number;
  /** Only at the end: how often each `wordKey` was shown since the learner last asked for its meaning. */
  met?: Record<string, number>;
};

/**
 * Keep how far the learner has read; with `met`, that they finished. False if there is no such story.
 * The page may be older than the story: what the story no longer has is left out, never refused.
 * shortcut: a finish sent again after its answer was lost counts the words twice, which at worst hides
 * their English one reading early; give it an event id if the counts ever decide more than that.
 */
export async function saveReading(userId: string, storyId: string, { position, met }: Reading): Promise<boolean> {
  const sentences = await sentencesOf(storyId);
  if (!sentences.length) return false;
  const tokens = sentences.flatMap((s) => s.tokens);
  const words = met ? await learnerWords(userId, storyId, tokens) : {};
  const occurrences = Map.groupBy(tokens, wordKey);
  const exposures: Met[] = Object.entries(words).flatMap(([key, { entryId }]) => {
    const times = met && Object.hasOwn(met, key) ? Math.min(met[key], occurrences.get(key)!.length) : 0;
    return times > 0 ? [{ entryId, senseKey: key.slice(key.indexOf('|') + 1), times }] : [];
  });
  const lastPosition = Math.min(position, sentences.length - 1);
  const now = new Date();
  await getDb().transaction(async (tx) => {
    await tx
      .insert(userStoryProgress)
      .values({ userId, storyId, status: met ? 'finished' : 'started', lastPosition, finishedAt: met && now })
      .onConflictDoUpdate({
        target: [userStoryProgress.userId, userStoryProgress.storyId],
        set: { lastPosition, ...(met && { status: 'finished' as const, finishedAt: sql`coalesce(${userStoryProgress.finishedAt}, ${now.toISOString()}::timestamptz)` }) }
      });
    try {
      await tx.transaction((inner) => recordExposures(inner, userId, exposures));
    } catch (e) {
      // An account that is full of words can still finish a story.
      if (!(e instanceof TooManyWords)) throw e;
    }
  });
  return true;
}
