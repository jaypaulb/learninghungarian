// Which dictionary pages are only an inflected form; shared by the look-up and the level lists.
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
function target(/** @type {string} */ gloss) {
  const [head, rest] = gloss.replace(/^\([^)]*\) /, '').split(/ of (.*)/s);
  const words = head.toLowerCase().split(/[\s/]+/);
  if (!rest || !INFLECTED.test(head.toLowerCase()) || !words.every((w) => GRAMMAR.has(w))) return;
  return /^[\p{L}-]+/u.exec(rest)?.[0];
}

/** The words an entry is only a form of, or nothing if it has a meaning of its own. */
export function formOf(/** @type {string[]} */ glosses) {
  const targets = glosses.map(target);
  return targets.every(Boolean) && targets.length ? [...new Set(/** @type {string[]} */ (targets))] : undefined;
}
