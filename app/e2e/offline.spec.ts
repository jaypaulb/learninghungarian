import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, request as forward, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext, Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { startApp } from './helpers/app';
import { WITH_LANGUAGES } from './helpers/languages';
import { FLIP_EXERCISE } from './helpers/review';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { answerWhich, sayItDrill, toneMicrophone } from './helpers/say-it';
import { audioUrlFor } from '../scripts/audio-lib.mjs';

// Exercise the real service worker, disabled by default in playwright.config.ts.
test.use({ serviceWorkers: 'allow' });

const LESSON = '/learn/a1-smoke-test';
const SPEAKING = '/learn/a1-alphabet';
const STORY = '/read/story-reader-test';
const ENDING = '/read/story-ending-test';
const PW = 'correct horse battery';
const email = () => `e2e-offline-${crypto.randomUUID()}@example.com`;

const exercise = (page: Page, n: number) => page.locator(`[data-exercise-id="a1-smoke-test-ex${n}"]`);
const exported = async (page: Page) => (await page.request.get('/account/export')).json();
const box = (page: Page) => page.getByTestId('save-offline');
const mark = (page: Page) => page.getByTestId('offline-mark');

async function signUp(page: Page, address = email()) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  await waitForHydration(page);
  return address;
}

const SAVE = { en: ['Save for offline', '✓ Saved for offline'], de: ['Für offline speichern', '✓ Offline gespeichert'] };
async function save(page: Page, path: string, lang: 'en' | 'de' = 'en') {
  await page.goto(path);
  await box(page).getByRole('button', { name: SAVE[lang][0] }).click();
  await expect(box(page).getByRole('button', { name: SAVE[lang][1] })).toBeVisible({ timeout: 40_000 });
}

/** No connection, for the pages and for the service worker. */
async function goOffline(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('/health').then(() => 'reached', () => 'no connection'))).toBe('no connection');
}

/** What the device holds: saved pages, unsent events and recordings. */
const held = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('lh-offline', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const count = (store: string) =>
      new Promise<number>((resolve) => {
        const asked = db.transaction(store).objectStore(store).count();
        asked.onsuccess = () => resolve(asked.result);
      });
    const all = { pages: await count('pages'), events: await count('events'), files: (await caches.has('lh-files')) ? (await (await caches.open('lh-files')).keys()).length : 0 };
    db.close();
    return all;
  });

test('a browser that refuses the service worker explains why saving failed', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript(() => {
    navigator.serviceWorker.register = async () => { throw new Error('registration blocked'); };
  });
  await page.goto(LESSON);
  await box(page).getByRole('button', { name: /Save for offline/ }).click();
  await expect(box(page)).toContainText('This browser cannot save pages.');
  await expect(box(page).getByRole('button', { name: /Save for offline/ })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('a visitor saves a story, and reads and hears it without a connection', { tag: '@a11y' }, async ({ page, context }) => {
  await page.goto(STORY);
  await expect(box(page).getByRole('button', { name: /^Save for offline \(\d+\.\d MB\)$/ })).toBeEnabled();
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'save-story', box(page));
  await save(page, STORY);
  await shots(page, 'X01', 'saved-story', box(page));

  await goOffline(context, page);
  await page.goto('/offline');
  await expect(mark(page)).toBeVisible();
  await expect(page.getByTestId('saved').getByRole('listitem')).toHaveCount(1);
  await page.getByTestId('saved').getByRole('link').click();
  await page.waitForURL(`**${STORY}`);
  await waitForHydration(page);
  await expect(page.getByTestId('interlinear')).toBeVisible();
  await expect(mark(page)).toBeVisible();
  await shots(page, 'X01', 'story-offline');

  await page.getByRole('button', { name: 'Play sentence 1', exact: true }).click();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
  await expect(page.getByTitle('Audio failed to play')).toHaveCount(0);
  // The recording is whole, so the player can also go to the middle of it.
  expect(await page.locator('audio').evaluate((a: HTMLAudioElement) => a.seekable.end(0) > 0 && a.duration < Infinity)).toBe(true);
});

test("a saved dialogue keeps each speaker's own voice, whichever is chosen", async ({ page, context }) => {
  const DIALOGUE = '/read/story-dialogue-test'; // the other voice has every one of these texts too
  const lines = ['Jó napot kívánok!', 'Mennyibe kerül?', 'Köszönöm szépen, viszontlátásra!'].map((hu) => audioUrlFor(hu, 'f'));
  lines.push(...['Jó napot kívánok!', 'A kenyér hatszáz forint.'].map((hu) => audioUrlFor(hu, 'm')));
  const choose = (voice: 'Female' | 'Male') => page.getByRole('banner').getByRole('button', { name: `${voice} voice`, exact: true }).click();
  await page.goto(DIALOGUE);
  await waitForHydration(page);
  await choose('Male');
  await save(page, DIALOGUE);
  expect((await page.evaluate(async () => (await (await caches.open('lh-files')).keys()).map((r) => new URL(r.url).pathname))).sort()).toEqual(lines.sort());
  // The same recordings serve both choices, so the other one asks for nothing new.
  await choose('Female');
  await expect(box(page).getByRole('button', { name: '✓ Saved for offline' })).toBeVisible();
  await choose('Male');

  await goOffline(context, page);
  await page.goto('/offline');
  await expect(page.getByTestId('saved').getByRole('listitem')).toContainText('both voices');
  await page.goto(DIALOGUE);
  await waitForHydration(page);
  for (const [n, voice] of [[1, 'f'], [2, 'm']] as const) {
    await page.getByRole('button', { name: `Play sentence ${n}`, exact: true }).click();
    await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => (a.currentTime > 0.2 ? new URL(a.src).pathname : ''))).toBe(audioUrlFor('Jó napot kívánok!', voice));
  }
  await expect(page.getByTitle('Audio failed to play')).toHaveCount(0);
});

