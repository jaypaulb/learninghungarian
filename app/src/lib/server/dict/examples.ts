// Example sentences for a word (W07). Every item carries the credit its licence asks for, for the
// sentence and for its translation: show it wherever the sentence is shown (docs/licences.md).
import { readFileSync } from 'node:fs';
import { clipUrl } from '../../../../scripts/clip-url.mjs';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, sentenceLemmas, sentences } from '#lib/server/db/schema.ts';
import { sentenceUrl } from '../../../../scripts/dict/sentence-licences.mjs';

// Dictionary rows keep the file id. Read the release manifest once, only on the server.
let manifest: import('../../../../scripts/audio-manifest.mjs').Manifest;
export function dictionaryClip(audioId: string) {
  const [voice, id] = audioId.split('/');
  return clipUrl((manifest ??= JSON.parse(readFileSync('audio-manifest.json', 'utf8'))), id, voice);
}

/**
 * Sentences with this word, easiest vocabulary (grammar is not graded) and shortest first. Only certain links, unless `suggestions`:
 * then also those where the language model chose the reading (`certain: false`), after the others.
 */
export async function examplesFor(entryId: number, limit = 5, { suggestions = false } = {}) {
  const rows = await getDb()
    .select({ s: sentences, certain: sentenceLemmas.certain })
    .from(sentenceLemmas)
    .innerJoin(sentences, eq(sentences.id, sentenceLemmas.sentenceId))
    // A retired word keeps its rows until the next seeding, but is not found.
    .innerJoin(dictEntries, and(eq(dictEntries.id, sentenceLemmas.entryId), isNull(dictEntries.retiredAt)))
    .where(and(eq(sentenceLemmas.entryId, entryId), suggestions ? undefined : eq(sentenceLemmas.certain, true)))
    .orderBy(sql`${sentenceLemmas.certain} desc`, asc(sentences.level), sql`length(${sentences.hu})`, asc(sentences.id))
    .limit(limit);
  return rows.map(({ s, certain }) => ({
    id: s.id,
    hu: s.hu,
    en: s.en,
    level: s.level,
    certain,
    audio: s.audioId ? dictionaryClip(s.audioId) : null,
    author: s.author,
    sourceUrl: sentenceUrl(s.sourceId),
    licence: s.licence,
    licenceUrl: s.licenceUrl,
    enAuthor: s.enAuthor,
    enSourceUrl: sentenceUrl(s.enSourceId),
    enLicence: s.enLicence,
    enLicenceUrl: s.enLicenceUrl
  }));
}
