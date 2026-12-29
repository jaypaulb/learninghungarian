import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Fails if the page, as it is now, has an accessibility violation of impact "serious" or "critical". */
export async function expectNoA11yViolations(page: Page) {
  await check(page, new AxeBuilder({ page }));
  // Check the same interaction state without replaying the test or changing the saved preference.
  if (await page.locator('html').evaluate((root) => getComputedStyle(root).colorScheme === 'dark')) return;
  await page.emulateMedia({ colorScheme: 'dark' });
  try {
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    // A transitioning audio button can still be halfway between the two palettes.
    await page.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter((a) => a instanceof CSSTransition).map((a) => a.finished)));
    await check(page, new AxeBuilder({ page }).withRules(['color-contrast']));
  } finally {
    await page.emulateMedia({ colorScheme: null });
  }
}

async function check(page: Page, axe: AxeBuilder) {
  const { violations } = await axe.analyze();
  const problems = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact}: ${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}\n  ${n.failureSummary}`).join('\n')}`);
  expect(problems.length, `accessibility violations on ${page.url()}\n${problems.join('\n')}`).toBe(0);
}