test('an answer given in a lesson without a connection survives a reload and is recorded once', async ({ page, context }) => {
  await signUp(page);
  await save(page, LESSON);
  await goOffline(context, page);
  await page.goto(LESSON);
  await exercise(page, 1).getByLabel('answer').fill('szia');
  await exercise(page, 1).getByRole('button', { name: 'Check' }).click();
  await expect(exercise(page, 1).getByTestId('feedback')).toBeVisible();
  await expect.poll(async () => (await held(page)).events).toBe(1);
  await page.reload();
  await waitForHydration(page);
  await page.goto('/offline');
  await expect(page.getByTestId('unsent')).toContainText('One thing you did is kept');
  await page.goto(LESSON);

  await context.setOffline(false);
  await expect.poll(async () => (await exported(page)).attemptLog.length).toBe(1);
  await expect(mark(page)).toHaveCount(0);
  await expect.poll(async () => (await held(page)).events).toBe(0);
  await page.goto(LESSON);
  const body = await exported(page);
  expect(body.exerciseProgress).toEqual([expect.objectContaining({ exerciseId: 'a1-smoke-test-ex1', attempts: 1, bestResult: 'correct' })]);
  expect(body.attemptLog).toHaveLength(1);
});

test('a recording is never kept or sent later: speaking says that it needs a connection', async ({ page, context }) => {
  const speech: string[] = [];
  context.on('request', (r) => void (/\/api\/(speech|pronounce)$/.test(r.url()) && speech.push(r.url())));
  const needsConnection = 'This needs a connection, and you are offline.';
  await signUp(page);
  await save(page, SPEAKING);
  const ex = page.locator('[data-exercise-type="speaking"]').first();
  const stored = () => page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) for (const { url } of await (await caches.open(name)).keys()) urls.push(new URL(url).pathname);
    return urls.filter((path) => path.startsWith('/api/'));
  });

  // The connection goes while the learner speaks.
  await toneMicrophone(page);
  await ex.getByTestId('record').click();
  await page.waitForTimeout(500); // record something
  await goOffline(context, page);
  await ex.getByTestId('stop').click();
  await expect(ex).toContainText(needsConnection);
  expect(speech.length).toBeGreaterThan(0); // tried once, from the page

  // The saved page, opened without one: nothing is recorded at all.
  await page.goto(SPEAKING);
  await waitForHydration(page);
  await toneMicrophone(page);
  await ex.getByTestId('record').click();
  await expect(ex).toContainText(needsConnection);
  await expect(ex.getByTestId('stop')).toHaveCount(0);
  expect((await held(page)).events).toBe(0);
  expect(await stored()).toEqual([]);

  const tried = speech.length;
  await context.setOffline(false);
  await expect(mark(page)).toHaveCount(0);
  await page.goto(SPEAKING);
  await page.waitForLoadState('networkidle');
  expect(speech.length).toBe(tried);
  expect((await exported(page)).attemptLog).toEqual([]);
});

test('saying a word of a sound pair needs a connection too', async ({ page, context }) => {
  const drill = await sayItDrill();
  try {
    await signUp(page);
    await answerWhich(page, drill.path);
    await toneMicrophone(page);
    const step = page.getByTestId('say-it');
    await step.getByRole('button', { name: '● Record' }).click();
    await page.waitForTimeout(500); // record something
    await goOffline(context, page);
    await step.getByRole('button', { name: '■ Stop' }).click();
    await expect(step).toContainText('This needs a connection, and you are offline.');
    await expect(step).not.toContainText(/could not check|No remark/);
    await step.getByRole('button', { name: '● Say it again' }).click();
    await expect(step.getByRole('button', { name: '■ Stop' })).toHaveCount(0);
    await expect(step).toContainText('This needs a connection, and you are offline.');
  } finally {
    await drill.remove();
  }
});

