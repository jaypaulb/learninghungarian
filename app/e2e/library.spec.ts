import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const title = 'Ez a kávé nagyon finom!';

test.describe('a visitor', () => {
  test('filters by level, series and length in the address, and sees no percentages', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/read');
    await expect(page.getByTestId('start-here')).toContainText('Start here · A1');
    await expect(page.getByText('of the words')).toHaveCount(0);
    await expect(page.getByText('Not started')).toHaveCount(0);
    await expectNoA11yViolations(page);
    await shots(page, 'R04', 'library');
    await expectWithinBudget(page);

    const filters = page.getByRole('navigation', { name: 'Filter the stories' });
    await filters.getByRole('link', { name: 'B1' }).click();
    await expect(page).toHaveURL(/\/read\?level=B1$/);
    await filters.getByRole('link', { name: 'Classics' }).click();
    await expect(page).toHaveURL(/\/read\?level=B1&series=classics$/);
    await filters.getByRole('link', { name: 'up to 5 min' }).click();
    await expect(page).toHaveURL(/\/read\?level=B1&series=classics&max=5$/);
    await expect(page.getByRole('heading', { level: 2, name: 'B1', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'A1', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: title })).toHaveCount(0); // an A1 story
    await expect(page.getByTestId('start-here')).toContainText('Start here · A1'); // whatever the filters
  });

  test('can use a filtered address without scripts; what it cannot mean is ignored', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/read?level=B1');
    await expect(page.getByRole('heading', { level: 2, name: 'A1', exact: true })).toHaveCount(0);
    await page.getByRole('navigation', { name: 'Filter the stories' }).getByRole('link', { name: 'All' }).first().click();
    await expect(page.getByRole('heading', { level: 2, name: 'A1', exact: true })).toBeVisible();
    expect((await page.goto('/read?level=Z9&series=nope&max=abc'))!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 2, name: 'A1', exact: true })).toBeVisible();
    await context.close();
  });
});

test.describe('signed in', () => {
  test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-library-${crypto.randomUUID()}@example.com` }));

  test('sees what they know and have read, is led on, and gets the story on the Today page', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/read');
    await expect(page.getByTestId('start-here')).toContainText('Not started');
    await page.goto('/read/story-reader-test');
    await page.getByRole('button', { name: 'I have finished the story' }).click();
    await expect(page.getByTestId('finished')).toBeVisible();

    await page.goto('/read');
    await waitForHydration(page);
    await expect(page.getByRole('listitem').filter({ hasText: title })).toContainText('Finished');
    await expect(page.getByTestId('start-here')).toContainText('Most jövök haza a boltból.'); // the next of the series
    await expect(page.getByText(/You know \d+% of the words/).first()).toBeVisible();
    await expectNoA11yViolations(page);
    await shots(page, 'R04', 'library-signed-in');
    await expectWithinBudget(page);

    await page.goto('/');
    await expect(page.getByTestId('card-story').getByRole('link')).toContainText('Read: Most jövök haza a boltból.');
    await expectWithinBudget(page);
  });
});
