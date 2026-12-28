import { createReadStream, readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { courseVocab } from '../../../../scripts/dict/build-levels.mjs';
import { importDictionary, readLines } from '../../../../scripts/dict/import-kaikki.mjs';
import { applyLevels, readLevelsFile } from '../../../../scripts/dict/levels.mjs';

// Imports the committed sample inside a transaction that is rolled back, so whatever
// dictionary this database holds stays as it was.
describe.skipIf(!process.env.DATABASE_URL)('dictionary import (sample)', () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  const forms = async (form: string, lemma: string) => {
    const r = await client.query(
      'SELECT f.tags FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id WHERE f.form = $1 AND e.lemma = $2',
      [form, lemma]
    );
    return r.rows.map((row) => [...row.tags].sort());
  };

  beforeAll(async () => {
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
      .filter((d) => d.word !== 'ló')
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

  it('puts the committed ranks and levels on the words, and another import keeps them', async () => {
    const levelled = async () =>
      (
        await client.query(
          'SELECT lemma, pos, freq_rank, level FROM dict_entries WHERE level IS NOT NULL ORDER BY lemma, pos'
        )
      ).rows;
    await client.query("UPDATE dict_entries SET freq_rank = 1, level = 'B2' WHERE lemma = 'ló'");
    await applyLevels(client, readLevelsFile());
    const first = await levelled();
    expect(first.length).toBeGreaterThan(1000);
    expect(first).toContainEqual(expect.objectContaining({ lemma: 'hold', pos: 'noun', level: 'A1' }));
    expect(first).toContainEqual(expect.objectContaining({ lemma: 'cica', pos: 'noun', level: 'A1' }));
    // Every A1 `vocab:` word the dictionary has.
    const a1 = await client.query("SELECT lemma FROM dict_entries WHERE level = 'A1'");
    const known = new Set(a1.rows.map((r) => r.lemma));
    const taught = await client.query('SELECT DISTINCT lemma FROM dict_entries WHERE lemma = ANY($1)', [
      courseVocab('content').filter((c) => c.level === 'A1').map((c) => c.front)
    ]);
    expect(taught.rows.map((r) => r.lemma).filter((w) => !known.has(w))).toEqual([]);

    await importDictionary(client, readLines(createReadStream('scripts/dict/sample-hu.jsonl')));
    expect(await levelled()).toEqual(first);
  }, 120_000);
});
