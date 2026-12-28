// The licences of the example sentences, shared by the corpus build, the import and the app.
/** @type {Record<string, string>} */
export const LICENCE_URLS = {
  'CC BY 2.0 FR': 'https://creativecommons.org/licenses/by/2.0/fr/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/'
};
export const sentenceUrl = (/** @type {string} */ id) => `https://tatoeba.org/en/sentences/show/${id}`;
