import { test, expect } from './helpers/test';
import { shots } from './helpers/screens';

test('a lesson preloads its stylesheet in the response header', async ({ request }) => {
  const response = await request.get('/learn/a1-alphabet');
  expect(response.status()).toBe(200);
  expect(response.headers().link).toMatch(/<[^>]+\.css>; rel="preload"; as="style"/);
});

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

test('the alphabet lesson, which shows ˝ on its own, does not fetch the 82 KB Latin Extended file', async ({ page }) => {
  const fonts = new Set<string>();
  page.on('request', (r) => r.resourceType() === 'font' && fonts.add(new URL(r.url()).pathname.split('/').pop()!.split('.')[0]));
  await page.goto('/learn/a1-alphabet');
  await expect(page.getByText('˝').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect([...fonts].sort()).toEqual(['inter-hungarian-wght-normal', 'inter-latin-wght-normal']);
});

test('until Inter has loaded, text is as wide as Inter, so that the page hardly moves', async ({ playwright, baseURL }) => {
  // The whole browser: the headless shell of the other tests rounds the width of each letter.
  const browser = await playwright.chromium.launch({ channel: 'chromium', args: ['--mute-audio', '--disable-audio-output'] });
  try {
    const page = await browser.newPage({ baseURL, deviceScaleFactor: 2 });
    await page.goto('/about');
    const measured = await page.evaluate(async () => {
      const line = document.createElement('span');
      line.style.cssText = 'position:absolute;white-space:nowrap';
      line.textContent = document.querySelector('main')!.textContent!.replace(/\s+/g, ' ').slice(0, 2000);
      document.body.append(line);
      /** Null if the font did not load: it is not declared, or not installed on this machine. */
      const width = async (family: string, weight: number) => {
        const faces = await document.fonts.load(`${weight} 16px "${family}"`, line.textContent!).catch(() => []);
        if (!faces.length || faces.some((f) => f.status !== 'loaded')) return null;
        line.style.font = `${weight} 16px "${family}"`;
        return line.getBoundingClientRect().width;
      };
      const found = [];
      for (const weight of [400, 600, 700]) {
        const inter = await width('Inter', weight);
        for (const family of ['Inter Arial', 'Inter Roboto']) found.push({ weight, family, inter, width: await width(family, weight) });
      }
      return found;
    });
    for (const weight of [400, 600, 700]) {
      const loaded = measured.filter((m) => m.weight === weight && m.inter && m.width);
      expect(
        loaded.length,
        `Neither "Inter Arial" nor "Inter Roboto" loaded at weight ${weight}. This test needs Arial or Roboto on the machine: sudo apt-get install -y fontconfig fonts-roboto. If one is installed, look at the @font-face rules in src/app.css.`
      ).toBeGreaterThan(0);
      // Unscaled, Arial and Roboto are 2 to 8% off.
      for (const m of loaded) expect(Math.abs(m.width! / m.inter! - 1), `${m.family} at ${weight}, off from Inter by`).toBeLessThan(0.03);
    }
  } finally {
    await browser.close();
  }
});
