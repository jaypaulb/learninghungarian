import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-explain-${crypto.randomUUID()}@example.com` } });

const LESSON = '/learn/a1-greetings';
const exercise = (page: Page) => page.locator('[data-exercise-id="a1-greetings-ex3"]');

async function answer(page: Page, text: string) {
  await exercise(page).getByLabel('answer').fill(text);
  await exercise(page).getByRole('button', { name: 'Check' }).click();
}

test('a wrong answer can be explained, and followed up with the tutor', async ({ page }) => {
  await page.goto(LESSON);
  const button = exercise(page).getByRole('button', { name: 'Explain this' });
  await expect(exercise(page).getByLabel('answer')).toBeVisible();
  await expect(button).toBeHidden(); // nothing is answered yet

  await answer(page, 'Bocsánat');
  await expect(exercise(page).getByTestId('feedback')).toContainText('Correct!');
  await expect(button).toBeHidden();

  await answer(page, 'Bocsanat');
  await button.click();
  const panel = exercise(page).getByTestId('explanation');
  await expect(panel).toContainText('job=explain_mistake');
  await expect(panel).toContainText('Expected answer: Bocsánat');
  await expect(panel).toContainText('accents wrong or missing');

  await panel.getByRole('link', { name: 'Ask a follow-up' }).click();
  await expect(page).toHaveURL(/\/tutor$/);
  const log = page.getByTestId('chat-log');
  await expect(log).toContainText('job=explain_mistake');
  // Handed over in memory: nothing of it is left in the browser's history.
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('MOCK_REPLY');
  await page.getByLabel('message').fill('Why?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(log).toContainText('MOCK_TUTOR_REPLY: Why?');

  await page.goBack();
  await expect(exercise(page)).toBeVisible();
  await expect(page.getByTestId('chat-log')).toHaveCount(0);
  await page.goForward();
  await expect(page.getByTestId('chat-log')).not.toContainText('job=explain_mistake');
});

// The pictures use a written stand-in: no real model is called, and the mock's reply is test data.
const SAMPLE =
  'The accent is missing: you wrote “Bocsanat”.\n\nCorrect: “Bocsánat” (sorry).\n\nRule: a and á are different letters in Hungarian, so the accent is part of the spelling.\n\nAnother example: “Köszönöm” (thank you) needs all three ö letters.';

test('the panel, and the panel when the tutor cannot answer', { tag: '@a11y' }, async ({ page }) => {
  let reply = { status: 200, json: { explanation: SAMPLE, followUp: true } as object };
  await page.route('**/api/tutor/explain', (route) => route.fulfill(reply));
  const panel = exercise(page).getByTestId('explanation');
  const open = async () => {
    await page.goto(LESSON);
    await answer(page, 'Bocsanat');
    await exercise(page).getByRole('button', { name: 'Explain this' }).click();
  };

  await open();
  await expect(panel).toContainText('Ask a follow-up');
  await expectNoA11yViolations(page);
  await shots(page, 'S02', 'explain', panel);
  for (const width of [390, 1280])
    copyFileSync(
      fileURLToPath(new URL(`../../docs/screens/S02/explain-${width}.png`, import.meta.url)),
      fileURLToPath(new URL(`../src/routes/help/screens/explain-${width}.png`, import.meta.url))
    );

  reply = { status: 503, json: { error: 'ai_unavailable' } };
  await open();
  await expect(panel).toHaveText('The tutor is unavailable right now.');
  await expectNoA11yViolations(page);
  await shots(page, 'S02', 'unavailable', panel);
});

test('with no model for explanations there is no button', async ({ page }) => {
  const site = await startApp({ AI_ROUTES: '{"explain_mistake":"none"}' });
  try {
    await page.goto(site.url + LESSON);
    await answer(page, 'Bocsanat');
    await expect(exercise(page).getByTestId('feedback')).toContainText('accents');
    await expect(exercise(page).getByRole('button', { name: 'Explain this' })).toHaveCount(0);
    await shots(page, 'S02', 'switched-off', exercise(page));
  } finally {
    site.app.kill();
  }
});

test.describe('a visitor', () => {
  test.use({ extraHTTPHeaders: {} });
  test('gets no button, and the address refuses them', async ({ page }) => {
    await page.goto(LESSON);
    await answer(page, 'Bocsanat');
    await expect(exercise(page).getByTestId('feedback')).toContainText('accents');
    await expect(exercise(page).getByRole('button', { name: 'Explain this' })).toHaveCount(0);
    const res = await page.request.post('/api/tutor/explain', { data: { exerciseId: 'a1-greetings-ex3', answer: 'x', result: 'wrong' } });
    expect(res.status()).toBe(401);
  });
});
