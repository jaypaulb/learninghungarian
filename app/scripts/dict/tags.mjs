// The canonical grammar tags (docs/word-engine/tags.md) and how the Wiktionary extract's tags and
// verb templates become them. Typed re-export for the app: src/lib/engine/morph/tags.ts.

export const PERSONS = ['1sg', '2sg', '3sg', '1pl', '2pl', '3pl'];

export const CASES = [
  'nominative', 'accusative', 'dative', 'instrumental', 'causal-final', 'translative', 'terminative',
  'essive-formal', 'essive-modal', 'inessive', 'superessive', 'adessive', 'illative', 'sublative',
  'allative', 'elative', 'delative', 'ablative',
  // -kor. The source tabulates it for no word: the look-up composes it (server/dict/lookup.ts).
  'temporal'
];

export const CANONICAL_TAGS = [
  'sg', 'pl',
  ...CASES,
  ...PERSONS.map((p) => `poss-${p}`),
  'nonattributive-possessive', 'possessed-sg', 'possessed-pl',
  ...PERSONS,
  'definite', 'indefinite', 'object-2nd',
  'present', 'past', 'future', 'conditional', 'subjunctive',
  'potential', 'causative', 'negative',
  'infinitive', 'participle', 'present-participle', 'past-participle', 'future-participle',
  'adverbial-participle', 'verbal-noun',
  'comparative', 'superlative',
  'formal', 'informal', 'archaic', 'dated', 'dialectal', 'rare', 'literary', 'alternative'
];

const canonical = new Set(CANONICAL_TAGS);
/** @type {Record<string, string>} */
const RENAME = {
  singular: 'sg',
  plural: 'pl',
  'possessed-single': 'sg',
  'possessed-many': 'pl',
  'object-definite': 'definite',
  'object-indefinite': 'indefinite',
  'object-second-person': 'object-2nd',
  'noun-from-verb': 'verbal-noun',
  obsolete: 'archaic'
};
/** @type {Record<string, number>} */
const PERSON = { 'first-person': 1, 'second-person': 2, 'third-person': 3 };

/**
 * Maps one set of extract tags to canonical tags. What cannot be mapped comes back in rawTags.
 * In a possessive form, singular/plural beside a person is the possessor's number and
 * possessed-single/-many the number of the thing owned.
 * @param {string[]} source
 * @returns {{ tags: string[], rawTags: string[] }}
 */
export function mapTags(source) {
  const tags = new Set();
  const rawTags = [];
  const left = new Set(source);
  const person = source.find((t) => t in PERSON);
  if (person) {
    const number = left.has('plural') ? 'pl' : left.has('singular') ? 'sg' : null;
    if (number) {
      tags.add(`${left.has('possessive') ? 'poss-' : ''}${PERSON[person]}${number}`);
      for (const t of [person, 'possessive', 'singular', 'plural']) left.delete(t);
    }
  }
  if (left.has('participle')) {
    for (const [word, name] of [['adverbial', 'adverbial'], ['present', 'present'], ['past', 'past'], ['future', 'future']]) {
      if (!left.has(word)) continue;
      tags.add(`${name}-participle`);
      left.delete(word);
      left.delete('participle');
      break;
    }
  }
  // Only irregular verbs say it; a tense without a mood is indicative everywhere.
  left.delete('indicative');
  if (left.has('infinitive')) {
    left.delete('present');
    left.delete('definite');
  }
  for (const t of left) {
    const name = RENAME[t] ?? t;
    if (canonical.has(name)) tags.add(name);
    else rawTags.push(t);
  }
  return { tags: [...tags], rawTags };
}

/**
 * @typedef {{ form?: string, tags?: string[], source?: string }} SourceForm
 * @typedef {{ name: string, args?: Record<string, string> }} Template
 * @typedef {{ tags?: string[], form_of?: { word: string }[], glosses?: string[] }} Sense
 * @typedef {{ word?: string, pos?: string, senses?: Sense[], forms?: SourceForm[], inflection_templates?: Template[] }} Entry
 * @typedef {{ form: string, tags: string[], rawTags: string[], uncertain: boolean }} Form
 */

