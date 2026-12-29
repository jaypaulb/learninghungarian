import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { parse } from 'yaml';

type Item = { hu: string; en: string; answer?: string };

/** Every item of the "by ear" drills, to answer whichever a round asks. */
const ITEMS: Item[] = ['numbers', 'big-numbers', 'prices', 'times', 'dates'].flatMap(
  (name) => parse(readFileSync(fileURLToPath(new URL(`../../content/drills/${name}.yaml`, import.meta.url)), 'utf8')).frames[0].items
);
const clipId = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 20);

/** The clips of new drills are not in git: any committed one stands in for them. */
export const testAudio = (page: Page) =>
  page.route('**/audio/**', (route) =>
    route.fulfill({ contentType: 'audio/mpeg', body: readFileSync(fileURLToPath(new URL('../../static/audio/f/526ed49fbdaa7a247960.mp3', import.meta.url))) })
  );

/** Answers the item on the page rightly, whichever way round it is asked. */
export async function answerByEar(page: Page) {
  const exercise = page.locator('[data-exercise-type]');
  if ((await exercise.getAttribute('data-exercise-type')) === 'fill_blank') {
    const asked = (await exercise.locator('p').first().innerText()).split(' in words:')[0].trim();
    await page.getByLabel('answer').fill(ITEMS.find((i) => i.en === asked)!.hu);
    await page.keyboard.press('Enter');
    return;
  }
  const src = (await exercise.locator('audio').getAttribute('src'))!;
  const item = ITEMS.find((i) => src.split('?')[0].endsWith(`${clipId(i.hu)}.mp3`))!;
  if (item.answer) return exercise.getByRole('button', { name: item.answer, exact: true }).click();
  await page.getByLabel('what you heard').fill(item.en);
  await page.keyboard.press('Enter');
}
