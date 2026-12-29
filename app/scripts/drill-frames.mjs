// What the importer and the app must agree on about drill frames (docs/content-authoring.md, "Drills").

export const SLOT = '___';

const ARTICLE = /(?<!\p{L})(a|az|a\(z\)) (?=___)/iu;
const VOWEL = /^[aáeéiíoóöőuúüű]/i;

/** An ending without its leading hyphen (`-ban`), or a prefix without its trailing one (`be-`). */
export const bare = (/** @type {string} */ part) => part.replace(/^[-—]|[-—]$/g, '');

/**
 * `part` as it is written between `before` and `after`: an ending (`-ban`) joins the word before it, and a
 * prefix (`be-`) the word after it, without the hyphen. `-` or `—` alone means no ending, or no prefix.
 */
export function joined(/** @type {string} */ before, /** @type {string} */ part, /** @type {string} */ after) {
  const ending = /\p{L}$/u.test(before) ? part.replace(/^[-—]/, '') : part;
  return /^\p{L}/u.test(after) ? ending.replace(/[-—]$/, '') : ending;
}

/** True if `part` would keep a hyphen in the finished sentence: `be-` where the slot stands apart from the verb. */
export function dangling(/** @type {string} */ sentence, /** @type {string} */ part) {
  const [before, after] = sentence.split(SLOT);
  return /^[-—]|[-—]$/.test(joined(before, part, after));
}

const capital = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The sounds of a word, from its spelling: `ssz` is one long sound, and `ly` is `j`. For single words without assimilation. */
const sounds = (/** @type {string} */ word) =>
  word.replace(/lly/g, 'jj').replace(/ly/g, 'j').match(/dzs|(?:c|zz?)s|cs|ccs|(?:gg?|nn?|tt?)y|ss?z|dz|(.)\1|./gu) ?? [];

/** The one sound in which two words differ, as each of them has it. Undefined if they differ in more, or in none. */
export function soundsApart(/** @type {string} */ a, /** @type {string} */ b) {
  const [x, y] = [sounds(a), sounds(b)];
  const apart = x.flatMap((s, i) => (s === y[i] ? [] : [[s, y[i]]]));
  return x.length === y.length && apart.length === 1 ? apart[0] : undefined;
}

/** True if two words have the same number of sounds and differ in exactly one of them. */
export const oneSoundApart = (/** @type {string} */ a, /** @type {string} */ b) => soundsApart(a, b) !== undefined;

/** True if the tiles, in this order, are the whole sentence: `answer` adds only the capital and the closing `.`, `?` or `!`. */
export const tilesMake = (/** @type {string[]} */ words, /** @type {string} */ answer) =>
  /[\p{L}\p{N}][.?!]$/u.test(answer) && capital(words.join(' ')) === answer.slice(0, -1);

/** The sentence with `word` in the slot (or `shown` in its place), and `a(z)` as the article the word needs. */
export function fillSlot(/** @type {string} */ sentence, /** @type {string} */ word, shown = word) {
  const filled = sentence
    .replace(/(a)\(z\)(?= ___)/i, (_, a) => (VOWEL.test(word) ? `${a}z` : a))
    .replace(SLOT, (_, at, whole) => joined(whole.slice(0, at), shown, whole.slice(at + SLOT.length)));
  return capital(filled);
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
 * `rare`: rare forms, right as an answer but never shown. The form of a less common word spelled the same is
 * not given beside one of the word's own; without `several` it refuses the word, whose English may mean either (szél: szelek, winds, or szélek, edges).
 * @param {{ pos: string, form: string | null, tags: string[] | null, uncertain: boolean | null, otherWord?: boolean | null }[]} rows the word's
 *   rows of dict_forms, with the part of speech of their entry; `form` is null for an entry without forms
 * @param {{ pos: string, tags: string[], several?: boolean }} frame
 * @returns {{ form: string, also?: string[], rare?: string[], problem?: undefined } | { form?: undefined, also?: undefined, rare?: undefined, problem: string }}
 */
export function certainForm(rows, { pos, tags, several }) {
  const entries = rows.filter((r) => r.pos === pos);
  if (entries.length === 0) return { problem: `is not a ${pos} in the dictionary` };
  const having = (/** @type {string[]} */ wanted) => entries.filter((r) => r.tags?.length === wanted.length && wanted.every((t) => r.tags?.includes(t)));
  const sure = (/** @type {typeof rows} */ some) => [...new Set(some.flatMap((r) => (r.uncertain || r.form === null ? [] : r.form)))];
  const found = having(tags);
  const own = sure(found.filter((r) => !r.otherWord));
  const forms = several && own.length ? own : sure(found);
  const more = sure(having([...tags, 'rare']).filter((r) => !r.otherWord)).filter((f) => !forms.includes(f));
  const rare = more.length ? { rare: more } : {};
  if (forms.length === 1) return { form: forms[0], ...rare };
  if (forms.length > 1 && several) {
    const [form, ...also] = forms.sort((a, b) => a.length - b.length || a.localeCompare(b, 'hu'));
    return { form, also, ...rare };
  }
  if (forms.length > 1) return { problem: `has ${forms.length} such forms (${forms.join(', ')})` };
  return { problem: found.length ? `has only a doubtful form (${found[0].form})` : 'has no such form' };
}
