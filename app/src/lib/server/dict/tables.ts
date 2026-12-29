// The tables of forms on a word's page. A cell holds what the dictionary lists under exactly its tags,
// so archaic, regional and other marked forms stay out. Nothing is ever made from an ending.
import { explainTags } from '#lib/engine/morph/labels.ts';
import { CASES, PERSONS } from '#lib/engine/morph/tags.ts';

/**
 * The usual form first; `later` for the word's other ones, and only an import that knows the order sets it.
 * `other`: the form of a less common word spelled the same (szélek, edges, beside szelek, winds). The word itself
 * lacks it, or has it only as a rare form, which is not in the tables (szók beside szavak, words).
 */
type Cell = { form: string; later?: true; other?: true }[];

export interface FormTable {
  caption: string;
  columns: string[];
  /** `term` is the grammar name. A cell without a form is empty. */
  rows: { label: string; term?: string; cells: Cell[] }[];
  /** Shown closed, behind its caption. */
  collapsed?: true;
}

const TENSES = [
  ['Present', ['present']],
  ['Past', ['past']],
  ['Conditional: would', ['conditional', 'present']],
  ['Commands and wishes (subjunctive)', ['present', 'subjunctive']]
] as const;
const NON_FINITE = ['infinitive', 'present-participle', 'past-participle', 'future-participle', 'adverbial-participle'];

/**
 * The tables for the forms of one word; none for a word without any. A noun, adjective or verb with some form
 * has all the tables of its kind, even an empty one; other words (pronouns, numbers) only those with a form.
 */
export function formTables(
  pos: string,
  forms: { form: string; tags: string[]; uncertain: boolean; position: number; otherWord: boolean }[]
): FormTable[] {
  const listed = Map.groupBy(forms.filter((f) => !f.uncertain), (f) => [...f.tags].sort().join());
  const cell = (...tags: string[]): Cell =>
    (listed.get(tags.sort().join()) ?? [])
      .sort((a, b) => Number(a.otherWord) - Number(b.otherWord) || a.position - b.position || a.form.localeCompare(b.form, 'hu'))
      .map((f) => ({ form: f.form, ...(f.otherWord ? { other: true as const } : f.position > 0 && { later: true as const }) }));
  const label = (tag: string) => explainTags(pos, [tag])[0].label;
  const named = (tag: string) => ({ label: label(tag), term: tag.replaceAll('-', ' ') });

  const tables: FormTable[] =
    pos === 'verb'
      ? [
          ...TENSES.map(([caption, tense]) => ({
            caption,
            columns: ['Indefinite', 'Definite'],
            rows: PERSONS.map((p) => ({ label: label(p), cells: [cell(p, 'indefinite', ...tense), cell(p, 'definite', ...tense)] }))
          })),
          { caption: 'Infinitive and participles', columns: ['Form'], rows: NON_FINITE.map((t) => ({ ...named(t), cells: [cell(t)] })) }
        ]
      : [
          {
            caption: 'Cases',
            columns: ['Singular', 'Plural'],
            // The importer drops -kor pages, so a temporal row only where a word's own table lists one: elsewhere it is always empty.
            rows: CASES.map((c) => ({ ...named(c), cells: [cell(c, 'sg'), cell(c, 'pl')] })).filter((r) => r.term !== 'temporal' || r.cells.flat().length)
          },
          {
            caption: 'With an owner: my, your, …',
            columns: ['One thing', 'Several things'],
            rows: PERSONS.map((p) => ({ label: label(`poss-${p}`), cells: [cell(`poss-${p}`, 'sg'), cell(`poss-${p}`, 'pl')] })),
            collapsed: true
          }
        ];
  const filled = tables.filter((t) => t.rows.some((r) => r.cells.some((c) => c.length)));
  return filled.length && ['noun', 'adj', 'verb'].includes(pos) ? tables : filled;
}
