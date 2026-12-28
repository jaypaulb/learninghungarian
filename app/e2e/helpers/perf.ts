import { expect, type Page, type Request } from '@playwright/test';

export const MAX_JS_BYTES = 200_000;
export const MAX_REQUESTS = 25; // a page must make fewer

/**
 * Loads the page's current address again, at phone width with an empty cache and the same sign-in,
 * and fails if it moves too much JavaScript (compressed) or makes too many requests.
 */
export async function expectWithinBudget(page: Page) {
  const context = await page.context().browser()!.newContext({
    viewport: { width: 390, height: 844 },
    storageState: await page.context().storageState()
  });
  try {
    const phone = await context.newPage();
    const requests: Request[] = [];
    phone.on('request', (r) => void requests.push(r));
    await phone.goto(page.url(), { waitUntil: 'networkidle' });

    let js = 0;
    for (const request of requests) {
      if (new URL(request.url()).pathname.endsWith('.js')) js += (await request.sizes()).responseBodySize;
    }
    console.log(`${new URL(page.url()).pathname}: ${requests.length} requests, ${js} bytes of JavaScript`);
    expect(js, 'no JavaScript was measured').toBeGreaterThan(0);
    expect(js, 'compressed JavaScript, in bytes').toBeLessThan(MAX_JS_BYTES);
    expect(requests.length, requests.map((r) => r.url()).join('\n')).toBeLessThan(MAX_REQUESTS);
  } finally {
    await context.close();
  }
}
