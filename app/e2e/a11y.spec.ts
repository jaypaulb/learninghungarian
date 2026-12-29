import { test, expect, waitForHydration } from './helpers/test';
import type { Page } from '@playwright/test';
import { FLIP_EXERCISE } from './helpers/review';
import { ADMIN_EMAIL } from './helpers/admin';
import { expectNoA11yViolations } from './helpers/a11y';
import { RUN_TEXT } from '../src/lib/exams/run-text';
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
  '/', '/about', '/changelog', '/data', '/data/anki', '/credits', '/help', '/more', '/offline', '/login', '/login/recovery', '/signup', '/forgot',
  '/learn', '/learn/a1-smoke-test', '/learn/a1-alphabet', '/learn/a1-accusative', '/placement', '/dictionary', '/dictionary/ház',
  '/conjugate?q=olvas', '/grammar', '/grammar/past-tense', '/read', '/practice', '/exams', '/exams/about/ecl', '/exams/sample-how-it-works',
  '/exams/cultural-knowledge'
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
    if (path === '/learn' || path === '/exams') {
      await page.setViewportSize({ width: 390, height: 844 });
      const link = page.locator(path === '/learn' ? 'main a[href^="/learn/"]' : 'main a[href="/exams/plan"]').first();
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await shots(page, 'X07', path.slice(1) + '-links', link);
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
    '/speak', '/speak/a1-coffee', '/write', '/exams/cultural-knowledge/symbols'
  ]) {
    test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200);
      await expect(page).toHaveURL(path);
      if (path === '/tutor') await expectPhoneReflow(page);
      if (path === '/exams/cultural-knowledge/symbols') {
        await expectPhoneReflow(page);
        const words = page.getByTestId('topic-words');
        expect(await words.locator('li p').evaluateAll((ps) => ps.every((p) => p.scrollWidth <= p.clientWidth))).toBe(true);
        await shots(page, 'X07', 'topic-words', words.locator('li').first());
      }
      await expectNoA11yViolations(page);
    });
  }

  test('cultural quiz with a translation and feedback', { tag: '@a11y' }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/exams/cultural-knowledge/symbols/quiz');
    const question = page.locator('[data-question]').first();
    const status = question.getByRole('status');
    await expect(status).toBeEmpty();
    await expect(status).toHaveAttribute('aria-atomic', 'true');
    await question.getByRole('radio').first().press('Space');
    await question.locator('summary').press('Enter');
    await question.getByRole('button', { name: 'Check' }).press('Space');
    await expect(status.getByTestId('feedback')).toHaveCSS('animation-name', 'none');
    await expect(status.getByText('Right answer:').locator('[lang="hu"]')).not.toBeEmpty();
    await expectPhoneReflow(page);
    await expectNoA11yViolations(page);
  });

  test('tap paragraphs and story notes', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/read/story-reader-test');
    await page.getByRole('button', { name: 'Tap for help' }).press('Space');
    await expect(page.getByTestId('tap').locator('p')).toHaveCount(7);
    await expect(page.getByTestId('tap').locator('p [id][lang="hu"]')).toHaveCount(10);
    await expect(page.getByRole('complementary', { name: 'Story notes' }).locator('strong[lang="hu"]')).not.toBeEmpty();
    await expectPhoneReflow(page);
    await expectNoA11yViolations(page);
  });

  test('cultural mock keeps the time warnings separate from the ticking clock', { tag: '@a11y' }, async ({ page }) => {
    const run = '/exams/cultural-mock-1/run';
    const hu = RUN_TEXT.hu;
    await page.clock.install();
    await page.goto(run);
    await page.getByRole('button', { name: 'Start the exam' }).press('Enter');
    const timer = page.getByRole('timer', { name: hu.timeLeft });
    await expect(timer).toBeVisible();
    await page.goto(run + '?late');
    await expect(page.locator('head title')).toHaveAttribute('lang', 'hu');
    for (const selector of ['header', 'footer', 'nav[aria-label="Main"]:visible']) {
      expect(await page.locator(selector).evaluate((e) => e.closest('[lang]')?.getAttribute('lang'))).toBe('en');
    }
    await expect(page.getByRole('main')).toHaveAttribute('lang', 'hu');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(hu.late);
    const warning = page.getByRole('main').getByRole('status');
    await expect(warning).toBeEmpty();
    expect(await timer.evaluate((e) => e.closest('[aria-live], [role=status]'))).toBeNull();
    await expectPhoneReflow(page);
    await expectNoA11yViolations(page);
    for (const [seconds, message] of [[295, hu.fiveMinutes], [55, hu.oneMinute]] as const) {
      const [m, s] = (await timer.innerText()).split(':').map(Number);
      await page.clock.fastForward((m * 60 + s - seconds) * 1000);
      await expect(warning).toHaveText(message);
    }
    await page.getByRole('radio').first().press('Space');
    await page.getByRole('button', { name: hu.finish }).press('Enter');
    await expect(page.getByRole('button', { name: hu.yesFinish })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/results\//);
    await waitForHydration(page);
    await expect(page.locator('[data-review] > p[lang="hu"]')).toHaveCount(12);
    await expect(page.locator('[data-review] dd[lang="hu"]')).toHaveCount(13);
    await expectNoA11yViolations(page);
  });

  test('ECL writing, speaking and confirmation by keyboard', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/exams/ecl-a2-paper-1/run');
    for (const [index, name] of ['Start the exam', /^Start “Writing”/, /^Start “Listening”/, /^Start “Speaking”/].entries()) {
      await page.getByRole('button', { name }).press('Enter');
      await expect(page.getByTestId('clock')).toBeVisible();
      await waitForHydration(page);
      if (index === 1) {
        await page.getByRole('group', { name: /letters for task 1/ }).getByRole('button').first().press('Space');
        await expect(page.getByLabel('Your text for task 1')).toBeFocused();
        await expectNoA11yViolations(page);
      }
      const finish = page.getByRole('button', { name: 'Finish section' });
      if (index === 3) {
        await page.getByRole('button', { name: /^Go on to stage 2/ }).press('Enter');
        await expect(page.getByRole('heading', { name: /^Stage 2/ })).toBeFocused();
        await expectPhoneReflow(page);
        await expectNoA11yViolations(page);
        await shots(page, 'X07', 'speaking-focus', page.locator('#stage'));
        await finish.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Shift+Tab');
        const record = page.getByRole('button', { name: /Speak your reply/ });
        await expect(record).toBeFocused();
        const clock = await page.getByTestId('clock').boundingBox();
        expect((await record.boundingBox())!.y).toBeGreaterThanOrEqual(clock!.y + clock!.height);
        await finish.press('Enter');
        await expect(page.getByRole('button', { name: 'Yes, finish this section' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(finish).toBeFocused();
      }
      await finish.press('Enter');
      await page.getByRole('button', { name: 'Yes, finish this section' }).press('Enter');
    }
    await page.waitForURL(/\/results\//);
    await expect(page.locator('[data-section="writing"]')).toHaveAttribute('aria-live', 'polite');
  });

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
    const added = await request.post('/api/attempts', {
      headers: { Origin: baseURL! },
      data: { exerciseId: FLIP_EXERCISE, result: 'wrong' }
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
