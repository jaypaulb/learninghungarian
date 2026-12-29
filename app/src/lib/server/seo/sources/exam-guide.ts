import { ABOUT_PAGES } from '#lib/exams/about.ts';
import { registerSitemapSource } from '../sitemap';

const pages = ABOUT_PAGES.map((p) => ({ path: `/exams/about/${p.slug}` }));

registerSitemapSource('exam-guide', {
  under: '/exams',
  count: () => pages.length,
  page: (offset, limit) => pages.slice(offset, offset + limit)
});
