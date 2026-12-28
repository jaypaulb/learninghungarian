import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { allowMicrophone, holdMicrophone, microphoneAsked } from './helpers/microphone';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';
import { audioUrlFor } from '../scripts/audio-lib.mjs';

// launchOptions here replace the ones in playwright.config.ts, so the two for sound are repeated.
test.use({ launchOptions: { args: ['--mute-audio', '--disable-audio-output', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

const STORY = '/read/story-reader-test'; // ten sentences with audio
const S1 = audioUrlFor('Jó napot kívánok! Egy kávét kérek. Köszönöm szépen!');
const CLIP = readFileSync(new URL('fixtures/clips/one.mp3', import.meta.url));
const shortClips = (page: Page) => page.route('**/audio/**', (route) => route.fulfill({ contentType: 'audio/mpeg', body: CLIP }));

const signIn = (page: Page) => page.context().setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-practice-${crypto.randomUUID()}@example.com` });
const box = (page: Page) => page.getByLabel('What you hear');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const results = (page: Page) => page.getByTestId('marked').locator('li').evaluateAll((all) => all.map((li) => li.getAttribute('data-result')));
const check = async (page: Page, typed: string) => {
  await box(page).fill(typed);
  await button(page, 'Check').click();
};

test('the story page leads to both modes', async ({ page }) => {
  await page.goto(STORY);
  await page.getByRole('link', { name: 'Dictation' }).click();
  await page.waitForURL(`**${STORY}/dictation`);
  await expect(page.getByRole('heading', { name: 'Dictation' })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Shadowing' }).click();
  await page.waitForURL(`**${STORY}/shadow`);
  await expect(page.getByRole('heading', { name: 'Shadowing' })).toBeVisible();
});

test('dictation marks each word, adds up the totals and keeps the events', async ({ page }) => {
  await signIn(page);
  await shortClips(page);
  await page.goto(`${STORY}/dictation`);
  await expect(page.getByText('Köszönöm')).toHaveCount(0); // not before Check
  await button(page, '0.75×').click();
  await button(page, 'Play the sentence').click();
  expect(await page.locator('audio').evaluate((a: HTMLAudioElement) => [new URL(a.src).pathname, a.playbackRate])).toEqual([S1, 0.75]);

  await box(page).fill('j');
  await button(page, 'ó').click();
  await expect(box(page)).toHaveValue('jó');
  await expect(box(page)).toBeFocused();

  const saved = () => page.waitForResponse((r) => r.url().endsWith('/api/attempts') && r.ok());
  let stored = saved();
  await check(page, 'jo napot kívánok egy kávét kérek köszönöm szépen');
  expect(await results(page)).toEqual(['accent', ...Array(7).fill('correct')]);
  await stored;
  await expect(button(page, 'Next sentence')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeFocused();

  stored = saved();
  const result = page.locator('main').getByRole('status');
  await expect(result).toHaveText(''); // there before the result, so that it is announced
  await check(page, 'Kérek egy almát és két almát.');
  expect(await results(page)).toEqual(['correct', 'correct', 'wrong', 'correct', 'correct', 'correct']);
  await stored;
  await expect(result).toMatchAriaSnapshot(`
    - status:
      - list "The sentence, word by word":
        - listitem: Kérek ✓ correct
        - listitem: egy ✓ correct
        - listitem: kávét ✗ wrong
  `);
  await button(page, 'Next sentence').click();
  stored = saved();
  await box(page).fill('Ez a kávé nagyon finom!');
  await box(page).press('Enter');
  await stored;
  await button(page, 'Next sentence').click();
  for (let n = 4; n <= 10; n++) await button(page, 'Skip sentence').click();

  const totals = page.getByTestId('totals');
  await expect(totals).toContainText('1 correct, 1 accents only, 1 with mistakes, 7 skipped');
  await expect(totals).toContainText('17 correct, 1 accents only, 1 wrong');

  const data = await (await page.request.get('/account/export')).json();
  expect(data.attemptLog.map((e: Record<string, unknown>) => [e.source, e.ref, e.result, e.exerciseId])).toEqual(
    expect.arrayContaining([
      ['story', 'story:story-reader-test:s1', 'accent', null],
      ['story', 'story:story-reader-test:s2', 'wrong', null],
      ['story', 'story:story-reader-test:s3', 'correct', null]
    ])
  );
  expect(data.attemptLog).toHaveLength(3);
  expect([data.lessonProgress, data.exerciseProgress]).toEqual([[], []]);
});

test('a dictation answer for no such sentence is refused', async ({ page }) => {
  await signIn(page);
  await page.goto(`${STORY}/dictation`);
  const account = (await (await page.request.get('/api/progress/merge')).json()).accountId;
  for (const ref of ['story:story-reader-test:s99', 'story:no-such-story:s1', 'story:story-reader-test:s1:x']) {
    const res = await page.request.post('/api/attempts', { data: { ref, result: 'correct', eventId: crypto.randomUUID(), accountId: account } });
    expect(res.status(), ref).toBe(404);
  }
  expect((await page.request.post('/api/attempts', { data: { ref: 'story:story-reader-test:s1', result: 'correct' } })).status()).toBe(400);
});

test('a visitor can dictate, and nothing is sent', async ({ page }) => {
  await shortClips(page);
  const sent: string[] = [];
  page.on('request', (r) => void (r.method() !== 'GET' && sent.push(r.url())));
  await page.goto(`${STORY}/dictation`);
  await check(page, 'Jó');
  await expect(page.getByTestId('marked')).toContainText('wrong');
  expect(sent).toEqual([]);
});

test('shadowing records, plays the model and then the recording, and uploads nothing', async ({ page }) => {
  await signIn(page);
  await shortClips(page);
  const requests: { method: string; body: Buffer | null }[] = [];
  page.context().on('request', (r) => void requests.push({ method: r.method(), body: r.postDataBuffer() }));
  await page.goto(`${STORY}/shadow`);
  await expect(page.getByText('it is never')).toBeVisible();
  await expect(button(page, 'Play both')).toHaveCount(0);

  await button(page, '● Record').click();
  await expect(button(page, '■ Stop recording')).toBeVisible();
  await page.waitForTimeout(700); // capture some fake-mic audio
  await button(page, '■ Stop recording').click();
  await expect(button(page, 'Play both')).toBeVisible();

  await page.locator('audio').evaluate((a: HTMLAudioElement) => {
    const w = window as unknown as { played: string[]; ends: number };
    w.played = [];
    w.ends = 0;
    a.addEventListener('playing', () => w.played.push(a.src));
    a.addEventListener('ended', () => w.ends++);
  });
  await button(page, 'Play both').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { ends: number }).ends)).toBe(2);
  const played = await page.evaluate(() => (window as unknown as { played: string[] }).played);
  expect(played).toEqual([expect.stringContaining(S1), expect.stringMatching(/^blob:/)]);
  await expect(button(page, 'Play the sentence')).toBeVisible();

  await button(page, 'Next sentence →').click();
  await expect(button(page, 'Play both')).toHaveCount(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((r) => r.method !== 'GET' || r.body)).toEqual([]);
});

test('a blocked microphone is explained', async ({ page }) => {
  await page.addInitScript(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))));
  await page.goto(`${STORY}/shadow`);
  await button(page, '● Record').click();
  await expect(page.getByRole('alert')).toContainText('The microphone is blocked. Allow it in the address bar.');
  await expect(button(page, '● Record')).toBeEnabled();
});

test('a microphone granted after the sentence has changed records nothing', async ({ page }) => {
  await holdMicrophone(page);
  await page.goto(`${STORY}/shadow`);
  await button(page, '● Record').click();
  await microphoneAsked(page);
  await button(page, 'Next sentence →').click();
  expect(await allowMicrophone(page)).toEqual({ tracks: ['ended'], started: 0 });
});

test('dictation is accessible', { tag: '@a11y' }, async ({ page }) => {
  await shortClips(page);
  await page.goto(`${STORY}/dictation`);
  await expectWithinBudget(page);
  await expectNoA11yViolations(page);
  await shots(page, 'R17', 'dictation-start');
  await check(page, 'Jo napot kívánok! Egy almát kérek. Köszönöm!');
  await expect(page.getByTestId('marked')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'R17', 'dictation-marked');
});

test('shadowing is accessible', { tag: '@a11y' }, async ({ page }) => {
  await shortClips(page);
  await page.goto(`${STORY}/shadow`);
  await expectWithinBudget(page);
  await button(page, '● Record').click();
  await page.waitForTimeout(300);
  await button(page, '■ Stop recording').click();
  await expect(button(page, 'Play both')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'R17', 'shadowing-recorded');
});
