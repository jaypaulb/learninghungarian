// What a word's page shows. The audio (W12) adds its own part.
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, exercises, exerciseSrsItems, lessons, modules, srsItems } from '#lib/server/db/schema.ts';
import { topicsForWord } from '#lib/server/grammar/topics.ts';
import { byMeaning } from '../../../../scripts/dict/levels.mjs';
import { examplesFor } from './examples';
import { liveEntries, liveForms } from './live';
import { headwordAudio } from './media';
import { formTables } from './tables';

type Entry = typeof dictEntries.$inferSelect;

/** Only words with a level are offered to search engines; the sitemap lists the same ones. */
export const indexable = (e: Pick<Entry, 'level' | 'formOf'>) => !!e.level && !e.formOf;

/** The lessons that teach each of these words of one spelling, in the order of the course. */
async function taughtIn(entries: Entry[]) {
  const { lemma } = entries[0];
  const rows = await getDb()
    .selectDistinct({
      entryId: srsItems.entryId,
      english: sql<string>`coalesce(${srsItems.payload}->>'back', '')`,
      id: lessons.id,
      title: lessons.title,
      tier: modules.tier,
      module: modules.position,
      position: lessons.position
    })
    .from(srsItems)
    .innerJoin(exerciseSrsItems, eq(exerciseSrsItems.srsItemId, srsItems.id))
    .innerJoin(exercises, eq(exercises.id, exerciseSrsItems.exerciseId))
    .innerJoin(lessons, eq(lessons.id, exercises.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(
      and(
        eq(srsItems.kind, 'vocab'),
        ne(lessons.status, 'draft'),
        or(
          inArray(srsItems.entryId, entries.map((e) => e.id)),
          // A card is linked only where its spelling is one word (words/link.ts).
          and(isNull(srsItems.entryId), sql`rtrim(${srsItems.payload}->>'front', '?!.… ') = ${lemma}`)
        )
      )
    )
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position), asc(lessons.id));
  const words = entries.map((e) => ({ lemma, pos: e.pos, gloss: e.glossesText }));
  const pos = new Map(entries.map((e) => [e.id, e.pos]));
  return (entryId: number) => {
    // Of words spelled alike, the one the lesson's meaning fits, as for the levels.
    const mine = rows.filter((r) => (r.entryId ? r.entryId === entryId : byMeaning(words, r.english).some((w) => w.pos === pos.get(entryId))));
    return mine.map(({ id, title }) => ({ id, title })).filter((l, i, all) => all.findIndex((o) => o.id === l.id) === i);
  };
}

/** Sentences that surely have this word; for a word without any (nem, jó: spelled like others), the suggested ones. */
async function examplesOf(entryId: number) {
  const certain = await examplesFor(entryId);
  return certain.length ? certain : examplesFor(entryId, undefined, { suggestions: true });
}

/** Every dictionary word with this exact spelling, one for each part of speech; empty if there is none. */
export async function wordSections(spelling: string) {
  const lemma = spelling.normalize('NFC');
  // Postgres refuses the zero byte.
  if (/\p{Cc}/u.test(lemma)) return [];
  const entries = await liveEntries(eq(dictEntries.lemma, lemma)).orderBy(
    sql`${dictEntries.formOf} is not null`,
    asc(dictEntries.freqRank),
    asc(dictEntries.id)
  );
  if (!entries.length) return [];
  const ids = entries.map((e) => e.id);
  const [lessonsOf, forms, audio] = await Promise.all([taughtIn(entries), liveForms(inArray(dictForms.entryId, ids)), headwordAudio(ids)]);
  return Promise.all(
    entries.map(async (e) => ({
      id: e.id,
      lemma: e.lemma,
      pos: e.pos,
      ipa: e.ipa,
      audio: audio[e.id] ?? null,
      level: e.level,
      glosses: e.glosses,
      formOf: e.formOf,
      sourceUrl: e.sourceUrl,
      indexable: indexable(e),
      tables: formTables(e.pos, forms.filter((f) => f.entry.id === e.id)),
      examples: await examplesOf(e.id),
      lessons: lessonsOf(e.id),
      grammar: isSwitchedOff('/grammar') ? [] : await topicsForWord(e.lemma, e.pos)
    }))
  );
}
export type WordSection = Awaited<ReturnType<typeof wordSections>>[number];
