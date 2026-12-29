import { asc, count } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { stories } from '#lib/server/db/schema.ts';
import { published } from '#lib/server/stories/stories.ts';
import { registerSitemapSource } from '../sitemap';

// The list, then every published story.
registerSitemapSource('stories', {
  under: '/read',
  count: async () => (await getDb().select({ n: count() }).from(stories).where(published))[0].n + 1,
  page: async (offset, limit) => {
    const hub = offset === 0 ? [{ path: '/read' }] : [];
    const rows = await getDb()
      .select({ id: stories.id })
      .from(stories)
      .where(published)
      .orderBy(asc(stories.id))
      .offset(Math.max(0, offset - 1))
      .limit(limit - hub.length);
    return [...hub, ...rows.map(({ id }) => ({ path: `/read/${id}` }))];
  }
});