test('a visitor answers offline, and the answer joins the account made later', async ({ page, context }) => {
  await save(page, LESSON);
  await goOffline(context, page);
  await page.goto(LESSON);
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect(exercise(page, 2).getByTestId('done')).toBeVisible();
  await page.reload();
  await expect(exercise(page, 2).getByTestId('done')).toBeVisible();
  // Slow, so that what the visitor saved becomes the account's only while the list is open.
  await page.route('**/api/offline', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await context.setOffline(false);
  await signUp(page);
  await expect.poll(async () => (await exported(page)).attemptLog.length).toBe(1);
  // What the visitor saved is the learner's now, made for the account.
  await page.goto('/offline');
  await expect(page.getByTestId('saved').getByRole('listitem')).toHaveCount(1);
  await goOffline(context, page);
  await page.goto(LESSON);
  await expect(page.getByText('You are not signed in')).toHaveCount(0);
});

test('a story finished offline is finished once the connection is back', async ({ page, context }) => {
  await signUp(page);
  await save(page, ENDING);
  await goOffline(context, page);
  await page.goto(ENDING);
  await expect(mark(page)).toBeVisible();
  await page.getByRole('button', { name: 'I have finished the story' }).click();
  await expect(page.getByTestId('finished')).toContainText('will be sent when you are connected');
  await context.setOffline(false);
  await expect.poll(async () => JSON.stringify(await exported(page))).toContain('"finished"');
  await page.goto(ENDING);
  await expect(page.getByText('You have read this story')).toBeVisible();
});

test('a saved story brings its dictation and shadowing, and a dictated sentence is sent later', async ({ page, context }) => {
  await signUp(page);
  await save(page, STORY);
  await goOffline(context, page);
  await page.goto(STORY);
  await page.getByRole('link', { name: 'Shadowing' }).click();
  await expect(page.getByRole('heading', { name: 'Shadowing' })).toBeVisible();
  await page.goto(STORY);
  await page.getByRole('link', { name: 'Dictation' }).click();
  await expect(page.getByRole('heading', { name: 'Dictation' })).toBeVisible();
  await waitForHydration(page);
  await page.getByRole('button', { name: 'Play the sentence' }).click();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
  await page.getByLabel('What you hear').fill('Jó napot kívánok');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(page.getByTestId('marked').locator('li').first()).toBeVisible();
  await expect.poll(async () => (await held(page)).events).toBe(1);
  await page.reload();

  await context.setOffline(false);
  await expect.poll(async () => (await exported(page)).attemptLog).toEqual([expect.objectContaining({ source: 'story', ref: expect.stringMatching(/^story:story-reader-test:/), result: 'wrong' })]);
  await expect.poll(async () => (await held(page)).events).toBe(0);

  // One row in the list, and what came with it goes with it: only the list itself is left.
  await page.goto('/offline');
  await expect(page.getByTestId('saved').getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove' }).first().click();
  await expect(page.getByText('Nothing is saved yet')).toBeVisible();
  expect(await held(page)).toEqual({ pages: 1, events: 0, files: 0 });
});

test('an answer that the device has no room for is not passed off as saved, and is sent from the open page', { tag: '@a11y' }, async ({ page, context }) => {
  await signUp(page);
  await save(page, LESSON);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'events') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await goOffline(context, page);
  await page.goto(LESSON);
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect(page.getByTestId('unsaved')).toContainText('Your last answer is not saved. Keep this page open');
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'answer-not-saved', page.getByTestId('unsaved'));
  expect((await held(page)).events).toBe(0);
  await context.setOffline(false);
  await expect(page.getByTestId('unsaved')).toHaveCount(0);
  expect((await exported(page)).attemptLog).toHaveLength(1);
});

test('a visitor is told when the device has no room for an answer', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(LESSON);
  await page.evaluate(() => {
    for (let size = 1 << 20; size; size >>= 1)
      try {
        for (;;) localStorage.setItem(`fill-${crypto.randomUUID()}`, 'x'.repeat(size));
      } catch {
        // full for pieces of this size
      }
  });
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect(page.getByTestId('guest-full')).toContainText('Your last answer is not saved. This device has no room');
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'visitor-no-room', page.getByTestId('guest-full'));
  // It goes once an answer is kept.
  await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('fill-')).forEach((key) => localStorage.removeItem(key)));
  await exercise(page, 1).getByLabel('answer').fill('szia');
  await exercise(page, 1).getByRole('button', { name: 'Check' }).click();
  await expect(page.getByTestId('guest-full')).toHaveCount(0);
});

test('two tabs that are connected again send a look at a word once', async ({ page, context }) => {
  await signUp(page);
  await save(page, STORY);
  const other = await context.newPage();
  await other.goto('/about');
  await goOffline(context, page);
  await page.goto(STORY);
  await expect(mark(page)).toBeVisible();
  await page.getByRole('button', { name: 'Hide all English' }).click();
  await page.getByRole('button', { name: /tap to check$/ }).first().click();
  await page.getByRole('button', { name: 'I have finished the story' }).click();
  await expect(page.getByTestId('finished')).toContainText('will be sent when you are connected');
  expect((await held(page)).events).toBe(2);

  let looks = 0;
  await context.route('**/api/words/reveal', async (route) => {
    looks++;
    await new Promise((resolve) => setTimeout(resolve, 1000)); // long enough for the other tab to see it waiting
    await route.continue();
  });
  await context.setOffline(false);
  await expect.poll(async () => (await held(page)).events).toBe(0);
  expect(looks).toBe(1);
  const { words } = await exported(page);
  expect(words.reduce((sum: number, w: { reveals: number }) => sum + w.reveals, 0)).toBe(1);
});

test('offline without offline-reviews neither saves review cards nor queues grades', async ({ page, context }) => {
  await signUp(page);
  await page.request.post('/api/attempts', { data: { exerciseId: FLIP_EXERCISE, result: 'wrong' } });
  await page.goto('/review');
  await expect(box(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'flip review card' }).click();
  const grade = page.getByRole('button', { name: 'Knew it' });
  await expect(grade).toBeVisible();
  await goOffline(context, page);
  await expect(page.getByTestId('no-grading')).toContainText('You can grade this card when you are connected again');
  await expect(grade).toHaveCount(0);
  await shots(page, 'X01', 'review-no-grading');

  await context.setOffline(false);
  await page.route('**/api/review', (route) => route.fulfill({ status: 503 }));
  await grade.click();
  await expect(page.getByTestId('unsaved')).toBeVisible();
  expect((await held(page)).events).toBe(0);
  await page.unroute('**/api/review');
  await expect(page.getByTestId('unsaved')).toHaveCount(0);
  const { attemptLog, reviewLog } = await exported(page);
  expect(attemptLog.filter((e: { source: string }) => e.source === 'review')).toHaveLength(1);
  expect(reviewLog).toMatchObject([{ beforeCard: null }, { beforeCard: null }]);
});

