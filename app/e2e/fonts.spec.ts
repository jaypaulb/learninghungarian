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

test('until Inter has loaded, text is as wide as Inter, so that the page does not move', async ({ playwright, baseURL }) => {
  // The whole browser: the headless shell of the other tests rounds the width of each letter.
  const browser = await playwright.chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--disable-audio-output'] });
  try {
    const page = await browser.newPage({ baseURL, deviceScaleFactor: 2 });
    await page.goto('/about');
    const ratios = await page.evaluate(async () => {
      const [inter, ...rest] = getComputedStyle(document.documentElement).fontFamily.split(',');
      // Only the scaled ones: a desktop's own font can be right by chance. Without them, serif fails the test.
      const fallback = [...rest.filter((f) => f.includes('Inter')), 'serif'].join();
      const line = document.createElement('span');
      line.style.cssText = 'position:absolute;white-space:nowrap';
      line.textContent = document.querySelector('main')!.textContent!.replace(/\s+/g, ' ').slice(0, 2000);
      document.body.append(line);
      const width = async (family: string, weight: number) => {
        line.style.fontFamily = family;
        line.style.fontWeight = String(weight);
        await Promise.allSettled(family.split(',').map((f) => document.fonts.load(`${weight} 16px ${f}`)));
        return line.getBoundingClientRect().width;
      };
      const found = [];
      for (const weight of [400, 600, 700]) found.push((await width(fallback, weight)) / (await width(inter, weight)));
      return found;
    });
    // Unscaled, Arial and Roboto are 2 to 8% off. Needs Arial or Roboto (fonts-roboto) on the machine.
    for (const ratio of ratios) expect(Math.abs(ratio - 1), `fallback / Inter: ${ratios}`).toBeLessThan(0.03);
  } finally {
    await browser.close();
  }
});
