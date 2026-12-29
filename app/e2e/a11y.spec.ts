import { test, expect, waitForHydration } from './helpers/test';
import type { Page } from '@playwright/test';
import { ADMIN_EMAIL } from './helpers/admin';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

async function expectPhoneReflow(page: Page) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
}

// scripts/verify.sh runs every test tagged @a11y as its own step.
const screens: Record<string, string> = { '/': 'home', '/learn/a1-smoke-test': 'lesson' };
// The [area=unbuilt] fallback is shadowed by a concrete page for every current destination.
const publicPages = [
  '/', '/about', '/credits', '/help', '/more', '/offline', '/login', '/login/recovery', '/signup', '/forgot',
  '/learn', '/learn/a1-smoke-test', '/learn/a1-alphabet', '/placement', '/dictionary', '/dictionary/ház',
  '/conjugate?q=olvas', '/grammar', '/grammar/past-tense', '/read', '/practice', '/exams', '/exams/about/ecl', '/exams/sample-how-it-works'
];

for (const path of publicPages) {
  test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page).toHaveURL(path);
    await expectNoA11yViolations(page);
    if (path === '/help') {
      await page.setViewportSize({ width: 390, height: 844 });
      const link = page.locator('main p a[href="/learn"]').first();
      await expect(link).toBeVisible();
      expect(await link.evaluate((a) => a.getBoundingClientRect().height)).toBeLessThan(44);
      for (const target of [page.locator('nav[aria-label="Main"]:visible a').first(), page.locator('header button:visible').first()]) {
        await expect(target).toBeVisible();
        const box = await target.boundingBox();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
      }
    }
    if (path === '/credits') await expectPhoneReflow(page);
    if (screens[path]) await shots(page, 'G01', screens[path]);
  });
}