const BROKEN = 'error-unrecognized-form';

/** Errors in the source found with the gold set, as `word|form`: kept, but never shown as fact. */
const SOURCE_ERRORS = new Set([
  'vár|várakozó' // the participle of várakozik, another verb
]);

/** Front-vowel words whose table in the source has back-vowel endings: véginak for véginek. */
const BACK_ENDINGS_IN_ERROR = new Set(['végi']);
const FRONT = /** @type {Record<string, string>} */ ({ a: 'e', á: 'é', o: 'e', ó: 'ő' });

/**
 * The cells of the `hu-conj` verb templates: argument number to tags. The template's arguments are
 * what the printed table is made of, unlike the tags the extract puts on `forms`, which are shifted.
 * @type {Map<number, string[]>}
 */
const CELLS = new Map();
/** Cells that do not exist for an intransitive verb. */
const OBJECT_CELLS = new Set();
const block = (/** @type {number} */ start, /** @type {string} */ labels, /** @type {string[]} */ extra) =>
  labels.split(' ').forEach((label, i) => {
    const definite = extra.includes('definite') || extra.includes('indefinite');
    const tags = label === 'lak' ? ['1sg', 'object-2nd'] : [label, ...(definite ? [] : ['indefinite'])];
    CELLS.set(start + i, [...tags, ...extra]);
    if (label === 'lak' || extra.includes('definite')) OBJECT_CELLS.add(start + i);
  });
const SIX = PERSONS.join(' ');
const WITH_TWO_2SG = '1sg 2sg 2sg 3sg 1pl 2pl 3pl';
for (const [start, definiteStart, tense] of /** @type {[number, number, string[]][]} */ ([
  [6, 13, ['present']],
  [19, 26, ['past']],
  [32, 39, ['conditional', 'present']]
])) {
  block(start, '1sg lak 2sg 3sg 1pl 2pl 3pl', tense);
  block(definiteStart, SIX, ['definite', ...tense]);
}
block(45, '1sg lak 2sg 2sg 3sg 1pl 2pl 3pl', ['subjunctive', 'present']);
block(53, WITH_TWO_2SG, ['definite', 'subjunctive', 'present']);
// The archaic future and past.
block(60, SIX, ['future', 'archaic']);
block(66, SIX, ['definite', 'future', 'archaic']);
block(84, '1sg lak 2sg 3sg 1pl 2pl 3pl', ['past', 'archaic']);
block(91, SIX, ['definite', 'past', 'archaic']);
// The -hat/-het verb repeats every finite cell a hundred higher.
for (const [n, tags] of [...CELLS]) {
  CELLS.set(n + 100, [...tags, 'potential']);
  if (OBJECT_CELLS.has(n)) OBJECT_CELLS.add(n + 100);
}
PERSONS.forEach((p, i) => {
  CELLS.set(72 + i, ['infinitive', p]);
  CELLS.set(172 + i, ['infinitive', p, 'potential']);
});
for (const [n, tags] of /** @type {[number, string[]][]} */ ([
  [1, ['infinitive']],
  [2, ['past-participle']],
  [3, ['present-participle']],
  [4, ['future-participle']],
  [5, ['adverbial-participle']],
  [79, ['verbal-noun']],
  [83, ['causative']],
  [105, ['adverbial-participle', 'potential']],
  [180, ['infinitive', 'potential']],
  [181, ['present-participle', 'potential']],
  [182, ['present-participle', 'potential', 'negative']]
])) CELLS.set(n, tags);

/**
 * The words in one cell: "eszem (or eszek)" and "egyen or egyék" are two. Multi-word (periphrastic)
 * forms, prose and broken template syntax give none.
 * @param {string} value
 */
export function cellWords(value) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[()*}]/g, ' ')
    .split(/\n|\/|,|(?<!\S)or(?!\S)/)
    .map((w) => w.trim())
    .filter((w) => w && w !== '-' && !/[\s.{]/.test(w));
}

