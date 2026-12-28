import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// A new learner for every test: each starts with no words and an empty review queue.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-words-${crypto.randomUUID()}@example.com` });
});

const popover = (page: Page) => page.getByTestId('word-popover');
const word = (page: Page, text: string) => page.locator('[data-at]').getByText(text, { exact: true }).first();
const know = (page: Page) => popover(page).getByRole('button', { name: 'I know this word' });
const saved = (page: Page, path: string) => page.waitForResponse((r) => r.url().endsWith(path) && r.ok());

test('a word added from a lesson is on the review page, and a marked word stays marked', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const button = word(page, 'házban');
  await button.click();
  const add = popover(page).getByRole('button', { name: 'Add to my review' });
  await expect(add).not.toHaveAttribute('aria-disabled', 'true');
  await expect(know(page)).toHaveAttribute('aria-pressed', 'false');
  const open = async () => {
    if (await popover(page).count()) await page.keyboard.press('Escape');
    await button.click();
    await expect(know(page)).not.toHaveAttribute('aria-disabled', 'true');
    await expect(popover(page)).toBeInViewport();
  };
  await shots(page, 'W10', 'popover', button, open);
  await open();

  await add.click();
  await expect(popover(page).getByRole('button', { name: 'In your review' })).toBeVisible();
  await know(page).click();
  await expect(know(page)).toHaveAttribute('aria-pressed', 'true');
  await expectNoA11yViolations(page);
  await shots(page, 'W10', 'popover-saved', button, open);

  await page.reload();
  await waitForHydration(page);
  await word(page, 'házban').click();
  await expect(know(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(popover(page).getByRole('button', { name: 'In your review' })).toBeVisible();
  const taken = saved(page, '/api/words/known');
  await know(page).click();
  await taken;
  await expect(know(page)).toHaveAttribute('aria-pressed', 'false');

  // A card made from the dictionary has no audio.
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/review');
  const card = page.getByRole('button', { name: 'flip review card' });
  await expect(card).toContainText('ház');
  await expect(page.getByRole('button', { name: 'Hear the word' })).toHaveCount(0);
  await card.click();
  await expect(card).toContainText('house');
  const graded = saved(page, '/api/review');
  await page.getByRole('button', { name: 'Knew it' }).click();
  await graded;
  await expect(page.getByTestId('review-done')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the buttons work with the keyboard alone, and the popover stays open', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.getByRole('switch', { name: 'Look up words with the keyboard' }).check();
  const button = word(page, 'kertben');
  await button.focus();
  await page.keyboard.press('Enter');
  const add = popover(page).getByRole('button', { name: 'Add to my review' });
  await expect(add).not.toHaveAttribute('aria-disabled', 'true');
  await add.focus();
  await page.keyboard.press('Enter');
  const added = popover(page).getByRole('button', { name: 'In your review' });
  await expect(added).toBeVisible();
  await know(page).focus();
  await page.keyboard.press('Space');
  await expect(know(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(know(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('a save that fails says so', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.route('**/api/words/deck', (route) => route.fulfill({ status: 500 }));
  await word(page, 'házban').click();
  await popover(page).getByRole('button', { name: 'Add to my review' }).click();
  await expect(popover(page).getByRole('alert')).toContainText('Couldn’t save that.');
  await expect(popover(page).getByRole('button', { name: 'Add to my review' })).toBeVisible();
});

test.describe('a visitor', () => {
  test.beforeEach(({ context }) => context.setExtraHTTPHeaders({}));

  test('gets no buttons', async ({ page }) => {
    await page.goto('/learn/a1-vowel-harmony');
    await word(page, 'házban').click();
    await expect(popover(page)).toContainText('house');
    await expect(page.getByTestId('word-actions')).toHaveCount(0);
  });
});
