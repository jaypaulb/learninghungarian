import { and, asc, eq, isNull, like, sql, type SQL } from 'drizzle-orm';
import { stripDiacritics } from '$lib/engine/validate';
import { dictEntries } from '$lib/server/db/schema';
import { liveEntries } from './live';
import { candidates, EDGES, type Usage } from './lookup';

/** Longer than any word of the dictionary. A longer query finds nothing. */
export const MAX_QUERY = 100;
export const MAX_RESULTS = 50;

export interface Result {
  entryId: number;
  lemma: string;
  pos: string;
  glosses: string[];
  level: string | null;
  /** How it was found, in the order of the list. */
  match: 'word' | 'form' | 'prefix' | 'meaning';
  /** For `form`: the spelling that was found, and the word or words it is a form of. `doubtful`: say "may be". */
  form?: { spelling: string; of: string; doubtful: boolean; usage: Usage[] };
}

/** `lemma_plain` holds lower case without accents. */
const plainOf = (s: string) => stripDiacritics(s.toLowerCase());

/** The commonest first; words without a rank come last. */
const byRank = [asc(dictEntries.freqRank), asc(dictEntries.lemma), asc(dictEntries.id)];

/** Words of their own, not the pages of inflected forms. */
const headwords = (where: SQL) => liveEntries(and(isNull(dictEntries.formOf), where)!).orderBy(...byRank);

/**
 * Words for what somebody typed, Hungarian or English, best first: the word itself, words it is a form
 * of, words that start with it (accents ignored), and words with it in their meaning. An empty query
 * finds nothing, and so does one that is too long or holds a control character.
 */
export async function search(query: string, limit = 20): Promise<Result[]> {
  if (query.length > MAX_QUERY || /\p{Cc}/u.test(query)) return [];
  const q = query.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const max = Math.min(Math.max(limit, 1), MAX_RESULTS);

  // Twice the limit: some of them are listed already.
  const [read, starting, meaning] = await Promise.all([
    candidates(q),
    headwords(like(dictEntries.lemmaPlain, `${plainOf(q).replace(/[\\%_]/g, '\\$&')}%`)).limit(2 * max),
    headwords(sql`to_tsvector('english', ${dictEntries.glossesText}) @@ plainto_tsquery('english', ${q})`).limit(2 * max)
  ]);

  const key = (s: string) => {
    const bare = s.toLowerCase().replace(EDGES, '');
    return read.accentInsensitive ? stripDiacritics(bare) : bare;
  };
  const exact = read.candidates.map(({ entryId, lemma, pos, glosses, level, formOf, spelling, uncertain, composed, usage = [] }): Result => {
    const found = { entryId, lemma, pos, glosses, level };
    if (!formOf && key(lemma) === key(q)) return { ...found, match: 'word' };
    return { ...found, match: 'form', form: { spelling: spelling ?? q.replace(EDGES, ''), of: formOf?.join(', ') ?? lemma, doubtful: uncertain || !!composed, usage } };
  });
  const as = (match: Result['match']) => ({ id: entryId, lemma, pos, glosses, level }: typeof dictEntries.$inferSelect): Result =>
    ({ entryId, lemma, pos, glosses, level, match });

  const seen = new Set<number>();
  const fresh = (r: Result) => !seen.has(r.entryId) && !!seen.add(r.entryId);
  // The look-up's order: by rank, unusual and doubtful readings last.
  const first = [...exact.filter((r) => r.match === 'word'), ...exact.filter((r) => r.match === 'form')].filter(fresh).slice(0, max);
  const room = max - first.length;
  // An English word is often the start of some Hungarian ones (dog, dogma): half the room is kept for meanings.
  const kept = Math.min(meaning.filter((e) => !seen.has(e.id)).length, Math.floor(room / 2));
  const prefix = starting.map(as('prefix')).filter((r) => !seen.has(r.entryId)).slice(0, room - kept).filter(fresh);
  return [...first, ...prefix, ...meaning.map(as('meaning')).filter(fresh).slice(0, room - prefix.length)];
}

/** The commonest A1 words, one row per spelling. */
export async function starterWords(limit = 30) {
  const rows = await headwords(eq(dictEntries.level, 'A1')).limit(2 * limit);
  return rows.filter((r, i) => rows.findIndex((o) => o.lemma === r.lemma) === i).slice(0, limit).map(({ lemma, glosses }) => ({ lemma, gloss: glosses[0] ?? '' }));
}
