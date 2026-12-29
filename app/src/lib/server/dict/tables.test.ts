import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import rule from '#lib/dictionary/ConjugationRule.svelte?raw';
import { formTables } from './tables';

const row = (form: string, tags: string, more = {}) => ({ form, tags: tags.split(' '), uncertain: false, position: 0, otherWord: false, ...more });
const cells = (tables: ReturnType<typeof formTables>, caption: string) =>
  Object.fromEntries(tables.find((t) => t.caption.startsWith(caption))!.rows.map((r) => [r.term ?? r.label, r.cells.map((c) => c.map((f) => f.form + (f.other ? '*' : '')))]));

describe('formTables', () => {
  it('leaves every cell empty that the dictionary does not fill', () => {
    const tables = formTables('noun', [row('ház', 'nominative sg'), row('házakban', 'pl inessive')]);
    expect(tables.map((t) => t.caption)).toEqual(['Cases', 'With an owner: my, your, …']);
    const { nominative, inessive, ...rest } = cells(tables, 'Cases');
    expect(nominative).toEqual([['ház'], []]);
    expect(inessive).toEqual([[], ['házakban']]);
    expect(Object.keys(rest)).toHaveLength(16);
    expect(Object.values(rest).flat(2)).toEqual([]);
    // A whole table without a form is there too, all dashes.
    expect(tables[1].collapsed).toBe(true);
    expect(tables[1].rows.map((r) => r.cells)).toEqual(Array(6).fill([[], []]));
  });

  it('has a temporal row only for a word that lists such a form', () => {
    const terms = (...rows: ReturnType<typeof row>[]) => Object.keys(cells(formTables('noun', rows), 'Cases'));
    expect(terms(row('ház', 'nominative sg'))).not.toContain('temporal');
    expect(terms(row('órakor', 'temporal sg'))).toContain('temporal');
  });

  it('gives every noun, adjective and verb with a form all its tables, and other words only filled ones', () => {
    const captions = (pos: string, tags: string) => formTables(pos, [row('x', tags)]).map((t) => t.caption);
    expect(captions('adj', 'nominative sg')).toEqual(['Cases', 'With an owner: my, your, …']);
    expect(captions('verb', 'infinitive')).toHaveLength(5);
    expect(captions('pron', 'nominative sg')).toEqual(['Cases']);
  });

  it('puts each verb form under its own conjugation, tense and person', () => {
    const tables = formTables('verb', [
      row('olvasok', '1sg indefinite present'),
      row('olvasom', '1sg definite present'),
      row('olvasson', '3sg indefinite present subjunctive'),
      row('olvasni', 'infinitive'),
      row('olvasnom', '1sg infinitive')
    ]);
    expect(tables.map((t) => t.caption)).toEqual(['Present', 'Past', 'Conditional: would', 'Commands and wishes (subjunctive)', 'Infinitive and participles']);
    expect(Object.values(cells(tables, 'Past')).flat(2)).toEqual([]);
    expect(tables[0].columns).toEqual(['Indefinite', 'Definite']);
    expect(cells(tables, 'Present').I).toEqual([['olvasok'], ['olvasom']]);
    expect(cells(tables, 'Present')['he, she, it']).toEqual([[], []]);
    expect(cells(tables, 'Infinitive').infinitive).toEqual([['olvasni']]);
  });

  it('shows accepted spellings together, and neither doubtful, archaic nor other marked forms', () => {
    const tables = formTables('verb', [
      row('olvassad', '2sg definite present subjunctive', { position: 1 }),
      row('olvasd', '2sg definite present subjunctive'),
      row('olvasnánk', '1pl conditional definite present'),
      row('olvasnók', '1pl archaic conditional definite present'),
      row('olvashatnánk', '1pl conditional definite potential present'),
      row('olvasta', '3sg definite past', { uncertain: true })
    ]);
    expect(cells(tables, 'Commands')['you']).toEqual([[], ['olvasd', 'olvassad']]);
    expect(cells(tables, 'Conditional').we).toEqual([[], ['olvasnánk']]);
    expect(Object.values(cells(tables, 'Past')).flat(2)).toEqual([]);
  });

  it('shows the usual form first, then the forms of a less common word spelled the same', () => {
    const tables = formTables('noun', [
      row('szélek', 'nominative pl', { otherWord: true }),
      row('ideje', 'poss-3sg sg'),
      row('idője', 'poss-3sg sg', { position: 1 }),
      row('szelek', 'nominative pl', { position: 1 }),
      row('szók', 'nominative pl rare')
    ]);
    expect(cells(tables, 'Cases').nominative).toEqual([[], ['szelek', 'szélek*']]);
    expect(cells(tables, 'With an owner')['his, her, its']).toEqual([['ideje', 'idője'], []]);
    const cell = tables.find((t) => t.caption.startsWith('With an owner'))!.rows.find((r) => r.label === 'his, her, its')!.cells[0];
    // `later` is what the note about the order goes by: rows of an import before revision 9 are all at 0.
    expect(cell).toEqual([{ form: 'ideje' }, { form: 'idője', later: true }]);
  });

  it('has no table for a word without forms', () => {
    expect(formTables('noun', [])).toEqual([]);
    expect(formTables('noun', [row('embör', 'alternative')])).toEqual([]);
  });
});

it('the rule box quotes the lesson it links to, word for word', () => {
  const file = readFileSync('content/A2/core-grammar/definite-conjugation.yaml', 'utf8');
  const lesson = parse(file) as { id: string; blocks: { payload: { text?: string } }[] };
  expect(rule).toContain(`href="/learn/${lesson.id}"`);
  const quoted = [...rule.matchAll(/lang="hu"[^>]*>([^<]+)</g)].map((m) => m[1]);
  expect(quoted).toEqual(['Olvasok egy könyvet', 'Olvasom a könyvet']);
  for (const sentence of quoted) expect(lesson.blocks[0].payload.text).toContain(`'${sentence}'`);
});