for (const [how, press] of [
  ['forgetting the device', async (tab: Page) => {
    await tab.goto('/offline');
    await tab.getByRole('button', { name: 'Remove everything' }).click();
    await tab.getByRole('button', { name: 'Really remove everything' }).click();
    await expect(tab.getByText('Nothing is saved yet')).toBeVisible();
  }],
  ['signing out', async (tab: Page) => {
    await tab.getByRole('button', { name: 'Sign out' }).click();
    await tab.waitForURL((url) => url.pathname === '/');
  }],
  ['deleting the account', async (tab: Page) => {
    await tab.goto('/account');
    await tab.getByText('Delete my account').click();
    await tab.getByRole('button', { name: /Really delete/ }).click();
    await tab.waitForURL((url) => url.pathname !== '/account');
  }]
] as const)
  test(`${how} ends a save that is under way in another tab`, async ({ page, context }) => {
    await signUp(page);
    await save(page, LESSON);
    const other = await context.newPage();
    await other.goto(LESSON);
    let goOn!: () => void;
    const paused = new Promise<void>((resolve) => (goOn = resolve));
    await page.route('**/audio/**', async (route) => {
      await paused;
      await route.continue();
    });
    await page.goto(STORY);
    const asked = page.waitForRequest('**/audio/**');
    await box(page).getByRole('button', { name: 'Save for offline' }).click();
    await asked;
    await press(other);
    await expect.poll(() => held(other)).toEqual({ pages: 0, events: 0, files: 0 });
    goOn();
    await expect(box(page).getByRole('alert')).toContainText(/not saved|account that is signed in has changed/);
    expect(await held(other)).toEqual({ pages: 0, events: 0, files: 0 });
  });

test('a saved story keeps its pictures', async ({ page, context }) => {
  // The pictures are not in git, so any will do; gone afterwards, as they are without a connection.
  const body = readFileSync(new URL('../static/icons/icon-192.png', import.meta.url));
  let there = true;
  await context.route('**/img/**', (route) => (there ? route.fulfill({ contentType: 'image/png', body }) : route.abort()));
  await save(page, '/read/story-picture-test');
  there = false;
  await goOffline(context, page);
  await page.goto('/read/story-picture-test');
  const pictures = page.locator('main').getByRole('img');
  await expect(pictures).toHaveCount(2);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(192);
  }
});

test('without a connection, what is not saved says so', { tag: '@a11y' }, async ({ page, context }) => {
  await signUp(page);
  await save(page, LESSON);
  await page.request.post('/api/attempts', { data: { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' } });
  await page.goto('/review');
  await goOffline(context, page);
  // open already
  await expect(page.getByTestId('needs-connection')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'review-open-offline');
  // a form does not end in the browser's error page
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByTestId('offline-notice')).toContainText('Nothing was sent');

  for (const path of ['/review', STORY, '/', '/account']) {
    await page.goto(path, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pipeline smoke test' })).toBeVisible();
    expect(page.url()).toContain(path);
  }
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'not-saved');

  // a link in a page that is open, which the browser would not load whole
  await page.goto(LESSON);
  await page.getByTestId('next-lesson').click();
  await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'This needs a connection' })).toHaveCount(0);
});

