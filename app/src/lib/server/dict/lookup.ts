/**
 * Word look-up (docs/word-engine/README.md, "Looking a word up"). The dictionary answers first; the
 * language service is asked only to choose between readings, one call per sentence.
 */
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { explainTags } from '#lib/engine/morph/labels.ts';
import { numberToWords } from '#lib/engine/numbers-hu.ts';
import { cutCase, explain, type Cut, type Explanation } from '#lib/engine/morph/suffixes.ts';
import { FORM_OF_REVISION } from '#lib/engine/morph/tags.ts';
import { udTags } from '#lib/engine/morph/ud-tags.ts';
import { stripDiacritics } from '#lib/engine/validate.ts';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, dictMeta } from '#lib/server/db/schema.ts';
import { allowedLemmas } from '#lib/server/dict/levels.ts';
import { liveEntries, liveForms } from '#lib/server/dict/live.ts';
import { analyze, type Analysis, type Token } from '#lib/server/nlp/client.ts';

/** Not in ordinary modern use, says the dictionary. */
const USAGE = ['archaic', 'dated', 'dialectal', 'rare'] as const;
export type Usage = (typeof USAGE)[number];

/**
 * One reading of a form: a word and the tags that make the form from it. `labels` say what the tags
 * mean and `parts` how the form divides: both hold only if this is the right reading.
 */
export interface Candidate extends Explanation {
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
  /**
   * The dictionary has the possessive form (könyvem) but not this one with its case ending
   * (könyvemet): worked out from the two, so never certain.
   */
  composed?: true;
  /** Say so beside the reading ("archaic"). Absent for a form in ordinary use. */
  usage?: Usage[];
  /** The form of a less common word that is spelled the same and shares this entry (szélek, edges; the first meaning is wind). */
  otherWord?: true;
  /** How the dictionary spells the form: only where it was found with accents and capitals ignored. */
  spelling?: string;
}

export interface Candidates {
  /**
   * Every reading, the likeliest in modern text first: forms the dictionary lists, then `composed`
   * ones, then listed forms with a `usage`. halászának is "to his or her fisherman" before the archaic
   * "they fished", although only the second is listed. Forms' pages (`formOf`) and `uncertain`
   * readings also come after the composed ones. Only the model's choice moves to the front.
   */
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
      composed?: true;
      usage?: Usage[];
      otherWord?: true;
    } & Explanation);

/** A reading before it is explained, with the spelling in the dictionary that gave it. */
type Row = Omit<Candidate, keyof Explanation | 'spelling'> & { spelling: string };

