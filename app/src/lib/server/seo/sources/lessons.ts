import { asc, count, ne } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { lessons } from '#lib/server/db/schema.ts';
import { registerSitemapSource } from '../sitemap';

// Drafts are only ever imported for tests, and are not published.
const published = ne(lessons.status, 'draft');

registerSitemapSource('lessons', {
  under: '/learn',
  count: async () => (await getDb().select({ n: count() }).from(lessons).where(published))[0].n,
  page: async (offset, limit) => {
    const rows = await getDb().select({ id: lessons.id }).from(lessons).where(published).orderBy(asc(lessons.id)).offset(offset).limit(limit);
    return rows.map(({ id }) => ({ path: `/learn/${id}` }));
  }
});
