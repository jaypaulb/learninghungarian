import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { test, expect, waitForHydration } from './helpers/test';
import { FLIP_EXERCISE } from './helpers/review';
import { shots } from './helpers/screens';
import type { Page } from '@playwright/test';

// .invalid never resolves, so nothing can leave this machine even if interception fails.
const STATS = 'http://stats.invalid';

// The test stack has no analytics address. The "configured" tests start a second copy of the
// same build with one.
test.describe.configure({ mode: 'serial' });

let server: ChildProcess;
let origin: string;

test.beforeAll(async () => {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const address = s.address() as { port: number };
      s.close(() => resolve(address.port));
    });
  });
  origin = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: String(port),
    ORIGIN: origin,
    PUBLIC_UMAMI_URL: STATS,
    PUBLIC_UMAMI_SITE_ID: '00000000-0000-0000-0000-000000000000'
  };
  delete env.DEV_USER_EMAIL;
  delete env.ADMIN_EMAILS;
  delete env.SMTP_PASS;
  server = spawn('node', ['build'], { env, stdio: 'ignore' });
  await expect.poll(() => fetch(`${origin}/health`).then((r) => r.status, () => 0)).toBe(200);
});

test.afterAll(() => {
  server?.kill();
});

/** Stands in for the Umami server: a tracker that posts each event, and records the posts. */
async function fakeUmami(page: Page) {
  const events: { name: string; data?: Record<string, string> }[] = [];
  const requests: string[] = [];
  await page.route(`${STATS}/**`, async (route) => {
    requests.push(route.request().url());
    if (route.request().url().endsWith('/script.js')) {
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.umami = { track: (name, data) => fetch('${STATS}/api/send', { method: 'POST', body: JSON.stringify({ name, data }) }) };`
      });
    }
    events.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  return { events, requests, names: () => events.map((e) => e.name) };
}

async function answerFirst(page: Page) {
  const ex = page.locator('[data-exercise-id="a1-smoke-test-ex1"]');
  await ex.getByLabel('answer').fill('szia');
  await ex.getByRole('button', { name: 'Check' }).click();
}

test('with no analytics address there is no script and no request', async ({ page }) => {
  const response = await page.goto('/learn/a1-smoke-test');
  expect(await response!.text()).not.toContain('data-website-id');
  await answerFirst(page);
  await expect(page.locator('script[data-website-id], script[src$="/script.js"]')).toHaveCount(0);
});

test('with an address the script is added and a lesson start is sent', async ({ page }) => {
  const umami = await fakeUmami(page);
  await page.goto(`${origin}/learn/a1-smoke-test`);
  await expect(page.locator(`script[src="${STATS}/script.js"][data-website-id]`)).toHaveCount(1);
  await answerFirst(page);
  await expect.poll(umami.names).toEqual(['lesson_start']);
  expect(umami.events[0].data).toEqual({ lesson: 'a1-smoke-test' });
});

test('sign-up and review are counted, a rejected sign-up is not', async ({ page }) => {
  const umami = await fakeUmami(page);
  const email = `e2e-analytics-${crypto.randomUUID()}@example.com`;
  const signUp = async () => {
    await page.goto(`${origin}/signup`);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Create an account' }).click();
  };

  await signUp();
  await expect(page).toHaveURL(`${origin}/learn`);
  await expect.poll(umami.names).toEqual(['signup']);

  // A wrong answer makes the card due at once.
  const res = await page.request.post(`${origin}/api/attempts`, {
    headers: { Origin: origin },
    data: { exerciseId: FLIP_EXERCISE, result: 'wrong' }
  });
  expect(res.ok()).toBeTruthy();
  await page.goto(`${origin}/review`);
  await page.getByRole('button', { name: 'flip review card' }).click();
  await page.getByRole('button', { name: 'Knew it' }).click();
  await expect.poll(umami.names).toEqual(['signup', 'review_session']);

  await page.context().clearCookies();
  await signUp();
  await expect(page.getByRole('alert')).toBeVisible();
  await waitForHydration(page);
  await page.goto(`${origin}/learn`);
  expect(umami.names()).toEqual(['signup', 'review_session']);
});

test('Do Not Track switches it all off', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' }));
  const umami = await fakeUmami(page);
  await page.goto(`${origin}/learn/a1-smoke-test`);
  await answerFirst(page);
  await expect(page.locator('script[data-website-id]')).toHaveCount(0);
  expect(umami.requests).toEqual([]);
});

test('the About page says what is counted', async ({ page }) => {
  await page.goto('/about');
  await page.getByRole('heading', { name: 'Counting visits' }).evaluate((h) => h.scrollIntoView());
  await shots(page, 'G09', 'about-counting');
});
