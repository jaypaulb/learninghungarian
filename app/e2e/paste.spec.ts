import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { fakeNlp } from './helpers/nlp';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

// Sentences of the reader's test story and lessons: their words are in the sample dictionary.
const TEXT = 'Ez a kávé nagyon finom!\nMost jövök haza a boltból.';

const box = 'Your Hungarian text';
const signedIn = () => ({ 'X-Forwarded-User': `e2e-paste-${crypto.randomUUID()}@example.com` });

test('a visitor is invited to make an account, and the library links here', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/read');
  await page.getByRole('link', { name: 'Read your own text' }).click();
  await expect(page.getByTestId('invitation').getByRole('link', { name: 'Create an account' })).toBeVisible();
  await expect(page.getByLabel(box)).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'R18', 'visitor');
  await expectWithinBudget(page);
});

test('a pasted text is read, its words are tapped, and no word goes into an address', { tag: '@a11y' }, async ({ page }) => {
  await page.setExtraHTTPHeaders(signedIn());
  await page.goto('/read/paste');
  await expectWithinBudget(page);
  await expect(page.getByText('not sent to any outside company or AI provider')).toBeVisible();

  const addresses: string[] = [];
  page.on('request', (r) => {
    const { pathname, search } = new URL(r.url());
    if (pathname.startsWith('/api/')) addresses.push(`${r.method()} ${pathname}${search}`);
  });
  await page.getByLabel(box).fill(TEXT);
  const answered = page.waitForResponse('**/api/read/analyze');
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  expect((await answered).headers()['cache-control']).toBe('private, no-store');

  await expect(page.getByTestId('summary')).toContainText('10 words');
  await expect(page.getByTestId('summary')).toContainText('You know 0% of them.');
  await expect(page.getByTestId('tap').locator('[data-at]')).toHaveCount(10);
  await expectNoA11yViolations(page);
  await shots(page, 'R18', 'text', page.getByTestId('summary'));

  const word = page.getByTestId('tap').locator('[data-at]', { hasText: /^kávé$/ });
  await word.click();
  const popover = page.getByTestId('word-popover');
  await expect(popover).toContainText('coffee');
  await expect(popover.getByTestId('doubt')).toContainText('Worked out automatically.');
  await expect(popover.getByRole('link', { name: 'Dictionary page' })).toHaveAttribute('target', '_blank');
  await expectNoA11yViolations(page);
  await shots(page, 'R18', 'word', word, async () => {
    if (!(await popover.isVisible())) await word.click();
  });
  expect(addresses).toEqual(['POST /api/read/analyze']);
});

test('a word’s buttons keep what was pressed when the popover is opened again', async ({ page }) => {
  await page.setExtraHTTPHeaders(signedIn());
  await page.goto('/read/paste');
  await page.getByLabel(box).fill(TEXT);
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const tap = (word: RegExp) => page.getByTestId('tap').locator('[data-at]', { hasText: word }).click();
  const popover = page.getByTestId('word-popover');
  const inReview = popover.getByRole('button', { name: 'In your review' });
  const known = popover.getByRole('button', { name: 'I know this word' });

  await tap(/^kávé$/);
  await popover.getByRole('button', { name: 'Add to my review' }).click();
  await expect(inReview).toBeVisible();
  await known.click();
  await expect(known).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await tap(/^kávé$/);
  await expect(inReview).toBeVisible();
  await expect(known).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Escape');
  await tap(/^boltból$/);
  await expect(popover).toContainText('shop');
  await expect(known).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await tap(/^kávé$/);
  await expect(inReview).toBeVisible();
  await expect(known).toHaveAttribute('aria-pressed', 'true');
});

test('text over the limit is refused, and a refusal by the server keeps the text', async ({ page }) => {
  await page.setExtraHTTPHeaders(signedIn());
  await page.goto('/read/paste');
  await page.getByLabel(box).fill('a'.repeat(5001));
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('The text is longer than 5,000 characters. Shorten it and try again.');
  await expect(page.getByLabel(box)).toHaveValue('a'.repeat(5001));

  // The test stack has the limits off; the limit itself is tested in paste.integration.test.ts.
  await page.route('**/api/read/analyze', (route) => route.fulfill({ status: 429, json: { message: 'You can have 30 texts read in an hour.' } }));
  await page.getByLabel(box).fill(TEXT);
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('30 texts');
  await expect(page.getByLabel(box)).toHaveValue(TEXT);
});

test('a failing language service: a plain message, the text kept, and nothing of it in the server log', async ({ page }) => {
  const nlp = await fakeNlp({ broken: true });
  const { url, app } = await startApp({ NLP_BASE_URL: nlp.url }, undefined, 'pipe', 'pipe');
  let log = '';
  for (const out of [app.stdout!, app.stderr!]) out.on('data', (part) => (log += part));
  try {
    const who = signedIn();
    await page.setExtraHTTPHeaders(who);
    await page.goto(`${url}/read/paste`);
    const secret = `titok${crypto.randomUUID()}`;
    await page.getByLabel(box).fill(secret);
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('It is still in the box');
    await expect(page.getByLabel(box)).toHaveValue(secret);
    await shots(page, 'R18', 'unavailable');
    // The same text in a body that is not JSON.
    const bad = await page.request.post(`${url}/api/read/analyze`, { headers: { 'Content-Type': 'application/json', ...who }, data: Buffer.from(`{"text": ${secret}`) });
    expect(bad.status()).toBe(400);
    // The line proves that the log is being read.
    await expect.poll(() => log).toContain('reading a pasted text failed');
    expect(log).not.toContain(secret);
  } finally {
    app.kill();
    nlp.close();
  }
});

test('without a language service the live site offers nothing', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, NLP_BASE_URL: undefined, PUBLIC_FEATURES: 'read' });
  try {
    await page.goto(`${url}/read`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Read');
    await expect(page.getByRole('link', { name: 'Read your own text' })).toHaveCount(0);
    await page.goto(`${url}/read/paste`);
    await waitForHydration(page);
    await expect(page.getByText('not switched on just now')).toBeVisible();
    await expect(page.getByLabel(box)).toHaveCount(0);
  } finally {
    app.kill();
  }
});
