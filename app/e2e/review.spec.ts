import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { FLIP_EXERCISE } from './helpers/review';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// A new learner for every test: each one starts with an empty review queue.
test.beforeEach(async ({ context }, info) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-review-${info.testId}-${Date.now()}@example.com` });
});

const exported = async (page: Page) => (await page.request.get('/account/export')).json();
/** A wrong answer makes the card due at once. */
const fail = async (page: Page, exerciseId: string) =>
  expect((await page.request.post('/api/attempts', { data: { exerciseId, result: 'wrong' } })).ok()).toBeTruthy();

for (const [button, rating] of [["Didn't know", 1], ['Hard', 2], ['Knew it', 3], ['Easy', 4]] as const) {
  test(`"${button}" on the review page is rating ${rating}`, async ({ page }) => {
    await fail(page, FLIP_EXERCISE);
    await page.goto('/review');
    await page.getByRole('button', { name: 'flip review card' }).click();
    const graded = page.waitForResponse((r) => r.url().endsWith('/api/review') && r.ok());
    await page.getByRole('button', { name: button }).click();
    await graded;
    const { reviewLog, srs } = await exported(page);
    expect(reviewLog.map((r: { rating: number }) => r.rating)).toEqual([1, rating]);
    expect(srs).toEqual([expect.objectContaining({ scheduler: 'fsrs', reps: rating === 1 ? 0 : 1 })]);
  });
}

test('a flashcard in a lesson offers the four grades too', async ({ page }) => {
  await page.goto('/learn/a1-smoke-test');
  const ex = page.locator('[data-exercise-id="a1-smoke-test-ex3"]');
  await ex.getByRole('button', { name: 'flip card' }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/attempts') && r.ok());
  await ex.getByRole('button', { name: 'Easy' }).click();
  await saved;
  const { reviewLog, attemptLog } = await exported(page);
  expect(reviewLog).toEqual([expect.objectContaining({ rating: 4, modality: 'text', direction: 'recognition' })]);
  expect(attemptLog).toEqual([expect.objectContaining({ result: 'correct', eventId: reviewLog[0].eventId })]);
});

test('an audio card asks to type what was heard, and writes modality audio', { tag: '@a11y' }, async ({ page }) => {
  await fail(page, 'a1-alphabet-ex10'); // a speaking exercise, for nyolc
  await page.goto('/review');
  const card = page.getByTestId('review-dictation');
  await expect(card).toContainText('Listen');
  await expect(card).not.toContainText('nyolc');
  await expect(page.getByRole('button', { name: 'Hear the word' })).toBeVisible();
  await shots(page, 'P09', 'review-audio');

  const graded = page.waitForResponse((r) => r.url().endsWith('/api/review') && r.ok());
  await page.getByLabel('What you heard').fill('nyolc');
  await page.getByRole('button', { name: 'Check' }).click();
  await graded;
  await expect(card).toContainText('nyolc');
  await expectNoA11yViolations(page);
  const { srs } = await exported(page);
  expect(srs).toEqual([expect.objectContaining({ modality: 'audio', reps: 1, lapses: 1 })]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('review-done')).toBeVisible();
});

test('/review is accessible with the four grades showing', { tag: '@a11y' }, async ({ page }) => {
  await fail(page, FLIP_EXERCISE);
  await page.goto('/review');
  await page.getByRole('button', { name: 'flip review card' }).click();
  await expect(page.getByRole('button', { name: 'Easy' })).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'P01', 'review-grades');
});