/** @returns {Form} */
const form = (/** @type {string} */ word, /** @type {string[]} */ tags, rawTags = /** @type {string[]} */ ([]), flag = false) => ({
  form: word,
  tags: tags.includes('adverbial-participle') && /v[áé]n$/.test(word) ? [...new Set([...tags, 'dated'])].sort() : tags,
  rawTags,
  uncertain: flag || rawTags.length > 0
});

/** @param {Record<string, string>} args one `hu-conj` template */
function templateForms(args) {
  /** @type {Form[]} */
  const out = [];
  for (const [name, value] of Object.entries(args)) {
    const match = /^(\d+)(-alt|-elt|-2po)?$/.exec(name);
    if (!match) continue;
    // "-2po" is the -lak form of the block that starts at that number.
    let n = Number(match[1]);
    // Four templates (eszik, ...) have no 192 and number the last five cells one too high.
    if (n >= 193 && n <= 197 && !args['192'] && args['197']) n -= 1;
    // Cell 83 is filled for every verb but printed only where a causative is declared.
    if (n === 83 && !args.caus && !args.fullcaus) continue;
    let cell = match[2] === '-2po' ? CELLS.get(n)?.map((t) => (t === '1sg' ? 'object-2nd' : t === 'indefinite' ? '1sg' : t)) : CELLS.get(n);
    if (!cell) continue;
    // The second spelling of the definite conditional 1pl (-nók/-nők) is the archaic one.
    if ((n === 42 || n === 142) && match[2]) cell = [...cell, 'archaic'];
    // The template is also given cells that its flags keep out of the printed table.
    if (args.intrans && (match[2] === '-2po' || OBJECT_CELLS.has(n) || (n === 4 && !args['future-participle']))) continue;
    if (args.impers && cell.some((t) => ['1sg', '2sg', '1pl', '2pl'].includes(t))) continue;
    if (args['no-subj'] && cell.includes('subjunctive')) continue;
    // Archaic past cells write a second variant as a bare ending ("evék / ők"): not to be trusted.
    const shorthand = cell.includes('past') && cell.includes('archaic');
    cellWords(value).forEach((w, i) => out.push(form(w, cell, [], shorthand && i > 0)));
  }
  return out;
}

/**
 * The source also has a page for a single inflected form ("inessive plural of ház"): every meaning
 * says "form of", and there is no table of its own. A comparative or verbal noun with a table is a
 * word in its own right. Returns the words it is a form of, each with the page's spellings (the
 * others on its head line marked `alternative`), or null for a real word.
 * @param {Entry} entry
 * @returns {{ lemma: string, form: Form }[] | null}
 */
export function formPageOf(entry) {
  const senses = entry.senses ?? [];
  const table = entry.forms?.some((f) => f.source === 'declension' || f.source === 'conjugation');
  if (!entry.word || table || !senses.length || !senses.every((s) => s.form_of?.length)) return null;
  if (isSplitPossessive(entry) || senses.some((s) => ownSense(s.glosses?.at(-1) ?? '', entry.pos))) return null;
  const word = entry.word;
  const others = [...new Set(entryForms(entry).map((f) => f.form))].filter((w) => w !== word);
  return senses.flatMap((s) => {
    const { tags, rawTags } = mapTags((s.tags ?? []).filter((t) => t !== 'form-of'));
    const forms = [form(word, [...tags].sort(), rawTags)];
    for (const other of others) forms.push(form(other, [...new Set([...tags, 'alternative'])].sort(), rawTags));
    return (s.form_of ?? []).flatMap((of) => forms.map((f) => ({ lemma: of.word, form: f })));
  });
}

/** The first importer revision that fills dict_entries.form_of: before it, a form's page passes for a word. */
export const FORM_OF_REVISION = 5;

