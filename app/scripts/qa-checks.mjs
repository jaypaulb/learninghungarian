// The checks of `content:qa`, as functions: the command (content-qa.mjs) runs them over every content
// type, and generators (drills, stories) can call them on their own strings and items. What needs a
// service or the database is passed in, so nothing here connects anywhere.
import { normalize } from '../src/lib/engine/validate.ts';
import { NOT_HUNGARIAN, QUOTED } from './content-strings.mjs';

/**
 * @typedef {import('./content-strings.mjs').HungarianString} HungarianString
 * @typedef {import('./content-strings.mjs').ContentItem} ContentItem
 * @typedef {'spelling' | 'recognition' | 'answer-key' | 'consistency' | 'numeral' | 'translation' | 'allowlist' | 'citation' | 'unmarked'} Check
 * @typedef {{ check: Check, severity: 'error' | 'warning', file: string, at: string, message: string, word?: string }} Finding
 * @typedef {{ form: string, tags: string[] }} FormRow  a reading of a form, `uncertain` ones left out
 */

/** @returns {Finding} */
const finding = (
  /** @type {Check} */ check,
  /** @type {Finding['severity']} */ severity,
  /** @type {{ file: string, at: string }} */ { file, at },
  /** @type {string} */ message,
  /** @type {string | undefined} */ word = undefined
) => ({ check, severity, file, at, message, ...(word && { word }) });

/**
 * The words of a string. Endings (`-ban`), numbers and blanks are not words; capitals that mark an
 * ending in teaching text (`BudapestEN`) are lowered.
 * @param {string} text
 * @returns {string[]}
 */
export function words(text) {
  return [...text.normalize('NFC').matchAll(/(?<![-\p{L}\p{N}_])\p{L}+(?:-\p{L}+)*(?![\p{L}\p{N}_])/gu)].map(([w]) =>
    /\p{Ll}\p{Lu}/u.test(w) ? w[0] + w.slice(1).toLowerCase() : w
  );
}

/**
 * @typedef {{ names?: Set<string>, wrongOptions?: Set<string> }} Allowed
 *   `names` may stand anywhere, a capitalised one also with a case ending; `wrongOptions` only where the string is an incorrect choice.
 *   Either may hold `word @ file [place]`, allowed only there.
 */

// Case endings, -t and possessive -é/-ék. -val/-vel also doubles the name's last letter (`Sammel`).
// shortcut: vowel harmony is not checked (`Davidnak` passes); use the dictionary's forms if that matters.
const ENDING = /^(?:[aeoö]?t|nak|nek|ban|ben|ba|be|ra|re|hoz|hez|höz|nál|nél|tól|től|ról|ről|ból|ből|ért|ig|[oeö]?n|ék?)$/u;

/** Whether this is a listed name with a Hungarian ending. */
const endedName = (/** @type {string} */ w, /** @type {Set<string> | undefined} */ names) =>
  [...(names ?? [])].some(
    (name) =>
      /^\p{Lu}[^@]*$/u.test(name) &&
      w.startsWith(name) &&
      (ENDING.test(w.slice(name.length)) || [`${name.at(-1)}al`, `${name.at(-1)}el`].includes(w.slice(name.length)))
  );

/** A distinct word, with the first place each file uses it where it is not allowed. */
function places(/** @type {HungarianString[]} */ strings, /** @type {Allowed} */ { names, wrongOptions }) {
  const map = /** @type {Map<string, Map<string, HungarianString>>} */ (new Map());
  for (const s of strings)
    for (const w of words(s.text)) {
      // Decided for each place, before places are merged: a wrong choice is no excuse elsewhere.
      const here = [`${w} @ ${s.file}`, `${w} @ ${s.file} ${s.at}`];
      if (names?.has(w) || endedName(w, names) || (s.kind === 'option' && wrongOptions?.has(w))) continue;
      if (here.some((key) => names?.has(key) || wrongOptions?.has(key))) continue;
      const files = map.get(w) ?? /** @type {Map<string, HungarianString>} */ (new Map());
      map.set(w, files);
      if (!files.has(s.file)) files.set(s.file, s);
    }
  return map;
}

/**
 * An allowlist: `word # why` per line, or `word @ file [place] # why` to allow it only there.
 * A line without a reason is an error.
 * @param {string} text
 * @returns {{ words: Set<string>, errors: Finding[] }}
 */
export function parseAllowlist(text, file = 'content/qa-allowlist.txt') {
  const allowed = new Set();
  const errors = /** @type {Finding[]} */ ([]);
  text.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const [, word, reason] = /^([^#]*)(?:#(.*))?$/.exec(line) ?? [];
    if (!reason?.trim()) errors.push(finding('allowlist', 'error', { file, at: `line ${i + 1}` }, `"${word.trim()}" has no reason: write "word # why"`));
    else allowed.add(word.trim().normalize('NFC'));
  });
  return { words: allowed, errors };
}

