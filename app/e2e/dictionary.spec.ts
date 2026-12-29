import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const box = (page: Page) => page.getByRole('searchbox', { name: 'Search in Hungarian or English' });
const group = (page: Page, name: string | RegExp) => page.getByRole('region', { name });
/** The result that leads to this word. */
const result = (page: Page, word: string) => page.locator(`main a[href="/dictionary/${encodeURIComponent(word)}"]`);

test('a word is found without its accents, by one of its forms and in English', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/dictionary');
  await expect(group(page, 'Words to start with').getByRole('link')).toHaveCount(30);
  await expectNoA11yViolations(page);
  await shots(page, 'W08', 'start');

  const sent: string[] = [];
  page.on('request', (r) => void (r.url().includes('/api/dictionary') && sent.push(r.url())));
  // Keep the search debounce from expiring between keystrokes on a busy host.
  await page.clock.install();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10_000);
  await box(page).pressSequentially('haz');
  await page.clock.resume();
  await expect(group(page, 'Words').getByRole('link').first()).toContainText('ház');
  await expect(page.getByRole('status')).toContainText('found for “haz”');
  expect(sent).toHaveLength(1); // one request after the last key, not one a key
  await expect(group(page, 'Words to start with')).toHaveCount(0);

  await box(page).fill('hazakban');
  await expect(result(page, 'ház').getByTestId('form-of')).toHaveText(/házakban\s+is a form of\s+ház/);

  await box(page).fill('house');
  await expect(group(page, 'With “house” in the meaning').getByRole('link').filter({ hasText: 'ház' }).first()).toBeVisible();
  await expectNoA11yViolations(page);

  await box(page).fill('haz');
  await expect(page.getByRole('status')).toContainText('“haz”');
  await shots(page, 'W08', 'search');

  await box(page).fill('qqqq');
  await expect(page.getByRole('status')).toContainText('Nothing found for “qqqq”');
  await box(page).fill('');
  await expect(group(page, 'Words to start with')).toBeVisible();
});

test('the search works with the keyboard alone, and is still there on the way back', async ({ page }) => {
  await page.goto('/dictionary');
  await box(page).focus();
  await page.keyboard.type('házban');
  await expect(result(page, 'ház')).toBeVisible();
  // Past the nine letters to the first result.
  for (let i = 0; i < 10; i++) await page.keyboard.press('Tab');
  await expect(result(page, 'ház')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ház');
  await page.goBack();
  await expect(box(page)).toHaveValue('házban');
  await expect(result(page, 'ház')).toBeVisible();
});

test('the letters on screen write at the cursor', async ({ page }) => {
  await page.goto('/dictionary');
  await box(page).fill('hz');
  await box(page).evaluate((e: HTMLInputElement) => e.setSelectionRange(1, 1));
  await page.getByRole('group', { name: 'Hungarian letters' }).getByRole('button', { name: 'á', exact: true }).click();
  await expect(box(page)).toHaveValue('ház');
  await expect(box(page)).toBeFocused();
  await expect(group(page, 'Words').getByRole('link').first()).toContainText('ház');
});

test('a search that fails says so, and Enter tries it again', async ({ page }) => {
  await page.goto('/dictionary');
  await page.route('**/api/dictionary*', (route) => route.abort());
  await box(page).fill('haz');
  await expect(page.getByRole('alert')).toContainText('Couldn’t search');
  await page.unroute('**/api/dictionary*');
  await box(page).press('Enter');
  await expect(group(page, 'Words').getByRole('link').first()).toContainText('ház');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a late answer to an earlier search does not replace the newer results', async ({ page }) => {
  await page.goto('/dictionary');
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  let asked = false;
  await page.route(/\/api\/dictionary\?q=house$/, async (route) => {
    asked = true;
    await held;
    await route.continue().catch(() => {}); // the page has given up on it
  });
  // Only the first search for the newer word is answered: a second one would hide the wrong results again.
  let newer = 0;
  await page.route(/\/api\/dictionary\?q=haz$/, (route) => (newer++ ? undefined : route.continue()));
  const isLate = (r: { url(): string }) => r.url().endsWith('?q=house');
  const over = Promise.race([page.waitForEvent('requestfinished', isLate), page.waitForEvent('requestfailed', isLate)]);

  await box(page).fill('house');
  await box(page).press('Enter');
  await expect.poll(() => asked).toBe(true);
  await box(page).fill('haz');
  await expect(page.getByRole('status')).toContainText('found for “haz”');
  release();
  await over;
  // A round trip more, so that the page has had time to show the late answer.
  await page.evaluate(() => fetch('/api/dictionary?q=kutya').then((r) => r.text()));
  expect(await page.getByRole('status').textContent()).toContain('found for “haz”');
  expect(newer).toBe(1);
});

test('only shared visitor pages may be cached', async ({ request, context }) => {
  const headers = { 'X-Forwarded-User': `e2e-dictionary-${crypto.randomUUID()}@example.com` };
  const cache = async (path: string, signedIn: boolean) => (await (signedIn ? request.get(path, { headers }) : context.request.get(path))).headers()['cache-control'];
  for (const path of ['/dictionary', '/dictionary/ház']) {
    expect(await cache(path, true), path).toBe('private, no-store');
    expect(await cache(path, false), path).toBe('public, max-age=300, s-maxage=3600');
  }
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });
  test('the search is a plain form', async ({ page }) => {
    await page.goto('/dictionary', { waitUntil: 'load' });
    await box(page).fill('house');
    await box(page).press('Enter');
    await expect(page).toHaveURL(/\/dictionary\?q=house$/);
    await expect(group(page, 'With “house” in the meaning').getByRole('link').filter({ hasText: 'ház' }).first()).toBeVisible();
  });
});

