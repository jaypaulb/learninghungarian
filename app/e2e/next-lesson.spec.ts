import pg from 'pg';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// A new address on every run: the database keeps what earlier runs did.
const account = () => {
  const email = `e2e-placed-${crypto.randomUUID()}@example.com`;
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': email } });
  return email;
};

test.describe('at the end of a lesson', () => {
  account();

  test('a learner placed at B1 goes from the end of a lesson to the next B1 lesson', async ({ page }) => {
    expect((await page.request.post('/api/placement', { data: { level: 'B1' } })).ok()).toBeTruthy();
    await page.goto('/learn');
    const links = page.locator('section#B1 a[href^="/learn/"]');
    const [first, second] = [(await links.nth(0).getAttribute('href'))!, (await links.nth(1).getAttribute('href'))!];

    await page.goto('/');
    await expect(page.getByTestId('continue')).toHaveAttribute('href', `${first}?from=next`);
    await page.getByTestId('continue').click();
    await page.waitForURL(`**${first}?from=next`);
    await expect(page.locator('[data-exercise-id]').first()).toBeVisible();
    for (const exercise of await page.locator('[data-exercise-id]').all()) {
      const exerciseId = await exercise.getAttribute('data-exercise-id');
      expect((await page.request.post('/api/attempts', { data: { exerciseId, result: 'correct' } })).ok()).toBeTruthy();
    }

    await page.goto(first);
    await expect(page.getByTestId('next-lesson')).toHaveAttribute('href', second);
    await page.goto('/');
    await expect(page.getByTestId('continue')).toHaveAttribute('href', `${second}?from=next`);
  });
});

test.describe('at the end of the course', () => {
  const email = account();

  test('a placed learner is told when everything from their level on is finished', { tag: '@a11y' }, async ({ page }) => {
    expect((await page.request.post('/api/placement', { data: { level: 'B1' } })).ok()).toBeTruthy();
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    await db.query(
      `INSERT INTO lesson_progress (user_id, lesson_id, status)
       SELECT u.id, l.id, 'completed' FROM users u, lessons l JOIN modules m ON m.id = l.module_id
       WHERE u.email = $1 AND m.tier >= 'B1'`,
      [email]
    );
    await db.end();

    await page.goto('/');
    await expect(page.getByTestId('momentum')).toContainText('Every lesson from B1 on completed.');
    await expect(page.getByTestId('card-lesson')).toHaveCount(0);
    await shots(page, 'placed-next-lesson', 'all-done', page.getByTestId('momentum'));
    await expectNoA11yViolations(page);
  });
});
