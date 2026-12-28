import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const TOPIC = '/exams/cultural-knowledge/symbols';

test('a visitor reads a topic: its readers, its words and the notice', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(TOPIC);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nemzeti jelképek és ünnepek');
  await expect(page.locator('main a[href^="/read/"]')).toHaveCount(3);
  const words = page.getByTestId('topic-words');
  expect(await words.getByRole('listitem').count()).toBeGreaterThanOrEqual(30);
  await expect(words.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByTestId('exam-notice')).toContainText('study aid, not legal advice');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
});

test('an unknown topic is not found, and the sitemap lists the six', async ({ request }) => {
  expect((await request.get('/exams/cultural-knowledge/sport')).status()).toBe(404);
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml.match(/\/exams\/cultural-knowledge\/[a-z-]+<\/loc>/g)).toHaveLength(6);
});

test('a learner adds one word, then all of them, to the review', { tag: '@a11y' }, async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-cultural-${crypto.randomUUID()}@example.com` });
  await page.goto(TOPIC);
  await shots(page, 'E03', 'topic');
  const words = page.getByTestId('topic-words');
  await words.getByRole('button', { name: /^Add to my review/ }).first().click();
  await expect(words.getByRole('button', { name: /In your review ./ })).toHaveCount(1);
  await words.getByRole('button', { name: 'Add all to my review' }).click();
  await expect(words.getByRole('button', { name: 'All in your review' })).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'E03', 'words-added', words);

  await page.goto('/review');
  await expect(page.getByRole('button', { name: /show|flip/i })).toBeVisible();
});
