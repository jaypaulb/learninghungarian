import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const STORY = '/read/story-ending-test';
const PLAIN = '/read/story-reader-test'; // neither questions, new words nor phrases

const questions = (page: Page) => page.getByTestId('story-questions');
const words = (page: Page) => page.getByTestId('story-words');
const question = (page: Page, n: number) => page.locator(`[data-exercise-id="story-ending-test:q${n}"]`);
const addAll = (page: Page) => words(page).getByRole('button', { name: 'Add all to my review' });
const allAdded = (page: Page) => words(page).getByRole('button', { name: 'All in your review' });
const exported = async (page: Page) => (await page.request.get('/account/export')).json();
const saved = (page: Page, path: string) => page.waitForResponse((r) => r.url().endsWith(path) && r.request().method() === 'POST' && r.ok());

test('a story without questions, new words or phrases shows no empty section', async ({ page }) => {
  await page.goto(PLAIN);
  await expect(page.getByRole('button', { name: 'I have finished the story' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('a visitor answers, finds the answer marked after a reload, and is asked to sign in for the review', { tag: '@a11y' }, async ({ page }) => {
  const posted: string[] = [];
  page.on('request', (r) => void (r.method() === 'POST' && posted.push(r.url())));
  await page.goto(STORY);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Check your understanding', 'Words from this story']);
  await question(page, 1).getByRole('button', { name: 'Two' }).click();
  await expect(question(page, 1).getByTestId('feedback')).toHaveText(/Correct/);
  await expect(words(page).getByRole('listitem').first()).toHaveText(/kávé.*coffee/);
  await expect(words(page).getByRole('button')).toHaveCount(0);
  await expect(words(page).getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'R19', 'words-visitor', words(page));

  await page.reload();
  await waitForHydration(page);
  await expect(question(page, 1).getByTestId('done')).toBeVisible();
  await expect(question(page, 2).getByTestId('done')).toHaveCount(0);
  expect(posted).toEqual([]);
});

test('the page stays within the budget', async ({ page }) => {
  await page.goto(STORY);
  await expectWithinBudget(page);
});

test.describe('signed in', () => {
  test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-ending-${crypto.randomUUID()}@example.com` }));

  test('an answer is recorded as a story answer', { tag: '@a11y' }, async ({ page }) => {
    await page.goto(STORY);
    const first = saved(page, '/api/attempts');
    await question(page, 1).getByRole('button', { name: 'Two' }).click();
    await first;
    const second = saved(page, '/api/attempts');
    await question(page, 3).getByLabel('choose').selectOption('two');
    await second;
    await expect(question(page, 3).getByTestId('feedback')).toBeVisible();
    await shots(page, 'R19', 'questions', questions(page));
    await expectNoA11yViolations(page);
    expect((await exported(page)).attemptLog).toEqual([
      expect.objectContaining({ exerciseId: 'story-ending-test:q1', source: 'story', result: 'correct' }),
      expect.objectContaining({ exerciseId: 'story-ending-test:q3', source: 'story', result: 'wrong' })
    ]);
  });

  test('adds one, then all, each once, and reviews a phrase with its sound', { tag: '@a11y' }, async ({ page }) => {
    await page.goto(STORY);
    await expect(words(page).getByRole('button', { name: /^Add to my review/ })).toHaveCount(5);
    await shots(page, 'R19', 'words', words(page));
    const one = saved(page, '/review');
    await words(page).getByRole('button', { name: 'Add to my review Köszönöm szépen!' }).dblclick();
    await one;
    await expect(words(page).getByRole('button', { name: 'In your review Köszönöm szépen!' })).toBeFocused();
    expect((await exported(page)).srs).toHaveLength(1);

    const all = saved(page, '/review');
    await addAll(page).dblclick();
    await all;
    await expect(allAdded(page)).toBeFocused();
    await expect(words(page).getByRole('button', { name: /In your review ./ })).toHaveCount(5);
    await expectNoA11yViolations(page);
    await shots(page, 'R19', 'words-added', words(page));
    const { srs } = await exported(page);
    expect(srs.map((c: { srsItemId: string }) => c.srsItemId.replace(/^dict:\d+$/, 'dict')).sort()).toEqual([
      'dict',
      'dict',
      'phrase:story-ending-test:1',
      'phrase:story-ending-test:2',
      'phrase:story-ending-test:3'
    ]);
    // Pressed again, from a page that does not know yet: nothing is added.
    expect((await page.request.post(`${STORY}/review`, { data: {} })).ok()).toBe(true);
    expect((await exported(page)).srs).toEqual(srs);

    await page.reload();
    await waitForHydration(page);
    await expect(allAdded(page)).toBeVisible();

    await page.goto('/review');
    const card = page.getByRole('button', { name: 'flip review card' });
    for (let n = 0; n < 5 && !(await card.innerText()).includes('Kérek egy kávét.'); n++) {
      await card.click();
      const graded = saved(page, '/api/review');
      await page.getByRole('button', { name: 'Knew it' }).click();
      await graded;
    }
    await expect(card).toContainText('Kérek egy kávét.');
    await expect(page.getByRole('button', { name: 'Hear the phrase' })).toBeVisible();
    await shots(page, 'R19', 'review-phrase');
    await card.click();
    await expect(card).toContainText('A coffee, please.');
  });

  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }])
    test(`the audio player covers no question and no card, ${size.width} px wide`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(STORY);
      await waitForHydration(page);
      const player = page.getByRole('region', { name: 'Listen to the story' });
      await expect(player).toBeInViewport({ ratio: 1 });
      const controls = page.locator('[data-testid=story-questions], [data-testid=story-words]').locator('button, select');
      expect(await controls.count()).toBeGreaterThan(8);
      for (const control of await controls.all()) {
        await control.focus();
        const [it, bar] = [(await control.boundingBox())!, (await player.boundingBox())!];
        expect(it.y + it.height).toBeLessThanOrEqual(bar.y);
      }
      // Both work on the one page.
      await question(page, 1).getByRole('button', { name: 'Two' }).click();
      await expect(question(page, 1).getByTestId('feedback')).toHaveText(/Correct/);
      await player.getByRole('button', { name: 'Next sentence' }).click();
      await addAll(page).click();
      await expect(allAdded(page)).toBeVisible();
    });

  test('a card that could not be added says so, and can be added again', async ({ page }) => {
    await page.goto(STORY);
    let down = true;
    await page.route('**/review', (route) => (down ? route.abort() : route.continue()));
    await addAll(page).click();
    await expect(words(page).getByRole('alert')).toHaveText('Couldn’t save that. Check your connection and try again.');
    down = false;
    await addAll(page).click();
    await expect(allAdded(page)).toBeVisible();
    await expect(words(page).getByRole('alert')).toHaveCount(0);
  });
});
