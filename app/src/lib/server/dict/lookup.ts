/**
 * Word look-up (docs/word-engine/README.md, "Looking a word up"). The dictionary answers first; the
 * language service is asked only to choose between readings, one call per sentence.
 */
import { and, eq, inArray, isNull, or, type SQL } from 'drizzle-orm';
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
  /**
   * The row is Wiktionary's page for an inflected form of these words, not a word of its own. It is
   * only listed when none of them is a candidate: which word this is stays unresolved.
   */
  formOf?: string[];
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
      /** The dictionary has exactly one reading of this exact spelling, and it is reliable. */
      certain: boolean;
      /** The language model picked this reading among several: a suggestion, never certain. */
      chosenByModel: boolean;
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
      formOf?: string[];
    });

const MARKED = ['archaic', 'dialectal', 'rare'];
const marked = (c: Candidate) => Number(c.tags.some((t) => MARKED.includes(t)));

/**
 * The dictionary also holds Wiktionary's pages for inflected forms ("inessive plural of ház") as
 * words. A gloss is one only if nothing but grammar words stand before "of": suffix entries ("Forms
 * the ... of verbs") and meanings that merely mention a form are words of their own.
 */
const GRAMMAR = new Set(
  `singular plural first-person second-person third-person indicative subjunctive imperative conditional present
  past future tense definite indefinite participle adverbial infinitive possessive single-possession
  multiple-possession non-attributive potential causative second-person-object form informal formal archaic
  nominative accusative dative instrumental causal-final translative terminative essive-formal essive-modal
  inessive superessive adessive illative sublative allative elative delative ablative temporal locative`.split(/\s+/)
);
const INFLECTED = /\b(?:singular|plural|participle|infinitive|possessive)\b/;

/** The word a gloss says this is a form of, if the gloss says nothing else. */
function target(gloss: string): string | undefined {
  const [head, rest] = gloss.replace(/^\([^)]*\) /, '').split(/ of (.*)/s);
  const words = head.toLowerCase().split(/[\s/]+/);
  if (!rest || !INFLECTED.test(head.toLowerCase()) || !words.every((w) => GRAMMAR.has(w))) return;
  return /^[\p{L}-]+/u.exec(rest)?.[0];
}

