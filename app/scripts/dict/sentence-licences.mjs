// The licences of the example sentences, shared by the corpus build, the import and the app.
/** @type {Record<string, string>} */
export const LICENCE_URLS = {
  'CC BY 2.0 FR': 'https://creativecommons.org/licenses/by/2.0/fr/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/'
};
/**
 * What counts as white space in a credit: `\s` and the Unicode spaces that PostgreSQL's (or
 * JavaScript's) `\s` leaves out. The body of a bracket expression, the same in the import script and
 * in the database check `sentences_credit_not_blank` (schema.ts): after a change, generate a migration.
 */
export const WHITE_SPACE = String.raw`\s\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff`;
export const sentenceUrl = (/** @type {string} */ id) => `https://tatoeba.org/en/sentences/show/${id}`;
