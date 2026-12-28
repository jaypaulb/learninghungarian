import { test } from './helpers/test';
import { expectWithinBudget } from './helpers/perf';

// As a visitor, which is how someone arrives from a search. The lesson is a real one with audio.
for (const path of ['/', '/learn', '/learn/a1-alphabet']) {
  test(`${path} is within the performance budget`, async ({ page }) => {
    await page.goto(path);
    await expectWithinBudget(page);
  });
}