/** The words an entry is only a form of, or nothing if it has a meaning of its own. */
function formOf(glosses: string[]): string[] | undefined {
  const targets = glosses.map(target);
  return targets.every(Boolean) && targets.length ? [...new Set(targets as string[])] : undefined;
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
  const read = [...unique.values()].map((c): typeof c & Pick<Candidate, 'formOf'> => {
    const pointsTo = formOf(c.glosses);
    return pointsTo ? { ...c, formOf: pointsTo } : c;
  });
  // A form's own page says nothing more when the word it points to is a candidate already.
  const words = new Set(read.filter((c) => !c.formOf).map((c) => c.lemma));
  return read
    .filter((c) => !c.formOf?.every((t) => words.has(t)))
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

/** A form's page calls its own spelling a dictionary form, which it is not. */
const unmarkOwnSpelling = (spellings: string[]) => (c: Candidate) =>
  c.formOf && spellings.includes(c.lemma) ? { ...c, tags: [] } : c;

/** Sentence punctuation around a word, as a tap on running text gives it. */
const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

const VERBAL_PREFIXES = new Set(
  `abba agyon alá át be bele benn egybe el elé ellen elő előre fel föl félre felül fölül fenn fönn haza hátra helyre
  hozzá ide keresztül ketté ki körbe körül közbe közre külön le meg mellé neki oda össze rá rajta széjjel szembe szét
  tele teli tovább tönkre tova túl újjá újra utána végbe végig vissza`.split(/\s+/)
);

async function spelled(word: string): Promise<Candidates> {
  // A capital may only be the start of a sentence, so both spellings count.
  const spellings = [...new Set([word, word.charAt(0).toLowerCase() + word.slice(1)])];
  // A verbal prefix is filed as `meg-`, but stands alone in a sentence (`értem meg`).
  const prefixes = spellings.filter((s) => VERBAL_PREFIXES.has(s)).map((s) => `${s}-`);
  const prefix = and(inArray(dictEntries.lemma, prefixes), eq(dictEntries.pos, 'prefix'))!;
  const exact = await rows(inArray(dictForms.form, spellings), or(inArray(dictEntries.lemma, spellings), prefix)!);
  if (exact.length) return { candidates: exact.map(unmarkOwnSpelling(spellings)), accentInsensitive: false };
  const plain = [stripDiacritics(word.toLowerCase())];
  const loose = await rows(inArray(dictForms.formPlain, plain), inArray(dictEntries.lemmaPlain, plain));
  return { candidates: loose, accentInsensitive: loose.length > 0 };
}

export async function candidates(form: string): Promise<Candidates> {
  const word = form.normalize('NFC').trim();
  // As given first: `stb.` and the suffix `-ban` are entries.
  const found = await spelled(word);
  const bare = word.replace(EDGES, '');
  return found.candidates.length && !found.accentInsensitive ? found : bare && bare !== word ? spelled(bare) : found;
}

/** Dictionary parts of speech a UD one can stand for; the first names an `auto` answer. */
const POS: Record<string, string[]> = {
  NOUN: ['noun'],
  PROPN: ['name', 'noun'],
  VERB: ['verb'],
  AUX: ['verb'],
  ADJ: ['adj'],
  ADV: ['adv', 'particle', 'prefix'],
  PRON: ['pron', 'det'],
  DET: ['det', 'article', 'pron'],
  NUM: ['num'],
  ADP: ['postp', 'prep'],
  CCONJ: ['conj'],
  SCONJ: ['conj'],
  INTJ: ['intj'],
  PART: ['particle', 'adv', 'prefix']
};

function sameWord(c: Candidate, token: Token): boolean {
  const lemmas = [token.lemma.toLowerCase()];
  // The service gives a -hat/-het verb its own lemma; the dictionary files it under the plain verb.
  if (token.feats.Mood?.includes('Pot')) lemmas.push(lemmas[0].replace(/h[ae]t$/, ''));
  // A detached verbal prefix is `meg` to the service and `meg-` here.
  const lemma = c.pos === 'prefix' ? c.lemma.replace(/-$/, '') : c.lemma;
  return lemmas.includes(lemma.toLowerCase()) && !!POS[token.pos]?.includes(c.pos);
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
  chosenByModel = false,
  source: 'dictionary' | 'auto' = 'dictionary'
): Resolution {
  const { lemma, pos, tags, uncertain, glosses, level, formOf } = chosen;
  const entryId = source === 'auto' ? null : chosen.entryId;
  // The model is often wrong, so its choice never makes an answer certain.
  const certain =
    source === 'dictionary' && found.candidates.length === 1 && !uncertain && !formOf && !found.accentInsensitive;
  const all = chosenByModel ? [chosen, ...found.candidates.filter((c) => c !== chosen)] : found.candidates;
  const reading = { lemma, pos, tags, uncertain, glosses, level, entryId, ...(formOf && { formOf }) };
  return { found: true, certain, chosenByModel, source, ...reading, ...found, candidates: all };
}

/**
 * The reading of `form`, in `context` if one is given. Every candidate is returned too, and unless
 * `certain` the first one is only the first, or the model's suggestion (`chosenByModel`).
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
  const given = form.normalize('NFC').trim();
  const word = given.replace(EDGES, '');
  const sentence = context?.normalize('NFC');
  // The offset points at the form as given, punctuation included.
  const lead = given.length - given.replace(/^[^\p{L}\p{N}]+/u, '').length;
  const at = sentence === undefined ? undefined : position(word, sentence, offset === undefined ? undefined : offset + lead);
  // The service cannot improve on a single reading, and nothing can be chosen without the sentence.
  if (at === undefined || only) return keep(answer(found, first));

  const analysis = await analysisOf(sentence!);
  // Not cached: the next request may get the service.
  if (!analysis) return answer(found, first);
  const token = analysis.sentences.flatMap((s) => s.tokens).find((t) => t.start <= at && at < t.end);
  // X: the service knows nothing about the word.
  if (!token || token.pos === 'X') return keep(answer(found, first));

  const tags = udTags(token.feats, token.pos, token.text);
  const score = (c: Candidate) => c.tags.reduce((sum, t) => sum + (tags.includes(t) ? 1 : -1), 0);
  const matches = found.candidates.filter((c) => sameWord(c, token));
  if (matches.length) {
    // Stable sort: ties keep the dictionary's order.
    const [best, next] = [...matches].sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || score(b) - score(a));
    // A tie between every reading of the form means the model chose nothing.
    return keep(answer(found, best, matches.length < found.candidates.length || score(best) > score(next)));
  }
  // Only one word has this form, so a different lemma is the service's mistake, not another word.
  if (found.candidates.every((c) => c.entryId === first.entryId)) return keep(answer(found, first));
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
