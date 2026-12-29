import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, sentences } from '#lib/server/db/schema.ts';
import { IMPORTER, dropCertainty } from '../../../../scripts/dict/import-kaikki.mjs';
import { importSentences, parseSentences } from '../../../../scripts/dict/import-sentences.mjs';
import { parseScreening, screeningLine } from '../../../../scripts/dict/screen-sentences.mjs';
import { examplesFor } from './examples';

describe.skipIf(!process.env.DATABASE_URL)('example sentences', () => {
  // A source and words of its own: an import only touches the sources in its file.
  const source = `test-${randomUUID()}`;
  const lemmas = [`${source}-a`, `${source}-b`];
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  let ids: number[];
  // The revision the rows say they were built with.
  const revision = 'v5 sha256:test';

  const row = (sourceId: string, level: string, certain: boolean) => ({
    hu: `Mondat ${sourceId}.`,
    en: `Sentence ${sourceId}.`,
    source,
    sourceId,
    author: 'writer',
    licence: 'CC BY 2.0 FR',
    enSourceId: `9${sourceId}`,
    enAuthor: 'translator',
    enLicence: 'CC0 1.0',
    sourceUrl: `https://tatoeba.org/en/sentences/show/${sourceId}`,
    licenceUrl: 'https://creativecommons.org/licenses/by/2.0/fr/',
    enSourceUrl: `https://tatoeba.org/en/sentences/show/9${sourceId}`,
    enLicenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    level,
    dictRevision: revision,
    words: [
      { lemma: lemmas[0], pos: 'noun', certain },
      { lemma: 'no such word', pos: 'noun', certain: true }
    ]
  });

  /** A record in which exactly these rows were judged `ok`. */
  const judged = (rows: Parameters<typeof screeningLine>[0][]) => parseScreening(rows.map((r) => screeningLine(r, 'ok')).join(''));
  /**
   * Imports into a dictionary of that revision. The shared dict_meta is changed and put back in one
   * transaction, so no other test sees it, and none can change it in between.
   */
  const load = async (rows: ReturnType<typeof row>[]) => {
    await client.query('BEGIN');
    try {
      const before = (await client.query("SELECT revision FROM dict_meta WHERE source = 'wiktionary-hu' FOR UPDATE")).rows[0].revision;
      await setRevision(revision);
      const stats = await importSentences(client, rows, judged(rows));
      await setRevision(before);
      await client.query('COMMIT');
      return stats;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  };
  const certainty = async (of: string) =>
    (
      await client.query('SELECT l.certain FROM sentence_lemmas l JOIN sentences s ON s.id = l.sentence_id WHERE s.source = $1', [of])
    ).rows.map((r) => r.certain as boolean);
  /** Runs against a dictionary that is changed for this test only. */
  const rolledBack = async (test: () => Promise<void>) => {
    await client.query('BEGIN');
    try {
      await test();
    } finally {
      await client.query('ROLLBACK');
    }
  };
  const setRevision = (value: string) =>
    client.query(
      `INSERT INTO dict_meta (source, revision, entries, forms) VALUES ('wiktionary-hu', $1, 0, 0)
       ON CONFLICT (source) DO UPDATE SET revision = $1`,
      [value]
    );

  beforeAll(async () => {
    await client.connect();
    const values = lemmas.map((lemma) => ({
      lemma,
      lemmaPlain: lemma,
      pos: 'noun',
      glosses: [],
      glossesText: '',
      sourceUrl: ''
    }));
    ids = (await getDb().insert(dictEntries).values(values).returning({ id: dictEntries.id })).map((r) => r.id);
  });

  afterAll(async () => {
    await getDb().delete(sentences).where(eq(sentences.source, source));
    await getDb().delete(dictEntries).where(inArray(dictEntries.lemma, lemmas));
    await client.end();
  });

  it('returns the credit of the sentence and of its translation, certain links only', async () => {
    const stats = await load([row('1', 'B1', true), row('2', 'A1', true), row('3', 'A1', false)]);
    expect(stats).toMatchObject({ sentences: 3, links: 3 });
    const found = await examplesFor(ids[0]);
    expect(found.map((s) => s.hu)).toEqual(['Mondat 2.', 'Mondat 1.']);
    expect(found[0]).toMatchObject({
      author: 'writer',
      sourceUrl: 'https://tatoeba.org/en/sentences/show/2',
      licence: 'CC BY 2.0 FR',
      licenceUrl: 'https://creativecommons.org/licenses/by/2.0/fr/',
      enAuthor: 'translator',
      enSourceUrl: 'https://tatoeba.org/en/sentences/show/92',
      enLicenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/'
    });
    expect((await examplesFor(ids[0], 5, { suggestions: true })).map((s) => s.certain)).toEqual([true, true, false]);
    expect(await examplesFor(ids[0], 1)).toHaveLength(1);
    expect(await examplesFor(ids[1])).toEqual([]);
  });

  it('refuses a sentence without its credit', async () => {
    for (const field of ['author', 'licenceUrl', 'enAuthor']) {
      // The last one is every other space of the set together, so that none of them is left out.
      for (const blank of [' ', '\t', '\n ', '\u00a0', '\u0085', '\u1680\u2000\u200a\u2028\u2029\u202f\u205f\u3000\ufeff']) {
        await expect(load([{ ...row('4', 'A1', true), [field]: blank }])).rejects.toThrow(/sentences_credit_not_blank/);
      }
    }
  });

  it('refuses the whole file if a pair was not judged ok as it stands', async () => {
    const rows = [row('5', 'A1', true), row('6', 'A1', true)];
    for (const screening of [judged([rows[0]]), judged([rows[0], { ...rows[1], en: 'As it was.' }])]) {
      await expect(importSentences(client, rows, screening)).rejects.toThrow(/1 of 2 sentences/);
    }
    // By default the committed record decides.
    await expect(importSentences(client, rows)).rejects.toThrow(/2 of 2 sentences/);
  });

  it('keeps links certain only in the dictionary revision the corpus was built with', async () => {
    await rolledBack(async () => {
      await setRevision('v5 sha256:another');
      expect(await importSentences(client, [row('7', 'A1', true)], judged([row('7', 'A1', true)]))).toMatchObject({ downgraded: 2 });
      expect(await certainty(source)).not.toContain(true);
    });
    await rolledBack(async () => {
      await client.query('DELETE FROM dict_meta');
      await importSentences(client, [row('7', 'A1', true)], judged([row('7', 'A1', true)]));
      expect(await certainty(source)).not.toContain(true);
    });
  });

  it('drops certainty when the dictionary is imported at another revision', async () => {
    await rolledBack(async () => {
      await setRevision(revision);
      await importSentences(client, [row('7', 'A1', true)], judged([row('7', 'A1', true)]));
      await dropCertainty(client, revision, revision);
      expect(await certainty(source)).toContain(true);
      await dropCertainty(client, revision, 'v5 sha256:another');
      expect(await certainty(source)).not.toContain(true);
    });
  });

  it('has no certain link in the sample dictionary, which is not the one the sample was built with', async () => {
    const rows = parseSentences(readFileSync('scripts/dict/sample-sentences.jsonl', 'utf8'));
    const sample = `v${IMPORTER} sha256:${createHash('sha256').update(readFileSync('scripts/dict/sample-hu.jsonl')).digest('hex').slice(0, 16)}`;
    await rolledBack(async () => {
      await setRevision(sample);
      expect((await importSentences(client, rows)).downgraded).toBeGreaterThan(0);
      expect((await certainty('tatoeba')).filter(Boolean)).toEqual([]);
    });
  });

  it('finds nothing for a retired word', async () => {
    await getDb().update(dictEntries).set({ retiredAt: new Date() }).where(eq(dictEntries.id, ids[0]));
    expect(await examplesFor(ids[0])).toEqual([]);
    await getDb().update(dictEntries).set({ retiredAt: null }).where(eq(dictEntries.id, ids[0]));
  });

  it('keeps ids across imports and drops what left the corpus', async () => {
    const before = await examplesFor(ids[0]);
    await load([row('1', 'B1', true)]);
    expect((await examplesFor(ids[0])).map((s) => s.id)).toEqual([before[1].id]);
    expect(await getDb().select().from(sentences).where(eq(sentences.source, source))).toHaveLength(1);
  });
});
