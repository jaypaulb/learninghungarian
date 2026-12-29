import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { buildApp, copyApp, startApp } from './helpers/app';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' });
/** The menu's English labels. Only the bar for the current width is exposed by role. */
const labels = async (page: Page) =>
  (await menu(page).getByRole('link').allInnerTexts()).map((text) => text.trim().split(/\s/)[0]);

test.describe('nothing switched on', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp({ PUBLIC_FEATURES: '' })));
  test.afterAll(() => void site?.app.kill());

  test('the menu has exactly Today, Learn, Review and Tutor, and every link opens', async ({ page, request }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto(site.url);
    expect(await labels(page)).toEqual(['Today', 'Learn', 'Review', 'Tutor']);
    await expect(menu(page).getByText('More')).toHaveCount(0);

    await page.setViewportSize(PHONE);
    expect(await labels(page)).toEqual(['Today', 'Learn', 'Review', 'Tutor', 'More']);

    for (const path of ['/', '/more']) {
      await page.goto(site.url + path);
      const hrefs = await page.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
      for (const href of new Set(hrefs)) expect((await request.get(site.url + href)).status(), href).toBe(200);
    }
    expect((await request.get(`${site.url}/read`)).status()).toBe(404);
  });

  test('the podcast has no menu link, sitemap entry, feed or audio when off', async ({ page, request }) => {
    await page.goto(site.url + '/more');
    await expect(page.locator('a[href^="/podcast"]')).toHaveCount(0);
    for (const path of ['/podcast', '/podcast.xml', '/podcast.xml?voice=m', '/podcast/' + 'a'.repeat(64) + '.mp3']) {
      expect((await request.get(site.url + path)).status()).toBe(404);
    }
    expect(await (await request.get(site.url + '/sitemap.xml')).text()).not.toContain('/podcast');
    await page.goto(site.url + '/help');
    await expect(page.getByRole('main')).not.toContainText(/podcast/i);
  });

  test('saving for offline is off too: no list, no button on a lesson, no section in the manual', async ({ page, request }) => {
    expect((await request.get(`${site.url}/offline`)).status()).toBe(404);
    await page.goto(`${site.url}/learn/a1-smoke-test`);
    await waitForHydration(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('save-offline')).toHaveCount(0);
    await page.goto(`${site.url}/help`);
    await expect(page.getByRole('heading', { name: 'Lessons', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Without a connection' })).toHaveCount(0);
    await page.goto(`${site.url}/about`); // "also" would point at the paragraph on saved pages, which is not shown
    await expect(page.getByText('Signed in, your browser keeps each answer')).toBeVisible();
  });

  test('the built service worker parses as a classic script without module imports or exports', async ({ request }) => {
    const response = await request.get(site.url + '/service-worker.js');
    expect(response.ok()).toBe(true);
    const code = await response.text();
    // Leave room for more assets in the manifest, but catch the Svelte runtime coming back.
    expect(Buffer.byteLength(code)).toBeLessThan(32_000);
    expect(() => new Script(code, { filename: 'service-worker.js' })).not.toThrow();
  });

  test.describe('a browser that still has the worker from when saving was on', () => {
    test.use({ serviceWorkers: 'allow' });

    test('loses it on its next visit', async ({ page }) => {
      const registered = () => page.evaluate(() => navigator.serviceWorker.getRegistration('/').then((r) => !!r));
      await page.goto(`${site.url}/about`);
      await waitForHydration(page);
      await page.evaluate(() => navigator.serviceWorker.register('/service-worker.js').then(() => navigator.serviceWorker.ready));
      expect(await registered()).toBe(true);
      await page.reload();
      await expect.poll(registered).toBe(false);
    });
  });
});

test.describe('read and practice switched on', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp({ PUBLIC_FEATURES: 'read,practice' })));
  test.afterAll(() => void site?.app.kill());

  test('phone: they join the bottom bar and the rest moves to /more', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto(site.url);
    expect(await labels(page)).toEqual(['Today', 'Learn', 'Read', 'Practice', 'More']);
    await menu(page).getByRole('link', { name: 'More' }).click();
    await page.waitForURL('**/more');
    const main = page.getByRole('main');
    for (const name of ['Review', 'Tutor', 'Sign in', 'About']) {
      await expect(main.getByRole('link', { name })).toBeVisible();
    }
    await expect(main.getByRole('link', { name: 'Read' })).toHaveCount(0);
  });

  test('desktop: the More menu opens, closes with Escape and closes after a choice', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-more-${crypto.randomUUID()}@example.com` }); // visitors are sent from /review to /login
    await page.goto(site.url);
    const more = menu(page).getByText('More', { exact: false }).first();
    const review = menu(page).getByRole('link', { name: 'Review' });
    await expect(review).toBeHidden();
    await more.click();
    await expect(review).toBeVisible();
    await expectNoA11yViolations(page);
    await shots(page, 'G07', 'more-menu-open');
    await page.keyboard.press('Escape');
    await expect(review).toBeHidden();
    await more.click();
    await page.getByRole('heading', { level: 1 }).click({ position: { x: 5, y: 5 } }); // clear of the open menu
    await expect(review).toBeHidden();
    await more.click();
    await review.click();
    await page.waitForURL('**/review');
    await expect(review).toBeHidden();
  });

  test('the bars fit at the narrowest widths they are used at', async ({ page }) => {
    for (const [width, rows] of [[320, 1], [768, 2], [1024, 1]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(site.url);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `sideways scrolling at ${width}px`).toBeLessThanOrEqual(0);
      expect((await page.locator('header').boundingBox())!.height, `header rows at ${width}px`).toBeLessThan(rows * 70);
    }
  });
});

// A copy of the app with routes of its own under /read, which are open without the server's help, and
// none under /dictionary: the app itself has a page for every area now.
test.describe('areas with and without routes', () => {
  const PATHS = ['/read', '/read/a-story', '/%72ead', '/read/a-story/data'];
  let copy: string;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    copy = copyApp();
    const read = join(copy, 'src/routes/read');
    rmSync(read, { recursive: true, force: true });
    mkdirSync(join(read, '[story]/data'), { recursive: true });
    // Without a server load, so the browser can open them without asking the server.
    writeFileSync(join(read, '+page.svelte'), '<h1>All stories</h1>');
    writeFileSync(join(read, '[story]/+page.svelte'), '<h1>One story</h1>');
    writeFileSync(join(read, '[story]/data/+server.ts'), "export const GET = () => new Response('data');");
    rmSync(join(copy, 'src/routes/dictionary'), { recursive: true });
    await buildApp(copy);
  });
  test.afterAll(() => rmSync(copy, { recursive: true, force: true }));

  test('an area with routes answers 404 at every depth while it is off, also for links followed in the browser', async ({ page, request }) => {
    const { url, app } = await startApp({ PUBLIC_FEATURES: '' }, copy);
    try {
      for (const path of PATHS) expect((await request.get(url + path)).status(), path).toBe(404);
      for (const path of PATHS.slice(0, 2)) {
        await page.goto(`${url}/about`);
        await page.getByRole('main').evaluate((main, href) => {
          const link = Object.assign(document.createElement('a'), { href, textContent: 'to an area that is off' });
          main.prepend(link);
        }, path);
        await page.getByRole('link', { name: 'to an area that is off' }).click();
        await expect(page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible();
      }
    } finally {
      app.kill();
    }
  });

  test('an area with routes answers at every depth once it is on', async ({ page, request }) => {
    const { url, app } = await startApp({ PUBLIC_FEATURES: 'read' }, copy);
    try {
      for (const path of PATHS) expect((await request.get(url + path)).status(), path).toBe(200);
      await page.goto(`${url}/read/a-story`);
      await expect(page.getByRole('heading', { name: 'One story' })).toBeVisible();
    } finally {
      app.kill();
    }
  });

  test('an area without a page yet says so, and search engines are told to skip it', async ({ page, request }) => {
    const { url, app } = await startApp({ PUBLIC_FEATURES: 'dictionary' }, copy);
    try {
      await page.goto(`${url}/dictionary`);
      await expect(page.getByText('not built yet')).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expectNoA11yViolations(page);
      expect((await request.get(`${url}/read`)).status()).toBe(404);
    } finally {
      app.kill();
    }
  });
});

test('the bottom bar shows at 390 px and the top bar at 1280 px', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await expect(menu(page)).toHaveCount(1);
  const bar = (await menu(page).boundingBox())!;
  expect(bar.y + bar.height).toBe(PHONE.height);
  const items = await menu(page).getByRole('link').all();
  expect(items.length).toBeLessThanOrEqual(5);
  for (const item of items) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await page.setViewportSize(DESKTOP);
  await expect(menu(page)).toHaveCount(1);
  expect((await menu(page).boundingBox())!.y).toBeLessThan(80);
});

for (const [who, headers] of [
  ['signed-out', {}],
  ['signed-in', { 'X-Forwarded-User': `e2e-shell-${crypto.randomUUID()}@example.com` }]
] as const) {
  test.describe(who, () => {
    test.use({ extraHTTPHeaders: headers });

    for (const [path, name] of [['/', 'home'], ['/more', 'more']]) {
      test(`${path} is accessible on a phone and a desktop, ${who}`, { tag: '@a11y' }, async ({ page, request, baseURL }) => {
        if (who === 'signed-in') {
          // Gives the home page both of its cards.
          await request.post('/api/attempts', {
            headers: { Origin: baseURL! },
            data: { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' }
          });
        }
        for (const size of [PHONE, DESKTOP]) {
          await page.setViewportSize(size);
          await page.goto(path);
          await expectNoA11yViolations(page);
        }
        await shots(page, 'G07', `${name}-${who}`);
      });
    }
  });
}
