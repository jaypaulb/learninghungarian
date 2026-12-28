import { test, expect } from './helpers/test';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-nav-${crypto.randomUUID()}@example.com` } });

test('lessons chain forward without returning to the curriculum', async ({ page }) => {
  // smoke-test (position 0) -> alphabet (1) -> vowel-harmony (2) ...
  await page.goto('/learn/a1-smoke-test');
  await expect(page.getByTestId('next-lesson')).toContainText('alphabet');
  await page.getByTestId('next-lesson').click();
  await page.waitForURL('**/learn/a1-alphabet');
  await expect(page.locator('h1')).toContainText('alphabet');
  await expect(page.getByTestId('prev-lesson')).toBeVisible();
  await page.getByTestId('next-lesson').click();
  await page.waitForURL('**/learn/a1-vowel-harmony');
  await expect(page.locator('h1')).toContainText('Vowel harmony');
});

test('last lesson points back to the curriculum', async ({ page }) => {
  // discover the last lesson dynamically — content keeps growing
  await page.goto('/learn');
  const lessons = page.locator('a[href^="/learn/"]');
  const lastHref = await lessons.last().getAttribute('href');
  await page.goto(lastHref!);
  await expect(page.getByTestId('next-lesson')).toContainText('Back to curriculum');
});

test('breadcrumb leads back to the level, which shows progress and lesson times', async ({ page }) => {
  await page.goto('/learn/b1-dative');
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'B1' }).click();
  await page.waitForURL('**/learn#B1');
  const level = page.locator('section#B1');
  await expect(level.getByRole('progressbar', { name: 'B1 lessons completed' })).toBeVisible();
  await expect(level.getByText(/^0\/\d+ lessons done$/)).toBeVisible();
  await expect(level.getByText(/^\d+ min$/).first()).toBeVisible();
});
