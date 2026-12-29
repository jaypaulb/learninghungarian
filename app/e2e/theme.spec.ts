import { writeFileSync } from 'node:fs';
import { startApp } from './helpers/app';
import { WITH_LANGUAGES } from './helpers/languages';
import { fakePron, recordSentence, sayItDrill, sayWord } from './helpers/say-it';
import { FLIP_EXERCISE } from './helpers/review';
import type { Locator, Page } from '@playwright/test';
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
  advanced: '/learn#C1',
  linking: '/learn/c1-linking-like-a-writer',
  along: '/read/story-reader-test',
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
  citizenship: '/exams/citizenship',
  europe: '/exams/citizenship/europe/quiz',
  reader: '/read/story-ket-tanacs',
  mock: '/exams/citizenship-mock-1/run',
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
    if (name === 'quiz' || name === 'europe') {
      const question = page.locator(name === 'quiz' ? '[data-question="symbols-01"]' : '[data-question="europe-01"]');
      await question.getByRole('radio').first().check();
      await question.getByRole('button', { name: 'Check' }).click();
      const feedback = question.getByTestId('feedback');
      await expect(feedback.getByText(/Checked in:/)).toBeVisible();
      if (name === 'quiz') await expect(feedback.getByText(/Red stands for strength/).locator('span[lang="hu"]').first()).toBeVisible();
    }
    if (name === 'mock') {
      await page.locator('[data-item="europe-11"]').getByRole('radio').first().check();
    }
    if (name === 'along') {
      await page.getByRole('button', { name: 'Play sentence 1', exact: true }).click();
      const audio = page.locator('audio');
      await audio.evaluate((a: HTMLAudioElement) => void (a.playbackRate = 0.07));
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await audio.evaluate((a: HTMLAudioElement) => void (a.currentTime = 0.8));
      await expect(page.locator('#s1 [data-speaking]')).toBeVisible();
    }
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
      advanced: page.locator('#C1'),
      along: page.locator('#s1'),
      story: picture,
      questions: page.getByLabel('Question 2: your answer'),
      oral: page.getByLabel('Your reply in Hungarian'),
      account: page.locator('main a[href="/about#backups"]'),
      backups: page.locator('#backups'),
      help: page.locator('#downloads'),
      recommendations: page.getByTestId('keep-going'),
      europe: page.getByTestId('feedback'),
      quiz: page.getByTestId('feedback')
    };
    await pictures(page, name, centres[name]);
    if (name === 'mock') {
      await page.getByRole('button', { name: 'Befejezem a vizsgát' }).click();
      await page.getByRole('button', { name: 'Igen, befejezem' }).click();
      await page.waitForURL(/\/results\//);
      await waitForHydration(page);
      await expect(page.locator('[data-section="questions"]')).toContainText('of 45 points');
      await expectNoA11yViolations(page);
      await pictures(page, 'mock-result');
    }
  });
}

async function pictures(page: Page, name: string, centre?: Locator) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await expect(page.locator('html')).toHaveCSS('color-scheme', colorScheme);
    if (name === 'story') await expect(page.locator('#s1 img')).toHaveCSS('filter', 'none');
    await shots(page, 'Z09', name + '-' + colorScheme, centre);
  }
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
}

const account = () => ({ 'X-Forwarded-User': `theme-${crypto.randomUUID()}@example.com` });

test('theme on /podcast', { tag: '@a11y' }, async ({ page }, info) => {
  // The all-levels subscription links need a manifest but no recordings.
  writeFileSync(info.outputPath('episodes.json'), '[]');
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'read,podcast', PODCAST_DIR: info.outputDir });
  try {
    await page.goto(url + '/podcast');
    await expect(page.locator('a[type="application/rss+xml"]')).toHaveCount(2);
    await expectNoA11yViolations(page);
    await pictures(page, 'podcast');
  } finally {
    app.kill();
  }
});

