// What the importer and the app must agree on about drill frames (docs/content-authoring.md, "Drills").

export const SLOT = '___';

const ARTICLE = /(?<!\p{L})(a|az|a\(z\)) (?=___)/iu;
const VOWEL = /^[aáeéiíoóöőuúüű]/i;

/** The sentence with `word` in the slot (or `shown` in its place), and `a(z)` as the article the word needs. */
export function fillSlot(/** @type {string} */ sentence, /** @type {string} */ word, shown = word) {
  const filled = sentence
    .replace(/(a)\(z\)(?= ___)/i, (_, a) => (VOWEL.test(word) ? `${a}z` : a))
    .replace(SLOT, () => shown);
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

/** True if the sentence has a fixed `a` or `az` before the slot, and `word` needs the other one. */
export function wrongArticle(/** @type {string} */ sentence, /** @type {string} */ word) {
  const article = ARTICLE.exec(sentence)?.[1].toLowerCase();
  return (article === 'a' && VOWEL.test(word)) || (article === 'az' && !VOWEL.test(word));
}

// A second spelling with one of these marks is still correct Hungarian, so it makes a form ambiguous.
const REGISTER = ['formal', 'informal', 'archaic', 'dialectal', 'rare', 'literary', 'alternative'];

/**
 * The one form of a word that has exactly these grammar tags, or why there is none to ask for.
 * @param {{ form: string, tags: string[], uncertain: boolean }[]} rows the word's rows of dict_forms
 * @param {string[]} tags
 * @returns {{ form: string, problem?: undefined } | { form?: undefined, problem: string }}
 */
export function certainForm(rows, tags) {
  const found = rows.filter(
    (r) => tags.every((t) => r.tags.includes(t)) && r.tags.every((t) => tags.includes(t) || REGISTER.includes(t))
  );
  const forms = [...new Set(found.map((r) => r.form))];
  if (forms.length === 0) return { problem: 'has no such form' };
  if (forms.length > 1) return { problem: `has ${forms.length} such forms (${forms.join(', ')})` };
  if (!found.some((r) => !r.uncertain && r.tags.length === tags.length)) return { problem: `has only a doubtful form (${forms[0]})` };
  return { form: forms[0] };
}
