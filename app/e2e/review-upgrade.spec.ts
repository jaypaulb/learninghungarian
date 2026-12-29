import pg from 'pg';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { FLIP_EXERCISE } from './helpers/review';
import { shots } from './helpers/screens';

// A word, a sentence and cards of this run's own, removed again. The sample dictionary has no certain
// sentence link, so no other test's cards turn into sentence cards.
const run = [...crypto.getRandomValues(new Uint8Array(8))].map((n) => 'abdegklmnoprst'[n % 14]).join('');
const LEMMA = `próba${run}`;
const GAP = `dict:e2e-review-${run}`;
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';

async function withDb<T>(work: (db: pg.Client) => Promise<T>) {
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

test.beforeAll(() =>
  withDb(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO dict_entries (lemma, lemma_plain, pos, glosses, glosses_text, source_url)
       VALUES ($1, $1, 'noun', '["test word"]', 'test word', 'x') RETURNING id`,
      [LEMMA]
    );
    const sentence = await db.query(
      `INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url)
       VALUES ($1, 'A test.', 'e2e-review', $2, 'Test Writer', 'CC0 1.0', $3, '2', 'Test Translator', 'CC0 1.0', $3) RETURNING id`,
      [`Ez ${LEMMA}.`, run, CC0]
    );
    await db.query('INSERT INTO sentence_lemmas (sentence_id, entry_id, certain) VALUES ($1, $2, true)', [sentence.rows[0].id, rows[0].id]);
    await db.query(`INSERT INTO srs_items (id, kind, payload, entry_id) VALUES ($1, 'vocab', $2, $3)`, [
      GAP,
      { front: LEMMA, back: 'test word' },
      rows[0].id
    ]);
  })
);

test.afterAll(() =>
  withDb(async (db) => {
    for (const table of ['review_log', 'user_srs_state']) await db.query(`DELETE FROM ${table} WHERE srs_item_id = $1`, [GAP]);
    await db.query('DELETE FROM srs_items WHERE id = $1', [GAP]);
    await db.query("DELETE FROM sentences WHERE source = 'e2e-review' AND source_id = $1", [run]);
    await db.query('DELETE FROM dict_entries WHERE lemma = $1', [LEMMA]);
  })
);

let email: string;
test.beforeEach(async ({ context, page }) => {
  email = `e2e-review-up-${crypto.randomUUID()}@example.com`;
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': email });
  await page.goto('/review'); // makes the account
});

/** A due text card of the run's word. */
const give = (lapses = 0, direction = 'production') =>
  withDb((db) =>
    db.query(
      `INSERT INTO user_srs_state (user_id, srs_item_id, skill, modality, direction, lapses)
       SELECT id, $2, 'reading', 'text', $4, $3 FROM users WHERE email = $1`,
      [email, GAP, lapses, direction]
    )
  );
const graded = (page: Page) => page.waitForResponse((r) => r.url().endsWith('/api/review') && r.ok());
const reload = async (page: Page) => {
  await page.goto('/review');
  await waitForHydration(page);
};

test('a sentence card takes the word out, checks what is typed and credits the author', { tag: '@a11y' }, async ({ page }) => {
  await give();
  await reload(page);
  const sentence = page.getByTestId('gap-sentence');
  await expect(sentence).toContainText('Ez _____');
  await expect(sentence).not.toContainText(LEMMA);
  await expect(page.getByTestId('sentence-credit')).toContainText('Sentence by Test Writer');
  await expect(page.getByTestId('sentence-credit')).toContainText('translation by Test Translator');
  await expectNoA11yViolations(page);
  await shots(page, 'P09', 'review-sentence');

  const saved = graded(page);
  await page.getByLabel('The missing word').fill(LEMMA.replace('ó', 'o')); // the accent left off
  await page.getByLabel('The missing word').press('Enter');
  await saved;
  await expect(page.getByTestId('feedback')).toContainText('check the accents');
  await expect(sentence).toContainText(`Ez ${LEMMA}.`);
  const { reviewLog } = await (await page.request.get('/account/export')).json();
  expect(reviewLog).toEqual([expect.objectContaining({ rating: 2, modality: 'text' })]);
});

test('more than the day’s cap says how many are waiting, and the account page changes it', { tag: '@a11y' }, async ({ page }) => {
  for (const exerciseId of [FLIP_EXERCISE, 'a1-adjectives-ex2']) // two grammar cards: never a sentence gap
    expect((await page.request.post('/api/attempts', { data: { exerciseId, result: 'wrong' } })).ok()).toBeTruthy();
  await page.goto('/account');
  await waitForHydration(page);
  await page.getByLabel('Reviews a day').fill('1');
  await page.getByTestId('review-cap').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('review-cap')).toContainText('Saved: 1 a day.');
  await expectNoA11yViolations(page);

  await reload(page);
  await expect(page.getByTestId('review-cap-note')).toContainText('1 today, 1 more waiting');
  await shots(page, 'P09', 'review-cap');

  const saved = graded(page);
  await page.getByRole('button', { name: 'flip review card' }).click();
  await page.getByRole('button', { name: 'Knew it' }).click();
  await saved;
  await page.goto('/');
  await expect(page.getByText('Today’s reviews are done, 1 more waiting')).toBeVisible();
  await shots(page, 'P09', 'review-done-today', page.getByText('Today’s reviews are done, 1 more waiting'));
});

test('a word that keeps failing is set aside, listed, and can be tried again', { tag: '@a11y' }, async ({ page }) => {
  await give(7);
  await reload(page);
  const saved = graded(page);
  await page.getByLabel('The missing word').fill('nem');
  await page.getByRole('button', { name: 'Check' }).click();
  await saved;

  await reload(page);
  await expect(page.getByTestId('review-done')).toBeVisible();
  const list = page.getByTestId('set-aside');
  await expect(list).toContainText('Words that keep slipping');
  await expect(list).toContainText(`Ez ${LEMMA}.`);
  await expect(list.getByTestId('sentence-credit')).toContainText('Test Writer');
  await expect(list.getByRole('link', { name: 'In the dictionary' })).toHaveAttribute('href', `/dictionary/${encodeURIComponent(LEMMA)}`);
  await expectNoA11yViolations(page);
  await shots(page, 'P09', 'review-set-aside');

  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('gap-sentence')).toBeVisible();
  await expect(list).toHaveCount(0);
});

test('a word that is set aside takes its other card out of the sitting', async ({ page }) => {
  await give(7);
  await give(0, 'recognition');
  await reload(page);
  await expect(page.getByText('2 due.')).toBeVisible();
  const saved = graded(page);
  await page.getByLabel('The missing word').fill('nem');
  await page.getByRole('button', { name: 'Check' }).click();
  await saved;
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('review-done')).toBeVisible();
});

test('Today says that today’s reviews are done, and starts no more', async ({ page }) => {
  expect((await page.request.post('/api/attempts', { data: { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' } })).ok()).toBeTruthy();
  await page.goto('/account');
  await waitForHydration(page);
  await page.getByLabel('Reviews a day').fill('0');
  await page.getByTestId('review-cap').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('review-cap')).toContainText('Saved: 0 a day.');
  await page.goto('/');
  await expect(page.getByTestId('card-review')).toContainText('Today’s reviews are done, 1 more waiting');
  await expect(page.locator('a[href^="/review?limit="]')).toHaveCount(0);
});

test('a card by ear offers four meanings', async ({ page }) => {
  // Focus moves on the second card. Grade one flip card first, before any possible gaps.
  for (const exerciseId of [FLIP_EXERCISE, 'a1-alphabet-ex10', 'a1-smoke-test-ex1', 'a1-nouns-articles-ex7', 'a1-accusative-ex7'])
    expect((await page.request.post('/api/attempts', { data: { exerciseId, result: 'wrong' } })).ok()).toBeTruthy();
  await withDb((db) =>
    db.query(
      `UPDATE user_srs_state s SET direction = 'recognition' FROM users u
       WHERE u.id = s.user_id AND u.email = $1 AND s.modality = 'audio'`,
      [email]
    )
  );
  await reload(page);
  await page.getByRole('button', { name: 'flip review card' }).click();
  const first = graded(page);
  await page.getByRole('button', { name: 'Knew it' }).click();
  await first;
  const card = page.getByTestId('review-choice');
  await expect(card.getByRole('button', { name: 'eight' })).toBeVisible();
  await expect(card.locator('button[aria-pressed]')).toHaveCount(4);
  await expect(card.locator('button[aria-pressed]').first()).toBeFocused();
  await shots(page, 'P09', 'review-choice');
  const saved = graded(page);
  await card.getByRole('button', { name: 'eight' }).click();
  await saved;
  await expect(page.getByTestId('feedback')).toContainText('! Correct!');
});