test.describe('signed-in pages', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-a11y-${crypto.randomUUID()}@example.com` } });

  for (const path of [
    '/', '/tutor', '/exams/plan', '/progress', '/account', '/assess/a1-assessment', '/can-do', '/session', '/practice/drill-inessive',
    '/read/paste', '/read/story-reader-test', '/read/story-reader-test/dictation', '/read/story-reader-test/shadow',
    '/speak', '/speak/a1-coffee', '/write'
  ]) {
    test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200);
      await expect(page).toHaveURL(path);
      if (path === '/tutor') await expectPhoneReflow(page);
      await expectNoA11yViolations(page);
    });
  }

  test('exam section and result', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/exams/sample-how-it-works/run');
    for (const name of ['Start the exam', /^Start “Listening”/]) {
      await page.getByRole('button', { name }).press('Enter');
      await expect(page.getByRole('timer')).toBeVisible();
      await waitForHydration(page);
      await expectNoA11yViolations(page);
      const finish = page.getByRole('button', { name: 'Finish section' });
      await finish.press('Enter');
      await expect(page.getByRole('button', { name: 'Yes, finish this section' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(finish).toBeFocused();
      await finish.press('Enter');
      await page.getByRole('button', { name: 'Yes, finish this section' }).press('Enter');
    }
    await page.waitForURL(/\/results\//);
    await waitForHydration(page);
    await expectNoA11yViolations(page);
  });

  test('writing editor and marked result', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/write/b1-friend-advice');
    const box = page.getByLabel('Your text in Hungarian');
    await box.fill('Kedves Balázs! Örülök, hogy jössz. Májusban gyere, mert akkor szép az idő. Hozz kabátot! Üdv: Sam');
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Submit' }).press('Enter');
    await page.getByTestId('marked-text').getByRole('button').first().press('Space');
    await expect(page.getByTestId('correction')).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test('/review has no serious accessibility violations, on either side of the card', { tag: '@a11y' }, async ({ page, request, baseURL }) => {
    // A phrase always flips. A vocabulary card may become a sentence gap with the full dictionary.
    const added = await request.post('/read/story-ending-test/review', {
      headers: { Origin: baseURL! },
      data: { cardId: 'phrase:story-ending-test:1' }
    });
    expect(added.ok()).toBe(true);
    await page.goto('/review');
    const card = page.getByRole('button', { name: 'flip review card' });
    await expect(card).toContainText('tap to reveal');
    await expectNoA11yViolations(page);
    await card.press('Space');
    await expect(page.getByRole('button', { name: 'Knew it' })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Knew it' }).press('Enter');
    await expect(card.or(page.getByTestId('review-done'))).toBeFocused();
  });
});

test.describe('admin pages', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL } });

  for (const path of ['/admin/ai', '/admin/stats', '/admin/reviews', '/admin/reviewers', '/review-queue']) {
    test(path, { tag: '@a11y' }, async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200);
      await expect(page).toHaveURL(path);
      if (path === '/admin/reviews') await expectPhoneReflow(page);
      await expectNoA11yViolations(page);
    });
  }

  // One open row on each page, so that their buttons and fields are checked too.
  test('/admin/feedback has no serious accessibility violations', { tag: '@a11y' }, async ({ page, request }) => {
    const res = await request.post('/api/feedback', {
      // a new learner on every run: one account may send five an hour
      headers: { 'X-Forwarded-User': `e2e-a11y-feedback-${crypto.randomUUID()}@example.com` },
      data: { lessonId: 'a1-smoke-test', message: 'Accessibility test suggestion.' }
    });
    expect(res.ok()).toBeTruthy();
    await page.goto('/admin/feedback');
    await expectPhoneReflow(page);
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

test('unknown address', { tag: '@a11y' }, async ({ page }) => {
  expect((await page.goto('/no-such-page'))?.status()).toBe(404);
  await expectNoA11yViolations(page);
});

test('set a password after recovery', { tag: '@a11y' }, async ({ page, context }) => {
  const address = `e2e-recover-${crypto.randomUUID()}@example.com`;
  const password = crypto.randomUUID();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create an account' }).press('Enter');
  await page.waitForURL('**/learn');
  await page.goto('/account');
  if (await page.getByTestId('confirm').isVisible()) {
    await page.getByLabel('Current password').fill(password);
    await page.getByRole('button', { name: 'Confirm' }).press('Enter');
  }
  await page.getByRole('button', { name: 'Create recovery codes' }).press('Enter');
  const code = await page.getByTestId('recovery-codes').getByRole('listitem').first().innerText();
  await context.clearCookies();
  await page.goto('/login/recovery');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Recovery code').fill(code);
  await page.getByRole('button', { name: 'Continue' }).press('Enter');
  await page.waitForURL('**/account/password');
  await waitForHydration(page);
  await expectNoA11yViolations(page);
});

test('keyboard feedback, tile focus and closing the suggestion form', { tag: '@a11y' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/learn/a1-smoke-test');
  const fill = page.locator('[data-exercise-type="fill_blank"]');
  const verdict = fill.locator('[aria-live="polite"]').first();
  await expect(verdict).toBeEmpty();
  await fill.getByLabel('answer').press('Enter');
  await expect(verdict).toContainText('Not quite');
  await expect(fill.getByTestId('feedback')).toHaveCSS('animation-name', 'none');
  await fill.getByRole('button', { name: 'Show answer' }).press('Space');
  await expect(fill.locator('[aria-live][lang="hu"]')).not.toBeEmpty();
  const tiles = page.getByRole('group', { name: 'word tiles' }).getByRole('button');
  for (let count = await tiles.count(); count; count--) await tiles.first().press('Space');
  await expect(page.locator('[data-exercise-type="sentence_build"]').getByRole('button', { name: 'Check' })).toBeFocused();
  const suggest = page.getByRole('button', { name: /Suggest a correction/ });
  await suggest.press('Enter');
  await expect(page.getByRole('textbox', { name: /What's wrong/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(suggest).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await shots(page, 'X07', 'lesson', fill);
});
