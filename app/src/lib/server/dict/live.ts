import { and, eq, isNull, type SQL } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms } from '#lib/server/db/schema.ts';

// Read the dictionary through these: retired words stay in the tables but must not be found.
// Only code that shows a word a learner already saved may read `dictEntries` by id directly.

/** Words that are still in the source and match `where`. */
export const liveEntries = (where: SQL) =>
  getDb()
    .select()
    .from(dictEntries)
    .where(and(isNull(dictEntries.retiredAt), where));

/** Forms of live words that match `where`, each with its word. Check `uncertain` before showing `tags`. */
export const liveForms = (where: SQL) =>
  getDb()
    .select({
      form: dictForms.form,
      tags: dictForms.tags,
      uncertain: dictForms.uncertain,
      position: dictForms.position,
      otherWord: dictForms.otherWord,
      entry: dictEntries
    })
    .from(dictForms)
    .innerJoin(dictEntries, eq(dictForms.entryId, dictEntries.id))
    .where(and(isNull(dictEntries.retiredAt), where));
