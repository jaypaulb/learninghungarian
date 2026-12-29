import { and, asc, count, eq, ne } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { grammarTopics } from '#lib/server/db/schema.ts';
import { registerSitemapSource } from '../sitemap';

// The index, then every published page.
const published = and(ne(grammarTopics.status, 'draft'), eq(grammarTopics.retired, false));

registerSitemapSource('grammar', {
  under: '/grammar',
  count: async () => (await getDb().select({ n: count() }).from(grammarTopics).where(published))[0].n + 1,
  page: async (offset, limit) => {
    const hub = offset === 0 ? [{ path: '/grammar' }] : [];
    const rows = await getDb()
      .select({ id: grammarTopics.id })
      .from(grammarTopics)
      .where(published)
      .orderBy(asc(grammarTopics.id))
      .offset(Math.max(0, offset - 1))
      .limit(limit - hub.length);
    return [...hub, ...rows.map(({ id }) => ({ path: `/grammar/${id}` }))];
  }
});
