import { test, expect } from './helpers/test';

test.describe.configure({ mode: 'serial' });
test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-momentum-${crypto.randomUUID()}@example.com` } });

test('fresh learner gets the Kezdjük start hero', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByTestId('momentum');
  await expect(hero).toContainText('Kezdjük');
  await expect(hero).toContainText('lessons done');
  // the first published A1 lesson; the draft fixture before it never reaches a learner
  await expect(page.getByTestId('continue')).toHaveAttribute('href', '/learn/a1-alphabet?from=next');
});

test('progress in a draft lesson is not resumed', async ({ page, request }) => {
  await request.post('/api/attempts', { data: { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' } });
  await page.goto('/');
  await expect(page.getByTestId('continue')).toHaveAttribute('href', '/learn/a1-alphabet?from=next');
  await expect(page.getByTestId('momentum')).toContainText('Kezdjük');
  // wrong answer scheduled an SRS item due now
  await expect(page.getByTestId('momentum')).toContainText('due for review');
});

test('after an attempt the hero flips to Continue, also when a draft was opened later', async ({ page, request }) => {
  await request.post('/api/attempts', { data: { exerciseId: 'a1-greetings-ex1', result: 'wrong' } });
  await request.post('/api/attempts', { data: { exerciseId: 'a1-smoke-test-ex2', result: 'wrong' } });
  await page.goto('/');
  await expect(page.getByTestId('momentum')).toContainText('Continue where you left off');
  await expect(page.getByTestId('continue')).toHaveAttribute('href', '/learn/a1-greetings?from=next');
});
