import { execFileSync } from 'node:child_process';
import { createReadStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyDatabase } from '#lib/server/db/own-database.ts';
import { importDictionary, readLines } from '../../../../scripts/dict/import-kaikki.mjs';

// Imports the committed sample inside one transaction, as the command does. In a database of its own:
// an import retires every word that is not in its input.
describe.skipIf(!process.env.DATABASE_URL)('dictionary import (sample)', () => {
  let client: pg.Client;
  const forms = async (form: string, lemma: string) => {
    const r = await client.query(
      'SELECT f.tags FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.form = $1 AND e.lemma = $2',
      [form, lemma]
    );
    return r.rows.map((row) => [...row.tags].sort());
  };

  beforeAll(async () => {
    client = new pg.Client({ connectionString: await emptyDatabase('import') });
    await client.connect();
    await client.query('BEGIN');
    await importDictionary(client, readLines(createReadStream('scripts/dict/sample-hu.jsonl')));
  }, 120_000);

  afterAll(async () => {
    await client.query('ROLLBACK');
    await client.end();
  });

  it('gives ház its meanings and at least 30 forms', async () => {
    const r = await client.query(
      `SELECT e.glosses_text, count(f.form)::int AS n FROM dict_entries e JOIN dict_forms f ON f.entry_id = e.id
       WHERE e.lemma = 'ház' AND e.pos = 'noun' GROUP BY e.id`
    );
    expect(r.rows[0].glosses_text).toContain('house');
    expect(r.rows[0].n).toBeGreaterThanOrEqual(30);
  });

  it('points házakban and olvasom back to their words', async () => {
    expect(await forms('házakban', 'ház')).toContainEqual(['inessive', 'pl']);
    expect(await forms('olvasom', 'olvas')).toContainEqual(['1sg', 'definite', 'present']);
  });

  it('keeps ids, rank and level across imports and retires words that left the source', async () => {
    const entry = async (lemma: string) =>
      (
        await client.query(
          "SELECT id, freq_rank, level, glosses_text, retired_at FROM dict_entries WHERE lemma = $1 AND pos = 'noun'",
          [lemma]
        )
      ).rows[0];
    await client.query("UPDATE dict_entries SET freq_rank = 7, level = 'A1' WHERE lemma = 'ház' AND pos = 'noun'");
    const before = { ház: await entry('ház'), ló: await entry('ló') };
    // Stands for what later packages keep: a learner's row pointing at a word.
    await client.query('CREATE TEMP TABLE known_words (entry_id integer)');
    await client.query('INSERT INTO known_words VALUES ($1), ($2)', [before.ház.id, before.ló.id]);

    // The next release of the source: ló is gone, ház has a new meaning and one form less.
    const next = readFileSync('scripts/dict/sample-hu.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .filter((d) => d.word !== 'ló' && d.word !== 'házban') // a page for the form would bring it back
      .map((d) => {
        if (d.word !== 'ház' || d.pos !== 'noun') return JSON.stringify(d);
        const forms = d.forms.filter((f: { form: string }) => f.form !== 'házban');
        return JSON.stringify({ ...d, forms, senses: [{ glosses: ['a changed meaning'] }] });
      });
    await importDictionary(client, next);

    expect(await entry('ház')).toEqual({ ...before.ház, glosses_text: 'a changed meaning' });
    expect((await entry('ló')).id).toBe(before.ló.id);
    expect((await entry('ló')).retired_at).not.toBeNull();
    const words = await client.query('SELECT e.lemma FROM known_words k JOIN dict_entries e ON e.id = k.entry_id ORDER BY 1');
    expect(words.rows.map((r) => r.lemma)).toEqual(['ház', 'ló']);
    expect(await forms('házban', 'ház')).toEqual([]);
    expect(await forms('házakban', 'ház')).toHaveLength(1);
  }, 120_000);

  const cell = async (lemma: string, tags: string) =>
    (
      await client.query(
        `SELECT f.form, f.uncertain, f.other_word FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
         WHERE e.lemma = $1 AND e.pos = 'noun' AND f.tags = $2::text[] ORDER BY f.uncertain, f.other_word, f.position`,
        [lemma, `{${tags}}`]
      )
    ).rows.map((r) => r.form + (r.uncertain ? '?' : r.other_word ? '*' : ''));

  it('puts the usual form first, marks a rare one, and tells the words of one entry apart', async () => {
    expect(await cell('idő', 'poss-3sg,sg')).toEqual(['ideje']);
    expect(await cell('idő', 'poss-3sg,rare,sg')).toEqual(['idője']);
    // wind, then edge
    expect(await cell('szél', 'nominative,pl')).toEqual(['szelek', 'szélek*']);
    // word, then the note sol: szók is a form of both, rare for the first
    expect(await cell('szó', 'nominative,pl')).toEqual(['szavak', 'szók*', 'szó-k*']);
    expect(await cell('szó', 'nominative,pl,rare')).toEqual(['szók']);
    expect(await cell('szó', 'pl,rare')).toEqual(['szók']);
  });

  it('doubts the forms of a page for an inflected form that shares the entry of a word', async () => {
    // szám (my mouth) is a page of száj; its accusative is not the one of szám (number).
    expect(await cell('szám', 'accusative,sg')).toEqual(['számot', 'számat?']);
  });

  it('takes no row from a -kor page: the look-up composes every -kor form alike', async () => {
    const lines = [
      { word: 'qqo', pos: 'num', lang_code: 'hu', senses: [{ glosses: ['x'] }] },
      {
        word: 'qqokor',
        pos: 'num',
        lang_code: 'hu',
        senses: [{ glosses: ['temporal singular of qqo'], tags: ['form-of', 'singular', 'temporal'], form_of: [{ word: 'qqo' }] }]
      }
    ];
    const stats = await importDictionary(client, lines.map((l) => JSON.stringify(l)));
    expect(stats.formPages).toBe(1);
    expect((await client.query("SELECT form FROM dict_forms WHERE form = 'qqokor'")).rows).toEqual([]);
    expect((await client.query("SELECT lemma FROM dict_entries WHERE lemma = 'qqokor'")).rows).toEqual([]);
  }, 120_000);

  it('does not make entries of pages for one inflected form, and keeps their spellings', async () => {
    // Made-up words, so that the expected rows are only these.
    const line = (word: string, extra: object) => JSON.stringify({ word, pos: 'noun', lang_code: 'hu', ...extra });
    const page = (word: string, of: string, tags: string[]) =>
      line(word, { senses: [{ glosses: ['x'], tags: ['form-of', ...tags], form_of: [{ word: of }] }] });
    const stats = await importDictionary(client, [
      // Pages may come before their word.
      page('qqban', 'qq', ['inessive', 'singular']),
      page('qqnak', 'qq', ['dative', 'singular']),
      page('zzt', 'zz', ['accusative', 'singular']),
      line('qq', {
        senses: [{ glosses: ['a word'] }],
        forms: [{ form: 'qqban', source: 'declension', tags: ['inessive', 'singular'] }]
      })
    ]);

    expect(stats).toMatchObject({ entries: 2, formPages: 2, attached: 1 });
    const live = await client.query("SELECT lemma FROM dict_entries WHERE retired_at IS NULL ORDER BY lemma");
    // qqban and qqnak are pages; zzt is kept, because its word is not there.
    expect(live.rows.map((r) => r.lemma)).toEqual(['qq', 'zzt']);
    expect(await forms('qqban', 'qq')).toEqual([['inessive', 'sg']]);
    expect(await forms('qqnak', 'qq')).toEqual([['dative', 'sg']]);
  }, 120_000);

  it('marks the kept pages with the words they are forms of, and keeps that across imports', async () => {
    const line = (word: string, gloss: string, extra: object = {}) =>
      JSON.stringify({ word, pos: 'noun', lang_code: 'hu', senses: [{ glosses: [gloss] }], ...extra });
    const table = { forms: [{ form: 'qqkarát', source: 'declension', tags: ['accusative', 'singular'] }] };
    const source = [
      line('qqkar', 'faculty'),
      // Kept for its table, and for want of its word.
      line('qqkara', 'third-person singular single-possession possessive of qqkar', table),
      line('qqzt', 'accusative singular of qqz'),
      // One meaning of its own makes a word.
      line('qqvár', 'accusative singular of qqv', table),
      line('qqvár', 'castle')
    ];
    const marked = async () =>
      (await client.query("SELECT lemma, id, form_of FROM dict_entries WHERE lemma LIKE 'qq%' AND retired_at IS NULL ORDER BY lemma")).rows;
    await importDictionary(client, source);
    const first = await marked();
    expect(first.map((r) => [r.lemma, r.form_of])).toEqual([
      ['qqkar', null],
      ['qqkara', ['qqkar']],
      ['qqvár', null],
      ['qqzt', ['qqz']]
    ]);
    // As after the migration: the column is empty until the file is imported again.
    await client.query('UPDATE dict_entries SET form_of = NULL');
    await importDictionary(client, source);
    expect(await marked()).toEqual(first);
  }, 120_000);

  const verb = (word: string, extra: object = {}) => JSON.stringify({ lang_code: 'hu', pos: 'verb', word, ...extra });
  const table = (args: Record<string, string>) => ({ inflection_templates: [{ name: 'hu-conj', args }] });
  const page = (word: string, lemma: string, tags: string[]) =>
    verb(word, { senses: [{ form_of: [{ word: lemma }], tags: ['form-of', ...tags] }] });
  const liveWords = async () =>
    (await client.query('SELECT lemma, pos, form_of FROM dict_entries WHERE retired_at IS NULL ORDER BY lemma COLLATE "C"')).rows;

  it('skips technical language ranges, preserving unrelated slash titles', async () => {
    await importDictionary(client, ['i/languages A to L', 'x/languages M to Z', 'x/y'].map((word) => verb(word, { pos: 'character' })));
    expect((await liveWords()).map((e) => e.lemma)).toEqual(['x/y']);
  });

  it('keeps the fixed interjection out of the command even when its form page comes first', async () => {
    await importDictionary(client, [
      page('gyerünk', 'jön', ['first-person', 'plural', 'subjunctive', 'present', 'indefinite']),
      verb('jön', table({ 50: 'jöjjünk or\n gyerünk' }))
    ]);
    expect(await liveWords()).toContainEqual({ lemma: 'gyerünk', pos: 'intj', form_of: null });
    expect(await forms('gyerünk', 'jön')).toEqual([]);
    expect(await forms('jöjjünk', 'jön')).toEqual([['1pl', 'indefinite', 'present', 'subjunctive']]);
  });

  it('keeps the perish variant and its commands with the verb it points to', async () => {
    await importDictionary(client, [
      verb('vesz', { senses: [{ glosses: ['alternative form of vész and veszik'] }], ...table({ 9: 'vesz', 45: 'vesszek' }) }),
      verb('vesz', { senses: [{ glosses: ['to buy'] }], ...table({ 45: 'vegyek' }) }),
      verb('vész', { senses: [{ glosses: ['to perish'] }], ...table({ 9: 'vész', 45: 'vesszek' }) })
    ]);
    const command = [['1sg', 'indefinite', 'present', 'subjunctive']];
    expect(await forms('vegyek', 'vesz')).toEqual(command);
    expect(await forms('vesszek', 'vesz')).toEqual([]);
    expect(await forms('vesszek', 'vész')).toEqual(command);
    expect(await forms('vesz', 'vész')).toEqual([['3sg', 'indefinite', 'present']]);
    expect(await forms('vegyek', 'vész')).toEqual([]);
  });

  it('recovers missing prefixed verbs only with a matching middle-voice reference', async () => {
    const links = ['kinyílik', 'felnyílik', 'megnyílik'].map((word) => ({ sense: 'With verbal prefixes', word }));
    const examples = ['kinyílik', 'megnyílik'].map((word) => ({ text: 'Middle-voice counterpart: ' + word }));
    await importDictionary(client, [
      verb('kinyit', { senses: [{ examples }] }),
      verb('nyílik', { derived: links }),
      verb('megnyílik', { senses: [{ glosses: ['existing'] }] })
    ]);
    expect((await liveWords()).map((e) => e.lemma)).toEqual(['kinyit', 'kinyílik', 'megnyílik', 'nyílik']);
    expect((await client.query("SELECT glosses FROM dict_entries WHERE lemma = 'megnyílik'")).rows[0].glosses).toEqual(['existing']);
  });

  it('keeps both readings of the short form and the separate written adjective', async () => {
    await importDictionary(client, [
      verb('ír', table({ 2: 'írt', '2-alt': 'írott', 22: 'írt' })),
      page('írott', 'ír', ['past', 'participle']),
      verb('írott', { pos: 'adj', senses: [{ glosses: ['written'] }] })
    ]);
    expect(await forms('írt', 'ír')).toEqual(expect.arrayContaining([['past-participle'], ['3sg', 'indefinite', 'past']]));
    expect(await forms('írott', 'ír')).toEqual([]);
    expect(await liveWords()).toContainEqual({ lemma: 'írott', pos: 'adj', form_of: null });
  });
});

// The command a person runs.
describe.skipIf(!process.env.DATABASE_URL)('npm run dict:import and the level lists', () => {
  const env = { ...process.env };
  let client: pg.Client;
  const folder = mkdtempSync(join(tmpdir(), 'dict-levels-'));
  const run = (...args: string[]) => execFileSync('node', args, { env, encoding: 'utf8' });
  const dictImport = (file: string) => run('scripts/dict/import-kaikki.mjs', '--file', file);
  const word = async (lemma: string) =>
    (await client.query("SELECT freq_rank, level, retired_at FROM dict_entries WHERE lemma = $1 AND pos = 'noun'", [lemma]))
      .rows[0];

  beforeAll(async () => {
    env.DATABASE_URL = await emptyDatabase('levels');
    client = new pg.Client({ connectionString: env.DATABASE_URL });
    await client.connect();
  }, 120_000);

  afterAll(async () => {
    await client.end();
    rmSync(folder, { recursive: true });
  });

  it('ranks and levels live words only, and another import gives the same', async () => {
    const sample = 'scripts/dict/sample-hu.jsonl';
    dictImport(sample);
    await client.query(
      `WITH s AS (INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url)
         VALUES ('h', 'e', 't', '1', 'a', 'l', 'u', '2', 'a', 'l', 'u') RETURNING id)
       INSERT INTO sentence_lemmas SELECT s.id, e.id, true FROM s, dict_entries e WHERE e.lemma = 'hold' AND e.pos = 'noun'`
    );
    const certain = async () => (await client.query('SELECT certain FROM sentence_lemmas')).rows.map((r) => r.certain);
    dictImport(sample);
    expect(await certain()).toEqual([true]);
    // An earlier importer's import of the same file is redone.
    await client.query("UPDATE dict_meta SET revision = regexp_replace(revision, '^v[0-9]+ ', 'v4 ')");
    expect(dictImport(sample)).toContain('Dictionary import OK');
    // Another revision: the sentence links made in the old one are only suggestions.
    expect(await certain()).toEqual([false]);
    const hold = await word('hold');
    expect(hold).toMatchObject({ level: 'A1', freq_rank: expect.any(Number) });
    expect(await word('cica')).toMatchObject({ level: 'A1' });

    const without = join(folder, 'without-hold.jsonl');
    const lines = readFileSync(sample, 'utf8').trim().split('\n');
    writeFileSync(without, lines.filter((l) => JSON.parse(l).word !== 'hold').join('\n') + '\n');
    dictImport(without);
    expect(await word('hold')).toMatchObject({ level: null, freq_rank: null, retired_at: expect.any(Date) });
    // The same file again: nothing to import, and the retired word still gets nothing.
    expect(dictImport(without)).toContain('Dictionary kept');
    expect(await word('hold')).toMatchObject({ level: null, freq_rank: null });

    dictImport(sample);
    expect(await word('hold')).toEqual(hold);
  }, 120_000);
});
