// Course text in other languages (app/i18n/<lang>/): which fields can be translated, how a translation is
// put in place of the English, and what is wrong with one. Shared by the app and by `npm run i18n:check`.
// How it works for a translator: docs/content-authoring.md, "Other languages".

/**
 * @typedef {string | string[] | string[][]} Text a field; choices and the rows of a table are one field each
 * @typedef {{ en: Text, to: Text }} Entry the English a translation was made from, and the translation
 * @typedef {Record<string, Entry>} Entries by path, such as `exercises[ex3].hint`
 * @typedef {{ path: string, en: Text, hu?: (cell: number) => boolean }} Field
 *   `hu`: which column (or the whole field) is Hungarian with English notes in brackets
 */

const letters = (/** @type {unknown} */ s) => typeof s === 'string' && /\p{L}/u.test(s);
/** Brackets in Hungarian text that are Hungarian themselves: words that can be left out, and what an answer is to be made with. */
const NOT_NOTES = ['(veled)', '(valakivel)', '(Kovács úr)', '(kívánok)', '(szépen)', '(Anna, magyar)', '(Anna)', '(Paul)', '(busz)'];
/**
 * Hungarian and the English notes in brackets in it, `ház (house)`, in turns: every second part is a note.
 * @param {string} s
 */
export function notes(s) {
  const parts = [''];
  for (const [i, part] of s.split(/(\([^)]*\p{L}[^)]*\))/u).entries()) {
    if (i % 2 && !NOT_NOTES.includes(part)) parts.push(part, '');
    else parts[parts.length - 1] += part;
  }
  return parts;
}
/** Hungarian with such a note: only the note is translated. */
const noted = (/** @type {unknown} */ s) => typeof s === 'string' && notes(s).length > 1;

/** @returns {{ fields: Field[], add: (path: string, text: any, lang?: string) => void }} */
function collect() {
  /** @type {Field[]} */
  const fields = [];
  const add = (/** @type {string} */ path, /** @type {any} */ text, lang = 'en') => {
    const cells = [text].flat();
    if (lang === 'hu' ? cells.some(noted) : cells.some(letters)) fields.push({ path, en: text, ...(lang === 'hu' && { hu: () => true }) });
  };
  return { fields, add };
}

/** What a learner reads as help in a teaching block. `lang` is beside the payload in the YAML file and in it in the database. */
export function blockFields(/** @type {any} */ { type, payload: p, lang = p.lang ?? [] }, /** @type {string} */ at) {
  const { fields, add } = collect();
  if (type === 'example') add(`${at}.english`, p.english);
  else if (type === 'table') {
    add(`${at}.headers`, p.headers);
    const hu = (/** @type {number} */ c) => lang[c] === 'hu';
    if (p.rows.some((/** @type {string[]} */ row) => row.some((cell, c) => (hu(c) ? noted(cell) : letters(cell))))) {
      fields.push({ path: `${at}.rows`, en: p.rows, hu });
    }
  } else add(`${at}.text`, p.text);
  return fields;
}

/**
 * The language of an exercise's prompt and choices, with the defaults of content-strings.mjs. A multiple-choice question has none.
 * @param {any} exercise
 * @returns {{ prompt?: string, options?: string }}
 */
export const textLangs = ({ type, payload, lang = payload.lang ?? {} }) => ({
  prompt: lang.prompt ?? (type === 'mcq' ? undefined : 'hu'),
  options: lang.options ?? payload.optionsLang ?? { dropdown: 'hu', listening: 'en' }[/** @type {string} */ (type)]
});

/** The same for an exercise. */
export function exerciseFields(/** @type {any} */ exercise, /** @type {string} */ at) {
  const { type, payload: p } = exercise;
  const { fields, add } = collect();
  const lang = textLangs(exercise);
  if (type === 'card_flip') add(`${at}.back`, p.back);
  else if (type !== 'sentence_build' && type !== 'dialogue') add(`${at}.prompt`, p.prompt, lang.prompt);
  add(`${at}.options`, p.options, lang.options);
  for (const name of ['instruction', 'intro', 'hint', 'translation']) add(`${at}.${name}`, p[name]);
  (p.gaps ?? []).forEach((/** @type {any} */ g, /** @type {number} */ i) => add(`${at}.gaps[${i}].translation`, g.translation));
  return fields;
}

/**
 * What a learner reads as help in these teaching blocks, exercises and review cards. Pure Hungarian is left out.
 * @param {{ blocks?: any[], exercises?: any[], srsItems?: any[] }} doc as in the YAML file, with its `lang` marks
 * @returns {Field[]}
 */
