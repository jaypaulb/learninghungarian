import { registerSitemapSource } from '../sitemap';

registerSitemapSource('podcast', {
  under: '/podcast',
  count: () => 1,
  page: (offset) => (offset === 0 ? [{ path: '/podcast' }] : [])
});
