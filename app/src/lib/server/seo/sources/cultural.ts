import { TOPICS } from '$lib/server/exams/cultural';
import { registerSitemapSource } from '../sitemap';

const topics = TOPICS.filter((t) => t.status !== 'draft').flatMap((t) => ['', '/quiz'].map((page) => ({ path: `/exams/cultural-knowledge/${t.id}${page}` })));
const pages = [{ path: '/exams/cultural-knowledge' }, ...topics];

registerSitemapSource('cultural', {
  under: '/exams',
  count: () => pages.length,
  page: (offset, limit) => pages.slice(offset, offset + limit)
});
