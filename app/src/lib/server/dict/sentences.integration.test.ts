import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '$lib/server/db';
import { dictEntries, sentences } from '$lib/server/db/schema';
import { importSentences } from '../../../../scripts/dict/import-sentences.mjs';
import { examplesFor } from './examples';

describe.skipIf(!process.env.DATABASE_URL)('example sentences', () => {
  // A source and words of its own: an import only touches the sources in its file.
  const source = `test-${randomUUID()}`;
  const lemmas = [`${source}-a`, `${source}-b`];
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  let ids: number[];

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
    words: [
      { lemma: lemmas[0], pos: 'noun', certain },
      { lemma: 'no such word', pos: 'noun', certain: true }
    ]
  });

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
    const stats = await importSentences(client, [row('1', 'B1', true), row('2', 'A1', true), row('3', 'A1', false)]);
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
      await expect(importSentences(client, [{ ...row('4', 'A1', true), [field]: ' ' }])).rejects.toThrow(
        /sentences_credit_not_blank/
      );
    }
  });

  it('finds nothing for a retired word', async () => {
    await getDb().update(dictEntries).set({ retiredAt: new Date() }).where(eq(dictEntries.id, ids[0]));
    expect(await examplesFor(ids[0])).toEqual([]);
    await getDb().update(dictEntries).set({ retiredAt: null }).where(eq(dictEntries.id, ids[0]));
  });

  it('keeps ids across imports and drops what left the corpus', async () => {
    const before = await examplesFor(ids[0]);
    await importSentences(client, [row('1', 'B1', true)]);
    expect((await examplesFor(ids[0])).map((s) => s.id)).toEqual([before[1].id]);
    expect(await getDb().select().from(sentences).where(eq(sentences.source, source))).toHaveLength(1);
  });
});
