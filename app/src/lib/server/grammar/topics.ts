import { and, arrayContains, asc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, grammarTopics, lessons } from '#lib/server/db/schema.ts';
import { liveEntries } from '#lib/server/dict/live.ts';
import { entryPath } from '#lib/word/entry.ts';

// Production never imports drafts, so whatever is in the table and not retired may be shown.
const live = eq(grammarTopics.retired, false);
const link = { id: grammarTopics.id, title: grammarTopics.title };
const order = [asc(grammarTopics.level), asc(grammarTopics.title), asc(grammarTopics.id)];

export const listTopics = () =>
  getDb()
    .select({ ...link, level: grammarTopics.level, summary: grammarTopics.summary, status: grammarTopics.status })
    .from(grammarTopics)
    .where(live)
    .orderBy(...order);

export const topicsForLesson = (lessonId: string) =>
  getDb()
    .select(link)
    .from(grammarTopics)
    .where(and(live, arrayContains(grammarTopics.lessons, [lessonId])))
    .orderBy(...order);

/** The pages that have this word in a table of its forms (`forms` in the table's payload). */
export const topicsForWord = (lemma: string, pos: string) =>
  getDb()
    .select(link)
    .from(grammarTopics)
    .where(
      and(
        live,
        sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${grammarTopics.blocks}) b, jsonb_array_elements(b->'payload'->'rows') r
          WHERE b->'payload'->'forms'->>'pos' = ${pos} AND r->>(b->'payload'->'forms'->>'lemma')::int = ${lemma})`
      )
    )
    .orderBy(...order);

/** The words of those tables that have a page in the dictionary, in the order of the tables, with its address. */
export async function tableWords(blocks: (typeof grammarTopics.$inferSelect)['blocks']): Promise<{ lemma: string; path: string }[]> {
  const words = blocks.flatMap(({ payload }) => {
    const { forms, rows } = payload as { forms?: { lemma: number; pos: string }; rows?: string[][] };
    return forms && rows ? rows.map((row) => ({ lemma: row[forms.lemma], pos: forms.pos })) : [];
  });
  if (!words.length) return [];
  const entries = await liveEntries(inArray(dictEntries.lemma, words.map((w) => w.lemma)));
  const found = words.filter((w) => entries.some((e) => e.lemma === w.lemma && e.pos === w.pos)).map((w) => w.lemma);
  return [...new Set(found)].map((lemma) => ({ lemma, path: entryPath(lemma) }));
}

/** A page with the titles of what it links to; undefined if there is none. */
export async function getTopic(id: string) {
  const db = getDb();
  const [topic] = await db.select().from(grammarTopics).where(eq(grammarTopics.id, id));
  if (!topic) return;
  const taughtIn = await db.select({ id: lessons.id, title: lessons.title }).from(lessons).where(inArray(lessons.id, topic.lessons));
  const related = await db.select(link).from(grammarTopics).where(and(live, inArray(grammarTopics.id, topic.related))).orderBy(...order);
  return {
    ...topic,
    // In the order the file names them.
    taughtIn: taughtIn.sort((a, b) => topic.lessons.indexOf(a.id) - topic.lessons.indexOf(b.id)),
    relatedTopics: related
  };
}
