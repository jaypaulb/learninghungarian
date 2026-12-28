import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms } from '$lib/server/db/schema';
import { liveEntries, liveForms } from './live';

// The import test's open transaction locks every word that is not in the sample, so a write here can wait for it.
describe.skipIf(!process.env.DATABASE_URL)('live dictionary reads', { timeout: 120_000 }, () => {
  // Made-up words, so that no import touches them.
  const form = `test-${randomUUID()}`;
  const lemmas = [`${form}-live`, `${form}-retired`];

  afterAll(async () => {
    await getDb().delete(dictEntries).where(inArray(dictEntries.lemma, lemmas));
  }, 120_000);

  it('leave out retired words', async () => {
    const rows = lemmas.map((lemma, i) => ({
      lemma,
      lemmaPlain: lemma,
      pos: 'noun',
      glosses: [],
      glossesText: '',
      sourceUrl: '',
      retiredAt: i ? new Date() : null
    }));
    const ids = await getDb().insert(dictEntries).values(rows).returning({ id: dictEntries.id });
    await getDb()
      .insert(dictForms)
      .values(ids.map(({ id }) => ({ form, formPlain: form, entryId: id, tags: [], rawTags: [] })));

    expect((await liveForms(eq(dictForms.form, form))).map((r) => r.entry.lemma)).toEqual([lemmas[0]]);
    expect((await liveEntries(inArray(dictEntries.lemma, lemmas))).map((e) => e.lemma)).toEqual([lemmas[0]]);
  });
});
