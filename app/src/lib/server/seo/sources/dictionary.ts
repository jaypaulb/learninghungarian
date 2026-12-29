import { and, asc, countDistinct, isNotNull, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries } from '#lib/server/db/schema.ts';
import { entryPath } from '#lib/word/entry.ts';
import { registerSitemapSource } from '../sitemap';

// The search page, then every spelling with a level: `indexable` in dict/page.ts. Words of one spelling share a page.
const listed = and(isNull(dictEntries.retiredAt), isNull(dictEntries.formOf), isNotNull(dictEntries.level));

registerSitemapSource('dictionary', {
  under: '/dictionary',
  count: async () => (await getDb().select({ n: countDistinct(dictEntries.lemma) }).from(dictEntries).where(listed))[0].n + 1,
  page: async (offset, limit) => {
    const hub = offset === 0 ? [{ path: '/dictionary' }] : [];
    const rows = await getDb()
      .selectDistinct({ lemma: dictEntries.lemma })
      .from(dictEntries)
      .where(listed)
      .orderBy(asc(dictEntries.lemma))
      .offset(Math.max(0, offset - 1))
      .limit(limit - hub.length);
    return [...hub, ...rows.map(({ lemma }) => ({ path: entryPath(lemma) }))];
  }
});
