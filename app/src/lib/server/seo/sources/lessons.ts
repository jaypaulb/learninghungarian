import { asc, ne } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { lessons } from '$lib/server/db/schema';
import { registerSitemapSource } from '../sitemap';

// Drafts are only ever imported for tests, and are not published.
registerSitemapSource('lessons', async () => {
  const rows = await getDb().select({ id: lessons.id }).from(lessons).where(ne(lessons.status, 'draft')).orderBy(asc(lessons.id));
  return rows.map(({ id }) => ({ path: `/learn/${id}` }));
});
