import { registerSitemapSource } from '../sitemap';

registerSitemapSource('static', () => ['/', '/learn', '/about', '/credits'].map((path) => ({ path })));
