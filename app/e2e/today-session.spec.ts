import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { FLIP_EXERCISE } from './helpers/review';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';
import { startedEarlier } from './helpers/session';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-session-${crypto.randomUUID()}@example.com` });
});

const answer = async (page: Page, exerciseId: string, result = 'correct') =>
  expect((await page.request.post('/api/attempts', { data: { exerciseId, result } })).ok()).toBeTruthy();
const daily = async (page: Page) => (await (await page.request.get('/account/export')).json()).daily;
const bar = (page: Page) => page.getByTestId('session-bar');

/** One review due, a finished lesson, and the alphabet lesson done up to exercise 5. */
async function partWay(page: Page) {
  await answer(page, FLIP_EXERCISE, 'wrong');
  for (let n = 1; n <= 8; n++) await answer(page, `a1-greetings-ex${n}`);
  for (let n = 1; n <= 5; n++) await answer(page, `a1-alphabet-ex${n}`);
}

test('a session from Start to the summary', { tag: '@a11y' }, async ({ page }) => {
  await partWay(page);
  await page.goto('/');
  const plan = page.getByTestId('session').locator('ol > li');
  await expect(plan).toHaveCount(4);
  await expect(plan.nth(0)).toContainText('1 review, about 1 min');
  await expect(plan.nth(1)).toContainText('exercises 6 to 10, about 8 min');
  await expect(plan.nth(2)).toContainText('Story: ');
  await expect(plan.nth(3)).toContainText('Speaking: a phrase from');
  await expectNoA11yViolations(page);
  await shots(page, 'P16', 'plan');
  await page.getByRole('link', { name: 'Start' }).click();

  await expect(bar(page)).toContainText('Step 1 of 4');
  await page.getByRole('button', { name: 'flip review card' }).click();
  await page.getByRole('button', { name: 'Knew it' }).click();
  await expect(page.getByTestId('review-done')).toContainText('That’s all for now');
  await bar(page).getByRole('link', { name: 'Next' }).click();

  await expect(bar(page)).toContainText('Step 2 of 4');
  await expect(page).toHaveURL(/\/learn\/a1-alphabet\?from=next&session=/);
  await expect(page.locator('#continue')).toBeFocused();
  await expect(page.locator('#continue')).toBeInViewport();
  await expect(page.locator('#continue')).toContainText('Continue from exercise 6 of 10');
  await expectNoA11yViolations(page);
  await shots(page, 'P16', 'step', page.locator('#continue'));
  // Any answer counts as one; the last is given just before leaving, while it is still on its way.
  const six = page.locator('[data-exercise-id="a1-alphabet-ex6"]');
  await expect(six).toBeVisible();
  await answer(page, 'a1-alphabet-ex6');
  await bar(page).getByRole('link', { name: 'Next' }).click();

  await expect(bar(page)).toContainText('Step 3 of 4');
  // The story player is fixed to the bottom of the screen too: neither bar may cover the other.
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await bar(page).getByRole('link', { name: 'Next' }).click({ trial: true });
    await page.getByRole('button', { name: 'Play the story' }).click({ trial: true });
  }
  await shots(page, 'P16', 'story-step', bar(page));
  await page.getByRole('button', { name: 'I have finished the story' }).click();
  await expect(page.getByTestId('finished')).toBeVisible();
  await bar(page).getByRole('link', { name: 'Next' }).click();

  await expect(bar(page)).toContainText('Step 4 of 4');
  await expect(page.locator('[data-exercise-type="speaking"]')).toBeInViewport();
  await expect(bar(page)).toBeInViewport();
  await startedEarlier(page, 17);
  await waitForHydration(page);
  await bar(page).getByRole('link', { name: 'Finish' }).click();

  const summary = page.getByTestId('session-summary');
  await expect(summary).toContainText('Szép munka! (Nice work!)');
  for (const line of ['1 review', '1 story finished', '17 minutes of study']) await expect(summary).toContainText(line);
  await expect(summary).toContainText(/\d+ words? met/);
  await expect(bar(page)).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'P16', 'summary');

  // The review and the story can fall on opposite sides of midnight UTC.
  const days: { reviews: number; stories: number; activeMs: number }[] = await daily(page);
  expect(days.reduce((n, d) => n + d.reviews, 0)).toBe(1);
  expect(days.reduce((n, d) => n + d.stories, 0)).toBe(1);
  expect(Math.floor(days.reduce((n, d) => n + d.activeMs, 0) / 60_000)).toBeLessThanOrEqual(17);
  // Opened again, it adds nothing, and Today offers a new session.
  await page.reload();
  await expect(summary).toContainText('17 minutes of study');
  expect(await daily(page)).toEqual(days);
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(page.getByRole('link', { name: 'Start' })).toBeVisible();
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }])
  test(`the bar, the audio player and what follows a story cover nothing of one another, ${size.width} px wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await page.getByRole('link', { name: 'Start' }).click();
    await expect(bar(page)).toBeVisible();
    // The plan chooses its own story, so this session is given the one with questions and new words.
    const address = await page.evaluate(() => {
      const session = JSON.parse(sessionStorage.getItem('lh.session')!);
      session.steps = [{ kind: 'story', name: 'Story:', href: '/read/story-ending-test', minutes: 3 }, ...session.steps];
      sessionStorage.setItem('lh.session', JSON.stringify(session));
      Storage.prototype.setItem = () => {}; // the page saves its own copy as it closes
      return `/read/story-ending-test?session=${session.id}`;
    });
    await page.goto(address);
    await waitForHydration(page);
    await expect(bar(page)).toContainText('Step 1 of');
    const player = page.getByRole('region', { name: 'Listen to the story' });
    await expect(player).toBeInViewport({ ratio: 1 });

    const ending = page.locator('[data-testid=story-questions], [data-testid=story-words]');
    await expect(ending).toHaveCount(2);
    const controls = await ending.locator('button, select').all();
    expect(controls.length).toBeGreaterThan(8);
    for (const control of [...controls, bar(page).getByRole('link', { name: 'Next' })]) {
      await control.focus();
      await expect(control).toBeInViewport({ ratio: 1 });
      const [it, below] = [(await control.boundingBox())!, (await player.boundingBox())!];
      expect(it.y + it.height).toBeLessThanOrEqual(below.y);
    }
    // At the end of the page: the two sections, then the bar, then the player.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const [words, session, listen] = await Promise.all([ending.last(), bar(page), player].map(async (l) => (await l.boundingBox())!));
    expect(words.y + words.height).toBeLessThanOrEqual(session.y);
    expect(session.y + session.height).toBeLessThanOrEqual(listen.y);
    await bar(page).getByRole('link', { name: 'Next' }).click();
    await expect(bar(page)).toContainText('Step 2 of');
  });

