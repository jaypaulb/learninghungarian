import { and, asc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { headword, senseKey, wordKey } from '#lib/engine/reader.ts';
import type { StoryToken } from '#lib/engine/story.ts';
import { inOrder } from '#lib/read/library.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, stories, storyLemmas, storySentences, userLemmaState, userStoryProgress } from '#lib/server/db/schema.ts';
import { knownEntryIds, recordExposures, type Met } from '#lib/server/words/state.ts';
import { countStory } from '#lib/server/habit/activity.ts';
import { clampOccurredAt } from '#lib/server/progress/attempt-log.ts';
import { loadTimings, withTimes, type Timings } from './timings';

/**
 * The stories that are served. Drafts are among them only where they are imported, for development and
 * tests: the production import skips them, and retires a story that was withdrawn (as with drills).
 */
export const live = isNull(stories.retiredAt);
/** The live stories that are not drafts: what a search engine or a published story may lead to. */
export const published = and(live, ne(stories.status, 'draft'));

const summary = {
  id: stories.id,
  title: stories.title,
  titleEn: stories.titleEn,
  level: stories.level,
  status: stories.status,
  minutes: stories.minutes
};

/** The library's stories, in the order it shows them, with how far this learner is in each. */
export async function listStories(userId: string | null = null) {
  const rows = await getDb()
    .select({
      ...summary,
      series: stories.series,
      position: stories.position,
      examTopic: stories.examTopic,
      progress: userStoryProgress.status,
      finishedAt: userStoryProgress.finishedAt
    })
    .from(stories)
    // No user id is null, which matches no row.
    .leftJoin(userStoryProgress, and(eq(userStoryProgress.storyId, stories.id), userId ? eq(userStoryProgress.userId, userId) : sql`false`))
    .where(live);
  return inOrder(rows);
}

/**
 * For each story, the percentage of its word occurrences that are words the learner knows, rounded
 * down. A story with no rows in story_lemmas (no dictionary at import) is not in the map.
 */
export async function knownShares(userId: string): Promise<Map<string, number>> {
  const ids = `{${[...(await knownEntryIds(userId))].join(',')}}`; // one parameter, however many words
  // Joined, not `= ANY(ids)`: that takes the array apart for every row, seconds at the library's full size.
  const rows = await getDb()
    .select({
      storyId: storyLemmas.storyId,
      share: sql<number>`(100 * coalesce(sum(${storyLemmas.occurrences}) FILTER (WHERE known.id IS NOT NULL), 0) / sum(${storyLemmas.occurrences}))::int`
    })
    .from(storyLemmas)
    .innerJoin(stories, eq(stories.id, storyLemmas.storyId))
    .leftJoin(sql`(SELECT DISTINCT unnest(${ids}::int[]) AS id) AS known`, sql`known.id = ${storyLemmas.entryId}`)
    .where(live)
    .groupBy(storyLemmas.storyId);
  return new Map(rows.map((r) => [r.storyId, r.share]));
}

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
        story.status === 'draft' ? live : published
      )
    )
    .orderBy(asc(stories.position), asc(stories.id))
    .limit(1);
  return next ?? null;
}

/** None if there is no such story, or it is retired. */
export const sentencesOf = (storyId: string) =>
  getDb()
    .select({ sid: storySentences.sid, hu: storySentences.hu, en: storySentences.en, speaker: storySentences.speaker, paragraph: storySentences.paragraph, tokens: storySentences.tokens, audioUrl: storySentences.audioUrl, image: storySentences.image })
    .from(storySentences)
    .innerJoin(stories, eq(stories.id, storySentences.storyId))
    .where(and(eq(storySentences.storyId, storyId), live))
    .orderBy(asc(storySentences.position));

let timings: Timings | undefined; // read at the first story that is opened

/** A story as the reader shows it; undefined if there is none, or it is retired. */
export async function getStory(id: string) {
  const [story] = await getDb().select().from(stories).where(and(eq(stories.id, id), live));
  if (!story) return;
  const { title, titleEn, level, series, status, minutes, contentVersion } = story;
  const [sentences, next] = await Promise.all([sentencesOf(id), nextInSeries(story)]);
  timings ??= loadTimings();
  return { id, title, titleEn, level, series, status, minutes, contentVersion, notes: story.notes, sentences: withTimes(sentences, timings), next };
}

/** The row of the token's dictionary word; `rows` come most frequent first. */
export const entryFor = <T extends { lemma: string; pos: string }>(rows: T[], token: StoryToken) =>
  rows.find((r) => r.lemma === headword(token) && (!token.pos || r.pos === token.pos));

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
    const entry = entryFor(rows, token);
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
  /** Only at the end. */
  finish?: {
    /** Made when the story was opened, so that a finish sent again counts once. */
    readingId: string;
    /** How often each `wordKey` was shown since the learner last asked for its meaning. */
    met: Record<string, number>;
    /** When the learner finished, by their device. */
    at?: Date;
  };
};

/**
 * Keep the furthest the learner has read, whatever order the requests arrive in; with `finish`, that
 * they finished and the words they met. The same reading finished again changes nothing. False if there
 * is no such story. The page may be older than the story: what the story no longer has is left out,
 * never refused.
 */
export async function saveReading(userId: string, storyId: string, { position, finish }: Reading): Promise<boolean> {
  const sentences = await sentencesOf(storyId);
  if (!sentences.length) return false;
  const tokens = sentences.flatMap((s) => s.tokens);
  const words = finish ? await learnerWords(userId, storyId, tokens) : {};
  const occurrences = Map.groupBy(tokens, wordKey);
  const exposures: Met[] = Object.entries(words).flatMap(([key, { entryId }]) => {
    const times = finish && Object.hasOwn(finish.met, key) ? Math.min(finish.met[key], occurrences.get(key)!.length) : 0;
    return times > 0 ? [{ entryId, senseKey: key.slice(key.indexOf('|') + 1), times }] : [];
  });
  const last = sentences.length - 1;
  const now = new Date();
  const at = finish?.at ? clampOccurredAt(finish.at, now) : now;
  const { lastPosition, finishedAt, lastReadingId } = userStoryProgress;
  await getDb().transaction(async (tx) => {
    const written = await tx
      .insert(userStoryProgress)
      .values({
        userId,
        storyId,
        status: finish ? 'finished' : 'started',
        lastPosition: Math.min(position, last),
        lastReadingId: finish?.readingId
      })
      .onConflictDoUpdate({
        target: [userStoryProgress.userId, userStoryProgress.storyId],
        set: {
          lastPosition: sql`least(greatest(${lastPosition}, excluded.last_position), ${last}::int)`, // the story may be shorter now
          ...(finish && { status: 'finished' as const, lastReadingId: finish.readingId })
        },
        setWhere: finish && sql`${lastReadingId} IS DISTINCT FROM excluded.last_reading_id`
      })
      .returning({ storyId: userStoryProgress.storyId });
    if (written.length) await recordExposures(tx, userId, exposures);
    if (!finish) return;
    // `finishedAt` is the first finish only. The row comes back only from the change to finished, so it is counted once.
    const first = await tx
      .update(userStoryProgress)
      .set({ finishedAt: at })
      .where(and(eq(userStoryProgress.userId, userId), eq(userStoryProgress.storyId, storyId), isNull(finishedAt)))
      .returning({ storyId: userStoryProgress.storyId });
    if (first.length) await countStory(tx, userId, storyId, at);
  });
  return true;
}
