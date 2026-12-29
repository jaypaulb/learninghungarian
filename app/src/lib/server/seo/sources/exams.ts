import { asc, count, ne } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { exams } from '#lib/server/db/schema.ts';
import { registerSitemapSource } from '../sitemap';

// The hub, then every published paper. Run and result pages are private.
const published = ne(exams.status, 'draft');

registerSitemapSource('exams', {
  under: '/exams',
  count: async () => (await getDb().select({ n: count() }).from(exams).where(published))[0].n + 1,
  page: async (offset, limit) => {
    const hub = offset === 0 ? [{ path: '/exams' }] : [];
    const rows = await getDb()
      .select({ id: exams.id })
      .from(exams)
      .where(published)
      .orderBy(asc(exams.id))
      .offset(Math.max(0, offset - 1))
      .limit(limit - hub.length);
    return [...hub, ...rows.map(({ id }) => ({ path: `/exams/${id}` }))];
  }
});