/** Senses that say "form of" but make a word of their own: tehet, alvás, ingat, helyecske. */
const DERIVES = ['causative', 'potential', 'passive', 'noun-from-verb', 'diminutive'];
/**
 * Possessive pages that alone say which of two spellings has which meaning: the word's own entry lists
 * both without telling them apart (borja, a cow's calf; borjúja, a calf a person owns). Kept as words.
 */
const SPLIT_POSSESSIVES = new Set([
  ...['borja', 'borjúja'], // borjú
  ...['fia', 'fiúja'], // fiú: son, boyfriend
  ...['neje', 'nője'], // nő: wife, female partner
  ...['sarkom', 'sarkam'], // sarok: corner, heel
  ...['kara', 'karja', 'karuk', 'karjuk', 'karai', 'karaim', 'karaid', 'karaink', 'karaitok', 'karaik'] // kar: faculty, arm
]);

/** Nouns only: nője is also a form of the verb nő (to grow). */
const isSplitPossessive = (/** @type {Entry} */ e) => e.pos === 'noun' && SPLIT_POSSESSIVES.has(e.word ?? '');

/** The words that may stand before "of" in a meaning that only says which form this is. */
const GRAMMAR = new Set(
  `singular plural first-person second-person third-person indicative subjunctive imperative conditional present
  past future tense definite indefinite participle adverbial infinitive possessive single-possession
  multiple-possession non-attributive potential causative second-person-object form informal formal archaic
  nominative accusative dative instrumental causal-final translative terminative essive-formal essive-modal
  inessive superessive adessive illative sublative allative elative delative ablative temporal locative
  comparative superlative degree`.split(/\s+/)
);
const COMPARED = /^(?:comparative|superlative) degree of /;
const INFLECTED = new RegExp(`\\b(?:comparative|superlative|singular|plural|participle|infinitive|possessive|${CASES.join('|')})\\b`);

/**
 * A meaning without what stands before its grammar. "alternative form of falvak, nominative plural of
 * falu": the second half says it.
 */
const said = (/** @type {string} */ gloss) =>
  gloss.replace(/^\([^)]*\) /, '').replace(/^\w+ form of [^\s,:]+[,:] /, '').replace('(single possession) ', '');

const NUMBER_OR_CASE = new RegExp(`^(?:(?:${CASES.join('|')}|singular|plural) )+of [^\\s,:;]+(.*)$`, 's');

/**
 * Whether the meaning goes on after naming the form: "essive-formal singular of futótűz, like
 * wildfire". Such a page is a word of its own. A pronoun's is only a translation: "accusative of én: me".
 */
function ownSense(/** @type {string} */ gloss, /** @type {string | undefined} */ pos) {
  if (pos === 'pron' || pos === 'det') return false;
  // Brackets right after the word only explain it: "plural of jó (“good”): goods".
  const rest = NUMBER_OR_CASE.exec(said(gloss))?.[1].replace(/^ *\([^()]*\)/, '');
  return /^\s*[:,;]\s*\S/.test(rest ?? '');
}

/** The word a meaning says this is a form of, if it says nothing else. */
function glossTarget(/** @type {string} */ gloss) {
  const [head, rest] = said(gloss).split(/ of (.*)/s);
  const words = head.toLowerCase().split(/[\s/]+/);
  if (!rest || !INFLECTED.test(head.toLowerCase()) || !words.every((w) => GRAMMAR.has(w))) return;
  return /^[\p{L}-]+/u.exec(rest)?.[0];
}

/**
 * For a page the importer keeps as an entry: the words it is only an inflected form of. Null if the
 * line has a meaning of its own, and empty if it has no meaning to judge by. The source's `form_of`
 * is used where there is one; most possessive pages (könyvem) have only the wording of the meaning.
 * @param {Entry} entry
 * @returns {string[] | null}
 */
