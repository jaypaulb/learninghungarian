// The writing lab. With the mock AI on the test stack; with the AI off, as on the live site, on a
// copy of the app of its own, which also takes the manual's picture.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { sameDay } from './helpers/fixed-date';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';

const TASK = '/write/b1-friend-advice';
const TEXT = 'Kedves Balázs! Örülök, hogy jössz. Májusban gyere, mert akkor szép az idő. Hozz kabátot! Üdv: Sam';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-writing-${Date.now()}-${Math.random()}@example.com` } });

async function write(page: Page) {
  await page.getByLabel('Your text in Hungarian').fill(TEXT);
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.waitForURL(/\/write\/b1-friend-advice\/[0-9a-f-]{36}$/);
}

test('a text is written, sent and marked', async ({ page }) => {
  await page.goto('/write');
  await page.getByRole('link', { name: /Magyar|friend wants to visit/ }).click();
  await page.waitForURL(`**${TASK}`);
  const box = page.getByLabel('Your text in Hungarian');
  await expect(box).toHaveAttribute('spellcheck', 'false');
  await box.fill('Szia Bal');
  await page.getByRole('button', { name: 'á', exact: true }).click();
  await expect(box).toHaveValue('Szia Balá');
  await expect(page.getByTestId('word-count')).toContainText('2 words · 88 more to reach the target');
  await box.fill(TEXT);
  await shots(page, 'S05', 'editor', box);
  await expectNoA11yViolations(page);
  await write(page);

  await expect(page.getByText('Feedback is written by an AI model and can be wrong')).toBeVisible();
  const marked = page.getByTestId('marked-text').getByRole('button', { name: 'Kedves' });
  await marked.click();
  await expect(page.getByTestId('correction')).toContainText('Kedves!');
  // The mock also quotes words that are not in the text: that correction is dropped.
  await expect(page.getByText('All corrections (1)')).toBeVisible();
  await expect(page.getByTestId('praise')).toContainText('MOCK_PRAISE');
  await expect(page.getByTestId('scores').locator('dt')).toHaveCount(5);
  await expect(page.getByTestId('scores')).toContainText('not an official mark');
  await shots(page, 'S05', 'result', page.getByTestId('correction'));
  await shots(page, 'S05', 'result-scores', page.getByTestId('scores'));

  await page.getByRole('button', { name: /Suggest a correction/ }).click();
  await page.getByLabel("What's wrong, or what could be better?").fill('The score looks wrong.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('feedback-sent')).toBeVisible();

  await page.goto('/write');
  await expect(page.getByTestId('my-writing').getByRole('link')).toHaveCount(1);
});

sameDay('the sixth text of a day is refused and stays on the page', async ({ page }) => {
  // Its own account: the limit counts everything an account sent today.
  const headers = { 'X-Forwarded-User': `e2e-writing-limit-${crypto.randomUUID()}@example.com` };
  await page.setExtraHTTPHeaders(headers);
  await page.goto(TASK);
  const send = () =>
    page.request.post('/api/writing', { headers, data: { promptId: 'b1-friend-advice', text: TEXT, eventId: crypto.randomUUID() } });
  for (let i = 0; i < 4; i++) expect((await send()).status()).toBe(200);
  await page.getByLabel('Your text in Hungarian').fill(TEXT);
  expect((await send()).status()).toBe(200);
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByRole('alert')).toContainText('which is the limit');
  await expect(page.getByLabel('Your text in Hungarian')).toHaveValue(TEXT);
});

test('the writing pages are accessible', { tag: '@a11y' }, async ({ page }) => {
  for (const path of ['/write', TASK]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  await write(page);
  await page.getByTestId('marked-text').getByRole('button').first().click();
  await expectNoA11yViolations(page);
});

test.describe('with the AI off', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp({ AI_ROUTES: '{"writing_feedback":"none"}' })));
  test.afterAll(() => void site?.app.kill());

  test('a text is saved and can be checked by hand, and the manual shows it', async ({ page }) => {
    await page.goto(site.url + TASK);
    await waitForHydration(page);
    await expect(page.getByTestId('writing-ai-off')).toBeVisible();
    await page.getByLabel('Your text in Hungarian').fill(TEXT);
    await shots(page, 'S05', 'editor-ai-off');
    await write(page);
    await waitForHydration(page);
    await expect(page.getByTestId('not-marked')).toContainText('switched off');
    await expect(page.getByTestId('scores')).toHaveCount(0);
    await expect(page.getByTestId('self-check').getByRole('checkbox')).toHaveCount(10); // 4 points, length, 5 criteria
    await expect(page.getByTestId('model-answer')).toContainText('Kedves Balázs');
    await shots(page, 'S05', 'result-ai-off', page.getByTestId('self-check'));
    await expectNoA11yViolations(page);
    for (const width of [390, 1280]) {
      const file = `result-ai-off-${width}.png`;
      copyFileSync(
        fileURLToPath(new URL(`../../docs/screens/S05/${file}`, import.meta.url)),
        fileURLToPath(new URL(`../src/routes/help/screens/write-${width}.png`, import.meta.url))
      );
    }
    await page.goto(`${site.url}/help`);
    await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible();
  });
});
