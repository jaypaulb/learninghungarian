import { placementServed } from '$lib/server/placement';
import { registerSitemapSource } from '../sitemap';

const pages = ['/', '/learn', ...(placementServed ? ['/placement'] : []), '/can-do', '/help', '/about', '/credits', '/changelog'].map((path) => ({ path }));

registerSitemapSource('static', {
  under: '/',
  count: () => pages.length,
  page: (offset, limit) => pages.slice(offset, offset + limit)
});
