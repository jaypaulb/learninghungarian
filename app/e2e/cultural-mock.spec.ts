import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { parse } from 'yaml';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const read = (file: string) => parse(readFileSync(`content/${file}.yaml`, 'utf8'));
const MOCK = '/exams/cultural-mock-1';
const questionsOf = (exam: string) =>
  read(`exams/${exam}/mock-1`).sections[0].fromBank.map((id: string) =>
    read(`${exam}/${id.slice(0, -3)}`).questions.find((q: { id: string }) => q.id === id)
  );
const QUESTIONS = questionsOf('cultural');
/** An explanation as the page shows it, without the marks of its Hungarian. */
const shown = (text: string) => text.replaceAll('`', '');
const worth = (points: number, questions = QUESTIONS) => questions.filter((q: { points: number }) => q.points === points);

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-mock-${crypto.randomUUID()}@example.com` }));

async function answer(page: Page, { id, type, payload }: (typeof QUESTIONS)[number]) {
  const box = page.locator(`[data-item="${id}"]`);
  if (type === 'mcq') await box.getByRole('radio', { name: payload.options[payload.correctIndex], exact: true }).check();
  else if (type === 'dropdown') await box.getByRole('combobox').selectOption({ label: payload.correct });
  else if (type === 'fill_blank') await box.getByRole('textbox').fill(payload.answer);
  else for (const [left, right] of payload.pairs) await box.getByRole('combobox').nth(left).selectOption({ label: payload.right[right] });
}
async function start(page: Page, mock = MOCK) {
  await page.goto(`${mock}/run`);
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Befejezem a vizsgát' }).click();
  await page.getByRole('button', { name: 'Igen, befejezem' }).click();
  await page.waitForURL(/\/results\//);
}

/** The text of the page inside `main`, also what only a screen reader says. The site's own frame around it stays in English. */
async function expectOnlyHungarian(page: Page) {
  const texts = await page.locator('main').evaluate((main) => [
    main.textContent ?? '',
    ...[...main.querySelectorAll('*')].flatMap((e) => ['aria-label', 'aria-description', 'title', 'alt', 'placeholder'].flatMap((a) => e.getAttribute(a) ?? []))
  ]);
  for (const text of texts)
    expect(text).not.toMatch(/\b(the|this|you|your|and|of|for|with|not|was|were|exam|mock|questions?|points?|answers?|choose|sections?|finish|left|time|late|minutes?|saved?|about|loading|keep|yes)\b/i);
}

test('a mock is sat in Hungarian without feedback, and 16 of 30 points pass', { tag: '@a11y' }, async ({ page }) => {
  await start(page);
  await expect(page.locator('[data-item]')).toHaveCount(12);
  await expect(page.getByTestId('clock')).toHaveText(/^(60:00|59:\d\d)$/);
  for (const question of [...worth(3).slice(0, 4), ...worth(2).slice(0, 2)]) await answer(page, question);

  // Nothing in English, and nothing that gives an answer away: not on the page and not in what it was sent.
  await expect(page.getByTestId('feedback')).toHaveCount(0);
  await expect(page).toHaveTitle('Kulturális ismereti próbavizsga · Magyarul');
  await expectOnlyHungarian(page);
  const sent = await page.content();
  for (const q of QUESTIONS) for (const text of [q.payload.translation, q.explanation, shown(q.explanation)]) expect(sent).not.toContain(text);
  await expectNoA11yViolations(page);
  await shots(page, 'E03', 'mock');

  await page.goto(`${MOCK}/run?late`);
  await expect(page.locator('main').getByRole('alert')).toContainText('a vizsga lezárása után');
  await expectOnlyHungarian(page);
  await waitForHydration(page);

  await finish(page);
  await expect(page.locator('[data-section="questions"]')).toContainText('16 of 30 points');
  await expect(page.locator('[data-verdict="pass"]')).toContainText('Passed');
  await expect(page.locator('main')).toContainText(shown(QUESTIONS[0].explanation));
  // Quoted Hungarian in an explanation is marked as such, and the marks are not shown.
  const quoted = QUESTIONS.find((q) => q.explanation.includes('`'))!;
  const review = page.locator(`[data-review="${quoted.id}"]`);
  await expect(review.locator('p span[lang="hu"]')).toHaveText(quoted.explanation.split('`').filter((_, i) => i % 2));
  await expect(review).not.toContainText('`');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'E03', 'mock-result');
});

test('15 of 30 points do not pass', async ({ page }) => {
  await start(page);
  for (const question of worth(3).slice(0, 5)) await answer(page, question);
  await finish(page);
  await expect(page.locator('[data-section="questions"]')).toContainText('15 of 30 points');
  await expect(page.locator('[data-verdict="pass"]')).toContainText('Not passed yet');
});

test('a citizenship mock is sat in Hungarian, and 27 of 45 points pass', { tag: '@a11y' }, async ({ page }) => {
  const questions = questionsOf('citizenship');
  await start(page, '/exams/citizenship-mock-1');
  await expect(page.locator('[data-item]')).toHaveCount(18);
  for (const question of [...worth(3, questions).slice(0, 5), ...worth(2, questions).slice(0, 6)]) await answer(page, question);
  await expect(page).toHaveTitle('Alkotmányos alapismeretek próbavizsga · Magyarul');
  await expectOnlyHungarian(page);
  const sent = await page.content();
  for (const q of questions) for (const text of [q.payload.translation, q.explanation, shown(q.explanation)]) expect(sent).not.toContain(text);
  await expectNoA11yViolations(page);
  await shots(page, 'Z08', 'mock');

  await finish(page);
  await expect(page.locator('[data-section="questions"]')).toContainText('27 of 45 points');
  await expect(page.locator('[data-verdict="pass"]')).toContainText('Passed');
  await expectNoA11yViolations(page);
  await shots(page, 'Z08', 'mock-result');
});
