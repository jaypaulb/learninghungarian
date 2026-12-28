import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, type Locator, type Page } from '@playwright/test';

const SCREENS = fileURLToPath(new URL('../../../docs/screens/', import.meta.url));
const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 }
];

/**
 * Saves the page at phone and desktop size to docs/screens/<packageId>/<name>-<width>.png.
 * Like Playwright's own snapshots, a picture that exists is kept unless the run has
 * `--update-snapshots`; otherwise every test run would change other packages' pictures.
 * `centre` is scrolled to the middle at each size, for something further down the page. `open` then
 * opens what resizing or scrolling closes, such as the word popover.
 */
export async function shots(page: Page, packageId: string, name: string, centre?: Locator, open?: () => Promise<unknown>) {
  const retake = ['all', 'changed'].includes(test.info().config.updateSnapshots);
  const before = page.viewportSize();
  for (const size of SIZES) {
    const path = `${SCREENS}${packageId}/${name}-${size.width}.png`;
    if (existsSync(path) && !retake) {
      console.log(`Kept the existing ${path}. To retake it, add: --update-snapshots`);
      continue;
    }
    await page.setViewportSize(size);
    await centre?.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await open?.();
    await page.screenshot({ path });
  }
  if (before) await page.setViewportSize(before);
}
