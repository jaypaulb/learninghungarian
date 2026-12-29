import type { Locator } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { shots } from './helpers/screens';

test('device changes apply until a choice, which survives navigation and sign-in', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const menu = page.getByRole('combobox', { name: 'Theme' });
  const scheme = (value: string) => expect(page.locator('html')).toHaveCSS('color-scheme', value);
  await expect(menu).toHaveValue('device');
  await scheme('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await scheme('light');
  await menu.selectOption('dark');
  await scheme('dark');
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `theme-${crypto.randomUUID()}@example.com` });
  await page.goto('/learn');
  await expect(menu).toHaveValue('dark');
  await scheme('dark');
  await menu.selectOption('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await scheme('light');
  await menu.selectOption('device');
  await scheme('dark');
  await page.goto('/');
  await expect(menu).toHaveValue('device');
  await scheme('dark');
});

const pages = {
  home: '/',
  learn: '/learn',
  lesson: '/learn/a1-alphabet',
  practice: '/practice',
  grammar: '/grammar',
  dictionary: '/dictionary',
  story: '/read/story-picture-test',
  login: '/login',
  offline: '/offline',
  more: '/more',
  changelog: '/changelog',
  help: '/help',
  credits: '/credits',
  backups: '/about',
  downloads: '/data',
  anki: '/data/anki',
  recommendations: '/learn/a1-accusative',
  quiz: '/exams/cultural-knowledge/symbols/quiz',
  culture: '/exams/cultural-knowledge/symbols',
  error: '/learn/no-such-lesson',
  assessment: '/assess/a1-assessment',
  review: '/review',
  tutor: '/tutor',
  account: '/account',
  feedback: '/admin/feedback',
  speaking: '/speak/a1-coffee',
  planner: '/exams/plan',
  exam: '/exams/sample-how-it-works',
  questions: '/exams/sample-how-it-works/run',
  oral: '/exams/sample-speaking/run'
};

for (const [name, path] of Object.entries(pages)) {
  test(`theme on ${path}`, { tag: '@a11y' }, async ({ page }) => {
    const runningExam = path.endsWith('/run');
    if (runningExam || ['assessment', 'review', 'tutor', 'account', 'speaking', 'planner', 'feedback'].includes(name)) {
      const user = name === 'feedback' ? ADMIN_EMAIL : `theme-${crypto.randomUUID()}@example.com`;
      await page.setExtraHTTPHeaders({ 'X-Forwarded-User': user });
    }
    await page.goto(path);
    if (runningExam) {
      await page.getByRole('button', { name: 'Start the exam' }).click();
      await expect(page.getByTestId('clock')).toBeVisible();
      await waitForHydration(page);
    }
    await expect(page.locator('main h1')).toBeVisible();
    if (name === 'quiz') {
      const question = page.locator('[data-question="symbols-01"]');
      await question.getByRole('radio').first().check();
      await question.getByRole('button', { name: 'Check' }).click();
      await expect(question.getByTestId('feedback').getByText(/Red stands for strength/).locator('span[lang="hu"]').first()).toBeVisible();
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectNoA11yViolations(page);
    // Keep test account addresses out of the public screenshots.
    if (name === 'account' || name === 'feedback') {
      await page.addStyleTag({ content: 'main dl > div:first-child dd, [data-testid="feedback-row"] > div:first-child > span:first-child { visibility: hidden }' });
    }
    const picture = page.locator('#s1 img');
    if (name === 'story') {
      await expect(page.locator('[data-story-player]')).toBeVisible();
      await picture.scrollIntoViewIfNeeded();
    }
    const centres: Record<string, Locator> = {
      story: picture,
      questions: page.getByLabel('Question 2: your answer'),
      oral: page.getByLabel('Your reply in Hungarian'),
      account: page.locator('main a[href="/about#backups"]'),
      backups: page.locator('#backups'),
      help: page.locator('#downloads'),
      recommendations: page.getByTestId('keep-going'),
      quiz: page.getByTestId('feedback')
    };
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveCSS('color-scheme', colorScheme);
      if (name === 'story') await expect(picture).toHaveCSS('filter', 'none');
      await shots(page, 'Z09', name + '-' + colorScheme, centres[name]);
    }
  });
}
