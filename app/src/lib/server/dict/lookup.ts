/**
 * Word look-up (docs/word-engine/README.md, "Looking a word up"). The dictionary answers first; the
 * language service is asked only to choose between readings, one call per sentence.
 */
import { and, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { udTags } from '$lib/engine/morph/ud-tags';
import { stripDiacritics } from '$lib/engine/validate';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms } from '$lib/server/db/schema';
import { analyze, type Analysis, type Token } from '$lib/server/nlp/client';

/** One reading of a form: a word and the tags that make the form from it. */
export interface Candidate {
  entryId: number;
  lemma: string;
  pos: string;
  /** Empty for a word's own dictionary form that the table does not list. */
  tags: string[];
  glosses: string[];
  level: string | null;
  /** The importer is not sure of this analysis: never show it as fact. */
  uncertain: boolean;
}

export interface Candidates {
  candidates: Candidate[];
  /** Matched only after ignoring accents and capitals. */
  accentInsensitive: boolean;
}

export type Resolution =
  /** "Not in our dictionary", never "not a Hungarian word". */
  | { found: false }
  | (Candidates & {
      found: true;
      certain: boolean;
      /** `auto`: the language service's guess, a word none of the candidates match. */
      source: 'dictionary' | 'auto';
      lemma: string;
      pos: string;
      tags: string[];
      uncertain: boolean;
      /** All meanings; empty for `auto`. */
      glosses: string[];
      level: string | null;
      entryId: number | null;
    });

const MARKED = ['archaic', 'dialectal', 'rare'];
const marked = (c: Candidate) => Number(c.tags.some((t) => MARKED.includes(t)));

/**
 * The dictionary also holds Wiktionary's pages for inflected forms ("inessive plural of ház") as
 * words. The words such a row points to, or none if it has a meaning of its own.
 */
const FORM_OF = /\b(?:singular|plural|first-person|second-person|third-person|participle|possessive)\b.*? of ([\p{L}-]+)/u;
function formOf({ glosses }: Candidate): string[] {
  const targets = glosses.flatMap((g) => FORM_OF.exec(g)?.[1] ?? []);
  return targets.length === glosses.length ? targets : [];
}

/** The only reader of the dictionary tables here: retired words never get out. */
async function rows(form: SQL, lemma: SQL): Promise<Candidate[]> {
  const db = getDb();
  const entry = {
    entryId: dictEntries.id,
    lemma: dictEntries.lemma,
    pos: dictEntries.pos,
    glosses: dictEntries.glosses,
    level: dictEntries.level,
    rank: dictEntries.freqRank
  };
  const live = isNull(dictEntries.retiredAt);
  const [forms, lemmas] = await Promise.all([
    db
      .select({ ...entry, tags: dictForms.tags, uncertain: dictForms.uncertain })
      .from(dictForms)
      .innerJoin(dictEntries, eq(dictEntries.id, dictForms.entryId))
      .where(and(form, live)),
    db.select(entry).from(dictEntries).where(and(lemma, live))
  ]);
  const listed = new Set(forms.map((f) => f.entryId));
  const all = [...forms, ...lemmas.filter((l) => !listed.has(l.entryId)).map((l) => ({ ...l, tags: [], uncertain: false }))];
  // Two spellings (Vár, vár) can give one reading twice.
  const unique = new Map(all.map((c) => [`${c.entryId} ${c.tags} ${c.uncertain}`, c]));
  // A form's own page says nothing more when the word it points to is a candidate already.
  const words = new Set([...unique.values()].filter((c) => !formOf(c).length).map((c) => c.lemma));
  return [...unique.values()]
    .filter((c) => !formOf(c).length || !formOf(c).every((t) => words.has(t)))
    .sort(
      (a, b) =>
        Number(a.uncertain) - Number(b.uncertain) ||
        (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        marked(a) - marked(b) ||
        a.lemma.localeCompare(b.lemma, 'hu') ||
        a.pos.localeCompare(b.pos) ||
        a.tags.join().localeCompare(b.tags.join())
    )
    .map(({ rank: _, ...c }) => c);
}

export async function candidates(form: string): Promise<Candidates> {
  const word = form.normalize('NFC').trim();
  // A capital may only be the start of a sentence, so both spellings count.
  const spellings = [...new Set([word, word.charAt(0).toLowerCase() + word.slice(1)])];
  const exact = await rows(inArray(dictForms.form, spellings), inArray(dictEntries.lemma, spellings));
  if (exact.length) return { candidates: exact, accentInsensitive: false };
  const plain = [stripDiacritics(word.toLowerCase())];
  const loose = await rows(inArray(dictForms.formPlain, plain), inArray(dictEntries.lemmaPlain, plain));
  return { candidates: loose, accentInsensitive: loose.length > 0 };
}

/** Dictionary parts of speech a UD one can stand for; the first names an `auto` answer. */
const POS: Record<string, string[]> = {
  NOUN: ['noun'],
  PROPN: ['name', 'noun'],
  VERB: ['verb'],
  AUX: ['verb'],
  ADJ: ['adj'],
  ADV: ['adv', 'particle'],
  PRON: ['pron', 'det'],
  DET: ['det', 'article', 'pron'],
  NUM: ['num'],
  ADP: ['postp', 'prep'],
  CCONJ: ['conj'],
  SCONJ: ['conj'],
  INTJ: ['intj'],
  PART: ['particle', 'adv']
};

function sameWord(c: Candidate, token: Token): boolean {
  const lemmas = [token.lemma.toLowerCase()];
  // The service gives a -hat/-het verb its own lemma; the dictionary files it under the plain verb.
  if (token.feats.Mood?.includes('Pot')) lemmas.push(lemmas[0].replace(/h[ae]t$/, ''));
  return lemmas.includes(c.lemma.toLowerCase()) && !!POS[token.pos]?.includes(c.pos);
}

/** Where the word stands in the sentence: at `offset` if it is there, else its first whole-word use. */
function position(form: string, context: string, offset?: number): number | undefined {
  if (offset !== undefined && context.startsWith(form, offset)) return offset;
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'u').exec(context)?.index;
}

