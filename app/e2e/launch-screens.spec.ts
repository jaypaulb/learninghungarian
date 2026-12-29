// The pictures of the launch drafts (docs/launch/screens, issue #185). Retake them with
// `PUBLIC_FEATURES=read,exams,practice,speak,write,grammar,dictionary scripts/test-stack.sh up` (offline is off
// on the live site), `scripts/dev-setup.sh --with-dictionary` and `--update-snapshots`.
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { shots } from './helpers/screens';

const shot = (page: Page, name: string, centre?: Parameters<typeof shots>[3], open?: () => Promise<unknown>) =>
  shots(page, '../launch/screens', name, centre, open);

test('the ten screens of the launch kit', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `learner-${crypto.randomUUID()}@example.com` });
  const answer = async (exerciseId: string, result = 'correct') =>
    expect((await page.request.post('/api/attempts', { data: { exerciseId, result } })).ok()).toBeTruthy();
  for (let n = 1; n <= 4; n++) await answer(`a1-greetings-ex${n}`);
  for (let n = 1; n <= 2; n++) await answer(`a1-alphabet-ex${n}`);
  await answer('a1-nouns-articles-ex1', 'wrong'); // one review due

  await page.goto('/exams/plan');
  await page.getByLabel('Any date').fill(new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Save the plan' }).click();
  await expect(page.getByTestId('plan')).toBeVisible();
  await shot(page, 'study-plan');

  await page.goto('/');
  await expect(page.getByTestId('session')).toBeVisible();
  await shot(page, 'today');

  await page.goto('/learn/a1-vowel-harmony');
  const exercise = page.locator('[data-exercise-type="mcq"]').first();
  await exercise.getByRole('button', { name: 'back', exact: true }).click();
  await expect(exercise).toContainText('Correct');
  await shot(page, 'lesson', exercise);

  await page.goto('/read/story-a-kulcs');
  await page.getByRole('button', { name: 'Tap for help' }).click();
  const popover = page.getByTestId('word-popover');
  const kulcs = page.locator('[data-at]').getByText('kulcs', { exact: true }).first();
  await shot(page, 'story', kulcs, async () => {
    // Leave room to show the whole entry without scrolling inside the popover.
    await kulcs.evaluate(e => window.scrollBy(0, e.getBoundingClientRect().top - 160));
    if (!(await popover.count())) await kulcs.click();
    await expect(popover).toContainText('key');
    await expect(popover).not.toContainText('Looking up');
  });

  await page.goto('/read/story-idopontot-kerek');
  await shot(page, 'dialogue', page.locator('#s2'));

  await page.goto('/dictionary/ház');
  await shot(page, 'dictionary', page.getByRole('table').first());

  await page.goto('/practice/drill-accusative');
  await shot(page, 'drill');

  await page.goto('/grammar/inessive');
  await shot(page, 'grammar');

  await page.goto('/data/anki');
  await shot(page, 'downloads');

  await page.goto('/exams/cultural-mock-1/run');
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);
  await page.getByRole('radio').first().check();
  await shot(page, 'mock-exam');
});