// A section, page, chapter or unit number inside a citation: "§2.5", "p. 34", "unit 1-2", "12. fejezet", "6.2".
const LOCATOR =
  /§+\s*\d+(?:\.\d+)*|(?<![\p{L}\p{N}])(?:pp?\.|pages?|sections?|chapters?|ch\.|units?|lessons?)\s*(?:\d+|[IVXL]+(?!\p{L}))(?:[.–-]\d+)*|\d+\.\s*(?:fejezet|lecke|oldal|pont)|(?<![\p{L}\p{N}.])\d+(?:\.\d+)+/giu;
const bare = (/** @type {string} */ s) => s.replace(/\s+/g, '').toLowerCase();

/**
 * A number in a `sources` entry claims that somebody looked it up, so it must be listed in
 * content/verified-citations.txt: `book | number # where it was seen`.
 * @param {{ file: string, doc: unknown }[]} docs
 * @param {string} list the text of verified-citations.txt
 * @returns {Finding[]}
 */
export function checkCitations(docs, list) {
  const findings = /** @type {Finding[]} */ ([]);
  const verified = /** @type {{ book: string, locator: string }[]} */ ([]);
  list.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const [, book, locator, seen] = /^([^|#]+)\|([^#]+)(?:#(.*))?$/.exec(line) ?? [];
    if (book?.trim() && locator?.trim() && seen?.trim()) verified.push({ book: book.trim().normalize('NFC'), locator: bare(locator) });
    else findings.push(finding('citation', 'error', { file: 'content/verified-citations.txt', at: `line ${i + 1}` }, 'write "book | number # where it was seen"'));
  });
  const walk = (/** @type {unknown} */ node, /** @type {string} */ file, /** @type {string} */ at) => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      const here = Array.isArray(node) ? `${at}[${key}]` : at ? `${at}.${key}` : key;
      if (key !== 'sources' && key !== 'source') walk(value, file, here);
      else
        for (const source of [value].flat()) {
          if (typeof source !== 'string') continue;
          const text = source.normalize('NFC');
          for (const [number] of text.matchAll(LOCATOR))
            if (!verified.some((v) => v.locator === bare(number) && text.includes(v.book)))
              findings.push(finding('citation', 'error', { file, at: here }, `"${number}" is not a verified number: cite the book, or the chapter by its title (content/verified-citations.txt)`));
        }
    }
  };
  for (const { file, doc } of docs) walk(doc, file, '');
  return findings;
}

/**
 * Every word the spelling checker does not know is an error, unless allowlisted.
 * @param {HungarianString[]} strings
 * @param {(words: string[]) => Promise<{ unknown: string[] }>} spell
 * @param {Allowed} [allowed]
 */
export async function checkSpelling(strings, spell, allowed = {}) {
  const all = places(strings, allowed);
  const list = [...all.keys()];
  const unknown = new Set();
  // One after another: the service works on one request at a time.
  for (let i = 0; i < list.length; i += 1000) for (const w of (await spell(list.slice(i, i + 1000))).unknown) unknown.add(w);
  return list
    .filter((w) => unknown.has(w) || w.split('-').some((part) => unknown.has(part)))
    .flatMap((w) =>
      [...(all.get(w)?.values() ?? [])].map((s) => finding('spelling', 'error', s, `unknown spelling "${w}" in "${s.text}"`, w))
    );
}

/** The words the dictionary has neither as they stand nor under the service's lemma. */
async function unrecognised(
  /** @type {string[]} */ list,
  /** @type {(words: string[]) => Promise<Set<string>>} */ known,
  /** @type {((words: string[]) => Promise<Map<string, string>>) | null} */ lemmas
) {
  const found = await known(list);
  let missing = list.filter((w) => !found.has(w));
  if (lemmas && missing.length) {
    const lemmaOf = await lemmas(missing);
    const foundLemmas = await known([...new Set(lemmaOf.values())]);
    missing = missing.filter((w) => !foundLemmas.has(lemmaOf.get(w) ?? w));
  }
  return missing;
}

