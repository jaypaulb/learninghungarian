import { test as base, type APIRequestContext, type Page, type Request } from '@playwright/test';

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
 */
export const test = base.extend({
  request: async ({ request, baseURL }, use) => {
    sendOrigin(request, baseURL);
    await use(request);
  },
  page: async ({ page, baseURL }, use) => {
    sendOrigin(page.request, baseURL);
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      if (options?.waitUntil) return goto(url, options);
      // Chromium drops every open request when a network interface comes or goes, which happens when
      // anyone on this machine starts or stops a container. The page's scripts are then lost, so
      // load it again. Only for that error: any other failed script must still fail the test.
      for (let attempt = 1; ; attempt++) {
        let onFailed = (_: Request) => {};
        const dropped = new Promise<'dropped'>((resolve) => {
          onFailed = (r) => void (r.failure()?.errorText === 'net::ERR_NETWORK_CHANGED' && resolve('dropped'));
        });
        page.on('requestfailed', onFailed);
        try {
          const response = await goto(url, options);
          if ((await Promise.race([waitForHydration(page), dropped])) !== 'dropped' || attempt === 3) return response;
        } finally {
          page.off('requestfailed', onFailed);
        }
      }
    };
    await use(page);
  }
});
