import { and, asc, count, isNull, ne } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { drills } from '#lib/server/db/schema.ts';
import { registerSitemapSource } from '../sitemap';

// The hub, then every published drill.
const published = and(ne(drills.status, 'draft'), isNull(drills.retiredAt));

registerSitemapSource('drills', {
  under: '/practice',
  count: async () => (await getDb().select({ n: count() }).from(drills).where(published))[0].n + 1,
  page: async (offset, limit) => {
    const hub = offset === 0 ? [{ path: '/practice' }] : [];
    const rows = await getDb()
      .select({ id: drills.id })
      .from(drills)
      .where(published)
      .orderBy(asc(drills.id))
      .offset(Math.max(0, offset - 1))
      .limit(limit - hub.length);
    return [...hub, ...rows.map(({ id }) => ({ path: `/practice/${id}` }))];
  }
});
