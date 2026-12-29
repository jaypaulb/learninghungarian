import { readFileSync } from 'node:fs';
import { test, expect } from './helpers/test';

// Android reads this file to open the app without an address bar (android/README.md).
test('the asset links file is served as JSON and matches the Android package', async ({ request }) => {
  const response = await request.get('/.well-known/assetlinks.json', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^application\/json\b/);
  const twa = JSON.parse(readFileSync('../android/twa-manifest.json', 'utf8'));
  expect(await response.json()).toEqual([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: twa.packageId,
        sha256_cert_fingerprints: [twa.fingerprints[0].value]
      }
    }
  ]);
});

test('the service worker passes the asset links file on to the site', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const response = await page.goto('/.well-known/assetlinks.json');
  expect(response?.headers()['content-type']).toMatch(/^application\/json\b/);
  await context.close();
});
