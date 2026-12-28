// Pictures between the sentences of a story, and the reading-aloud view of a bedtime story.
import { existsSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const STORY = '/read/story-picture-test'; // four sentences, pictures above the first and the third
const SNOW = 'Children building a snowman in front of a house in winter.';
const READING = 'A woman reading a book in an armchair by a window with a cat beside her.';
const CLIP = readFileSync(new URL('fixtures/clips/one.mp3', import.meta.url));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Reading aloud: Péter nem alszik.' });
const open = (page: Page) => page.getByRole('button', { name: 'Reading aloud' }).click();
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name }).click();

/** The pictures are not in git: a checkout that has not pulled them can only be checked for the names. */
async function expectLoaded(page: Page, alt: string) {
  const img = page.getByRole('img', { name: alt }).last();
  await img.scrollIntoViewIfNeeded();
  const file = (await img.getAttribute('src'))!;
  if (existsSync(new URL(`../static${file}`, import.meta.url))) await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
}

test('a picture stands above its sentence, in both modes, and dictation and shadowing still work', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(STORY);
  await expectWithinBudget(page);
  await expect(page.locator('#s1').getByRole('img', { name: SNOW })).toBeVisible();
  await expect(page.locator('#s3').getByRole('img', { name: READING })).toBeVisible();
  await expect(page.locator('main').getByRole('img')).toHaveCount(2);
  await expectLoaded(page, READING);
  await expectLoaded(page, SNOW);
  await expectNoA11yViolations(page);
  await shots(page, 'R10', 'picture', page.getByRole('img', { name: SNOW }));

  await page.getByRole('button', { name: 'Tap for help' }).click();
  // The picture starts a paragraph, so it is above the sentence it belongs to.
  expect(await page.getByTestId('tap').locator('img, p').evaluateAll((all) => all.map((e) => e.getAttribute('alt') ?? e.querySelectorAll('[id^=s]').length))).toEqual([SNOW, 2, READING, 2]);

  for (const mode of ['dictation', 'shadow']) {
    await page.goto(`${STORY}/${mode}`);
    await expect(page.getByRole('heading', { name: 'Sentence 1 of 4' })).toBeVisible();
  }
});

test('reading aloud: one sentence on the screen, under the last picture', { tag: '@a11y' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(STORY);
  await open(page);
  const text = page.getByTestId('aloud');
  await expect(text).toContainText('hideg');
  await expect(text).toContainText('cold');
  await expect(text).not.toContainText('gyerekek');
  const [picture, screen] = [await dialog(page).getByRole('img', { name: SNOW }).boundingBox(), page.viewportSize()!];
  expect(picture).toEqual({ x: 0, y: 0, width: screen.width, height: screen.height / 2 });
  await expectLoaded(page, SNOW);
  await expectNoA11yViolations(page);
  await shots(page, 'R10', 'reading-aloud');

  await expect(dialog(page).getByRole('button', { name: 'Back' })).toHaveAttribute('aria-disabled', 'true');
  await press(page, 'Next');
  await expect(text).toContainText('gyerekek');
  await expect(dialog(page).getByRole('img', { name: SNOW })).toBeVisible(); // until the next picture
  // The focus stays on Next, so the new sentence is announced, each language as itself.
  await expect(dialog(page).getByRole('button', { name: 'Next' })).toBeFocused();
  const announced = dialog(page).locator('[aria-live=polite][aria-atomic=true]');
  await expect(announced).toContainText(/^Sentence 2 of 4\. .*gyerekek.* [A-Z].*children/);
  await expect(announced.locator('[lang=hu]')).toContainText('gyerekek');
  await press(page, 'Next');
  await expect(dialog(page).getByRole('img', { name: READING })).toBeVisible();
  await dialog(page).getByText('Show sentence in English').click();
  await expect(text.getByText('I am reading a book.')).toBeVisible();

  // Closed by mistake: the page is at that sentence, and the view opens at it again.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('#s3')).toBeFocused();
  await expect(page.locator('#s3')).toBeInViewport();
  await open(page);
  await expect(text).toContainText('könyvet');
  await press(page, 'Back');
  await expect(text).toContainText('gyerekek');
  await press(page, 'Next');
  await press(page, 'Next');
  await press(page, 'The end');
  await expect(page.getByTestId('finished')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Szép munka!/ })).toBeFocused();
});

