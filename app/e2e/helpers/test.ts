import { test as base, type APIRequestContext, type Page } from '@playwright/test';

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
 * Makes posts from a request context carry the `Origin` a page of that site would send, which the
 * app requires. A test that passes its own `Origin` keeps it.
 */
export function sendOrigin(request: APIRequestContext, baseURL?: string) {
  for (const method of ['post', 'put', 'patch', 'delete'] as const) {
    const send = request[method].bind(request);
    request[method] = (url, options) =>
      send(url, { ...options, headers: { Origin: new URL(url, baseURL).origin, ...options?.headers } });
  }
}

/**
 * Playwright's `test`, with a `page` whose `goto` also waits for hydration (pass `waitUntil` to opt
 * out), and with `request` and `page.request` sending an `Origin`. Pages you open yourself with
 * `browser.newContext()` need `waitForHydration`, and `sendOrigin` if you post with their `request`.
 *
 * In Firefox every audio element of the test's context is muted when it plays. Firefox opens a sound device
 * even at volume 0, and fails the clip where there is none; a muted element plays on time without a device.
 */
export const test = base.extend({
  context: async ({ context, browserName }, use) => {
    if (browserName === 'firefox') {
      await context.addInitScript(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          this.muted = true;
          return play.call(this);
        };
      });
    }
    await use(context);
  },
  request: async ({ request, baseURL }, use) => {
    sendOrigin(request, baseURL);
    await use(request);
  },
  page: async ({ page, baseURL }, use) => {
    sendOrigin(page.request, baseURL);
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      if (!options?.waitUntil) await waitForHydration(page);
      return response;
    };
    await use(page);
  }
});
