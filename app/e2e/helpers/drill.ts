import type { Page } from '@playwright/test';

/** The right answer to the item of `drill-inessive` on the page. Its words are few, so their endings are written out. */
const FORMS: Record<string, string> = Object.fromEntries(
  `boltban étteremben kertben lakásban nappaliban várban házban vízben táskában szekrényben kávéban könyvben regényben
  novellában versben újságban szerződésben`.split(/\s+/).map((form) => [form.slice(0, -3).replace(/á$/, 'a'), form])
);
export async function rightAnswer(page: Page): Promise<string> {
  const word = /\((.+?)\)/.exec(await page.locator('[data-exercise-type="fill_blank"]').innerText())![1];
  return FORMS[word];
}
