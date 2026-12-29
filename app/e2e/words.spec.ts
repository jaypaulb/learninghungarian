import type { Page, Request } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { houseExampleIsCertain } from './helpers/review';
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
  await expect(add).toBeVisible();
  await expect(know(page)).toHaveAttribute('aria-pressed', 'false');
  const open = async () => {
    if (await popover(page).count()) await page.keyboard.press('Escape');
    await button.click();
    await expect(know(page)).toBeVisible();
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
  await expect(page.getByRole('button', { name: 'Hear the word' })).toHaveCount(0);
  const graded = saved(page, '/api/review');
  if (await houseExampleIsCertain()) {
    await page.getByLabel('The missing word').fill('házatok');
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByTestId('feedback')).toContainText('Correct');
    await expect(page.getByText('ház = house', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
  } else {
    const card = page.getByRole('button', { name: 'flip review card' });
    await expect(card).toContainText('ház');
    await card.click();
    await expect(card).toContainText('house');
    await page.getByRole('button', { name: 'Knew it' }).click();
  }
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
  await expect(add).toBeVisible();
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

/** Everything the browser asks for while `act` runs, until the page is quiet. */
async function requests(page: Page, act: () => Promise<unknown>) {
  const asked: string[] = [];
  const note = (r: Request) => void asked.push(new URL(r.url()).pathname);
  page.on('request', note);
  await act();
  await page.waitForLoadState('networkidle');
  page.off('request', note);
  return asked.sort();
}

test('a tap makes one request, the same for a visitor, and reopening makes none', async ({ page, browser, baseURL }) => {
  const visitor = await browser.newContext({ baseURL, extraHTTPHeaders: {} });
  const other = await visitor.newPage();
  const tapped = async (p: Page, text: string) => {
    const asked = await requests(p, async () => {
      await word(p, text).click();
      await expect(popover(p)).not.toContainText('Looking up');
      await expect(popover(p)).toBeVisible();
    });
    await p.keyboard.press('Escape');
    return asked;
  };
  for (const p of [page, other]) {
    await p.goto('/learn/a1-pronouns-questions');
    await waitForHydration(p);
    await p.waitForLoadState('networkidle');
  }
  const api = (asked: string[]) => asked.filter((path) => !path.startsWith('/_app/'));

  // The first tap also loads the popover's code: the same files for both.
  const first = await tapped(page, 'Ki');
  expect(first).toEqual(await tapped(other, 'Ki'));
  expect(api(first)).toEqual(['/api/word']);
  // A word of several readings, then another word: still one request each.
  expect(await tapped(page, 'ez')).toEqual(['/api/word']);
  expect(await tapped(other, 'ez')).toEqual(['/api/word']);

  // What was saved shows again, and nothing is asked.
  await word(page, 'Ki').click();
  const marked = popover(page).getByRole('button', { name: 'I know this word' }).first();
  await marked.click();
  await expect(marked).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  expect(await tapped(page, 'Ki')).toEqual([]);
  await word(page, 'Ki').click();
  await expect(marked).toHaveAttribute('aria-pressed', 'true');
  await visitor.close();
});

test('a look-up with a learner’s state is not to be cached, and a visitor gets none', async ({ page, playwright, baseURL }) => {
  const mine = await page.request.get('/api/word?form=h%C3%A1z');
  expect(mine.headers()['cache-control']).toBe('private, no-store');
  expect(await mine.json()).toHaveProperty('learner');
  const anyone = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  expect(await (await anyone.get('/api/word?form=h%C3%A1z')).json()).not.toHaveProperty('learner');
  await anyone.dispose();
});

test('an oversized body is refused', async ({ page }) => {
  const res = await page.request.post('/api/words/deck', { data: { entryId: 1, senseKey: 'x'.repeat(600_000) } });
  expect(res.status()).toBe(413);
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
