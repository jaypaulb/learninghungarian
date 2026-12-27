import { test } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// scripts/verify.sh runs every test tagged @a11y as its own step.
const screens: Record<string, string> = { '/': 'home', '/learn/a1-smoke-test': 'lesson' };
for (const path of ['/', '/learn', '/learn/a1-smoke-test', '/login']) {
  test(`${path} has no serious accessibility violations`, { tag: '@a11y' }, async ({ page }) => {
    await page.goto(path);
    await expectNoA11yViolations(page);
    if (screens[path]) await shots(page, 'G01', screens[path]);
  });
}
