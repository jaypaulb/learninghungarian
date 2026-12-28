// The canonical grammar tags (docs/word-engine/tags.md) and how the Wiktionary extract's tags and
// inflection tables become them. Typed re-export for the app: src/lib/engine/morph/tags.ts.

export const PERSONS = ['1sg', '2sg', '3sg', '1pl', '2pl', '3pl'];

export const CASES = [
  'nominative', 'accusative', 'dative', 'instrumental', 'causal-final', 'translative', 'terminative',
  'essive-formal', 'essive-modal', 'inessive', 'superessive', 'adessive', 'illative', 'sublative',
  'allative', 'elative', 'delative', 'ablative'
];

export const CANONICAL_TAGS = [
  'sg', 'pl',
  ...CASES,
  ...PERSONS.map((p) => `poss-${p}`),
  'nonattributive-possessive',
  ...PERSONS,
  'definite', 'indefinite', 'object-2nd',
  'indicative', 'present', 'past', 'future', 'conditional', 'subjunctive',
  'potential', 'causative',
  'infinitive', 'participle', 'present-participle', 'past-participle', 'future-participle',
  'adverbial-participle', 'verbal-noun',
  'comparative', 'superlative',
  'formal', 'informal', 'archaic', 'dialectal', 'rare', 'literary', 'alternative'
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
  obsolete: 'archaic',
  dated: 'archaic'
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
  if (left.has('adverbial') && left.has('participle')) {
    tags.add('adverbial-participle');
    left.delete('adverbial');
    left.delete('participle');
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
 * @typedef {{ form: string, tags: string[], rawTags: string[] }} Form
 */

const STRUCTURAL = ['table-tags', 'inflection-template', 'class'];
const BROKEN = 'error-unrecognized-form';
const UNALIGNED = 'unaligned-table-cell';

/** @param {SourceForm} c */
const has = (c, /** @type {string} */ tag) => c.tags?.includes(tag) ?? false;

/** A cell's words: variants split. Prose and periphrastic (multi-word) cells give none. */
function cellWords(/** @type {string} */ form) {
  const words = form
    .replace(/^or | or$/g, '')
    .split(/ \/ | \(|\)/)
    .map((w) => w.trim())
    .filter(Boolean);
  return words.some((w) => /[\s.]/.test(w)) ? [] : words.filter((w) => w !== '-' && w !== 'current' && w !== 'volt');
}

/**
 * The extract's parser shifts the person tags of most verb tables by a column, differently from
 * block to block, so for those tables only the order of the cells is trusted: six persons per row,
 * indefinite then definite then the -lak form. See docs/word-engine/tags.md.
 * @param {SourceForm[]} cells
 * @param {boolean} first whether this is the word's first table (a later one is the -hat potential)
 * @returns {Form[]}
 */
function shiftedTable(cells, first) {
  /** @type {Form[]} */
  const out = [];
  /** @type {{ words: string[], cell: SourceForm }[]} */
  const slots = [];
  let joinNext = false;
  for (const cell of cells) {
    // Duplicate rows the parser adds for the formal "you".
    if (has(cell, 'second-person-semantically')) continue;
    const form = cell.form ?? '';
    const words = cellWords(form);
    const join = joinNext || form.startsWith('or ');
    joinNext = form.endsWith(' or');
    if (!words.length) continue;
    if (join && slots.length) slots[slots.length - 1].words.push(...words);
    else slots.push({ words, cell });
  }

  const potential = !first && /h[ae]t(ok|ek)$/.test(slots[0]?.words[0] ?? '') ? ['potential'] : [];
  const emit = (/** @type {string[]} */ words, /** @type {string[]} */ tags, /** @type {string[]} */ rawTags = []) => {
    for (const form of words) out.push({ form, tags: [...tags, ...potential], rawTags });
  };

  const inf = slots.findIndex((s) => has(s.cell, 'infinitive'));
  const finite = inf < 0 ? slots : slots.slice(0, inf);
  const infinitives = slots.slice(finite.length).filter((s) => has(s.cell, 'infinitive'));
  const rest = slots.slice(finite.length + infinitives.length);

  /** @type {string[]} */
  let tense = ['present'];
  let seenConditional = false;
  let rows = 0;
  let afterDefinite = false;
  for (let i = 0; i < finite.length; ) {
    const definite = has(finite[i].cell, 'definite');
    let end = i;
    while (end < finite.length && has(finite[end].cell, 'definite') === definite) end++;
    let run = finite.slice(i, end);
    i = end;
    if (!definite && afterDefinite && /l[ae]k$/.test(run[0].words[0])) {
      emit(run[0].words, ['1sg', 'object-2nd', ...tense]);
      run = run.slice(1);
    }
    afterDefinite = definite;
    const definiteness = definite ? 'definite' : 'indefinite';
    if (run.length % 6 !== 0) {
      // A cell is missing or doubled, so who is who cannot be told. The tense of what follows is unknown too.
      for (const s of run) emit(s.words, [definiteness], [UNALIGNED]);
      seenConditional ||= run.some((s) => /nék$/.test(s.words[0]));
      tense = [];
      rows++;
      continue;
    }
    for (let r = 0; r < run.length; r += 6) {
      if (!definite) {
        const one = run[r].words[0];
        if (has(run[r].cell, 'past')) tense = ['past'];
        else if (rows === 0) tense = ['present'];
        else if (!seenConditional && /n(ék|ém)$/.test(one)) tense = ['conditional', 'present'];
        else if (/(and|end)(ok|ek|ök|om|em|öm)$/.test(one)) tense = ['future', 'archaic'];
        else if (seenConditional) tense = ['subjunctive', 'present'];
        else tense = ['past', 'archaic'];
        seenConditional ||= tense[0] === 'conditional';
        rows++;
      }
      const unknown = tense.length ? [] : [UNALIGNED];
      run.slice(r, r + 6).forEach((s, p) => emit(s.words, [PERSONS[p], definiteness, ...tense], unknown));
    }
  }

  if (infinitives.length) emit(infinitives[0].words, ['infinitive']);
  const personal = infinitives.slice(1);
  personal.forEach((s, p) =>
    personal.length === 6
      ? emit(s.words, ['infinitive', PERSONS[p]])
      : emit(s.words, ['infinitive'], [UNALIGNED])
  );

  for (const { words, cell } of rest) {
    for (const w of words) {
      if (has(cell, 'causative')) emit([w], ['causative']);
      else if (has(cell, 'noun-from-verb')) emit([w], ['verbal-noun']);
      else if (has(cell, 'adverbial')) emit([w], ['adverbial-participle']);
      else if (/(andó|endő)$/.test(w)) emit([w], ['future-participle']);
      else if (/[óő]$/.test(w)) emit([w], ['present-participle']);
      else if (/t$/.test(w)) emit([w], ['past-participle']);
      else emit([w], [], [BROKEN]);
    }
  }
  return out;
}

/**
 * All inflected forms of one extract entry with canonical tags, without duplicates.
 * @param {SourceForm[]} source the entry's `forms`
 * @returns {Form[]}
 */
export function entryForms(source) {
  /** @type {Form[]} */
  const out = [];
  /** @type {SourceForm[][]} */
  const tables = [];
  for (const f of source) {
    if (f.source === 'conjugation') {
      if (has(f, 'inflection-template') || !tables.length) tables.push([]);
    }
    if (!f.form || f.form === '-' || f.form === 'no-table-tags' || STRUCTURAL.some((t) => has(f, t))) continue;
    if (f.source === 'conjugation') {
      tables[tables.length - 1].push(f);
      continue;
    }
    let tags = f.tags ?? [];
    const extra = [];
    // The parser does not know the "-é / -éi" (the one of ...) rows of a declension table.
    if (f.source === 'declension' && has(f, BROKEN) && /éi?$/.test(f.form)) {
      tags = tags.filter((t) => t !== BROKEN);
      extra.push('nonattributive-possessive');
    }
    const mapped = mapTags(tags);
    out.push({ form: f.form, tags: [...mapped.tags, ...extra], rawTags: mapped.rawTags });
  }
  tables.forEach((cells, i) => {
    // Correctly read tables (irregular verbs, some -hat tables) name the mood; shifted ones never do.
    if (cells.some((c) => has(c, BROKEN)) && !cells.some((c) => has(c, 'indicative'))) return out.push(...shiftedTable(cells, i === 0));
    for (const c of cells) {
      if (has(c, 'second-person-semantically') || (has(c, 'formal') && has(c, 'second-person'))) continue;
      for (const form of cellWords(c.form ?? '')) out.push({ form, ...mapTags(c.tags ?? []) });
    }
  });
  return [...new Map(out.map((f) => [key(f), f])).values()];
}

/** @param {Form} f */
export const key = (f) => `${f.form}|${[...f.tags].sort()}|${[...f.rawTags].sort()}`;