test('the list shows what is saved, and Remove removes it with its recordings', { tag: '@a11y' }, async ({ page, context }) => {
  await page.goto('/offline');
  await expect(page.getByText('Nothing is saved yet')).toBeVisible();
  await save(page, STORY);
  await save(page, LESSON);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Saved for offline' }).click();
  const rows = page.getByTestId('saved').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Story' })).toContainText(/female voice · \d+\.\d MB/);
  await expect(page.getByTestId('used')).toContainText('MB');
  await expectNoA11yViolations(page);
  await shots(page, 'X01', 'saved-list');
  await rows.filter({ hasText: 'Story' }).getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveCount(1);
  await goOffline(context, page);
  await page.goto(STORY, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
  await page.goto('/offline');
  await page.getByRole('button', { name: 'Remove everything' }).click();
  await page.getByRole('button', { name: 'Really remove everything' }).click();
  await expect(page.getByText('Nothing is saved yet')).toBeVisible();
  expect(await held(page)).toEqual({ pages: 0, events: 0, files: 0 });
});

test('the chosen voice is the one that is saved', async ({ page, context }) => {
  await page.goto(STORY);
  await page.getByRole('banner').getByRole('button', { name: 'Male voice', exact: true }).click();
  await save(page, STORY);
  const files = await page.evaluate(async () => (await (await caches.open('lh-files')).keys()).map((r) => new URL(r.url).pathname));
  expect(files.length).toBeGreaterThan(0);
  expect(files.every((f) => f.startsWith('/audio/m/'))).toBe(true);
  await page.getByRole('banner').getByRole('button', { name: 'Female voice', exact: true }).click();
  await expect(box(page).getByRole('button', { name: /^Save for offline/ })).toBeVisible(); // not in this voice
  await page.getByRole('banner').getByRole('button', { name: 'Male voice', exact: true }).click();
  await goOffline(context, page);
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Play sentence 1', exact: true }).click();
  await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
});

test('signing out removes saved pages and stored events, and nobody else sees them', async ({ page, context }) => {
  await signUp(page);
  await save(page, STORY);
  // An answer the server cannot take now: signing out says so first.
  await page.route(/\/api\/(attempts|progress\/merge)$/, (route) => route.fulfill({ status: 503 }));
  await page.goto(LESSON);
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect.poll(async () => (await held(page)).events).toBe(1);
  expect((await held(page)).files).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByTestId('offline-notice')).toContainText('1 of your answers could not be sent');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect.poll(() => held(page)).toEqual({ pages: 0, events: 0, files: 0 });

  await signUp(page);
  await page.goto('/offline');
  await expect(page.getByText('Nothing is saved yet')).toBeVisible();
  await goOffline(context, page);
  await page.goto(STORY, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
});

test('deleting the account removes them too', async ({ page }) => {
  await signUp(page);
  await save(page, LESSON);
  await page.goto('/account');
  await page.getByText('Delete my account').click();
  await page.getByRole('button', { name: /Really delete/ }).click();
  await page.waitForURL((url) => url.pathname !== '/account');
  await expect.poll(() => held(page)).toEqual({ pages: 0, events: 0, files: 0 });
});

test('a page saved in an account is not shown once its session has ended in another way', async ({ page, context }) => {
  const address = await signUp(page);
  await save(page, LESSON);
  // As when it runs out, or an administrator ends it: no sign-out to notice.
  await context.clearCookies();
  await goOffline(context, page);
  await page.goto(LESSON, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
  await expect(page.getByText(address)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Pipeline smoke test' })).toHaveCount(0);

  // The next account to sign in removes the pages.
  await context.setOffline(false);
  await signUp(page);
  await expect.poll(async () => (await held(page)).pages).toBe(0);
});

test('nothing covers the save button in a session on a story with a player', async ({ page }) => {
  await signUp(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Start' }).click();
  await expect(page.getByTestId('session-bar')).toBeVisible();
  const id = new URL(page.url()).searchParams.get('session')!;
  const saveButton = box(page).getByRole('button', { name: 'Save for offline' });
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.goto(`${STORY}?session=${id}`);
    await saveButton.click({ trial: true });
    await page.getByRole('button', { name: 'Play the story' }).click({ trial: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('the site can be installed', async ({ page, request }) => {
  await page.goto('/');
  const address = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(new URL(address!, page.url()).pathname)).json();
  expect(manifest).toMatchObject({ start_url: '/', display: 'standalone', theme_color: '#0f766e' });
  for (const { src } of manifest.icons) expect((await request.get(src)).headers()['content-type']).toBe('image/png');
  const session = await page.context().newCDPSession(page);
  expect((await session.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
});

test.describe('a site that changes', () => {
  // Stands before the app, for visitors: it can answer later than the app, or something else.
  let proxy: Server;
  let app: URL;
  let url: string;
  let slow: boolean;
  let down: boolean;
  /** An address the site answers with an error, and how often it was asked for. */
  let broken: { path: string; asked: number };
  let change: (path: string, body: string) => string;
  let own: ChildProcess | undefined;
  /** Puts a copy of the app behind the proxy that offers a choice of language. */
  const withLanguages = async () => {
    const site = await startApp(WITH_LANGUAGES);
    own = site.app;
    app = new URL(site.url);
  };
  test.beforeEach(async ({ baseURL }) => {
    slow = down = false;
    broken = { path: '', asked: 0 };
    change = (_, body) => body;
    app = new URL(baseURL!);
    proxy = createServer((req, res) => {
      if (down) return void res.destroy();
      if (slow) return; // never answers
      if (req.url === broken.path) {
        broken.asked++;
        return void res.writeHead(500).end();
      }
      const headers = { ...req.headers, host: app.host, 'accept-encoding': 'identity' };
      req.pipe(
        forward({ host: app.hostname, port: app.port, path: req.url, method: req.method, headers }, async (answer) => {
          const parts: Buffer[] = [];
          for await (const part of answer) parts.push(part as Buffer);
          let body = Buffer.concat(parts);
          if (/html|javascript|json/.test(answer.headers['content-type'] ?? '')) body = Buffer.from(change(req.url!, body.toString()));
          const { 'content-length': _, 'transfer-encoding': __, etag: ___, ...rest } = answer.headers;
          // no-store: a real new build has new file names, here only the contents change
          res.writeHead(answer.statusCode!, { ...rest, 'cache-control': 'no-store', 'content-length': body.length }).end(body);
        }).on('error', () => res.destroy())
      );
    });
    await new Promise<void>((resolve) => proxy.listen(0, 'localhost', resolve));
    url = `http://localhost:${(proxy.address() as AddressInfo).port}`;
  });
  test.afterEach(() => {
    proxy.closeAllConnections();
    proxy.close();
    own?.kill();
    own = undefined;
  });

  test('a saved page is shown when the site does not answer in time', async ({ page }) => {
    await save(page, url + LESSON);
    slow = true;
    await page.goto(url + LESSON);
    await expect(exercise(page, 1)).toBeVisible();
  });

  test('a saved page is shown only to the account that is signed in', async ({ page, context }) => {
    const address = await signUp(page); // cookies do not depend on the port
    await save(page, url + LESSON);
    // Only the page that asks gets saved pages this way: the marker of an account does not.
    expect(await page.evaluate(() => fetch('/api/offline', { headers: { 'x-account': 'none' } }).then((r) => r.headers.get('content-type')))).toContain('json');
    down = true;
    await page.goto(url + LESSON);
    await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
    await expect(exercise(page, 2).getByTestId('feedback')).toBeVisible();
    // The session has run out: there was no sign-out to notice.
    await context.clearCookies();
    for (const path of [LESSON, '/about']) {
      await page.goto(url + path, { waitUntil: 'load' });
      await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
      expect(await page.content()).not.toContain(address);
      expect(await page.content()).not.toContain('Pipeline smoke test');
    }
  });

  test('a saved page is not shown to an account that signs in while the site is slow to answer', async ({ page, context }) => {
    const address = await signUp(page);
    await save(page, url + LESSON);
    slow = true;
    const asked = page.waitForRequest(url + LESSON);
    const opened = page.goto(url + LESSON, { waitUntil: 'load' });
    await asked;
    await context.addCookies([{ name: 'lh_account', value: 'someone-else', url }]);
    await page.waitForTimeout(6000); // longer than the worker waits before it shows a saved page
    down = true;
    proxy.closeAllConnections();
    await opened;
    await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
    expect(await page.content()).not.toContain(address);
  });

  for (const [lang, where, heading, tryAgain, knewIt] of [
    ['en', '', 'This needs a connection', 'Try again', 'Knew it'],
    ['de', ', in German', 'Dafür brauchst du eine Verbindung', 'Noch einmal versuchen', 'Gewusst']
  ] as const) {
    /** As if the language had been chosen in another tab. */
    const chosen = () => ({ name: 'lh_lang', value: lang, url });

    test(`a saved review and its queued grade stay with the original account${where}`, async ({ page, context }) => {
      const site = await startApp({ PUBLIC_FEATURES: 'offline,offline-reviews,languages', ORIGIN: url });
      app = new URL(site.url);
      try {
        await signUp(page);
        const other = await context.cookies();
        await context.clearCookies();
        const address = await signUp(page);
        const owner = await context.cookies();
        await page.request.post('/api/attempts', { data: { exerciseId: FLIP_EXERCISE, result: 'wrong' } });
        await context.addCookies([{ ...chosen(), name: 'lang' }]);
        await save(page, url + '/review', lang);
        const savedAnswer = async () => {
          const marker = (await context.cookies(url)).find((c) => c.name === 'lh_account')!.value;
          return page.evaluate(async (owner) => {
            const answer = await fetch('/review', { headers: { 'x-saved-for': owner } });
            return answer.headers.get('x-saved-answer');
          }, marker);
        };
        down = true;
        await page.goto(url + '/review');
        expect(await savedAnswer()).toBe('copy');
        await page.getByRole('button', { name: 'flip review card' }).click();
        await page.getByRole('button', { name: knewIt, exact: true }).click();
        await expect.poll(async () => (await held(page)).events).toBe(1);

        // Session replaced in another tab without an explicit sign-out or a storage wipe.
        await page.goto('about:blank', { waitUntil: 'load' });
        await context.addCookies(other);
        await page.goto(url + '/review', { waitUntil: 'load' });
        await expect(page.getByRole('heading', { name: heading })).toBeVisible();
        expect(await savedAnswer()).toBe('list');
        expect(await page.content()).not.toContain(address);
        let sent = 0;
        page.on('request', (req) => { if (req.url() === url + '/api/review') sent++; });
        down = false;
        await page.goto(url + '/offline');
        await expect(page.getByText('Nothing is saved yet')).toBeVisible();
        await expect(page.getByTestId('unsent')).toHaveCount(0);
        expect((await exported(page)).reviewLog).toEqual([]);
        expect((await held(page)).events).toBe(1);
        expect(sent).toBe(0);

        await context.addCookies(owner);
        await page.goto(url + '/review');
        await expect.poll(async () => (await held(page)).events).toBe(0);
        expect((await exported(page)).reviewLog).toHaveLength(2);
      } finally {
        site.app.kill();
      }
    });

    test(`the list of saved pages goes when the account changes in another tab${where}`, async ({ page, context }) => {
      if (lang === 'de') await withLanguages();
      await signUp(page);
      const mine = (await context.cookies(url)).find((c) => c.name === 'lh_account')!.value;
      await save(page, url + LESSON);
      await context.addCookies([chosen()]);
      down = true;
      await page.goto(`${url}/about`, { waitUntil: 'load' });
      const title = page.getByText('Pipeline smoke test');
      await expect(title).toBeVisible();
      for (const event of ['focus', 'pageshow', 'visibilitychange'])
        for (const [value, titles] of [['someone-else', 0], [mine, 1]] as const) {
          // Both at once, a moment later: an event of the browser's own also makes the page load itself again, which must not cut off this call.
          await page.evaluate(
            ([name, value]) =>
              void setTimeout(() => {
                document.cookie = `lh_account=${value}; path=/`;
                (name === 'visibilitychange' ? document : window).dispatchEvent(new Event(name));
              }),
            [event, value]
          );
          await expect(title).toHaveCount(titles);
          await expect(page.getByRole('heading', { name: heading })).toBeVisible();
        }
    });

    test(`an address with two slashes does not bring in the page of another site${where}`, async ({ page, context, browser }) => {
      if (lang === 'de') await withLanguages();
      const asked: string[] = [];
      const other = createServer((req, res) => {
        asked.push(`${req.method} ${req.url}`);
        res.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-saved-for, x-saved-in' });
        res.end("<h1>Another site</h1><script>window.name = 'was here'</script>");
      });
      await new Promise<void>((resolve) => other.listen(0, '127.0.0.1', resolve));
      try {
        const path = `//127.0.0.1:${(other.address() as AddressInfo).port}/x`;
        await save(page, url + LESSON);
        await context.addCookies([chosen()]);
        down = true;
        const ask = await (await page.goto(url + path, { waitUntil: 'load' }))!.text();
        await expect(page.getByRole('heading', { name: heading })).toBeVisible();
        expect(await page.evaluate(() => window.name)).toBe('');
        expect(asked).toEqual([]);

        // The same page where no worker answers it: what comes from the network is not written either.
        const without = await browser.newContext({ serviceWorkers: 'block' });
        await without.addCookies([chosen()]);
        const alone = await without.newPage();
        for (const answer of ['unmarked', 'none']) {
          await alone.route('**/*', (route) =>
            route.request().isNavigationRequest()
              ? route.fulfill({ contentType: 'text/html', body: ask })
              : answer === 'none'
                ? route.abort()
                : route.fulfill({ contentType: 'text/html', body: "<h1>Another site</h1><script>window.name = 'was here'</script>" })
          );
          await alone.goto(`${url}/about`);
          await expect(alone.getByRole('heading', { name: heading })).toBeVisible();
          await expect(alone.getByRole('link', { name: tryAgain })).toBeVisible();
          await expect(alone.locator('html')).toHaveAttribute('lang', lang);
          expect(await alone.evaluate(() => window.name)).toBe('');
          await alone.unrouteAll();
        }
        await without.close();
      } finally {
        other.closeAllConnections();
        other.close();
      }
    });
  }

  test('a saved lesson is saved again when its content has a new version', async ({ page, context }) => {
    await save(page, url + LESSON);
    const changed = 'Pipeline smoke test, second version';
    change = (path, body) => (path === '/api/offline' ? body.replace(/("\/learn\/a1-smoke-test":)\d+/, '$1999') : body.replaceAll('Pipeline smoke test', changed));
    await page.goto(`${url}/about`);
    await expect
      .poll(() =>
        page.evaluate(
          (path) =>
            new Promise((resolve) => {
              const open = indexedDB.open('lh-offline', 1);
              open.onsuccess = () => {
                const asked = open.result.transaction('pages').objectStore('pages').get(['none', path]);
                asked.onsuccess = () => {
                  open.result.close();
                  resolve(asked.result.version);
                };
              };
            }),
          LESSON
        )
      )
      .toBe(999);
    await goOffline(context, page);
    await page.goto(url + LESSON);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(changed);
  });

  const ALPHABET = '/learn/a1-alphabet';
  const [GERMAN, ENGLISH] = ['Das ungarische Alphabet und seine Laute', 'The Hungarian alphabet & sounds'];
  /** The title of a visitor's copy of a page. */
  const titleOf = (page: Page, path: string) =>
    page.evaluate(
      (path) =>
        new Promise((resolve) => {
          const open = indexedDB.open('lh-offline', 1);
          open.onsuccess = () => {
            const asked = open.result.transaction('pages').objectStore('pages').get(['none', path]);
            asked.onsuccess = () => {
              open.result.close();
              resolve(asked.result?.title);
            };
          };
        }),
      path
    );
  /** What the worker says above a saved page in another language. */
  const savedIn = (page: Page) => page.locator('#saved-in');
  /** What a screen reader takes this text to be in. */
  const langOf = (page: Page, text: string) => page.getByText(text, { exact: true }).evaluate((el) => el.closest('[lang]')!.getAttribute('lang'));

  test('a saved page keeps its language and says so, until it is saved again in the one chosen', async ({ page, context }) => {
    await withLanguages();
    const speak = (lang: string) => context.addCookies([{ name: 'lang', value: lang, url }]);
    const saved = page.getByTestId('saved');
    await speak('de');
    await save(page, url + ALPHABET, 'de');
    await page.goto(`${url}/offline`);
    await expect(saved).toContainText(GERMAN);
    await expect(saved).not.toContainText(/saved in|gespeichert/i); // the list itself is a page in English
    await expect(saved.getByRole('link').locator('span')).toHaveAttribute('lang', 'de');

    // English from now on. The site says what there is to save again, and then fails to send the lesson.
    await speak('en');
    broken = { path: ALPHABET, asked: 0 };
    await page.goto(`${url}/offline`);
    await expect.poll(() => broken.asked).toBeGreaterThan(0);
    await expect(saved).toContainText(GERMAN);
    await expect(saved).toContainText('saved in German');
    await expect(saved.getByRole('link').locator('span')).toHaveAttribute('lang', 'de');
    await expect(savedIn(page)).toHaveCount(0); // this page came from the site
    down = true;
    await page.goto(url + ALPHABET);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GERMAN);
    await expect(savedIn(page)).toContainText('This page was saved in German.');
    await expect(savedIn(page)).toHaveAttribute('lang', 'en');
    await waitForHydration(page);
    await expect(savedIn(page)).toHaveCount(1);
    await expect(box(page).getByRole('link', { name: 'Deine gespeicherten Seiten' })).toBeVisible();
    await expect(box(page).getByRole('button')).toHaveText('✓ Offline gespeichert');
    await page.goto(`${url}/offline`);
    await expect(saved).toContainText('saved in German');
    await page.goto(`${url}/about`, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('listitem')).toContainText('Saved in German');
    expect(await langOf(page, GERMAN)).toBe('de');

    // The connection comes back while the German copy is open: it is saved again in English, title and all, and the open page stays.
    await page.goto(url + ALPHABET);
    await waitForHydration(page);
    await goOffline(context, page);
    await expect(box(page).getByRole('button')).toHaveText('✓ Offline gespeichert');
    down = false;
    broken.path = '';
    const again = page.waitForResponse(url + ALPHABET);
    await context.setOffline(false); // the browser's own `online` event
    await again;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GERMAN);
    await expect.poll(() => titleOf(page, ALPHABET)).toBe(ENGLISH);
    down = true; // so that nothing below can save it again
    await page.goto(`${url}/offline`);
    await expect(saved).toContainText(ENGLISH);
    await expect(saved).not.toContainText(GERMAN);
    await page.goto(url + ALPHABET);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ENGLISH);
    await expect(savedIn(page)).toHaveCount(0);
  });

  test('without a connection, someone who chose German is told so in German', { tag: '@a11y' }, async ({ page, context }) => {
    await withLanguages();
    await context.addCookies([{ name: 'lang', value: 'de', url }]);
    await save(page, url + ALPHABET, 'de');
    down = true;
    await page.goto(`${url}/about`, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dafür brauchst du eine Verbindung');
    await expect(page).toHaveTitle('Dafür brauchst du eine Verbindung · Magyarul');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('complementary')).toContainText(/Maschinell übersetzt.*\(Machine-translated, not yet checked by a native speaker\.\)/s);
    expect(await langOf(page, GERMAN)).toBe('de');
    await expect(page.getByRole('listitem')).not.toContainText('gespeichert');
    await expect(page.getByRole('main')).not.toContainText(/connection|saved/i);
    // The list follows a choice made in another tab. The choice and the event come in one step, a moment after this call has
    // answered: a list that is still loading loads again by itself when it sees the choice, and would cut off a later call.
    for (const [lang, heading] of [['en', 'This needs a connection'], ['de', 'Dafür brauchst du eine Verbindung']]) {
      await page.evaluate((lang) => {
        setTimeout(() => {
          document.cookie = `lh_lang=${lang}; path=/`;
          window.dispatchEvent(new Event('focus'));
        });
      }, lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    }
    await shots(page, 'Z05', 'not-saved');
    await expectNoA11yViolations(page);
    await page.getByRole('link', { name: GERMAN }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(GERMAN);
    await expect(savedIn(page)).toHaveCount(0);
  });

  test('a page saved in English says so in German, until another page is opened', { tag: '@a11y' }, async ({ page, context }) => {
    await withLanguages();
    await save(page, url + ALPHABET);
    change = (path, body) => (path === '/api/offline' ? 'no' : body);
    await context.addCookies([{ name: 'lh_lang', value: 'de', url }]);
    down = true;
    await page.goto(url + ALPHABET);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ENGLISH);
    await expect(savedIn(page)).toContainText('Diese Seite wurde auf Englisch gespeichert.');
    await expect(savedIn(page)).toContainText('Machine-translated, not yet checked by a native speaker.');
    await expect(savedIn(page)).toHaveAttribute('lang', 'de');
    await waitForHydration(page);
    await expect(box(page).getByRole('link', { name: 'Your saved pages' })).toBeVisible();
    await expect(box(page).getByRole('button')).toHaveText('✓ Saved for offline');
    await shots(page, 'Z05', 'saved-in-english');
    await expectNoA11yViolations(page);
    down = false;
    await page.getByTestId('next-lesson').click();
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(ENGLISH);
    await expect(savedIn(page)).toHaveCount(0);
  });

  test('an account that changes its language in another tab is told in that one, and only of its own pages', async ({ page, context }) => {
    await withLanguages();
    await signUp(page);
    await save(page, url + LESSON); // in English, and this tab stays open
    const other = await context.newPage();
    await other.goto(new URL('/about', app).href);
    await other.getByRole('contentinfo').getByRole('button', { name: 'Deutsch' }).click();
    await expect(other.getByRole('contentinfo').getByRole('button', { name: 'Deutsch' })).toHaveAttribute('aria-pressed', 'true');
    down = true;
    await page.getByTestId('next-lesson').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dafür brauchst du eine Verbindung');
    await expect(page.getByRole('listitem')).toContainText('Auf Englisch gespeichert');
    expect(await langOf(page, 'Pipeline smoke test')).toBe('en');
    await page.goto(url + LESSON);
    await expect(exercise(page, 1)).toBeVisible();
    await expect(savedIn(page)).toContainText('Diese Seite wurde auf Englisch gespeichert.');

    await context.addCookies([{ name: 'lh_account', value: 'someone-else', url }]);
    await page.goto(url + LESSON, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dafür brauchst du eine Verbindung');
    await expect(page.getByRole('listitem')).toHaveCount(0);
    expect(await page.content()).not.toContain('Pipeline smoke test');
  });

  test('a tab from before the language was changed saves what the site shows now', async ({ page, context }) => {
    await withLanguages();
    await context.addCookies([{ name: 'lang', value: 'de', url }]);
    await page.goto(url + ALPHABET);
    const save = box(page).getByRole('button', { name: 'Für offline speichern' });
    await expect(save).toBeEnabled();
    const other = await context.newPage();
    await context.addCookies([{ name: 'lang', value: 'en', url }]);
    await other.goto(`${url}/about`);
    await save.click();
    await expect(box(page).getByRole('button', { name: '✓ Offline gespeichert' })).toBeVisible({ timeout: 40_000 });
    await other.goto(`${url}/offline`);
    await expect(other.getByTestId('saved')).toContainText(ENGLISH);
    await expect(other.getByTestId('saved')).not.toContainText(GERMAN);
  });

  test('a new version of the site is offered, and saved pages keep working in it', async ({ page, context }) => {
    await save(page, url + LESSON);
    const shells = () => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('lh-shell-')));
    const [first] = await shells();
    const build = first.slice('lh-shell-'.length);
    change = (path, body) => (/service-worker\.js|_app|^\/(about|learn|offline)/.test(path) ? body.replaceAll(build, `${build}9`) : body);
    await page.goto(`${url}/about`);
    await expect(page.getByTestId('update')).toContainText('A new version is ready');
    await shots(page, 'X01', 'update');
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByTestId('update')).toHaveCount(0);
    await expect.poll(shells).toHaveLength(1);
    expect(await shells()).toEqual([`${first}9`]);
    await goOffline(context, page);
    await page.goto(url + LESSON);
    await expect(exercise(page, 1)).toBeVisible();
  });
});