// Punctuation that a sentence does not run across. The sentence's own end mark stays with it.
const BREAK = /(?<=[.!?])\s+|[;:()"“”‘’—–→=/+|\[\]_…]|\.\.\.|(?<!\p{L})'|'(?!\p{L})|(?<=\s)-/u;
const ACCENT = /[áéíóöőúüű]/i;
// English words the dictionary also has ("Péter is", "I'm Anna"): they do not make a sentence.
const ALSO_ENGLISH = new Set(['a', 'i', 'm', 'is', 'has', 'name']);

/** Two words or more, not a list of single words and not a name. */
function sentenceShaped(/** @type {string} */ s, /** @type {string} */ stop) {
  const all = s.match(/\p{L}+(?:-\p{L}+)*/gu) ?? [];
  if (all.filter((w) => !ALSO_ENGLISH.has(w.toLowerCase())).length < 2) return false;
  if (!s.split(',').some((part) => part.trim().includes(' '))) return false; // "alma, almát"
  return /[!?]/.test(stop) || !all.every((w) => ALSO_ENGLISH.has(w) || /^\p{Lu}/u.test(w)); // "Petőfi Sándor"
}

/**
 * Hungarian sentences standing bare in the English text of a page: two Hungarian words or more, one of
 * them accented, starting with a capital or ending like a sentence. The review queue cannot see them,
 * so each is to be quoted with '…' or listed under `hungarianInEnglish` (or, if it is not to be
 * reviewed, in review-not-hungarian.txt).
 * @param {HungarianString[]} strings everything a content type returns
 * @param {(words: string[]) => Promise<Set<string>>} known
 * @param {((words: string[]) => Promise<Map<string, string>>) | null} lemmas
 * @param {(file: string) => string} read the file, for the line number
 * @param {Allowed} [allowed]
 */
export async function checkUnmarked(strings, known, lemmas, read, { names } = {}) {
  const marked = Map.groupBy(strings.filter((s) => s.marked), (s) => s.file);
  const texts = strings
    .filter((s) => s.english && !s.offPage)
    .map((s) => {
      let rest = /** @type {string} */ (s.english).replace(/\s+/g, ' ').replace(QUOTED, ' | ');
      // Longest first: a shorter entry inside a longer one would leave the rest of it looking bare.
      for (const m of [...(marked.get(s.file) ?? [])].sort((a, b) => b.text.length - a.text.length)) rest = rest.replaceAll(m.text, ' | ');
      return { s, runs: rest.split(BREAK) };
    });
  const all = [...new Set(texts.flatMap((t) => t.runs.flatMap(words)))];
  const missing = new Set(await unrecognised(all, known, lemmas));
  const hungarian = (/** @type {string} */ w) => !missing.has(w) || names?.has(w) || endedName(w, names);

  // `unmet` entries: listed, but no English text of the page holds them.
  const out = strings.filter((s) => s.at.startsWith('hungarianInEnglish[')).map((s) => finding('unmarked', 'warning', s, `listed sentence is in no English text of the page: "${s.text}"`));
  for (const { s, runs } of texts) {
    for (const run of runs) {
      // Stretches of Hungarian words with nothing but spaces and commas between them.
      const stretches = /** @type {{ start: number, end: number, n: number }[]} */ ([]);
      let open = false;
      for (const m of run.matchAll(/(?<![-\p{L}\p{N}])\p{L}+(?:-\p{L}+)*/gu)) {
        if (!words(m[0]).every(hungarian)) {
          open = false;
          continue;
        }
        const last = stretches.at(-1);
        if (open && last && /^[\s,]*$/.test(run.slice(last.end, m.index))) Object.assign(last, { end: m.index + m[0].length, n: last.n + 1 });
        else stretches.push({ start: m.index, end: m.index + m[0].length, n: 1 });
        open = true;
      }
      for (const { start, end, n } of stretches) {
        const stop = /^[.!?]/.exec(run.slice(end))?.[0] ?? '';
        const sentence = run.slice(start, end) + stop;
        if (n < 2 || !sentenceShaped(sentence, stop) || !ACCENT.test(sentence) || !(/^\p{Lu}/u.test(sentence) || stop) || NOT_HUNGARIAN.has(sentence)) continue;
        const source = read(s.file);
        const at = new RegExp(sentence.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'u').exec(source)?.index;
        const line = at === undefined ? '?' : source.slice(0, at).split('\n').length;
        out.push(finding('unmarked', 'warning', s, `line ${line}: Hungarian sentence neither quoted nor marked: "${sentence}"`));
      }
    }
  }
  return out;
}

/**
 * A word the dictionary lacks, also under the service's lemma, is a note for a person: never an error.
 * @param {HungarianString[]} strings
 * @param {(words: string[]) => Promise<Set<string>>} known which of these the dictionary has
 * @param {((words: string[]) => Promise<Map<string, string>>) | null} lemmas the language service, or none
 * @param {Allowed} [allowed]
 */
export async function checkRecognition(strings, known, lemmas, allowed = {}) {
  const all = places(strings, allowed);
  const missing = await unrecognised([...all.keys()], known, lemmas);
  return missing.flatMap((w) =>
    [...(all.get(w)?.values() ?? [])].map((s) => finding('recognition', 'warning', s, `"${w}" is not in this dictionary`, w))
  );
}

const UNIT = '(egy|kettő|két|három|négy|öt|hat|hét|nyolc|kilenc)';
const NUMERAL = new RegExp(
  `^(\\d+|((tizen|huszon)?${UNIT}|tíz|húsz|(harminc|negyven|ötven|hatvan|hetven|nyolcvan|kilencven)(${UNIT})?|száz|ezer|millió)+)$`,
  'iu'
);

/**
 * After a numeral the noun is singular. Warns where every reading the dictionary has of the next word
 * is a plural (possessive forms excluded: `a hét napjai`, "the days of the week").
 * @param {HungarianString[]} strings
 * @param {(forms: string[]) => Promise<FormRow[]>} forms
 */
export async function checkNumerals(strings, forms) {
  const pairs = strings
    .filter((s) => s.kind !== 'option')
    .flatMap((s) =>
      [...s.text.matchAll(/(?<![\p{L}\p{N}])([\p{L}\p{N}]+) +(?=(\p{L}+))/gu)]
        .filter((m) => NUMERAL.test(m[1]))
        .map((m) => ({ s, numeral: m[1], next: m[2].toLowerCase() }))
    );
  const rows = await forms([...new Set(pairs.map((p) => p.next))]);
  const readings = Map.groupBy(rows, (r) => r.form);
  return pairs
    .filter(({ next }) => {
      const all = readings.get(next);
      // One possessive reading is enough to leave the word alone.
      return all?.every((r) => r.tags.includes('pl')) && !all.some((r) => r.tags.some((t) => t.startsWith('poss-')));
    })
    .map(({ s, numeral, next }) =>
      finding('numeral', 'warning', s, `"${numeral} ${next}": after a numeral the noun is singular`, next)
    );
}

/** Whether some order of all the tiles, joined with spaces, is exactly the answer. */
/**
 * @param {string[]} tiles
 * @param {string} answer
 * @returns {boolean}
 */
function builds(tiles, answer) {
  if (!tiles.length) return answer === '';
  // Trying each distinct tile once keeps repeats from multiplying the work.
  return [...new Set(tiles)].some((t) => {
    if (answer !== t && !answer.startsWith(`${t} `)) return false;
    const rest = [...tiles];
    rest.splice(rest.indexOf(t), 1);
    return builds(rest, answer.slice(t.length + 1));
  });
}

const repeated = (/** @type {string[]} */ list) => new Set(list.map(normalize)).size !== list.length;

/** Answer keys that would mark a right answer wrong, or cannot be answered. */
export function checkAnswerKeys(/** @type {ContentItem[]} */ items) {
  const out = /** @type {Finding[]} */ ([]);
  for (const item of items) {
    const { type, payload: p } = item;
    const error = (/** @type {string} */ m) => out.push(finding('answer-key', 'error', item, m));
    if (type === 'sentence_build' && !builds(p.words, p.answer))
      error(`the tiles ${p.words.map((/** @type {string} */ w) => `"${w}"`).join(' ')} cannot be joined to the answer "${p.answer}"`);
    if (type === 'mcq' || (type === 'listening' && p.mode === 'meaning')) {
      if (!(Number.isInteger(p.correctIndex) && p.correctIndex >= 0 && p.correctIndex < p.options.length))
        error(`correctIndex ${p.correctIndex} is not the number of an option`);
      if (repeated(p.options)) error('two options read the same');
    }
    if (type === 'order' && /^\p{Lu}/u.test(p.words[0]))
      out.push(finding('answer-key', 'warning', item, `the first tile "${p.words[0]}" has a capital, which shows its place: right only for a name`));
    if (type === 'dropdown' && !p.options.includes(p.correct)) error(`"${p.correct}" is not one of the options`);
    if (type === 'fill_blank' && p.prompt.split('___').length !== 2) error('the prompt needs exactly one ___');
    if (type === 'fill_blank' || type === 'transform')
      for (const answer of [p.answer, ...(p.accept ?? [])])
        if (answer.includes(','))
          out.push(finding('answer-key', 'warning', item, `"${answer}" has a comma, which a learner must type too`));
  }
  return out;
}

/** An `srs` id is one thing: two files may not give it different contents. */
export function checkConsistency(/** @type {ContentItem[]} */ items) {
  const first = new Map();
  const out = /** @type {Finding[]} */ ([]);
  const stable = (/** @type {object} */ o) => JSON.stringify(Object.entries(o).sort());
  for (const item of items) {
    if (item.type !== 'srs') continue;
    const seen = first.get(item.id);
    if (!seen) first.set(item.id, item);
    else if (stable(seen.payload) !== stable(item.payload))
      out.push(finding('consistency', 'error', item, `${item.id} differs from ${seen.file}: ${stable(seen.payload)} / ${stable(item.payload)}`));
  }
  return out;
}

export function checkTranslations(/** @type {ContentItem[]} */ items) {
  return items
    .filter((i) => i.type === 'example' && !i.payload.english?.trim())
    .map((i) => finding('translation', 'warning', i, `no English for "${i.payload.hungarian}"`));
}