test('a session left at a step goes on there', async ({ page }) => {
  await partWay(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Start' }).click();
  await bar(page).getByRole('link', { name: 'Next' }).click();
  await expect(bar(page)).toContainText('Step 2 of 4');
  await page.reload();
  await expect(bar(page)).toContainText('Step 2 of 4');
  await answer(page, 'a1-alphabet-ex6');

  await page.getByRole('link', { name: 'magyarul', exact: true }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.getByTestId('session')).toContainText('you are here');
  await page.getByRole('link', { name: 'Carry on' }).click();
  await expect(bar(page)).toContainText('Step 2 of 4');
  await expect(page.locator('#continue')).toContainText('Continue from exercise 7 of 10');
  await page.goBack();
  await page.getByRole('button', { name: 'Plan a new session instead' }).click();
  await expect(page.getByTestId('step-lesson')).toContainText('exercises 7 to 10');
  await expect(page.getByRole('link', { name: 'Start' })).toBeVisible();
});

test('a summary that could not be fetched can be asked for again, and the wait is not study', async ({ page }) => {
  // The start arrives. No report of the time does on the way; the last one does, and its answer is lost.
  let mode: 'pass' | 'drop' | 'lose' = 'pass';
  await page.route('**/session', async (route) => {
    if (route.request().method() !== 'POST' || mode === 'pass') return route.continue();
    if (mode === 'lose') await route.fetch();
    await route.abort();
  });
  await page.goto('/');
  const started = page.waitForResponse((r) => r.url().endsWith('/session') && r.request().method() === 'POST');
  await page.getByRole('link', { name: 'Start' }).click();
  await started;
  mode = 'drop';
  await bar(page).getByRole('link', { name: 'Next' }).click();
  await expect(bar(page)).toContainText('Step 2 of 2');
  // Ten minutes behind the server, so that it would not cut off the wait by itself.
  await startedEarlier(page, 5, 10);
  await waitForHydration(page);
  mode = 'lose';
  await bar(page).getByRole('link', { name: 'Finish' }).click();
  await expect(page.getByRole('alert')).toContainText('Your answers are saved');
  // Summed: a session that crosses midnight (UTC) is two day rows.
  const stored = async () => (await daily(page)).reduce((sum: number, d: { activeMs: number }) => sum + d.activeMs, 0);
  const activeMs = await stored();
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 3 * 60_000; // the learner waits
  });
  mode = 'pass';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('session-summary')).toContainText('No answers this time');
  await expect(page.getByTestId('session-summary')).toContainText('5 minutes of study');
  expect(await stored()).toBe(activeMs);
  expect(Math.floor(activeMs / 60_000)).toBe(5);
});

