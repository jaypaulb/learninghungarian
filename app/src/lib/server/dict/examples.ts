// Example sentences for a word (W07). Every item carries the credit its licence asks for, for the
// sentence and for its translation: show it wherever the sentence is shown (docs/licences.md).
import { and, asc, eq, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { sentenceLemmas, sentences } from '$lib/server/db/schema';

export const LICENCE_URLS: Record<string, string> = {
  'CC BY 2.0 FR': 'https://creativecommons.org/licenses/by/2.0/fr/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/'
};
const sourceUrl = (id: string) => `https://tatoeba.org/en/sentences/show/${id}`;

/**
 * Sentences with this word, easiest and shortest first. Only certain links, unless `suggestions`:
 * then also those where the language model chose the reading (`certain: false`), after the others.
 */
export async function examplesFor(entryId: number, limit = 5, { suggestions = false } = {}) {
  const rows = await getDb()
    .select({ s: sentences, certain: sentenceLemmas.certain })
    .from(sentenceLemmas)
    .innerJoin(sentences, eq(sentences.id, sentenceLemmas.sentenceId))
    .where(and(eq(sentenceLemmas.entryId, entryId), suggestions ? undefined : eq(sentenceLemmas.certain, true)))
    .orderBy(sql`${sentenceLemmas.certain} desc`, asc(sentences.level), sql`length(${sentences.hu})`, asc(sentences.id))
    .limit(limit);
  return rows.map(({ s, certain }) => ({
    id: s.id,
    hu: s.hu,
    en: s.en,
    level: s.level,
    certain,
    author: s.author,
    sourceUrl: sourceUrl(s.sourceId),
    licence: s.licence,
    licenceUrl: LICENCE_URLS[s.licence],
    enAuthor: s.enAuthor,
    enSourceUrl: sourceUrl(s.enSourceId),
    enLicence: s.enLicence,
    enLicenceUrl: LICENCE_URLS[s.enLicence]
  }));
}
