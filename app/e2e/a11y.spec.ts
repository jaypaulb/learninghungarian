import { test, expect } from './helpers/test';
import { FLIP_EXERCISE } from './helpers/review';
import { ADMIN_EMAIL } from './helpers/admin';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// scripts/verify.sh runs every test tagged @a11y as its own step.
const screens: Record<string, string> = { '/': 'home', '/learn/a1-smoke-test': 'lesson' };
for (const path of ['/', '/learn', '/learn/a1-smoke-test', '/login']) {
  test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
    await page.goto(path);
    await expectNoA11yViolations(page);
    if (screens[path]) await shots(page, 'G01', screens[path]);
  });
}

test.describe('signed-in pages', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-a11y-${crypto.randomUUID()}@example.com` } });

  for (const path of ['/tutor', '/account', '/assess/a1-assessment']) {
    test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
      await page.goto(path);
      await expectNoA11yViolations(page);
    });
  }

  test('/review has no serious accessibility violations, on either side of the card', { tag: '@a11y' }, async ({ page, request, baseURL }) => {
    await request.post('/api/attempts', {
      headers: { Origin: baseURL! },
      data: { exerciseId: FLIP_EXERCISE, result: 'wrong' }
    });
    await page.goto('/review');
    const card = page.getByRole('button', { name: 'flip review card' });
    await expect(card).toContainText('tap to reveal');
    await expectNoA11yViolations(page);
    await card.click();
    await expect(page.getByRole('button', { name: 'Knew it' })).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

test.describe('admin pages', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL } });

  // One open row on each page, so that their buttons and fields are checked too.
  test('/admin/feedback has no serious accessibility violations', { tag: '@a11y' }, async ({ page, request }) => {
    const res = await request.post('/api/feedback', {
      // a new learner on every run: one account may send five an hour
      headers: { 'X-Forwarded-User': `e2e-a11y-feedback-${crypto.randomUUID()}@example.com` },
      data: { lessonId: 'a1-smoke-test', message: 'Accessibility test suggestion.' }
    });
    expect(res.ok()).toBeTruthy();
    await page.goto('/admin/feedback');
    await expect(page.getByRole('button', { name: 'Accept' }).first()).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('/admin/resets has no serious accessibility violations', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/forgot');
    await page.getByLabel('Email').fill(`e2e-a11y-reset-${crypto.randomUUID()}@example.com`);
    await page.getByRole('button', { name: 'Ask for a new password' }).click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible();
    await page.goto('/admin/resets');
    await expect(page.getByRole('button', { name: 'New password' }).first()).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
