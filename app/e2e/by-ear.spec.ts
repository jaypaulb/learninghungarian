import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { answerByEar, testAudio } from './helpers/by-ear';
import { shots } from './helpers/screens';

const DRILLS = { numbers: 'Numbers by ear', prices: 'Prices by ear', times: 'Clock times by ear', dates: 'Dates by ear' };
const user = () => ({ 'X-Forwarded-User': `e2e-by-ear-${Date.now()}-${Math.random()}@example.com` });

test('the hub lists the four drills', async ({ page }) => {
  await page.goto('/practice');
  for (const [id, title] of Object.entries(DRILLS)) {
    await expect(page.getByRole('link', { name: title })).toHaveAttribute('href', `/practice/drill-${id}-by-ear`);
  }
});

for (const id of ['prices', 'dates']) {
  test(`a round of ${id}: heard or written, answered, and recorded`, async ({ page }) => {
    await page.context().setExtraHTTPHeaders(user());
    await testAudio(page);
    await page.goto(`/practice/drill-${id}-by-ear`);
    for (let n = 1; n <= 10; n++) {
      await expect(page.getByTestId('round-progress')).toHaveText(`${n} of 10`);
      await answerByEar(page);
      await expect(page.getByTestId('feedback')).toContainText('Correct');
      await page.getByRole('button', { name: /Next|See your score/ }).click();
    }
    await expect(page.getByTestId('round-result').getByRole('heading', { level: 2 })).toHaveText('10 of 10 right first time');
    const log = async () => (await (await page.request.get('/account/export')).json()).attemptLog;
    await expect.poll(async () => (await log()).length).toBe(10);
    expect((await log())[0]).toMatchObject({ source: 'drill', ref: expect.stringMatching(new RegExp(`^drill:drill-${id}-by-ear:bank:`)) });
  });
}

test('the clip plays, and the digits can be typed with a space', async ({ page }) => {
  await testAudio(page);
  await page.goto('/practice/drill-prices-by-ear');
  // A round mixes both ways of asking: go on until a listening one comes up.
  while ((await page.locator('[data-exercise-type]').getAttribute('data-exercise-type')) !== 'listening') {
    await answerByEar(page);
    await page.getByRole('button', { name: 'Next' }).click();
  }
  const audio = page.locator('[data-exercise-type] audio');
  await page.getByRole('button', { name: /Play the Hungarian/ }).click();
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.played.length)).toBeGreaterThan(0);
  await expect(page.getByTitle('Audio failed to play')).toHaveCount(0);
  await page.getByLabel('what you heard').fill('1 2');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('feedback')).toContainText('Not quite');
  await expect(page.getByTestId('solution')).toContainText('forint');
});

test('the listening drills are accessible, and pictured', { tag: '@a11y' }, async ({ page }) => {
  await testAudio(page);
  for (const [id, kind] of [['times', 'listening'], ['times', 'fill_blank'], ['dates', 'listening']] as const) {
    await expect(async () => {
      await page.goto(`/practice/drill-${id}-by-ear`);
      await expect(page.locator('[data-exercise-type]')).toHaveAttribute('data-exercise-type', kind, { timeout: 100 });
    }).toPass();
    await expectNoA11yViolations(page);
    await answerByEar(page);
    await expect(page.getByTestId('solution')).toBeVisible();
    await expectNoA11yViolations(page);
    await shots(page, 'P06', `${id}-${kind === 'listening' ? 'heard' : 'written'}`);
  }
});
