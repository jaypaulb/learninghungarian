import { test, expect } from './helpers/test';
import { shots } from './helpers/screens';

test('a Hungarian heading is drawn in Inter from this site, with no request to anyone else', async ({ page, baseURL }) => {
  const seen = new Set<string>();
  page.on('request', (r) => seen.add(r.url()));
  await page.goto('/learn/b2-literature-poetry');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText('Petőfi');
  await page.evaluate(() => document.fonts.ready);
  await shots(page, 'G07', 'hungarian-heading');

  // The title has ő. Add the other three letters that only the Latin Extended file has.
  await heading.evaluate((h1) => (h1.textContent += ' ŐűŰ'));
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
  expect(urls.filter((url) => url.endsWith('.woff2'))).toHaveLength(2);
  expect(urls.filter((url) => /^https?:/.test(url) && !url.startsWith(baseURL!))).toEqual([]);
});
