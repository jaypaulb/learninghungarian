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
/** Hungarian with a note in brackets, `ház (house)`: only the note is translated. */
const noted = (/** @type {unknown} */ s) => typeof s === 'string' && /\([^)]*\p{L}/u.test(s);

/**
 * What a learner reads as help in these teaching blocks, exercises and review cards. Pure Hungarian is left out.
 * @param {{ blocks?: any[], exercises?: any[], srsItems?: any[] }} doc as in the YAML file, with its `lang` marks
 * @returns {Field[]}
 */
export function translatable({ blocks = [], exercises = [], srsItems = [] }) {
  /** @type {Field[]} */
  const fields = [];
  const add = (/** @type {string} */ path, /** @type {any} */ text, lang = 'en') => {
    const cells = [text].flat();
    if (lang === 'hu' ? cells.some(noted) : cells.some(letters)) fields.push({ path, en: text, ...(lang === 'hu' && { hu: () => true }) });
  };
  blocks.forEach(({ type, payload: p, lang = [] }, i) => {
    const at = `blocks[${i}]`;
    if (type === 'example') add(`${at}.english`, p.english);
    else if (type === 'table') {
      add(`${at}.headers`, p.headers);
      const hu = (/** @type {number} */ c) => lang[c] === 'hu';
      if (p.rows.some((/** @type {string[]} */ row) => row.some((cell, c) => (hu(c) ? noted(cell) : letters(cell))))) {
        fields.push({ path: `${at}.rows`, en: p.rows, hu });
      }
    } else add(`${at}.text`, p.text);
  });
  for (const { id, type, payload: p, lang = {} } of exercises) {
    const at = `exercises[${id}]`;
    if (type === 'card_flip') add(`${at}.back`, p.back);
    else if (type !== 'sentence_build' && type !== 'dialogue') add(`${at}.prompt`, p.prompt, lang.prompt ?? 'hu');
    add(`${at}.options`, p.options, lang.options ?? (type === 'dropdown' ? 'hu' : 'en'));
    for (const name of ['instruction', 'intro', 'hint', 'translation']) add(`${at}.${name}`, p[name]);
    (p.gaps ?? []).forEach((/** @type {any} */ g, /** @type {number} */ i) => add(`${at}.gaps[${i}].translation`, g.translation));
  }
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
 * The payload with the translations of `at` (such as `exercises[ex3]`) in it. All of them or none: a field
 * whose English is no longer the one that was translated leaves the whole of it in English, so that no
 * choice stands out by its language and no answer is lost.
 * @template T
 * @param {T} payload
 * @param {Entries} entries
 * @param {string} at
 * @returns {T}
 */
export function translated(payload, entries, at) {
  const mine = Object.entries(entries).filter(([path]) => path.startsWith(`${at}.`));
  if (!mine.length) return payload;
  /** @type {any} */
  const copy = structuredClone(payload);
  for (const [path, { en, to }] of mine) {
    const steps = keys(path.slice(at.length));
    const last = /** @type {string} */ (steps.pop());
    const holder = steps.reduce((/** @type {any} */ o, key) => o?.[key], copy);
    if (!same(holder?.[last], en)) return payload;
    // A drop-down names its right answer by its text.
    if (last === 'options' && holder.correct !== undefined) holder.correct = to[/** @type {string[]} */ (en).indexOf(holder.correct)];
    holder[last] = to;
  }
  return copy;
}

/** One text, or the English if there is no translation of exactly this. */
export const translatedText = (/** @type {string} */ en, /** @type {Entry | undefined} */ entry) =>
  entry && entry.en === en ? /** @type {string} */ (entry.to) : en;

const outside = (/** @type {string} */ s) => s.replace(/\([^)]*\)/g, '()');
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
