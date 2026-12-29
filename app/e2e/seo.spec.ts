import { test, expect } from './helpers/test';

const PAGES = ['/', '/learn', '/learn/a1-smoke-test', '/placement', '/can-do', '/help', '/about', '/credits', '/changelog', '/data', '/data/anki', '/login', '/signup', '/tutor', '/forgot', '/more', '/practice', '/practice/drill-inessive', '/read', '/read/story-reader-test', '/dictionary', '/dictionary/ház', '/dictionary/qqqq', '/conjugate'];

for (const path of PAGES) {
  test(`${path} has exactly one title and one description`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head.match(/<title>/g)).toHaveLength(1);
    expect(head.match(/<meta name="description"/g)).toHaveLength(1);
  });
}

test('a lesson is described to search engines and share cards', async ({ page, baseURL }) => {
  await page.goto('/learn/a1-smoke-test');
  const content = (selector: string) => page.locator(selector).getAttribute('content');
  const description = await content('meta[name="description"]');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/learn/a1-smoke-test`);
  expect(await content('meta[property="og:image"]')).toBe(`${baseURL}/og-default.png`);
  expect(await content('meta[property="og:description"]')).toBe(description);
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(data).toMatchObject({ '@type': 'LearningResource', educationalLevel: 'A1', isAccessibleForFree: true, description });
  expect((await page.request.get('/og-default.png')).headers()['content-type']).toBe('image/png');
});

test('the icon every page asks for is there', async ({ request }) => {
  const res = await request.get('/favicon.svg');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/svg+xml');
  expect(res.headers()['cache-control']).toBe('public, max-age=2592000');
});

test('the curriculum carries a Course block', async ({ request }) => {
  const html = await (await request.get('/learn')).text();
  expect(html).toContain('<script type="application/ld+json">');
  expect(html).toContain('"@type":"Course"');
});

test('the sitemap lists the public pages and every published lesson', async ({ page, request, baseURL }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  const paths = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].slice(baseURL!.length));
  expect(paths).toEqual(expect.arrayContaining(['/', '/learn', '/placement', '/can-do', '/help', '/about', '/credits', '/changelog', '/data', '/data/anki']));
  await page.goto('/learn');
  const lessons = (await page.locator('main li a[href^="/learn/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href'))))
    .filter((href) => href !== '/learn/a1-smoke-test'); // the draft fixture
  expect(paths.filter((p) => p.startsWith('/learn/')).sort()).toEqual(lessons.sort());
  expect(paths.filter((p) => /^\/(admin|api|account|more)/.test(p))).toEqual([]);
});

test('robots.txt keeps crawlers out of private addresses and names the sitemap', async ({ request, baseURL }) => {
  const text = await (await request.get('/robots.txt')).text();
  for (const path of ['/admin', '/account', '/api', '/more']) expect(text).toContain(`Disallow: ${path}\n`);
  expect(text).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
});

test('a page is sent compressed, and a repeated visit answers 304 in either form', async ({ request }) => {
  const get = (headers: Record<string, string>) => request.get('/learn', { headers });
  const forms = [];
  for (const encoding of ['gzip', 'gzip;q=0']) {
    const { etag, vary, ...headers } = (await get({ 'Accept-Encoding': encoding })).headers();
    expect(headers['content-encoding'], encoding).toBe(encoding === 'gzip' ? 'gzip' : undefined);
    expect(vary).toContain('Accept-Encoding');
    expect((await get({ 'Accept-Encoding': encoding, 'If-None-Match': etag })).status(), encoding).toBe(304);
    forms.push(etag);
  }
  expect(forms[0]).not.toBe(forms[1]);
});

test('only visitor HTML is public, and hashed assets can be kept for a year', async ({ request, context }) => {
  const headers = { 'X-Forwarded-User': `cache-${crypto.randomUUID()}@example.com` };
  for (const path of ['/learn', '/learn/a1-smoke-test', '/grammar', '/grammar/inessive']) {
    const visitor = await context.request.get(path);
    expect(visitor.headers()['cache-control'], path).toBe('public, max-age=300, s-maxage=3600');
    expect(visitor.headers().vary).toContain('Cookie');
    expect((await request.get(path, { headers })).headers()['cache-control'], path).toBe('private, no-store');
  }
  const clearing = await request.get('/learn');
  expect(clearing.headers()['set-cookie']).toBeTruthy();
  expect(clearing.headers()['cache-control']).toBe('private, no-store');
  for (const path of ['/api/offline', '/learn/__data.json', '/favicon.svg', '/learn/no-such-lesson']) {
    expect((await request.get(path, { headers })).headers()['cache-control'], path).toBe('private, no-store');
  }
  const html = await (await request.get('/learn')).text();
  const asset = html.match(/\/_app\/immutable\/[\w./-]+\.js/)![0];
  expect((await request.get(asset)).headers()['cache-control'].replaceAll(' ', '')).toBe('public,max-age=31536000,immutable');
});