test('reading aloud plays the sentence on the screen, and turning the page stops it', async ({ page }) => {
  await page.route('**/audio/**', (route) => route.fulfill({ contentType: 'audio/mpeg', body: CLIP }));
  await page.goto(STORY);
  await open(page);
  await press(page, 'Next');
  const audio = page.locator('audio');
  // Slowed down, or the short clip could end before the page is turned.
  await audio.evaluate((a: HTMLAudioElement) => a.addEventListener('playing', () => (a.playbackRate = 0.1)));
  await press(page, 'Play this sentence');
  await expect(dialog(page).getByRole('button', { name: 'Pause' })).toBeVisible();
  await press(page, 'Next');
  await expect(dialog(page).getByRole('button', { name: 'Play this sentence' })).toBeVisible();
  expect(await audio.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
});

for (const [name, leave] of [
  ['Close', (page: Page) => press(page, 'Close')],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ['The end', (page: Page) => press(page, 'The end')]
] as const) {
  test(`reading aloud: ${name} stops the sentence that plays`, async ({ page }) => {
    await page.route('**/audio/**', (route) => route.fulfill({ contentType: 'audio/mpeg', body: CLIP }));
    await page.goto(STORY);
    await open(page);
    for (const _ of [1, 2, 3]) await press(page, 'Next');
    const audio = page.locator('audio');
    await audio.evaluate((a: HTMLAudioElement) => a.addEventListener('playing', () => (a.playbackRate = 0.1)));
    await press(page, 'Play this sentence');
    await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0);
    await leave(page);
    await expect(dialog(page)).toHaveCount(0);
    expect(await audio.evaluate((a: HTMLAudioElement) => a.paused && !a.ended)).toBe(true);
  });
}

test('closing it in the tap mode also goes to its sentence', async ({ page }) => {
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Tap for help' }).click();
  await open(page);
  for (const _ of [1, 2, 3]) await press(page, 'Next');
  await press(page, 'Close');
  await expect(page.locator('#s4')).toBeFocused();
  await expect(page.locator('#s4')).toBeInViewport();
});

test('a finish that fails says so in the view, and can be tried again there', { tag: '@a11y' }, async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-aloud-${crypto.randomUUID()}@example.com` });
  await page.goto(STORY);
  await open(page);
  for (const _ of [1, 2, 3]) await press(page, 'Next');
  await page.route('**/progress', (route) => route.abort());
  await press(page, 'The end');
  await expect(dialog(page).getByRole('alert')).toContainText('Couldn’t save that you finished');
  await expectNoA11yViolations(page);
  await page.unroute('**/progress');
  await press(page, 'The end');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Szép munka!/ })).toBeFocused();
});

test('a learner’s place and words are kept from reading aloud', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-aloud-${crypto.randomUUID()}@example.com` });
  await page.goto(STORY);
  await open(page);
  const saved = page.waitForResponse((r) => r.url().endsWith('/progress') && r.ok());
  for (const _ of [1, 2, 3]) await press(page, 'Next');
  await saved;
  await press(page, 'The end');
  await expect(page.getByTestId('finished')).toBeVisible();
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByText('You have read this story')).toBeVisible();
});

test('only bedtime stories offer it, also those without pictures', async ({ page }) => {
  await page.goto('/read/story-reader-test');
  await expect(page.getByRole('button', { name: 'Tap for help' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Reading aloud' })).toHaveCount(0);
  await page.goto('/read/story-hol-a-hold');
  await open(page);
  await expect(page.getByTestId('aloud')).toContainText('Este');
  await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(0);
});