export function pageOf(entry) {
  const table = entry.forms?.some((f) => f.source === 'declension' || f.source === 'conjugation');
  if (isSplitPossessive(entry)) return null;
  const words = new Set();
  for (const s of entry.senses ?? []) {
    const gloss = s.glosses?.at(-1);
    if (!gloss) continue;
    // A comparative with a table is a word (nagyobb), one without is a page (régebben).
    // "dialectal form of juhar" is another word for it, not an inflected form.
    const variant = s.form_of && s.tags?.includes('dialectal');
    if (variant || s.tags?.some((t) => DERIVES.includes(t)) || (table && COMPARED.test(gloss))) return null;
    if (ownSense(gloss, entry.pos)) return null;
    // The source writes two words as one, "rég or régen", and cuts prose into further entries.
    const said = (s.form_of?.[0]?.word.split(' or ') ?? []).filter((w) => /^[\p{L}.-]+$/u.test(w));
    const fromGloss = said.length ? undefined : glossTarget(gloss);
    if (!said.length && !fromGloss) return null;
    for (const w of fromGloss ? [fromGloss] : said) words.add(w);
  }
  return [...words];
}

/**
 * All inflected forms of one extract entry with canonical tags, one per spelling and analysis.
 * A form that could not be analysed for sure is `uncertain`.
 * @param {Entry} entry
 * @returns {Form[]}
 */
export function entryForms(entry) {
  const templates = (entry.inflection_templates ?? []).filter((t) => /^hu-conj(-potential)?$/.test(t.name) && t.args);
  const out = templates.flatMap((t) => templateForms(/** @type {Record<string, string>} */ (t.args)));
  for (const f of entry.forms ?? []) {
    if (!f.form || f.form === 'no-table-tags') continue;
    let tags = f.tags ?? [];
    if (tags.some((t) => ['table-tags', 'inflection-template', 'class'].includes(t))) continue;
    // Where there is a template, it has the whole table; the head line adds only other spellings.
    if (templates.length && (f.source === 'conjugation' || !tags.includes('alternative'))) continue;
    // Irregular verbs (van, ...) have no template but correct tags. Their formal "you" rows repeat the 3rd person.
    if (f.source === 'conjugation' && (tags.includes('second-person-semantically') || (tags.includes('formal') && tags.includes('second-person')))) continue;
    /** @type {string[]} */
    const extra = [];
    // The "the one of" rows of a declension table (házé, házéi): the extract's parser does not know them.
    if (f.source === 'declension' && tags.includes(BROKEN) && /(é|éi)$/.test(f.form)) {
      tags = tags.filter((t) => t !== BROKEN);
      extra.push('nonattributive-possessive', f.form.endsWith('éi') ? 'possessed-pl' : 'possessed-sg');
    }
    const mapped = mapTags(tags);
    // The irregular tables mark the familiar "you"; the templates do not, and it is the only "you" kept.
    if (f.source === 'conjugation') mapped.tags = mapped.tags.filter((t) => t !== 'informal');
    const words = f.source ? cellWords(f.form) : f.form === '-' ? [] : [f.form];
    for (const w of words) out.push(form(w, [...mapped.tags, ...extra], mapped.rawTags));
  }
  // One row per (spelling, tags); a certain reading beats an uncertain one.
  /** @type {Map<string, Form>} */
  const unique = new Map();
  for (const f of out) {
    if (entry.word === 'jön' && f.form === 'gyerünk' && f.tags.includes('subjunctive')) continue;
    if (entry.word === 'ír' && f.form === 'írott' && f.tags.includes('past-participle')) continue;
    if (SOURCE_ERRORS.has(`${entry.word}|${f.form}`)) f.uncertain = true;
    const word = entry.word ?? '';
    if (BACK_ENDINGS_IN_ERROR.has(word) && f.form.startsWith(word)) {
      f.form = word + f.form.slice(word.length).replace(/[aáoó]/g, (v) => FRONT[v]);
    }
    f.tags = [...new Set(f.tags)].sort();
    const k = `${f.form}|${f.tags}`;
    if (!unique.has(k) || (unique.get(k)?.uncertain && !f.uncertain)) unique.set(k, f);
  }
  return [...unique.values()];
}
