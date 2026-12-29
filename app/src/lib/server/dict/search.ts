import { and, asc, eq, inArray, isNull, like, notInArray, sql, type SQL } from 'drizzle-orm';
import excludedTsv from '../../../../content/wordlists/excluded.tsv?raw';
import { stripDiacritics } from '#lib/engine/validate.ts';
import { dictEntries } from '#lib/server/db/schema.ts';
import { liveEntries } from './live';
import { candidates, EDGES, plainReadings, type Candidate, type Usage } from './lookup';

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
  /** For `form`: the spelling that was found, and the word or words it is a form of. `doubtful`: say "may be".
   * `otherWord`: of the less common word of that spelling; its `usage` is then that of the form in the more common one. */
  form?: { spelling: string; of: string; doubtful: boolean; usage: Usage[]; otherWord: boolean };
}

/** `lemma_plain` holds lower case without accents. */
const plainOf = (s: string) => stripDiacritics(s.toLowerCase());

/** The commonest first; words without a rank come last. */
const byRank = [asc(dictEntries.freqRank), asc(dictEntries.lemma), asc(dictEntries.id)];

/** Swear words, slurs and insults (the reviewed list): found by whoever types them, never offered. */
const EXCLUDED = excludedTsv.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]);

/** Words to offer: words of their own, not the pages of inflected forms, and none of EXCLUDED. */
const headwords = (where: SQL) =>
  liveEntries(and(isNull(dictEntries.formOf), notInArray(dictEntries.lemma, EXCLUDED), where)!).orderBy(...byRank);

/** The live words of this part of speech that a form's page leads to, also through another form's page (mennem, menni, megy). */
async function headwordsOf(formOf: string[], pos: string) {
  const found = [];
  const asked = new Set<string>();
  let names = formOf;
  while (names.length) {
    names.forEach((n) => asked.add(n));
    const rows = await liveEntries(and(eq(dictEntries.pos, pos), inArray(dictEntries.lemma, names))!).orderBy(...byRank);
    found.push(...rows.filter((r) => !r.formOf));
    names = rows.flatMap((r) => r.formOf ?? []).filter((n) => !asked.has(n));
  }
  return found;
}

/** The readings of this part of speech, with the words themselves in place of the pages of their forms. */
async function ofPos(readings: Candidate[], pos: string): Promise<Candidate[]> {
  const read = readings.filter((c) => c.pos === pos).map(async (c) =>
    c.formOf
      ? (await headwordsOf(c.formOf, pos)).map(({ id: entryId, lemma, glosses, level }) => ({ ...c, entryId, lemma, glosses, level, formOf: undefined }))
      : [c]
  );
  return (await Promise.all(read)).flat();
}

/** A word gets one line in the list, its first reading: where that is another word's form, whether this word has it too. */
const oneEach = (readings: Candidate[]): Candidate[] =>
  readings.map((c) => {
    const own = readings.filter((r) => r.entryId === c.entryId && !r.otherWord && !r.uncertain);
    if (!c.otherWord || !own.length) return c;
    return own.find((r) => !r.usage) ?? { ...c, usage: own[0].usage };
  });

/**
 * Words for what somebody typed, Hungarian or English, best first: the word itself and words it is a
 * form of (as typed, then with accents ignored), words that start with it (accents ignored), and words
 * with it in their meaning. An empty query finds nothing, and so does one that is too long or holds a
 * control character. With `pos`, only words of that part of speech, and never the page of a form.
 */
export async function search(query: string, limit = 20, pos?: string): Promise<Result[]> {
  if (query.length > MAX_QUERY || /\p{Cc}/u.test(query)) return [];
  const q = query.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const max = Math.min(Math.max(limit, 1), MAX_RESULTS);

  const words = (where: SQL) => headwords(and(where, pos ? eq(dictEntries.pos, pos) : undefined)!).limit(2 * max);
  const wanted = async (readings: Candidate[]) => oneEach(pos ? await ofPos(readings, pos) : readings);
  const bare = q.replace(EDGES, '') || q;
  // Twice the limit: some of them are listed already.
  const [read, loose, starting, meaning] = await Promise.all([
    candidates(q),
    plainReadings(q, bare),
    words(like(dictEntries.lemmaPlain, `${plainOf(q).replace(/[\\%_]/g, '\\$&')}%`)),
    words(sql`to_tsvector('english', ${dictEntries.glossesText}) @@ plainto_tsquery('english', ${q})`)
  ]);

  const result = (c: Candidate, fold: (s: string) => string): Result => {
    const { entryId, lemma, pos, glosses, level, formOf, uncertain, composed, usage = [], otherWord = false } = c;
    const found = { entryId, lemma, pos, glosses, level };
    const key = (s: string) => fold(s.replace(EDGES, ''));
    if (!formOf && key(lemma) === key(q)) return { ...found, match: 'word' };
    return { ...found, match: 'form', form: { spelling: c.spelling ?? bare, of: formOf?.join(', ') ?? lemma, doubtful: uncertain || !!composed, usage, otherWord } };
  };
  // Words, then forms. Each in the look-up's order: by rank, but doubtful and archaic readings last on
  // purpose, so that a doubtful form of a common word does not come before a sure one of a rarer word.
  const wordsFirst = (results: Result[]) => [...results.filter((r) => r.match === 'word'), ...results.filter((r) => r.match === 'form')];
  const as = (match: Result['match']) => ({ id: entryId, lemma, pos, glosses, level }: typeof dictEntries.$inferSelect): Result =>
    ({ entryId, lemma, pos, glosses, level, match });

  const seen = new Set<number>();
  const take = (results: Result[], n: number) => {
    const taken: Result[] = [];
    for (const r of results) {
      if (taken.length >= n) break;
      if (!seen.has(r.entryId)) taken.push(r);
      seen.add(r.entryId);
    }
    return taken;
  };
  const exact = read.accentInsensitive ? [] : (await wanted(read.candidates)).map((c) => result(c, (s) => s.toLowerCase()));
  // An excluded word may be typed without its accents, but is not offered for another word (szár, stem).
  const typed = (await wanted(loose)).filter((c) => ![c.lemma, ...(c.formOf ?? [])].some((w) => EXCLUDED.includes(w)) || plainOf(q) === q.toLowerCase());
  const first = take([...wordsFirst(exact), ...wordsFirst(typed.map((c) => result(c, plainOf)))], max);
  const room = max - first.length;
  // An English word is often the start of some Hungarian ones (dog, dogma): half the room is for meanings,
  // and what one group leaves free the other fills.
  const prefix = take(starting.map(as('prefix')), Math.ceil(room / 2));
  const english = take(meaning.map(as('meaning')), room - prefix.length);
  prefix.push(...take(starting.map(as('prefix')), room - prefix.length - english.length));
  return [...first, ...prefix, ...english];
}

/** The commonest A1 words, one row per spelling. */
export async function starterWords(limit = 30) {
  const rows = await headwords(eq(dictEntries.level, 'A1')).limit(2 * limit);
  return rows.filter((r, i) => rows.findIndex((o) => o.lemma === r.lemma) === i).slice(0, limit).map(({ lemma, glosses }) => ({ lemma, gloss: glosses[0] ?? '' }));
}
