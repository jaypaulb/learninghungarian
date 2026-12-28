import { describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { contentTypes } from '../../../../scripts/content-types.mjs';

const type = contentTypes.find((t) => t.name === 'grammar')!;
const table = {
  type: 'table',
  lang: ['hu', 'en', 'hu'],
  payload: {
    headers: ['Word', 'Meaning', 'In'],
    forms: { lemma: 0, pos: 'noun', columns: { '2': ['inessive', 'sg'] } },
    audioColumns: [2],
    rows: [['ház', 'house', 'házban']]
  }
};
const example = { type: 'example', payload: { hungarian: 'A kulcs a táskámban van.', english: 'The key is in my bag.' } };
const topic = { id: 't', title: 'In', summary: 'In something.', level: 'A2', skill: 'inessive-superessive', version: 1, status: 'reviewed', drill: 'd', blocks: [table, example] };

function discover(change: object, options = { includeDrafts: true }, file = 't') {
  const dir = mkdtempSync(join(tmpdir(), 'content-grammar-'));
  mkdirSync(join(dir, 'grammar'));
  cpSync('content/skills.yaml', join(dir, 'skills.yaml'));
  writeFileSync(join(dir, `grammar/${file}.yaml`), stringify({ ...topic, ...change }));
  return type.discover(dir, options);
}
const withTable = (lang: string[], payload: object) => ({ blocks: [{ ...table, lang, payload: { ...table.payload, ...payload } }] });

describe('grammar files', () => {
  it('are read, and drafts only when asked for', () => {
    expect(discover({})).toHaveLength(1);
    expect(discover({ status: 'draft' }, { includeDrafts: false })).toEqual([]);
  });

  it.each([
    ['no drill', { drill: undefined }, /drill/],
    ['a related page that does not exist', { related: ['nope'] }, /no grammar topic "nope"/],
    ['an unknown skill', { skill: 'nope' }, /unknown skill tag/],
    ['a misspelt field', { blocks: [{ type: 'example', payload: { ...example.payload, note: 'x' } }] }, /note/],
    ['typed Hungarian that nothing checks', withTable(['hu', 'en', 'hu'], { forms: undefined }), /needs forms, or handTyped/],
    ['handTyped without a reviewer', withTable(['hu', 'en', 'hu'], { forms: undefined, handTyped: 'skip' }), /handTyped/],
    ['a redirect from a page that is not retired', { redirect: 't' }, /only a retired page redirects/],
    ['a redirect to nowhere', { retired: true, redirect: 'nope' }, /no grammar topic "nope"/],
    ['a hu column left out of the check', withTable(['hu', 'hu', 'hu'], {}), /every hu column/],
    ['audio on English', withTable(['hu', 'en', 'hu'], { audioColumns: [1] }), /only a hu column/],
    ['a short row', withTable(['hu', 'en', 'hu'], { rows: [['ház', 'house']] }), /one cell per column/]
  ])('refuses %s', (_, change, message) => {
    expect(() => discover(change)).toThrow(message);
  });

  it('refuses a file whose name is not its id', () => {
    expect(() => discover({}, { includeDrafts: true }, 'other')).toThrow(/must be the file name/);
  });

  it('refuses a published page that names a draft, also when drafts are imported', () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-grammar-'));
    mkdirSync(join(dir, 'grammar'));
    cpSync('content/skills.yaml', join(dir, 'skills.yaml'));
    writeFileSync(join(dir, 'grammar/t.yaml'), stringify({ ...topic, related: ['u'] }));
    writeFileSync(join(dir, 'grammar/u.yaml'), stringify({ ...topic, id: 'u', status: 'draft' }));
    expect(() => type.discover(dir, { includeDrafts: true })).toThrow(/"u" is not a published page/);
  });

  it('lists its audio, its Hungarian and its blocks', () => {
    const docs = discover({});
    expect(type.audioStrings(docs).map((a) => a.text)).toEqual(['házban', 'A kulcs a táskámban van.']);
    const hungarian = (type as unknown as { hungarianStrings(d: unknown): { text: string }[] }).hungarianStrings(docs);
    expect(hungarian.map((s) => s.text)).toEqual(['ház', 'házban', 'A kulcs a táskámban van.']);
    expect((type as unknown as { items(d: unknown): unknown[] }).items(docs)).toHaveLength(2);
  });
});

// Requires DATABASE_URL with the content imported (the drill and the dictionary sample).
describe.skipIf(!process.env.DATABASE_URL)('the grammar import', () => {
  async function importing(change: object, before: object[] = []) {
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const run = (c: object) => type.importAll(client as never, discover({ id: 't', drill: 'drill-inessive', ...c }, { includeDrafts: true }, (c as { id?: string }).id ?? 't'));
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM grammar_topics');
      for (const earlier of before) await run(earlier);
      const summary = await run(change);
      const rows = (await client.query('SELECT id, retired, redirect_to FROM grammar_topics')).rows;
      return { summary, rows };
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  }

  it('takes a page whose forms agree with the dictionary', async () => {
    await expect(importing({})).resolves.toMatchObject({ summary: '1 grammar topics' });
  });

  it('keeps the row of a retired page', async () => {
    await expect(importing({ retired: true }, [{}])).resolves.toMatchObject({ rows: [{ id: 't', retired: true, redirect_to: null }] });
  });

  it.each([
    ['removing a published page', { id: 'u' }],
    ['setting a published page back to draft', { status: 'draft' }]
  ])('refuses %s', async (_, change) => {
    await expect(importing(change, [{}])).rejects.toThrow(/would disappear: \/grammar\/t/);
  });

  it.each([
    ['a wrong form', withTable(['hu', 'en', 'hu'], { rows: [['ház', 'house', 'házben']], audioColumns: undefined }), /the table says "házben", the dictionary "házban"/],
    [
      'a paradigm passed off as hand-typed',
      withTable(['hu', 'en', 'hu'], { forms: undefined, audioColumns: undefined, rows: [['ház', 'house', 'házben']], handTyped: { why: 'no reason that holds at all', reviewedBy: 'nobody' } }),
      /handTyped is refused.*"ház"/
    ],
    ['a drill that does not exist', { drill: 'nope' }, /no published drill "nope"/],
    ['a lesson that does not exist', { lessons: ['nope'] }, /no published lesson "nope"/],
    ['a draft lesson on a published page', { lessons: ['a1-smoke-test'] }, /no published lesson "a1-smoke-test"/]
  ])('refuses %s', async (_, change, message) => {
    await expect(importing(change)).rejects.toThrow(message);
  });
});
