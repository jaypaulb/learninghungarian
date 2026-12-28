// Which form of a word is the usual one where its table gives several for one cell (idő: ideje before
// idője): content/wordlists/usual-forms.tsv. The source marks this for verbs only, by its own order.
import { readFileSync } from 'node:fs';

const HEADER = 'lemma\tpos\ttags\tforms\trare\tsource';
export const USUAL_FILE = new URL('../../content/wordlists/usual-forms.tsv', import.meta.url);

/** @typedef {{ lemma: string, pos: string, tags: string, forms: string[], rare: string[], source: string }} Usual */

/** The rows of usual-forms.tsv. Throws on anything malformed. */
export function parseUsual(/** @type {string} */ text) {
  const [header, ...lines] = text.split('\n').filter((l) => l && !l.startsWith('#'));
  if (header !== HEADER) throw new Error(`usual-forms.tsv: the header must be "${HEADER.replaceAll('\t', ' ')}"`);
  const seen = new Set();
  return lines.map((line) => {
    const [lemma, pos, tags, forms, rare, source, ...rest] = line.split('\t');
    const row = { lemma, pos, tags, forms: forms?.split(' ') ?? [], rare: rare ? rare.split(' ') : [], source };
    const key = `${lemma}\t${pos}\t${tags}`;
    const all = [...row.forms, ...row.rare];
    if (!row.forms[0] || all.length < 2 || new Set(all).size < all.length || !['frequency', 'review'].includes(source) || rest.length || seen.has(key)) {
      throw new Error(`usual-forms.tsv: bad or repeated line "${line}"`);
    }
    seen.add(key);
    return row;
  });
}

/** The rows by `lemma<TAB>pos`. */
export const readUsual = () => Map.groupBy(parseUsual(readFileSync(USUAL_FILE, 'utf8')), (r) => `${r.lemma}\t${r.pos}`);

/**
 * Gives each form its place in its cell, 0 for the usual one: the order of the source, but for the cells in
 * `rows`. A rare form gets the tag `rare`, which takes it out of the cell.
 * @template {{ form: string, tags: string[] }} F
 * @param {F[]} forms of one line of the source, in its order
 * @param {Usual[]} [rows] of its word
 * @returns {(F & { position: number })[]}
 */
export function placeForms(forms, rows = []) {
  return [...Map.groupBy(forms, (f) => f.tags.join())].flatMap(([tags, cell]) => {
    // The plural beside the headword is tagged `pl` alone: the same forms as in the nominative cell.
    const row = rows.find((r) => r.tags === (tags === 'pl' ? 'nominative,pl' : tags));
    // Another word spelled alike can have the rare form as its usual one: szók, of szó (the note sol).
    if (!row || !cell.some((f) => f.form === row.forms[0])) return cell.map((f, position) => ({ ...f, position }));
    const at = (/** @type {F} */ f) => (row.forms.indexOf(f.form) + 1 || row.forms.length + 1) - 1;
    return cell
      .toSorted((a, b) => at(a) - at(b))
      .map((f, position) => (row.rare.includes(f.form) ? { ...f, tags: [...f.tags, 'rare'].sort(), position: 0 } : { ...f, position }));
  });
}