/** A map that drops its oldest entry. */
function remember<V>(map: Map<string, V>, key: string, value: V, max: number): V {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
  return value;
}

// Per process, like the rate limit. Restart the app after a dictionary import.
const results = new Map<string, Resolution>();
const analyses = new Map<string, Promise<Analysis>>();
/** The service works on one sentence at a time, so a longer queue only times out. */
const MAX_WAITING = 4;
let waiting = 0;

/** One service call per sentence, however many of its words are asked about. Null: no answer now. */
async function analysisOf(context: string): Promise<Analysis | null> {
  let pending = analyses.get(context);
  if (!pending) {
    if (waiting >= MAX_WAITING) return null;
    waiting++;
    pending = remember(analyses, context, analyze(context).finally(() => waiting--), 500);
  }
  try {
    return await pending;
  } catch (err) {
    analyses.delete(context);
    console.error('word look-up: the language service failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

function answer(
  found: Candidates,
  chosen: Candidate,
  certain: boolean,
  source: 'dictionary' | 'auto' = 'dictionary'
): Resolution {
  const { lemma, pos, tags, uncertain, glosses, level } = chosen;
  const entryId = source === 'auto' ? null : chosen.entryId;
  certain &&= !uncertain && !found.accentInsensitive;
  return { found: true, certain, source, lemma, pos, tags, uncertain, glosses, level, entryId, ...found };
}

/**
 * The reading of `form`, in `context` if one is given. Every candidate is returned too; without a
 * context the first one is only the first, unless `certain`.
 * @param offset where the form starts in the context, for a word that occurs twice
 */
export async function resolve(form: string, context?: string, offset?: number): Promise<Resolution> {
  const key = JSON.stringify([form, context, context === undefined ? undefined : offset]);
  const cached = results.get(key);
  if (cached) return remember(results, key, cached, 5000);
  const keep = (r: Resolution) => remember(results, key, r, 5000);

  const found = await candidates(form);
  const [first] = found.candidates;
  if (!first) return keep({ found: false });
  const only = found.candidates.length === 1;
  const word = form.normalize('NFC').trim();
  const sentence = context?.normalize('NFC');
  const at = sentence === undefined ? undefined : position(word, sentence, offset);
  // The service cannot improve on a single reading, and nothing can be chosen without the sentence.
  if (at === undefined || only) return keep(answer(found, first, only));

  const analysis = await analysisOf(sentence!);
  // Not cached: the next request may get the service.
  if (!analysis) return answer(found, first, only);
  const token = analysis.sentences.flatMap((s) => s.tokens).find((t) => t.start <= at && at < t.end);
  // X: the service knows nothing about the word.
  if (!token || token.pos === 'X') return keep(answer(found, first, only));

  const tags = udTags(token.feats, token.pos);
  const score = (c: Candidate) => c.tags.reduce((sum, t) => sum + (tags.includes(t) ? 1 : -1), 0);
  const matches = found.candidates.filter((c) => sameWord(c, token));
  if (matches.length) {
    // Stable sort: ties keep the dictionary's order.
    const [best, next] = [...matches].sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || score(b) - score(a));
    return keep(answer(found, best, !next || next.uncertain || score(best) > score(next)));
  }
  // Only one word has this form, so a different lemma is the service's mistake, not another word.
  if (found.candidates.every((c) => c.entryId === first.entryId)) return keep(answer(found, first, false));
  const guess: Candidate = {
    entryId: first.entryId,
    lemma: token.lemma,
    pos: POS[token.pos]?.[0] ?? token.pos.toLowerCase(),
    tags,
    glosses: [],
    level: null,
    uncertain: false
  };
  return keep(answer(found, guess, false, 'auto'));
}
