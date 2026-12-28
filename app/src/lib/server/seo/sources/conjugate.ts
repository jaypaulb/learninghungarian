import { registerSitemapSource } from '../sitemap';

registerSitemapSource('conjugate', {
  under: '/conjugate',
  count: () => 1,
  page: (offset) => (offset === 0 ? [{ path: '/conjugate' }] : [])
});
