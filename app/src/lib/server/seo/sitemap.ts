import { isSwitchedOff } from '#lib/features.ts';

/** One public address. `path` starts with `/`; `lastmod` is a date such as 2026-12-31. */
export type SitemapEntry = { path: string; lastmod?: string };

export type SitemapSource = {
  /** The address its pages are under, such as `/read`. While that area is off, nothing is loaded. */
  under: string;
  /** How many addresses there are, without loading them. */
  count: () => number | Promise<number>;
  /** At most `limit` of them from `offset`, in an order that does not change between calls. */
  page: (offset: number, limit: number) => SitemapEntry[] | Promise<SitemapEntry[]>;
};

/** Above this many addresses /sitemap.xml becomes an index (the protocol's limit is 50,000). */
export const MAX_URLS = 40_000;

const sources = new Map<string, SitemapSource>();

/** Call this from a file in ./sources/, which /sitemap.xml loads by itself. */
export function registerSitemapSource(name: string, source: SitemapSource) {
  sources.set(name, source);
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
  const live = [...sources].filter(([, s]) => !isSwitchedOff(s.under));
  const load = async (s: SitemapSource, offset: number) =>
    // Checked per address too, in case a source lists pages outside its `under`.
    (await s.page(offset, max)).filter((e) => !isSwitchedOff(e.path));

  if (source !== null) {
    const found = live.find(([name]) => name === source)?.[1];
    const offset = (page - 1) * max;
    // The count comes first, so that a made-up page number never reaches the database.
    if (!found || !Number.isInteger(page) || page < 1 || offset >= (await found.count())) return null;
    return urlset(origin, await load(found, offset));
  }

  const counts = await Promise.all(live.map(([, s]) => s.count()));
  if (counts.reduce((a, b) => a + b, 0) <= max) {
    return urlset(origin, (await Promise.all(live.map(([, s]) => load(s, 0)))).flat());
  }
  return xml(
    'sitemapindex',
    live.flatMap(([name], n) =>
      Array.from({ length: Math.ceil(counts[n] / max) }, (_, i) => {
        const url = new URL('/sitemap.xml', origin);
        url.searchParams.set('source', name);
        url.searchParams.set('page', String(i + 1));
        return `<sitemap><loc>${escape(url.href)}</loc></sitemap>`;
      })
    )
  );
}
