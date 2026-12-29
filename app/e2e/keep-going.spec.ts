import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

test('a lesson ends with a story, a grammar page, a drill and a conversation, and each opens', async ({ page }) => {
  await page.goto('/learn/a1-accusative');
  const section = page.getByRole('region', { name: 'Keep going' });
  await expect(section.getByRole('heading', { level: 3 })).toHaveText(['Read', 'Look it up', 'Practise', 'Speak']);
  await expect(section.getByRole('link').first()).toContainText('Fish, please!');
  await shots(page, 'X06', 'four-kinds', section);
  await expectWithinBudget(page);
  const hrefs = await section.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  for (const href of hrefs) expect((await page.request.get(href)).status(), href).toBe(200);
});

test('a kind without a link has no card, and a lesson without links no section', async ({ page }) => {
  await page.goto('/learn/a1-adjectives');
  await expect(page.getByTestId('keep-going').getByRole('heading', { level: 3 })).toHaveText(['Read', 'Look it up', 'Practise']);
  await shots(page, 'X06', 'three-kinds', page.getByTestId('keep-going'));

  await page.goto('/learn/a1-smoke-test'); // the fixture has none, on purpose
  await expect(page.getByTestId('next-lesson')).toBeVisible();
  await expect(page.getByText('Keep going')).toHaveCount(0);
});

test('an area that is switched off has no card, and the manual does not describe one', async ({ page }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'practice' });
  try {
    await page.goto(`${url}/learn/a1-accusative`);
    await expect(page.getByTestId('keep-going').getByRole('heading', { level: 3 })).toHaveText(['Practise']);

    await page.goto(`${url}/help`); // names the one card, without the picture of all four
    const help = page.getByRole('region', { name: 'After a lesson' });
    await expect(help.getByRole('listitem')).toHaveText([/^Practise/]);
    await expect(help.getByRole('img')).toHaveCount(0);
  } finally {
    app.kill();
  }
});

test('the end of a lesson is accessible', { tag: '@a11y' }, async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/learn/a1-accusative');
    await expect(page.getByTestId('keep-going')).toBeVisible();
    await expectNoA11yViolations(page);
  }
});
