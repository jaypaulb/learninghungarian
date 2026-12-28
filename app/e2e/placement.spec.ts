import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { expectWithinBudget } from './helpers/perf';
import type { Page } from '@playwright/test';

type Item = { id: string; type: string; payload: { options?: string[]; correct?: string; correctIndex?: number; answer?: string } };
const items: Item[] = parse(readFileSync(new URL('../content/placement.yaml', import.meta.url), 'utf8')).items;

async function answerRight(page: Page) {
  const exercise = page.locator('[data-exercise-id]');
  const id = await exercise.getAttribute('data-exercise-id');
  const { type, payload } = items.find((i) => i.id === id)!;
  if (type === 'mcq') await exercise.getByRole('button', { name: payload.options![payload.correctIndex!], exact: true }).click();
  else if (type === 'dropdown') await exercise.getByRole('combobox').selectOption(payload.correct!);
  else {
    await exercise.getByRole('textbox').fill(payload.answer!);
    await exercise.getByRole('button', { name: 'Check' }).click();
  }
  await page.getByRole('button', { name: 'Next' }).click();
}

const dontKnow = (page: Page) => page.getByRole('button', { name: 'I don’t know' }).click();

test('a visitor takes a short run and the result stays in the browser', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Take the placement test' }).click();
  await expect(page.getByRole('heading', { name: 'Placement test' })).toBeVisible();
  await page.getByRole('button', { name: 'Start the test' }).click();
  await expect(page.getByRole('heading', { name: 'Question 1' })).toBeFocused();
  await shots(page, 'P15', 'test');
  for (let i = 0; i < 6; i++) await dontKnow(page);
  await expect(page.getByRole('heading', { name: 'You can start at A1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start the first A1 lesson' })).toHaveAttribute('href', '/learn/a1-alphabet');
  await expect(page.getByRole('link', { name: 'Too hard?' })).toHaveCount(0);
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByTestId('placement-previous')).toContainText('A1');
});

test.describe('signed in', () => {
  const email = `e2e-placement-${crypto.randomUUID()}@example.com`;
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': email } });

  test('the result is saved and no lesson is ticked off', async ({ page }) => {
    await page.goto('/placement');
    await page.getByRole('button', { name: 'Start the test' }).click();
    // A2 passed, B1 failed: start at A2.
    for (let i = 0; i < 3; i++) await answerRight(page);
    const saved = page.waitForResponse('**/api/placement');
    for (let i = 0; i < 3; i++) await dontKnow(page);
    expect((await saved).ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'You can start at A2' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Too hard? Start at A1' })).toBeVisible();
    await shots(page, 'P15', 'result');
    await page.reload();
    await waitForHydration(page);
    await expect(page.getByTestId('placement-previous')).toContainText('A2');
    await page.goto('/learn');
    await expect(page.locator('progress').first()).toHaveAttribute('value', '0');
  });

  test('a can-do tick is kept', async ({ page }) => {
    await page.goto('/can-do');
    const box = page.getByRole('checkbox', { name: 'I can order food and ask for the bill.' });
    const saved = page.waitForResponse('**/api/can-do');
    await box.check();
    expect((await saved).ok()).toBeTruthy();
    await page.reload();
    await waitForHydration(page);
    await expect(box).toBeChecked();
    await page.evaluate(() => window.scrollTo(0, 0));
    await shots(page, 'P15', 'can-do');
  });

  test('two quick ticks are both kept', async ({ page }) => {
    await page.goto('/can-do');
    const boxes = ['I can say who is in my family.', 'I can ask what something costs and pay for it.'].map((name) =>
      page.getByRole('checkbox', { name })
    );
    let saved = 0;
    page.on('response', (r) => void (r.url().endsWith('/api/can-do') && r.ok() && saved++));
    for (const box of boxes) await box.check();
    await expect.poll(() => saved).toBe(2);
    await page.reload();
    await waitForHydration(page);
    for (const box of boxes) await expect(box).toBeChecked();
  });

  test('bad input is refused', async ({ request, baseURL }) => {
    const headers = { Origin: baseURL! };
    expect((await request.post('/api/placement', { headers, data: { level: 'C9' } })).status()).toBe(400);
    expect((await request.post('/api/can-do', { headers, data: { id: 'nope', done: true } })).status()).toBe(400);
  });

  test('the test and the can-do list are accessible', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/placement');
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Start the test' }).click();
    await expectNoA11yViolations(page);
    for (let i = 0; i < 6; i++) await dontKnow(page);
    await expectNoA11yViolations(page);
    await page.goto('/can-do');
    await expectNoA11yViolations(page);
  });
});

test.describe('signed in, the result is too hard', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-placement-below-${crypto.randomUUID()}@example.com` } });

  test('the level below, once chosen, is the starting point', async ({ page }) => {
    await page.goto('/placement');
    await page.getByRole('button', { name: 'Start the test' }).click();
    for (let i = 0; i < 3; i++) await answerRight(page);
    const first = page.waitForResponse('**/api/placement');
    for (let i = 0; i < 3; i++) await dontKnow(page);
    expect((await first).ok()).toBeTruthy();
    const chosen = page.waitForResponse((r) => r.url().endsWith('/api/placement') && r.request().postDataJSON()?.level === 'A1');
    await page.getByRole('link', { name: 'Too hard? Start at A1' }).click();
    expect((await chosen).ok()).toBeTruthy();
    await page.waitForURL('**/learn/a1-alphabet');
    await page.goto('/placement');
    await expect(page.getByTestId('placement-previous')).toContainText('A1');
  });
});

test('a visitor sees the can-do list without checkboxes', async ({ page, request, baseURL }) => {
  await page.goto('/can-do');
  await expect(page.getByRole('heading', { name: 'B2', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const res = await request.post('/api/can-do', { headers: { Origin: baseURL! }, data: { id: 'a1-greet', done: true } });
  expect(res.status()).toBe(401);
});

test('the two pages are in the sitemap and within the budget', async ({ page, request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const path of ['/placement', '/can-do']) {
    expect(sitemap).toContain(`${path}</loc>`);
    await page.goto(path);
    await expectWithinBudget(page);
  }
});
