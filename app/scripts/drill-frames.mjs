// What the importer and the app must agree on about drill frames (docs/content-authoring.md, "Drills").

export const SLOT = '___';

const ARTICLE = /(?<!\p{L})(a|az|a\(z\)) (?=___)/iu;
const VOWEL = /^[aáeéiíoóöőuúüű]/i;

/** An ending without its leading `-` or `—`. */
export const bare = (/** @type {string} */ part) => part.replace(/^[-—]/, '');

/** `part` as it is written after `before`: an ending (`-ban`) joins a word without its hyphen. `-` or `—` alone means no ending. */
export const joined = (/** @type {string} */ before, /** @type {string} */ part) => (/\p{L}$/u.test(before) ? bare(part) : part);

/** The sentence with `word` in the slot (or `shown` in its place), and `a(z)` as the article the word needs. */
export function fillSlot(/** @type {string} */ sentence, /** @type {string} */ word, shown = word) {
  const filled = sentence
    .replace(/(a)\(z\)(?= ___)/i, (_, a) => (VOWEL.test(word) ? `${a}z` : a))
    .replace(SLOT, (_, at, whole) => joined(whole.slice(0, at), shown));
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

/** True if the sentence has a fixed `a` or `az` before the slot, and `word` needs the other one. */
export function wrongArticle(/** @type {string} */ sentence, /** @type {string} */ word) {
  const article = ARTICLE.exec(sentence)?.[1].toLowerCase();
  return (article === 'a' && VOWEL.test(word)) || (article === 'az' && !VOWEL.test(word));
}

/**
 * The spelling a frame asks for: the only one that the word's entries of that part of speech have for
 * exactly these grammar tags, not counting uncertain forms. Or why there is none.
 * A frame with `several` takes a word with more than one: `form` is the shortest, and `also` the others.
 * @param {{ pos: string, form: string | null, tags: string[] | null, uncertain: boolean | null }[]} rows the word's
 *   rows of dict_forms, with the part of speech of their entry; `form` is null for an entry without forms
 * @param {{ pos: string, tags: string[], several?: boolean }} frame
 * @returns {{ form: string, also?: string[], problem?: undefined } | { form?: undefined, also?: undefined, problem: string }}
 */
export function certainForm(rows, { pos, tags, several }) {
  const entries = rows.filter((r) => r.pos === pos);
  if (entries.length === 0) return { problem: `is not a ${pos} in the dictionary` };
  const found = entries.filter((r) => r.tags?.length === tags.length && tags.every((t) => r.tags?.includes(t)));
  const forms = [...new Set(found.flatMap((r) => (r.uncertain || r.form === null ? [] : r.form)))];
  if (forms.length === 1) return { form: forms[0] };
  if (forms.length > 1 && several) {
    const [form, ...also] = forms.sort((a, b) => a.length - b.length || a.localeCompare(b, 'hu'));
    return { form, also };
  }
  if (forms.length > 1) return { problem: `has ${forms.length} such forms (${forms.join(', ')})` };
  return { problem: found.length ? `has only a doubtful form (${found[0].form})` : 'has no such form' };
}
