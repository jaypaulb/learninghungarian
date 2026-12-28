import { describe, expect, it, vi } from 'vitest';
import { registerSitemapSource, sitemap, type SitemapEntry } from './sitemap';

// These tests decide which areas are on, whatever PUBLIC_FEATURES says outside: dictionary on, read off.
// vi.mock is hoisted above the imports.
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_FEATURES: 'dictionary' } }));

const origin = 'https://example.com';
function register(name: string, under: string, entries: SitemapEntry[]) {
  const source = {
    under,
    count: vi.fn(async () => entries.length),
    page: vi.fn(async (offset: number, limit: number) => entries.slice(offset, offset + limit))
  };
  registerSitemapSource(name, source);
  return source;
}
const a = register('a', '/', [{ path: '/one', lastmod: '2026-01-02' }, { path: '/a&b' }]);
const on = register('on', '/dictionary', [{ path: '/dictionary/word' }]);
const off = register('off', '/read', [{ path: '/read/story' }]);

describe('sitemap', () => {
  it('combines sources, escapes addresses and lists an area only while it is on', async () => {
    const xml = await sitemap(origin);
    expect(xml).toContain('<loc>https://example.com/one</loc><lastmod>2026-01-02</lastmod>');
    expect(xml).toContain('<loc>https://example.com/a&amp;b</loc>');
    expect(xml).toContain('<loc>https://example.com/dictionary/word</loc>');
    expect(xml).not.toContain('/read/');
    expect(off.count).not.toHaveBeenCalled();
    expect(off.page).not.toHaveBeenCalled();
  });

  it('becomes an index from the counts alone, splitting a source that is too big', async () => {
    vi.clearAllMocks();
    const index = await sitemap(origin, null, 1, 1);
    expect(index).toContain('<sitemapindex');
    expect(index?.match(/<sitemap>/g)).toHaveLength(3);
    expect(index).toContain('<loc>https://example.com/sitemap.xml?source=a&amp;page=2</loc>');
    expect(a.page).not.toHaveBeenCalled();
    expect(on.page).not.toHaveBeenCalled();
  });

  it('loads only the source a child file needs', async () => {
    vi.clearAllMocks();
    expect(await sitemap(origin, 'a', 2, 1)).toContain('/a&amp;b');
    expect(a.page.mock.calls).toEqual([[1, 1]]);
    expect(on.count).not.toHaveBeenCalled();
    expect(on.page).not.toHaveBeenCalled();
  });

  it('has no child for an unknown or switched-off source, or a page that does not exist', async () => {
    vi.clearAllMocks();
    for (const [name, page] of [['none', 1], ['off', 1], ['a', 3], ['a', 0], ['a', 1.5], ['a', NaN], ['a', 1e300]] as const) {
      expect(await sitemap(origin, name, page, 1)).toBeNull();
    }
    expect(a.page).not.toHaveBeenCalled();
    expect(off.count).not.toHaveBeenCalled();
  });
});
