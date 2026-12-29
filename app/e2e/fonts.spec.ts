import { test, expect, waitForHydration } from './helpers/test';
import { shots } from './helpers/screens';

test('a Hungarian heading is drawn in Inter from this site, with no request to anyone else', async ({ page, baseURL }) => {
  const seen = new Set<string>();
  page.on('request', (r) => seen.add(r.url()));
  await page.goto('/learn/b2-literature-poetry');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText('Petőfi');
  await page.evaluate(() => document.fonts.ready);
  await shots(page, 'G07', 'hungarian-heading');

  // The title has ő. Add the other letters that Latin does not have, and the signs of our pronunciations.
  await heading.evaluate((h1) => (h1.textContent += ' ŐűŰ ːˈˌɛɒʃɡɲɟŋɦʒɱʝ'));
  await page.evaluate(() => document.fonts.ready);

  // Which fonts the browser really drew with. isCustomFont: from the page, not installed on the machine.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'h1' });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) expect(font).toMatchObject({ familyName: 'Inter', isCustomFont: true });

  const urls = [...seen];
  // Not the Latin Extended file: its 82 KB held up the first paint of every page with ő or ű.
  const files = urls.filter((url) => url.endsWith('.woff2')).map((url) => url.split('/').pop()!.split('.')[0]);
  expect(files.sort()).toEqual(['inter-hungarian-wght-normal', 'inter-latin-wght-normal']);
  expect(urls.filter((url) => /^https?:/.test(url) && !url.startsWith(baseURL!))).toEqual([]);
});

test('nothing moves when Inter takes the place of the fallback font', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 });
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/*.woff2', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' }); // the load event waits for the fonts
  await waitForHydration(page);
  const shift = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          new PerformanceObserver((list) =>
            done(list.getEntries().reduce((sum, e) => sum + (e as PerformanceEntry & { value: number }).value, 0))
          ).observe({ type: 'layout-shift', buffered: true });
          setTimeout(() => done(0), 500); // no shift, no entry
        })
    );
  expect(await page.evaluate(() => document.fonts.check('16px Inter'))).toBe(false);
  release();
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px Inter'))).toBe(true);
  expect(await shift()).toBeLessThan(0.05);
});
