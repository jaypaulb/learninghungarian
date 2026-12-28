/** @type {Record<string, string>} */
const DIACRITIC_MAP = { á: 'a', é: 'e', í: 'i', ó: 'o', ö: 'o', ő: 'o', ú: 'u', ü: 'u', ű: 'u' };

/**
 * Plain JS so the dictionary importer and the app share it. Expects lowercase.
 * @param {string} s
 */
export function stripDiacritics(s) {
  return s.replace(/[áéíóöőúüű]/g, (c) => DIACRITIC_MAP[c]);
}
