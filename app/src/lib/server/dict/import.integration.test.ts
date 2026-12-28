import { createReadStream } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importDictionary, readLines } from '../../../../scripts/dict/import-kaikki.mjs';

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
});