test('a step in an area that is switched off since is left out', async ({ page }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: '' });
  try {
    await page.goto(url);
    await page.getByRole('link', { name: 'Start' }).click();
    await expect(bar(page)).toContainText('Step 1 of 1');
    await page.getByRole('link', { name: 'magyarul', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Carry on' })).toBeVisible();
    // As it was when the session began with Read switched on, and was left at the story.
    await page.evaluate(() => {
      const session = JSON.parse(sessionStorage.getItem('lh.session')!);
      session.steps.push({ kind: 'story', name: 'Story:', hu: 'T', en: 'E', href: '/read/story-reader-test', minutes: 1 });
      session.at = 1;
      sessionStorage.setItem('lh.session', JSON.stringify(session));
    });
    await page.reload();
    await waitForHydration(page);
    await expect(page.getByTestId('session').locator('ol > li')).toHaveCount(1);
    await page.getByRole('link', { name: 'Carry on' }).click();
    await expect(bar(page)).toContainText('Step 1 of 1');
    await expect(bar(page).getByRole('link', { name: 'Finish' })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('the length is kept, and shorter means less', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '20 min' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '10 min' }).click();
  await expect(page.getByRole('button', { name: '10 min' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('step-lesson')).toContainText('exercises 1 to 3');
  await page.reload();
  await expect(page.getByRole('button', { name: '10 min' })).toHaveAttribute('aria-pressed', 'true');
  expect((await page.request.post('/?/minutes', { form: { minutes: '999' } })).status()).toBeLessThan(500);
  await page.reload();
  await expect(page.getByRole('button', { name: '10 min' })).toHaveAttribute('aria-pressed', 'true');
});

test('a part-done lesson says where to go on, and goes there when asked', async ({ page }) => {
  await answer(page, 'a1-alphabet-ex1');
  await answer(page, 'a1-alphabet-ex3');
  await page.goto('/learn/a1-alphabet');
  await expect(page.locator('#continue')).not.toBeInViewport();
  await page.getByTestId('resume').click();
  await expect(page.locator('#continue')).toBeInViewport();
  await expect(page.locator('#continue')).toContainText('Continue from exercise 2 of 10');
  await page.goto('/learn/a1-alphabet?from=next');
  await expect(page.locator('#continue')).toBeInViewport();
  await page.getByRole('link', { name: 'To the top of the lesson' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  await page.goto('/learn/a1-vowel-harmony?from=next'); // nothing answered yet: the explanation comes first
  await expect(page.locator('#continue')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
});

test('a visitor goes on where this device left off, and has no session', async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${baseURL}/learn/a1-alphabet`);
  await waitForHydration(page);
  await page.locator('[data-exercise-id="a1-alphabet-ex1"]').getByRole('button', { name: "like English 'sh'" }).click();
  await expect(page.getByTestId('done')).toHaveCount(1);
  await page.goto(`${baseURL}/learn/a1-alphabet?from=next`);
  await expect(page.locator('#continue')).toBeInViewport();
  await expect(page.locator('#continue')).toContainText('Continue from exercise 2 of 10');
  await page.goto(`${baseURL}/session`);
  await expect(page).toHaveURL(/\/login$/);
  await context.close();
});
