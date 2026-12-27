import { test as base, type Page } from '@playwright/test';

export { expect } from '@playwright/test';

/**
 * Waits until the page's scripts are attached. A click before that is lost, which shows up as a
 * test that fails now and then on a busy machine. SvelteKit switches scrollRestoration to
 * "manual" as soon as hydration has finished.
 */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => history.scrollRestoration === 'manual');
}

/**
 * Playwright's `test`, with a `page` whose `goto` also waits for hydration. Pass `waitUntil` to
 * opt out. Pages you open yourself with `browser.newContext()` need `waitForHydration`.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      if (!options?.waitUntil) await waitForHydration(page);
      return response;
    };
    await use(page);
  }
});
