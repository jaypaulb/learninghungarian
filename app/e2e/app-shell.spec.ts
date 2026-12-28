import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

const APP = fileURLToPath(new URL('..', import.meta.url));
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

// PUBLIC_FEATURES is read when the app starts, so each setting tested here gets its own copy of
// the built app. The shared test stack has whatever scripts/dev-env.sh switches on.
async function startApp(features: string, cwd = APP): Promise<{ url: string; app: ChildProcess }> {
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
  const url = `http://localhost:${port}`;
  const env = { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), ORIGIN: url, PUBLIC_FEATURES: features };
  for (const name of ['DEV_USER_EMAIL', 'ADMIN_EMAILS', 'SMTP_PASS', 'PUBLIC_UMAMI_URL', 'PUBLIC_UMAMI_SITE_ID']) delete (env as NodeJS.ProcessEnv)[name];
  const app = spawn(process.execPath, ['build'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] });
  await expect.poll(() => fetch(`${url}/health`).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(200);
  return { url, app };
}

const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' });
/** The menu's English labels. Only the bar for the current width is exposed by role. */
const labels = async (page: Page) =>
  (await menu(page).getByRole('link').allInnerTexts()).map((text) => text.trim().split(/\s/)[0]);

test.describe('nothing switched on', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp('')));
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
});

test.describe('read and practice switched on', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp('read,practice')));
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
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-more-${Date.now()}@example.com` }); // visitors are sent from /review to /login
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

  test('an area without a page yet says so, and search engines are told to skip it', async ({ page, request }) => {
    for (const path of ['/read', '/practice']) {
      await page.goto(site.url + path);
      await expect(page.getByText('not built yet')).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expectNoA11yViolations(page);
    }
    expect((await request.get(`${site.url}/dictionary`)).status()).toBe(404);
  });
});

// No area with a switch has routes yet, so this builds a copy of the app that has some.
test.describe('an area whose routes exist', () => {
  const PATHS = ['/read', '/read/a-story', '/%72ead', '/read/a-story/data'];
  let copy: string;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    copy = mkdtempSync(join(tmpdir(), 'lh-switches-'));
    for (const name of ['src', 'package.json', 'tsconfig.json', 'svelte.config.js', 'vite.config.ts', 'tailwind.config.js', 'postcss.config.js']) {
      cpSync(join(APP, name), join(copy, name), { recursive: true });
    }
    symlinkSync(join(APP, 'node_modules'), join(copy, 'node_modules'));
    // The app imports a few modules from scripts/, and some pages read content/ when built.
    for (const name of ['scripts', 'content']) cpSync(join(APP, name), join(copy, name), { recursive: true });
    const read = join(copy, 'src/routes/read');
    rmSync(read, { recursive: true, force: true });
    mkdirSync(join(read, '[story]/data'), { recursive: true });
    // Without a server load, so the browser can open them without asking the server.
    writeFileSync(join(read, '+page.svelte'), '<h1>All stories</h1>');
    writeFileSync(join(read, '[story]/+page.svelte'), '<h1>One story</h1>');
    writeFileSync(join(read, '[story]/data/+server.ts'), "export const GET = () => new Response('data');");
    await promisify(execFile)(process.execPath, [join(APP, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: copy });
  });
  test.afterAll(() => rmSync(copy, { recursive: true, force: true }));

  test('answers 404 at every depth while it is off, also for links followed in the browser', async ({ page, request }) => {
    const { url, app } = await startApp('', copy);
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

  test('answers at every depth once it is on', async ({ page, request }) => {
    const { url, app } = await startApp('read', copy);
    try {
      for (const path of PATHS) expect((await request.get(url + path)).status(), path).toBe(200);
      await page.goto(`${url}/read/a-story`);
      await expect(page.getByRole('heading', { name: 'One story' })).toBeVisible();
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
  ['signed-in', { 'X-Forwarded-User': `e2e-shell-${Date.now()}@example.com` }]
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
