import { and, eq, inArray, isNull } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { getDb } from '#lib/server/db/index.ts';
import { drills, grammarTopics, scenarios, stories, type LessonLinks } from '#lib/server/db/schema.ts';

type Item = { id: string; title: string; titleEn?: string };

const CARDS: { kind: keyof LessonLinks; area: string; title: string; about: string; find(ids: string[]): PromiseLike<Item[]> }[] = [
  {
    kind: 'stories',
    area: '/read',
    title: /* i18n */ 'Read',
    about: /* i18n */ 'What this lesson taught, in a story',
    find: (ids) =>
      getDb()
        .select({ id: stories.id, title: stories.title, titleEn: stories.titleEn })
        .from(stories)
        .where(and(inArray(stories.id, ids), isNull(stories.retiredAt)))
  },
  {
    kind: 'grammar',
    area: '/grammar',
    title: /* i18n */ 'Look it up',
    about: /* i18n */ 'The rule on one page, with examples',
    find: (ids) =>
      getDb()
        .select({ id: grammarTopics.id, title: grammarTopics.title })
        .from(grammarTopics)
        .where(and(inArray(grammarTopics.id, ids), eq(grammarTopics.retired, false)))
  },
  {
    kind: 'drills',
    area: '/practice',
    title: /* i18n */ 'Practise',
    about: /* i18n */ 'A short round of questions',
    find: (ids) =>
      getDb()
        .select({ id: drills.id, title: drills.title })
        .from(drills)
        .where(and(inArray(drills.id, ids), isNull(drills.retiredAt)))
  },
  {
    kind: 'scenarios',
    area: '/speak',
    title: /* i18n */ 'Speak',
    about: /* i18n */ 'A conversation to act out',
    find: (ids) => getDb().select({ id: scenarios.id, title: scenarios.title }).from(scenarios).where(inArray(scenarios.id, ids))
  }
];

/** The cards at the end of a lesson: only for areas that are switched on, and only for links that still lead somewhere. */
export async function keepGoing(links: LessonLinks) {
  const cards = await Promise.all(
    CARDS.map(async ({ kind, area, title, about, find }) => {
      const ids = isSwitchedOff(area) ? [] : (links[kind] ?? []);
      const found = ids.length ? await find(ids) : [];
      const items = found
        .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) // in the order the file names them
        .map(({ id, ...item }) => ({ ...item, href: `${area}/${id}` }));
      return { title, about, items };
    })
  );
  return cards.filter((c) => c.items.length > 0);
}
