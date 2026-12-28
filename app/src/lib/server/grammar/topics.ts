import { and, arrayContains, asc, eq, inArray } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { grammarTopics, lessons } from '$lib/server/db/schema';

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