test('a word’s page has its meanings, a credited example, its lesson, its grammar page and the credit line', { tag: '@a11y' }, async ({ page, baseURL }) => {
  await page.goto('/dictionary/ház');
  await expect(page).toHaveTitle('ház: meaning, forms and examples');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^ház in English: .*house/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${baseURL}/dictionary/h%C3%A1z`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ház');
  const noun = group(page, /^ház noun$/);
  await expect(noun.getByTestId('meanings')).toContainText('house');
  await expect(noun).toContainText('our estimate');
  await expect(noun.getByRole('link', { name: 'Dictionary data from Wiktionary' })).toHaveAttribute('href', /en\.wiktionary\.org\/wiki\/h%C3%A1z/);

  // The links of the corpus are certain only with the full dictionary, the one that has "macska": with the sample every sentence is a suggestion.
  const full = (await page.request.get('/dictionary/macska')).ok();
  await expect(noun.getByTestId('suggested')).toHaveCount(full ? 0 : 1);
  const example = noun.getByTestId('example').first();
  await expect(example.locator('[lang="hu"]').first()).toContainText(/ház/i);
  const sources = example.locator('a[href^="https://tatoeba.org/en/sentences/show/"]');
  await expect(sources).toHaveCount(2); // the sentence's author and the translation's
  for (const link of await sources.all()) await expect(link).not.toBeEmpty();
  await expect(example.locator('a[rel="license"]')).toHaveCount(2);

  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'W08', 'word');
  await shots(page, 'W08', 'word-examples', example);

  const lesson = group(page, 'Taught in').getByRole('link').first();
  await expect(lesson).toHaveAttribute('href', /^\/learn\//);
  const grammar = group(page, 'How its endings work').getByRole('link', { name: 'In something: -ban and -ben' });
  // As it is seen: a flex link once dropped the spaces beside the endings.
  expect(await grammar.innerText()).toBe('In something: -ban and -ben');
  await grammar.click();
  await page.waitForURL('**/grammar/inessive');
  await shots(page, 'W08', 'grammar-words', group(page, 'Words in the tables'));
  await group(page, 'Words in the tables').getByRole('link', { name: 'ház', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ház');
});

test('a word without a level has a page that search engines are told to skip', async ({ page, request }) => {
  await page.goto('/dictionary/ház');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await page.goto('/dictionary/gyufa');
  await expect(page.getByTestId('meanings').first()).toContainText('match');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('/dictionary/gyufa<');
});

test('words spelled alike have a section each', async ({ page }) => {
  await page.goto('/dictionary/vár');
  await expect(group(page, /^vár verb$/).getByTestId('meanings')).toContainText('wait');
  await expect(group(page, /^vár noun$/).getByTestId('meanings')).toContainText('castle');
});

test('a word of an example can be tapped', async ({ page }) => {
  await page.goto('/dictionary/ház');
  await page.getByTestId('example').first().locator('[data-at]').getByText(/ház/i).first().click();
  await expect(page.getByTestId('word-popover')).toContainText('house');
});

test('an unknown word answers 404 with the search box, and finds the word it is a form of', { tag: '@a11y' }, async ({ page }) => {
  expect((await page.goto('/dictionary/házakban'))!.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('unknown word');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(box(page)).toHaveValue('házakban');
  await expect(result(page, 'ház')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'W08', 'unknown');
  expect((await page.goto('/dictionary/qqqq'))!.status()).toBe(404);
  await expect(page.getByRole('status')).toContainText('Nothing found');
});

test('the search page is within budget', async ({ page }) => {
  await page.goto('/dictionary');
  await expectWithinBudget(page);
});

test('the sitemap lists the words with a level, and only those', async ({ request, baseURL }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  const paths = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].slice(baseURL!.length)).filter((p) => p.startsWith('/dictionary'));
  expect(paths).toEqual(expect.arrayContaining(['/dictionary', '/dictionary/h%C3%A1z']));
  expect(new Set(paths).size).toBe(paths.length);
  expect(paths.length).toBeGreaterThan(500);
  // Search results are not for search engines, and a query that is too long is refused.
  expect((await request.get(`/api/dictionary?q=${'x'.repeat(101)}`)).status()).toBe(400);
  expect((await (await request.get('/api/dictionary?q=')).json()).results).toEqual([]);
});

test.describe('signed in', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-dictionary-${crypto.randomUUID()}@example.com` } });

  test('a learner saves the word and reports a bad sentence', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/dictionary/ház');
    const known = page.getByRole('button', { name: 'I know this word' });
    await expect(known).toHaveAttribute('aria-pressed', 'false');
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/words/known') && r.ok());
    await known.click();
    await saved;
    await page.reload();
    await waitForHydration(page);
    await expect(known).toHaveAttribute('aria-pressed', 'true');

    const example = page.getByTestId('example').first();
    const source = await example.locator('a[href^="https://tatoeba.org/"]').first().getAttribute('href');
    await example.getByRole('button', { name: 'Report this sentence' }).click();
    await example.getByLabel(/What's wrong/).fill('A test report.');
    await expectNoA11yViolations(page);
    await shots(page, 'W08', 'report', example);
    await example.getByRole('button', { name: 'Send' }).click();
    await expect(example.getByTestId('feedback-sent')).toBeVisible();
    const { feedback } = await (await page.request.get('/account/export')).json();
    expect(feedback).toEqual([expect.objectContaining({ message: `About the example ${source} on /dictionary/h%C3%A1z: A test report.` })]);
  });
});
