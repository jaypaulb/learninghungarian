import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms } from '#lib/server/db/schema.ts';
import { liveEntries, liveForms } from './live';

describe.skipIf(!process.env.DATABASE_URL)('live dictionary reads', () => {
  // Made-up words, so that no import touches them.
  const form = `test-${randomUUID()}`;
  const lemmas = [`${form}-live`, `${form}-retired`];

  afterAll(async () => {
    await getDb().delete(dictEntries).where(inArray(dictEntries.lemma, lemmas));
  });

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