/** What `form` and `lemma` find, in a stable order. */
async function rows(form: SQL, lemma?: SQL): Promise<Row[]> {
  const word = ({ id: entryId, lemma, pos, glosses, level, freqRank: rank, formOf }: typeof dictEntries.$inferSelect) =>
    ({ entryId, lemma, pos, glosses, level, rank, ...(formOf && { formOf }) });
  const [found, entries] = await Promise.all([liveForms(form), lemma ? liveEntries(lemma) : []]);
  const forms = found.map((f) => ({ ...word(f.entry), spelling: f.form, tags: f.tags, uncertain: f.uncertain, ...(f.otherWord && { otherWord: true as const }) }));
  const lemmas = entries.map(word);
  const listed = new Set(forms.map((f) => f.entryId));
  const all: (Row & { rank: number | null })[] = [...forms, ...lemmas.filter((l) => !listed.has(l.entryId)).map((l) => ({ ...l, spelling: l.lemma, tags: [], uncertain: false }))];
  // Two spellings (Vár, vár) can give one reading twice.
  const unique = new Map(all.map((c) => [`${c.entryId} ${c.tags} ${c.uncertain}`, c]));
  return [...unique.values()]
    .map((c): typeof c & Pick<Candidate, 'usage'> => {
      const usage = USAGE.filter((u) => c.tags.includes(u));
      return { ...c, ...(usage.length && { usage }) };
    })
    .sort(
      (a, b) =>
        Number(a.uncertain) - Number(b.uncertain) ||
        Number(!!a.usage) - Number(!!b.usage) ||
        (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
        a.lemma.localeCompare(b.lemma, 'hu') ||
        a.pos.localeCompare(b.pos) ||
        Number(!!a.otherWord) - Number(!!b.otherWord) ||
        a.tags.join().localeCompare(b.tags.join())
    )
    .map(({ rank: _, ...c }) => c);
}

/**
 * A form's own page says nothing more when the word it points to is a candidate already. The page of
 * házát may point to háza instead: `also` has the possessive forms that were found.
 */
function dropPages(readings: Row[], also: string[] = []): Row[] {
  const words = new Set([...readings.filter((c) => !c.formOf).map((c) => `${c.lemma} ${c.pos}`), ...also]);
  return readings.filter((c) => !c.formOf?.every((t) => words.has(`${t} ${c.pos}`)));
}

/** A plural -é form shows its vowel before the k (férfiaké), whatever the singular takes (férfinek). */
function againstPlural({ spelling, tags }: Row, vowel: Cut['vowel']): boolean {
  const linking = tags.includes('nonattributive-possessive') && tags.includes('pl') && /([aáeoóöőuúüű])kéi?$/.exec(spelling)?.[1];
  return !!linking && !!vowel && vowel !== ('aáoóuú'.includes(linking) ? 'back' : 'front');
}

/**
 * Readings as a possessive or -é form with a case ending, which the dictionary does not list
 * (könyvemet, házéban).
 */
async function ownedWithCase(cuts: Cut[]): Promise<Row[]> {
  if (!cuts.length) return [];
  // -é never shows the vowel, so an -é form always needs the word's own -nak/-nek form.
  // The word's own -nak/-nek form says whether it takes -ban or -ben. Without it the vowels of the
  // possessive must; and where the two disagree the table is wrong (keresztelője is in it as
  // "keresztelőja"). Otherwise refused: a wrong ending would teach a word that does not exist.
  const takes = (kind: string) =>
    sql`EXISTS (SELECT 1 FROM ${dictForms} d WHERE d.entry_id = ${dictForms.entryId} AND d.tags = '{dative,sg}'
      AND NOT d.uncertain AND d.form LIKE ${kind === 'back' ? '%nak' : '%nek'})`;
  const proven = ({ vowel, unproven }: Cut) =>
    vowel && (unproven ? takes(vowel) : sql`(${takes(vowel)} OR NOT ${takes(vowel === 'back' ? 'front' : 'back')})`);
  const owned = sql`array_to_string(${dictForms.tags}, ' ') LIKE '%poss-%'`;
  const theOneOf = sql`'nonattributive-possessive' = ANY(${dictForms.tags})`;
  const found = await rows(
    or(...cuts.map((c) => and(eq(dictForms.form, c.base), c.theOneOf ? theOneOf : owned, proven(c))))!
  );
  return (
    found
      .filter((c) => !c.formOf && !c.uncertain && !c.usage)
      .flatMap((c) =>
        cuts
          .filter((cut) => cut.base === c.spelling && !!cut.theOneOf === c.tags.includes('nonattributive-possessive'))
          .filter((cut) => !againstPlural(c, cut.vowel))
          .map((cut): Row => ({ ...c, tags: [...c.tags, cut.case].sort(), composed: true }))
      )
      // könyvét is "his or her book" far more often than "the book's one".
      .sort((a, b) => Number(a.tags.includes('nonattributive-possessive')) - Number(b.tags.includes('nonattributive-possessive')))
  );
}

/** The parts of speech that name a time or an hour. */
const NAMING = ['noun', 'name', 'num'];

/** Readings as a word with -kor on it (hatkor, karácsonykor), which the dictionary does not list. */
async function atTime(cuts: Cut[]): Promise<Row[]> {
  const bases = cuts.map((c) => c.base);
  if (!bases.length) return [];
  const found = await rows(inArray(dictForms.form, bases), and(inArray(dictEntries.lemma, bases), inArray(dictEntries.pos, NAMING))!);
  const words = found.filter((c) => c.lemma === c.spelling && NAMING.includes(c.pos) && !c.formOf && !c.uncertain && !c.usage);
  // A word has a row for its nominative and may have one for itself.
  return [...new Map(words.map((c) => [c.entryId, { ...c, tags: ['sg', 'temporal'], composed: true as const }])).values()];
}

/** Readings that the dictionary does not list, worked out from forms that it does. */
async function composed(spellings: string[]): Promise<Row[]> {
  const cuts = spellings.flatMap(cutCase);
  const [owned, plain] = await Promise.all([ownedWithCase(cuts.filter((c) => !c.plain)), atTime(cuts.filter((c) => c.plain))]);
  return [...plain, ...owned];
}

/** Whether the dictionary was imported by an importer that marks the pages of inflected forms. */
async function marksFormPages(): Promise<boolean> {
  const [meta] = await getDb().select().from(dictMeta).where(eq(dictMeta.source, 'wiktionary-hu'));
  return Number(/^v(\d+) /.exec(meta?.revision ?? '')?.[1]) >= FORM_OF_REVISION;
}

/** A form's page calls its own spelling a dictionary form, which it is not. */
const unmarkOwnSpelling = (spellings: string[]) => (c: Row) =>
  c.formOf && spellings.includes(c.lemma) ? { ...c, tags: [] } : c;

/** Sentence punctuation around a word, as a tap on running text gives it. */
export const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

const VERBAL_PREFIXES = new Set(
  `abba agyon alá át be bele benn egybe el elé ellen elő előre fel föl félre felül fölül fenn fönn haza hátra helyre
  hozzá ide keresztül ketté ki körbe körül közbe közre külön le meg mellé neki oda össze rá rajta széjjel szembe szét
  tele teli tovább tönkre tova túl újjá újra utána végbe végig vissza`.split(/\s+/)
);

/** Adds the meaning of the tags and, for a reliable analysis of a known spelling, its division. */
function explained({ spelling: _, ...c }: Row, form?: string): Candidate {
  const { labels, parts } = explain(form ?? '', c.lemma, c.pos, c.tags);
  return { ...c, labels, ...(parts && !c.uncertain && !c.formOf && { parts }) };
}

/**
 * A time in digits (10-kor, 10:00-kor) is said as the numeral with the ending (tízkor), and read as that.
 * shortcut: whole hours only; 10:30-kor is said another way and is not found.
 */
async function inDigits(word: string): Promise<Candidates | null> {
  const [, hour, ending] = /^([1-9]\d?)((?:[.:]00)?-)kor$/.exec(word) ?? [];
  if (!hour || Number(hour) > 24) return null;
  const base = numberToWords(Number(hour));
  const found = await atTime([{ base, case: 'temporal', plain: true }]);
  const candidates = found.map((row) => {
    const read = explained(row, `${base}kor`);
    return { ...read, ...(read.parts && { parts: [{ ...read.parts[0], text: hour + ending }, ...read.parts.slice(1)] }) };
  });
  return { candidates, accentInsensitive: false };
}

/** Every reading of these spellings with accents and capitals ignored, by rank, each with the dictionary's spelling. */
export async function plainReadings(...words: string[]): Promise<Candidate[]> {
  const plain = words.map((w) => stripDiacritics(w.toLowerCase()));
  const loose = dropPages(await rows(inArray(dictForms.formPlain, plain), inArray(dictEntries.lemmaPlain, plain)));
  // Not the spelling of the dictionary, so it is not divided.
  return loose.map((c) => ({ ...explained(c), spelling: c.spelling }));
}

async function spelled(word: string): Promise<Candidates> {
  const time = await inDigits(word);
  if (time) return time;
  // A capital may only be the start of a sentence, so both spellings count.
  const spellings = [...new Set([word, word.charAt(0).toLowerCase() + word.slice(1)])];
  // A verbal prefix is filed as `meg-`, but stands alone in a sentence (`értem meg`).
  const prefixes = spellings.filter((s) => VERBAL_PREFIXES.has(s)).map((s) => `${s}-`);
  const prefix = and(inArray(dictEntries.lemma, prefixes), eq(dictEntries.pos, 'prefix'))!;
  const [listed, made] = await Promise.all([
    rows(inArray(dictForms.form, spellings), or(inArray(dictEntries.lemma, spellings), prefix)!),
    composed(spellings)
  ]);
  const doubtful = (c: Row) => c.uncertain || c.usage || c.formOf;
  // An -é reading is far-fetched beside a word a learner knows: estét (good evening) stays certain.
  // Beside any other listed word it is a second reading, after all the listed ones (szakét).
  const words = listed.filter((c) => !c.formOf);
  const known = words.some((c) => allowedLemmas('B2').has(c.lemma));
  const theOneOf = (c: Row) => c.tags.includes('nonattributive-possessive');
  const last = (c: Row) => theOneOf(c) && words.length > 0;
  // A word that ends in -kor keeps its own reading: ilyenkor, gyerekkor (childhood) are not split.
  const isWord = words.some((c) => !c.uncertain);
  // A noun that only exists with an owner (volta) is listed with its cases already.
  const extra = made.filter(
    (c) => !listed.some((l) => l.entryId === c.entryId) && !(known && theOneOf(c)) && !(isWord && c.tags.includes('temporal'))
  );
  const exact = [
    ...listed.filter((c) => !doubtful(c)),
    ...extra.filter((c) => !last(c)),
    ...listed.filter(doubtful),
    ...extra.filter(last)
  ];
  if (exact.length) {
    const readings = dropPages(exact, made.map((c) => `${c.spelling} ${c.pos}`)).map(unmarkOwnSpelling(spellings));
    return { candidates: readings.map((c) => explained(c, word)), accentInsensitive: false };
  }
  const loose = await plainReadings(word);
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
async function analysisOf(context: string, beforeCall?: () => void): Promise<Analysis | null> {
  let pending = analyses.get(context);
  if (!pending) {
    if (waiting >= MAX_WAITING) return null;
    beforeCall?.();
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
  const { lemma, pos, tags, uncertain, glosses, level, formOf, composed, usage, otherWord, labels, parts } = chosen;
  const entryId = source === 'auto' ? null : chosen.entryId;
  // The model is often wrong, so its choice never makes an answer certain.
  const certain =
    source === 'dictionary' &&
    found.candidates.length === 1 &&
    !uncertain &&
    !formOf &&
    !composed &&
    !found.accentInsensitive;
  const all = chosenByModel ? [chosen, ...found.candidates.filter((c) => c !== chosen)] : found.candidates;
  const optional = {
    ...(formOf && { formOf }),
    ...(composed && { composed }),
    ...(usage && { usage }),
    ...(otherWord && { otherWord }),
    ...(parts && { parts })
  };
  const reading = { lemma, pos, tags, labels, uncertain, glosses, level, entryId, ...optional };
  return { found: true, certain, chosenByModel, source, ...reading, ...found, candidates: all };
}

/**
 * The reading of `form`, in `context` if one is given. Every candidate is returned too, and unless
 * `certain` the first one is only the first, or the model's suggestion (`chosenByModel`).
 * @param offset where the form starts in the context, for a word that occurs twice
 */
export async function resolve(form: string, context?: string, offset?: number, beforeCall?: () => void): Promise<Resolution> {
  const key = JSON.stringify([form, context, context === undefined ? undefined : offset]);
  const cached = results.get(key);
  if (cached) return remember(results, key, cached, 5000);
  const keep = (r: Resolution) => remember(results, key, r, 5000);

  const found = await candidates(form);
  const [first] = found.candidates;
  if (!first) return keep({ found: false });
  const only = singleReading(found);
  const given = form.normalize('NFC').trim();
  const word = given.replace(EDGES, '');
  const sentence = context?.normalize('NFC');
  // The offset points at the form as given, punctuation included.
  const lead = given.length - given.replace(/^[^\p{L}\p{N}]+/u, '').length;
  const at = sentence === undefined ? undefined : position(word, sentence, offset === undefined ? undefined : offset + lead);
  // The service cannot improve on a single reading, and nothing can be chosen without the sentence.
  if (at === undefined || only) {
    const reply = answer(found, first);
    // Only a single reading can be certain. Between a deploy and the re-import none is.
    if (reply.found && reply.certain) reply.certain = await marksFormPages();
    return keep(reply);
  }

  const analysis = await analysisOf(sentence!, beforeCall);
  // Not cached: the next request may get the service.
  if (!analysis) return answer(found, first);
  return keep(choose(found, analysis.sentences.flatMap((s) => s.tokens).find((t) => t.start <= at && at < t.end)));
}

/** Readings the dictionary does not list are no reason to ask the service. */
const singleReading = ({ candidates }: Candidates) => candidates.filter((c) => !c.composed).length <= 1;

/** The reading among `found`, which holds at least one, that the language service's `token` points to. */
export function choose(found: Candidates, token: Token | undefined): Resolution {
  const [first] = found.candidates;
  // X: the service knows nothing about the word. And it cannot improve on a single reading.
  if (!token || token.pos === 'X' || singleReading(found)) return answer(found, first);

  const tags = udTags(token.feats, token.pos, token.text);
  const score = (c: Candidate) => c.tags.reduce((sum, t) => sum + (tags.includes(t) ? 1 : -1), 0);
  const matches = found.candidates.filter((c) => sameWord(c, token));
  if (matches.length) {
    // Stable sort: ties keep the dictionary's order.
    const [best, next] = [...matches].sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || score(b) - score(a));
    // A tie between every reading of the form means the model chose nothing.
    return answer(found, best, matches.length < found.candidates.length || score(best) > score(next));
  }
  // Only one word has this form, so a different lemma is the service's mistake, not another word.
  if (found.candidates.every((c) => c.entryId === first.entryId)) return answer(found, first);
  const pos = POS[token.pos]?.[0] ?? token.pos.toLowerCase();
  // Not divided: its word is the model's guess too.
  const guess: Candidate = {
    entryId: first.entryId,
    lemma: token.lemma,
    pos,
    tags,
    labels: explainTags(pos, tags),
    glosses: [],
    level: null,
    uncertain: false
  };
  return answer(found, guess, false, 'auto');
}

/** The word `form` surely is, asked of the dictionary as it is now: not remembered, and no sentence. */
export async function certainEntry(form: string): Promise<number | null> {
  const found = await candidates(form);
  if (!found.candidates.length) return null;
  const reply = answer(found, found.candidates[0]);
  return reply.found && reply.certain && (await marksFormPages()) ? reply.entryId : null;
}
