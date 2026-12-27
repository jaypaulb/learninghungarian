import { describe, expect, it } from 'vitest';
import { registerSitemapSource, sitemap } from './sitemap';

const origin = 'https://example.com';
registerSitemapSource('a', () => [{ path: '/one', lastmod: '2026-01-02' }, { path: '/a&b' }, { path: '/read/switched-off' }]);
registerSitemapSource('b', async () => [{ path: '/two' }]);

describe('sitemap', () => {
  it('combines sources, escapes addresses and leaves out switched-off areas', async () => {
    const xml = await sitemap(origin);
    expect(xml).toContain('<loc>https://example.com/one</loc><lastmod>2026-01-02</lastmod>');
    expect(xml).toContain('<loc>https://example.com/a&amp;b</loc>');
    expect(xml).toContain('<loc>https://example.com/two</loc>');
    expect(xml).not.toContain('/read/');
  });

  it('becomes an index with one child per source (split further when a source is too big)', async () => {
    const index = await sitemap(origin, null, 1, 1);
    expect(index).toContain('<sitemapindex');
    expect(index?.match(/<sitemap>/g)).toHaveLength(3);
    expect(index).toContain('<loc>https://example.com/sitemap.xml?source=a&amp;page=2</loc>');
    expect(await sitemap(origin, 'a', 2, 1)).toContain('/a&amp;b');
    expect(await sitemap(origin, 'a', 3, 1)).toBeNull();
    expect(await sitemap(origin, 'none')).toBeNull();
  });
});
