import { isSwitchedOff } from '$lib/features';

/** One public address. `path` starts with `/`; `lastmod` is a date such as 2026-12-31. */
export type SitemapEntry = { path: string; lastmod?: string };
type Source = () => SitemapEntry[] | Promise<SitemapEntry[]>;

/** Above this many addresses /sitemap.xml becomes an index (the protocol's limit is 50,000). */
export const MAX_URLS = 40_000;

const sources = new Map<string, Source>();

/** Call this from a file in ./sources/, which /sitemap.xml loads by itself. */
export function registerSitemapSource(name: string, fn: Source) {
  sources.set(name, fn);
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xml = (root: 'urlset' | 'sitemapindex', body: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body.join('\n')}\n</${root}>\n`;

const urlset = (origin: string, entries: SitemapEntry[]) =>
  xml(
    'urlset',
    entries.map(({ path, lastmod }) => {
      const loc = `<loc>${escape(new URL(path, origin).href)}</loc>`;
      return `<url>${loc}${lastmod ? `<lastmod>${escape(lastmod)}</lastmod>` : ''}</url>`;
    })
  );

/**
 * The XML for /sitemap.xml, or with `source` and `page` (from 1) for one child of the index.
 * Null when there is no such child.
 */
export async function sitemap(origin: string, source: string | null = null, page = 1, max = MAX_URLS) {
  const all = await Promise.all(
    [...sources].map(async ([name, fn]) => ({
      name,
      // An area that is switched off answers 404, so it is never listed.
      entries: (await fn()).filter((e) => !isSwitchedOff(e.path))
    }))
  );

  if (source !== null) {
    const entries = all.find((s) => s.name === source)?.entries.slice((page - 1) * max, page * max);
    return entries?.length ? urlset(origin, entries) : null;
  }

  const entries = all.flatMap((s) => s.entries);
  if (entries.length <= max) return urlset(origin, entries);
  return xml(
    'sitemapindex',
    all.flatMap(({ name, entries }) =>
      Array.from({ length: Math.ceil(entries.length / max) }, (_, i) => {
        const url = new URL('/sitemap.xml', origin);
        url.searchParams.set('source', name);
        url.searchParams.set('page', String(i + 1));
        return `<sitemap><loc>${escape(url.href)}</loc></sitemap>`;
      })
    )
  );
}