test('theme on /review and /help with offline reviews', { tag: '@a11y' }, async ({ page, context }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'offline,offline-reviews' });
  try {
    const headers = account();
    await page.setExtraHTTPHeaders(headers);
    const attempt = await page.request.post(url + '/api/attempts', {
      headers, data: { exerciseId: FLIP_EXERCISE, result: 'wrong' }
    });
    expect(attempt.ok()).toBe(true);
    await page.goto(url + '/review');
    await expect(page.getByRole('button', { name: 'Save for offline' })).toBeVisible();
    await expect(page.getByRole('button', { name: /flip review card/ })).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText(/Your answers will be sent when you reconnect/)).toBeVisible();
    await expectNoA11yViolations(page);
    await pictures(page, 'offline-review');
    await context.setOffline(false);
    await page.goto(url + '/help#offline-reviews');
    const heading = page.locator('#offline-reviews');
    await expect(heading).toBeVisible();
    await expectNoA11yViolations(page);
    await pictures(page, 'offline-help', heading);
  } finally {
    app.kill();
  }
});

test('theme on /practice and speaking with pronunciation feedback', { tag: '@a11y' }, async ({ page }) => {
  const drill = await sayItDrill();
  const pron = await fakePron({ other: true, remark: { word: 'kilenc', sound: 'e', heard: 'é' } });
  const { url, app } = await startApp({ PRON_BASE_URL: pron.url });
  try {
    await page.setExtraHTTPHeaders(account());
    await sayWord(page, url + drill.path);
    await expect(page.getByTestId('say-it-hint')).toBeVisible();
    await expectNoA11yViolations(page);
    await pictures(page, 'say-it', page.getByTestId('say-it'));
    await page.goto(url + '/learn/a1-alphabet');
    const exercise = await recordSentence(page);
    await expect(exercise.getByTestId('sound-hint')).toBeVisible();
    await expectNoA11yViolations(page);
    await pictures(page, 'sound-hint', exercise);
  } finally {
    app.kill();
    pron.close();
    await drill.remove();
  }
});

test('theme on pages in German', { tag: '@a11y' }, async ({ page, context }) => {
  const { url, app } = await startApp(WITH_LANGUAGES);
  try {
    await context.addCookies([{ name: 'lang', value: 'de', url }]);
    for (const [name, path] of [['german-home', '/'], ['german-lesson', '/learn/a1-alphabet'], ['german-label', '/about']]) {
      await page.goto(url + path);
      await expect(page.getByTestId('translation-note')).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Farbschema' })).toHaveValue('device');
      await expectNoA11yViolations(page);
      await pictures(page, name);
    }
    await pictures(page, 'german-foot', page.getByRole('contentinfo').getByRole('button', { name: 'Deutsch' }));
  } finally {
    app.kill();
  }
});

test('theme on /classes for a teacher and a member', { tag: '@a11y' }, async ({ page }) => {
  const teacher = account();
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/classes');
  await page.getByLabel('Class name').fill('Evening group');
  await page.getByRole('button', { name: 'Create class' }).click();
  const code = await page.getByTestId('code').innerText();
  await waitForHydration(page);
  await page.getByLabel('Lesson or story').selectOption('lesson:a1-alphabet');
  await page.getByLabel('Due date').fill('2030-01-15');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('Due 2030-01-15')).toBeVisible();
  await page.setExtraHTTPHeaders(account());
  await page.goto('/classes');
  await page.getByLabel('Join code').fill(code);
  await page.getByRole('button', { name: 'Preview class' }).click();
  await expect(page.getByLabel('Class nickname')).toBeVisible();
  await waitForHydration(page);
  await page.getByLabel('Class nickname').fill('Sam');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Join class' }).click();
  const leave = page.getByRole('button', { name: 'Leave class' });
  await expect(leave).toBeVisible();
  await waitForHydration(page);
  await expectNoA11yViolations(page);
  await pictures(page, 'member', leave);
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/classes');
  const member = page.getByRole('rowheader', { name: 'Sam' });
  await expect(member).toBeVisible();
  await expectNoA11yViolations(page);
  await page.addStyleTag({ content: '[data-testid="code"] { visibility: hidden }' });
  await pictures(page, 'teacher', member);
});