export function translatable({ blocks = [], exercises = [], srsItems = [] }) {
  const { fields, add } = collect();
  fields.push(...blocks.flatMap((b, i) => blockFields(b, `blocks[${i}]`)), ...exercises.flatMap((e) => exerciseFields(e, `exercises[${e.id}]`)));
  for (const { id, payload: p } of srsItems) {
    if (!id.startsWith('vocab:')) add(`srsItems[${id}].front`, p.front);
    // A grammar card's back is Hungarian with an English note after a dash or in brackets.
    if (id.startsWith('vocab:') || noted(p.back) || p.back?.includes(' — ')) add(`srsItems[${id}].back`, p.back);
  }
  return fields;
}

export const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/** `gaps[0].translation` -> ['gaps', '0', 'translation'] */
const keys = (/** @type {string} */ path) => path.split(/[.[\]]+/).filter(Boolean);

/**
 * The payload of a teaching block or an exercise with the translations of all its `fields` in it, which are
 * under `at` (such as `exercises[ex3]`). All of them or null: with one missing, wrong, or made from other
 * English than there is now, the whole of it stays English, so that no choice stands out by its language,
 * no answer is lost and what is said about its language is true.
 * @template T
 * @param {T} payload
 * @param {Field[]} fields
 * @param {Entries} entries
 * @param {string} at
 * @returns {T | null}
 */
export function translated(payload, fields, entries, at) {
  /** @type {any} */
  const copy = structuredClone(payload);
  for (const { path, en, hu } of fields) {
    if (!usable(en, entries[path], hu)) return null;
    const { to } = entries[path];
    const steps = keys(path.slice(at.length));
    const last = /** @type {string} */ (steps.pop());
    const holder = steps.reduce((/** @type {any} */ o, key) => o[key], copy);
    // A drop-down names its right answer by its text.
    if (last === 'options' && holder.correct !== undefined) holder.correct = to[/** @type {string[]} */ (en).indexOf(holder.correct)];
    holder[last] = to;
  }
  return copy;
}

/** Whether this is a translation of exactly this English, without mistakes. */
export const usable = (/** @type {Text} */ en, /** @type {Entry | undefined} */ entry, /** @type {Field['hu']} */ hu = undefined) =>
  !!entry && same(entry.en, en) && !mistakes(en, entry.to, hu).length;

const outside = (/** @type {string} */ s) => notes(s).map((part, i) => (i % 2 ? '()' : part)).join('');
/** Words that can only be Hungarian in an English text. */
const hungarian = (/** @type {string} */ s) => (s.match(/\p{L}*[áéíóöőúüű]\p{L}*/giu) ?? []).map((w) => w.toLowerCase());
const count = (/** @type {string} */ s, /** @type {string} */ part) => s.split(part).length;

/**
 * What must not happen in a translation, whoever made it.
 * @param {Text} en
 * @param {unknown} to
 * @param {(cell: number) => boolean} [hu]
 * @returns {string[]}
 */
export function mistakes(en, to, hu = () => false, cell = 0) {
  if (Array.isArray(en)) {
    if (!Array.isArray(to) || to.length !== en.length) return [`needs ${en.length} items`];
    const twice = !en.some(Array.isArray) && new Set(to).size < new Set(/** @type {string[]} */ (en)).size;
    return [...(twice ? ['two items became the same'] : []), ...en.flatMap((e, i) => mistakes(e, to[i], hu, i))];
  }
  if (typeof to !== 'string' || (en.trim() && !to.trim())) return [`no translation of "${en}"`];
  if (hu(cell)) return outside(en) === outside(to) ? [] : [`the Hungarian of "${en}" changed`];
  const found = hungarian(to);
  return [
    ...(count(en, '___') !== count(to, '___') ? [`the gap of "${en}"`] : []),
    ...hungarian(en).filter((w) => !found.includes(w)).map((w) => `the Hungarian word "${w}" is lost`)
  ];
}

/** The names in `{braces}` that a text of the interface fills in. */
export const slots = (/** @type {string} */ s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort();

const LITERAL = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|` + '`(?:[^`$\\\\]|\\\\.)*`)';
const CALL = new RegExp(String.raw`(?:(?<![\w.])\$?t\(\s*|/\* i18n \*/\s*)` + LITERAL, 'g');
/** The English texts of the interface in a source file: `$t('…')`, `t('…')`, and any text after the comment `i18n`. */
export const interfaceTexts = (/** @type {string} */ source) =>
  [...source.matchAll(CALL)].map(([, quoted]) => quoted.slice(1, -1).replace(/\\(.)/g, '$1').replace(/\s+/g, ' '));
