import { registerSitemapSource } from '../sitemap';

// Only the list: the conversation pages are not for search engines.
registerSitemapSource('speak', {
  under: '/speak',
  count: () => 1,
  page: (offset) => (offset === 0 ? [{ path: '/speak' }] : [])
});
