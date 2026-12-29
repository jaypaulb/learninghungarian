import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { test, expect } from './helpers/test';
import { startApp } from './helpers/app';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

let site: Awaited<ReturnType<typeof startApp>>;
let dir: string;
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'podcast-'));
  // Clean checkouts have only the committed clips. Give each test enclosure real MP3 bytes.
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query("SELECT id, content_version AS version FROM stories WHERE status='reviewed' AND retired_at IS NULL ORDER BY id LIMIT 5")
    .finally(() => db.end());
  function track(voice: string) {
    const bytes = readFileSync(`static/audio/${voice}/009751dfa0bca197ad3c.mp3`);
    const file = createHash('sha256').update(bytes).digest('hex') + '.mp3';
    writeFileSync(join(dir, file), bytes);
    return { file, bytes: bytes.length, seconds: 2 };
  }
  const f = track('f'), m = track('m');
  writeFileSync(join(dir, 'episodes.json'), JSON.stringify(rows.map((r) => ({ ...r, f, m }))));
  site = await startApp({ PUBLIC_FEATURES: 'read,podcast,offline', PODCAST_DIR: dir });
});
test.afterAll(() => {
  site?.app.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('subscription links, story text, XML and both voices', async ({ page, request }) => {
  await page.goto(site.url + '/podcast');
  await expectWithinBudget(page);
  await shots(page, 'Z01', 'podcast');
  expect(await (await request.get(site.url + '/sitemap.xml')).text()).toContain('/podcast</loc>');
  const links = await page.locator('a[type="application/rss+xml"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(links).toEqual([site.url + '/podcast.xml', site.url + '/podcast.xml?voice=m']);
  const voices = new Set<string>();
  for (const link of links) {
    const response = await request.get(link);
    expect(response.headers()['content-type']).toContain('application/rss+xml');
    const feed = await page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      return {
        version: doc.documentElement.getAttribute('version'),
        cover: doc.getElementsByTagName('itunes:image')[0]?.getAttribute('href'),
        rights: doc.querySelector('channel > copyright')?.textContent,
        items: [...doc.querySelectorAll('item')].map((item) => ({
          title: item.querySelector('title')?.textContent,
          description: item.querySelector('description')?.textContent,
          link: item.querySelector('link')?.textContent,
          duration: item.getElementsByTagName('itunes:duration')[0]?.textContent,
          url: item.querySelector('enclosure')!.getAttribute('url')!,
          type: item.querySelector('enclosure')!.getAttribute('type'),
          length: Number(item.querySelector('enclosure')!.getAttribute('length'))
        }))
      };
    }, await response.text());
    expect(feed.version).toBe('2.0');
    const cover = await request.get(feed.cover!);
    expect(cover.headers()['content-type']).toBe('image/png');
    const png = await cover.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3000, 3000]);
    expect(feed.rights).toContain('All rights reserved');
    expect(feed.items).toHaveLength(5);
    voices.add(feed.items[0].url);
    for (const item of feed.items) {
      expect(item.title).toMatch(/^[AB][12] · .+ — .+/);
      expect(item.link).toContain(site.url + '/read/story-');
      expect(item.description).toContain(feed.rights!);
      expect(Number(item.duration)).toBeGreaterThan(0);
      const audio = await request.get(item.url);
      expect(item.type).toBe('audio/mpeg');
      expect(audio.headers()['content-type']).toBe(item.type);
      expect(audio.headers()['cache-control']).toContain('max-age=31536000');
      const bytes = await audio.body();
      expect(bytes.length).toBe(item.length);
      const digest = createHash('sha256').update(bytes).digest('hex');
      expect(item.url).toBe(`${site.url}/podcast/${digest}.mp3?v=${digest.slice(0, 12)}`);
    }
    const old = await request.head(feed.items[0].url.split('?')[0]);
    expect(old.headers()['cache-control']).toBe('public, max-age=2592000');
    const sample = await request.get(feed.items[0].url, { headers: { Range: 'bytes=0-9' } });
    expect(sample.status()).toBe(206);
    expect((await sample.body()).length).toBe(10);
  }
  expect(voices.size).toBe(2);
});

test('the subscription page is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(site.url + '/podcast');
  await expectNoA11yViolations(page);
});

test('missing manifest returns 404 and logs its path once', async ({ request }) => {
  const folder = join(dir, 'missing');
  const empty = await startApp({ PUBLIC_FEATURES: 'podcast', PODCAST_DIR: folder }, undefined, 'pipe');
  let log = '';
  empty.app.stderr!.on('data', (chunk) => { log += chunk; });
  try {
    for (const path of ['/podcast.xml', '/podcast/' + 'a'.repeat(64) + '.mp3', '/podcast']) {
      expect((await request.get(empty.url + path)).status()).toBe(404);
    }
    const warning = 'Missing podcast manifest: ' + join(folder, 'episodes.json');
    await expect.poll(() => log.split(warning).length - 1).toBe(1);
  } finally {
    empty.app.kill();
  }
});

test.describe('with the offline worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('feeds and episode ranges bypass saved copies', async ({ page }) => {
    await page.goto(site.url + '/podcast');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const url = await page.evaluate(async () => {
      const feed = await fetch('/podcast.xml', { headers: { 'x-saved-for': 'visitor' } });
      const xml = new DOMParser().parseFromString(await feed.text(), 'application/xml');
      const url = xml.querySelector('enclosure')!.getAttribute('url')!;
      await (await caches.open('lh-files')).put(url, new Response('stale'));
      return url;
    });
    const response = page.waitForResponse(url);
    await page.evaluate((src) => {
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.src = src;
      document.body.append(audio);
    }, url);
    const audio = await response;
    expect(audio.fromServiceWorker()).toBe(false);
    expect(audio.status()).toBe(206);
    expect(audio.headers()['content-range']).toMatch(/^bytes 0-/);
  });
});
