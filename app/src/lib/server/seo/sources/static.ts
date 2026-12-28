import { registerSitemapSource } from '../sitemap';

const pages = ['/', '/learn', '/placement', '/can-do', '/about', '/credits'].map((path) => ({ path }));

registerSitemapSource('static', {
  under: '/',
  count: () => pages.length,
  page: (offset, limit) => pages.slice(offset, offset + limit)
});
