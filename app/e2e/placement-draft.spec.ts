// Draft questions must never reach learners. The status is built into the app, so each case builds its own copy.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './helpers/test';
import { buildApp, copyApp, startApp } from './helpers/app';

for (const status of ['draft', 'reviewed']) {
  const shown = status !== 'draft';
  test.describe(`production with ${status} questions`, () => {
    let copy: string;
    let site: Awaited<ReturnType<typeof startApp>>;
    test.beforeAll(async () => {
      test.setTimeout(120_000);
      copy = copyApp();
      const file = join(copy, 'content/placement.yaml');
      writeFileSync(file, readFileSync(file, 'utf8').replace(/^status: \w+$/m, `status: ${status}`));
      await buildApp(copy);
      site = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: '' }, copy);
    });
    test.afterAll(() => {
      site?.app.kill();
      rmSync(copy, { recursive: true, force: true });
    });

    test(`the test, its links and its sitemap entry are ${shown ? 'there' : 'absent'}`, async ({ page, request }) => {
      expect((await request.get(`${site.url}/placement`)).status()).toBe(shown ? 200 : 404);
      for (const path of ['/', '/learn', '/can-do']) {
        await page.goto(site.url + path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('a[href="/placement"]'), path).toHaveCount(shown ? 1 : 0);
      }
      const sitemap = await (await request.get(`${site.url}/sitemap.xml`)).text();
      expect(sitemap).toContain('/can-do</loc>');
      expect(sitemap.includes('/placement</loc>')).toBe(shown);
      if (!shown) {
        const res = await request.post(`${site.url}/api/placement`, { headers: { Origin: site.url }, data: { level: 'A1' } });
        expect(res.status()).toBe(404);
      }
    });
  });
}
