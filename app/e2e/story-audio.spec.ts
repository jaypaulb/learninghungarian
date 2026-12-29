import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';
import { startApp } from './helpers/app';
import { audioUrlFor } from '../scripts/audio-lib.mjs';

// Runs in Chromium and in Firefox (playwright.config.ts).
const STORY = '/read/story-reader-test'; // ten sentences, A1: the English under the words
const TAP = '/read/story-reader-test-2'; // six sentences, B1: plain text
const S1 = audioUrlFor('Jó napot kívánok! Egy kávét kérek. Köszönöm szépen!');
const S2 = audioUrlFor('Kérek egy kávét és két almát.');
const DIALOGUE = '/read/story-dialogue-test'; // five sentences, real-life: b answers a in the same words
const HELLO = audioUrlFor('Jó napot kívánok!');
const S4 = audioUrlFor('Ki ez? — Ő Anna. Ő tanár.');
const male = (url: string) => url.replace('/f/', '/m/');
/** The clip's own path, also when it is asked for by its take. */
const plain = (path: string) => path.replace(/^\/audio\/take\/\w+\//, '/audio/');
const all = (n: number, from = 1) => Array.from({ length: n - from + 1 }, (_, i) => `s${from + i}`);

const clip = (name: string) => readFileSync(new URL(`fixtures/clips/${name}.mp3`, import.meta.url));
const ONE = clip('one'); // 0.6 s
const TWO = clip('two'); // 0.4 s

const sentence = (page: Page, n: number) => page.locator(`#s${n}`);
const bar = (page: Page) => page.getByRole('region', { name: 'Listen to the story' });
const play = (page: Page) => bar(page).getByRole('button', { name: 'Play the story' });
const pause = (page: Page) => bar(page).getByRole('button', { name: 'Pause' });
const one = (page: Page, n: number) => page.getByRole('button', { name: `Play sentence ${n}`, exact: true });
const chip = (page: Page) => page.getByTitle('Audio failed to play');
const current = (page: Page) => page.locator('[aria-current="true"][id^="s"]');
const element = <T>(page: Page, read: (a: HTMLAudioElement) => T) => page.locator('audio').evaluate(read as never) as Promise<T>;

/** Every clip is one of the two short ones, except those that are missing. Gives the addresses asked for. */
async function shortClips(page: Page, missing: (path: string) => boolean = () => false) {
  const asked: string[] = [];
  await page.route('**/audio/**', (route) => {
    const path = plain(new URL(route.request().url()).pathname);
    asked.push(path);
    if (missing(path)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: 'audio/mpeg', body: path === S1 ? ONE : TWO });
  });
  return asked;
}

/** The sentences in the order in which they are highlighted, however fast. */
async function highlighted(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = ((window as never as { seen: string[] }).seen = []);
    new MutationObserver((changes) => {
      for (const { target } of changes) if ((target as Element).getAttribute('aria-current') === 'true') seen.push((target as Element).id);
    }).observe(document.querySelector('main')!, { subtree: true, attributeFilter: ['aria-current'] });
  });
  return () => page.evaluate(() => (window as never as { seen: string[] }).seen);
}

/** So slow that the clip at hand does not end during the test. */
const hold = (page: Page) => element(page, (a) => void (a.playbackRate = 0.07));

test('plays the story from the first sentence to the last, highlights each, and starts again', async ({ page }) => {
  const asked = await shortClips(page);
  await page.goto(STORY);
  const seen = await highlighted(page);
  await expect(current(page)).toHaveCount(0);
  expect(asked).toEqual([]);

  await play(page).click();
  await expect(pause(page)).toBeVisible();
  await expect.poll(seen).toEqual(all(10));
  await expect(play(page)).toBeVisible(); // the end
  await expect(current(page)).toHaveCount(0);
  await expect(chip(page)).toHaveCount(0);
  // Hearing a story is not finishing it.
  await expect(page.getByTestId('finished')).toHaveCount(0);

  await play(page).click();
  await expect.poll(async () => (await seen())[10]).toBe('s1');
});

test('fetches one clip ahead and no more, and goes on where it was paused', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => void (r.url().includes('/audio/') && asked.push(plain(new URL(r.url()).pathname))));
  await page.goto(STORY); // with its real clips: the first is some seconds long
  await play(page).click();
  await hold(page);
  await expect(sentence(page, 1)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => [...new Set(asked)]).toEqual([S1, S2]);
  await expect.poll(() => element(page, (a) => a.currentTime)).toBeGreaterThan(0);

  await pause(page).click();
  await expect(play(page)).toBeFocused(); // the same button
  const at = await element(page, (a) => (a.paused ? a.currentTime : -1));
  expect(at).toBeGreaterThan(0);
  await expect(sentence(page, 1)).toHaveAttribute('aria-current', 'true');
  await play(page).click();
  await hold(page);
  await expect(pause(page)).toBeVisible();
  expect(await element(page, (a) => a.currentTime)).toBeGreaterThanOrEqual(at);
  expect([...new Set(asked)]).toEqual([S1, S2]);
});

test('the speed holds from clip to clip, keeps the pitch, and changes in the middle of one', async ({ page }) => {
  await page.goto(STORY);
  const speed = (name: string) => bar(page).getByRole('button', { name, exact: true });
  await expect(speed('1×')).toHaveAttribute('aria-pressed', 'true');
  await speed('0.75×').click();
  await element(page, (a) => void (a.loop = true)); // no clip ends, however slow the machine
  await play(page).click();
  const now = () => element(page, (a) => [a.playbackRate, a.preservesPitch, a.paused]);
  expect(await now()).toEqual([0.75, true, false]);
  await bar(page).getByRole('button', { name: 'Next sentence' }).click();
  await expect(sentence(page, 2)).toHaveAttribute('aria-current', 'true');
  expect(await now()).toEqual([0.75, true, false]);
  await speed('1×').click();
  expect((await now())[0]).toBe(1);
  await expect(speed('1×')).toHaveAttribute('aria-pressed', 'true');
});

test('goes back and forward by a sentence, also while paused', async ({ page }) => {
  await shortClips(page);
  await page.goto(STORY);
  const next = bar(page).getByRole('button', { name: 'Next sentence' });
  const previous = bar(page).getByRole('button', { name: 'Previous sentence' });
  await expect(previous).toBeDisabled();
  for (const n of [1, 2, 3]) {
    await next.click();
    await expect(sentence(page, n)).toHaveAttribute('aria-current', 'true');
  }
  await previous.click();
  await expect(sentence(page, 2)).toHaveAttribute('aria-current', 'true');
  expect(await element(page, (a) => a.paused)).toBe(true);
  const seen = await highlighted(page);
  await play(page).click();
  await expect.poll(seen).toEqual(all(10, 3)); // the second was highlighted already
});

test('the button of a sentence plays that one only', async ({ page }) => {
  const asked = await shortClips(page);
  await page.goto(TAP);
  await one(page, 3).click();
  await expect(sentence(page, 3)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => element(page, (a) => a.ended)).toBe(true);
  await expect(play(page)).toBeVisible();
  await expect(sentence(page, 3)).toHaveAttribute('aria-current', 'true');
  expect(new Set(asked).size).toBe(1);
  // The story goes on from there.
  const seen = await highlighted(page);
  await play(page).click();
  await expect.poll(seen).toEqual(all(6, 4));
});

test('listen first: a sentence shows when its clip has been heard, and only then are its words met', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await shortClips(page);
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Listen first' }).click();
  const word = (n: number, text: string) => sentence(page, n).locator('[data-word]').getByText(text, { exact: true });
  const met = (key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem('lh.read.words.v1') ?? '{}')[k] ?? 0, key);
  for (const n of [1, 4, 10]) await expect(sentence(page, n).locator('[data-word]').first()).toBeHidden();
  await expect(sentence(page, 4).getByText('Show sentence')).toBeHidden();
  await sentence(page, 4).scrollIntoViewIfNeeded();
  // Observers are told in the order they were made: once this one is, the page knows what is on the screen.
  await page.evaluate(() => new Promise<void>((seen) => new IntersectionObserver(() => seen()).observe(document.querySelector('#s4')!)));
  expect(await met('tanár|teacher')).toBe(0);

  await one(page, 4).click();
  await expect(word(4, 'teacher')).toBeVisible();
  await expect.poll(() => met('tanár|teacher')).toBe(1);
  await expect(word(5, 'three')).toBeHidden();

  await page.getByRole('button', { name: 'Tap for help' }).click();
  await expect(sentence(page, 4).getByText('tanár')).toBeVisible();
  await expect(sentence(page, 5).getByText('Három')).toBeHidden();
  await page.getByRole('button', { name: 'Listen first' }).click();
  await expect(sentence(page, 5).getByText('Három')).toBeVisible();
});

test('a clip that cannot be loaded is marked and skipped, and its text is not kept hidden', async ({ page }) => {
  await shortClips(page, (path) => path === S2);
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Listen first' }).click();
  const seen = await highlighted(page);
  await play(page).click();
  await expect(sentence(page, 2).getByTitle('Audio failed to play')).toBeVisible();
  await expect(sentence(page, 2).locator('[data-word]').first()).toBeVisible();
  await expect.poll(seen).toEqual(all(10));
  await expect(chip(page)).toHaveCount(1);
  await expect(play(page)).toBeVisible();
});

for (const [voice, first] of [['Female', S1], ['Male', male(S1)]] as const) {
  test(`${voice} voice: a clip that fails after Pause leaves the story paused until Play`, async ({ page }) => {
    const asked: string[] = [];
    let answer = () => {};
    const late = new Promise<void>((done) => (answer = done));
    await page.route('**/audio/**', async (route) => {
      const path = plain(new URL(route.request().url()).pathname);
      asked.push(path);
      if (path !== first) return route.fulfill({ contentType: 'audio/mpeg', body: TWO });
      await late;
      await route.fulfill({ status: 404 });
    });
    await page.clock.install();
    await page.goto(STORY);
    await bar(page).getByRole('button', { name: `${voice} voice`, exact: true }).click();
    const seen = await highlighted(page);
    await play(page).click();
    await expect.poll(() => asked).toContain(first);
    await pause(page).click();
    answer();
    await expect.poll(() => element(page, (a) => a.error?.code)).toBe(4); // it has failed
    await page.clock.runFor(1000); // the next sentence would start after 300 ms
    await expect(play(page)).toBeVisible();
    expect(await element(page, (a) => [a.paused, new URL(a.src).pathname.replace(/^\/audio\/take\/\w+\//, '/audio/')])).toEqual([true, first]);
    expect(await seen()).toEqual(['s1']);

    await play(page).click();
    await expect.poll(async () => (await seen()).at(-1)).toBe('s10');
    // In the female voice the clip is missing altogether; the male voice has the female one to fall back on.
    await expect(chip(page)).toHaveCount(voice === 'Female' ? 1 : 0);
    if (voice === 'Male') expect(asked).toContain(S1);
  });
}

test('listen first: a look at a meaning counts no word of a sentence that is still hidden', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await shortClips(page);
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Listen first' }).click();
  await page.getByRole('button', { name: 'Hide all English' }).click();
  const met = (key: string) => page.evaluate((k) => JSON.parse(localStorage.getItem('lh.read.words.v1') ?? '{}')[k] ?? 0, key);
  await one(page, 4).click();
  await sentence(page, 4).getByRole('button', { name: /^tanár/ }).click();
  await expect(sentence(page, 4)).toContainText('teacher');
  await expect.poll(() => met('ki|who')).toBe(1);
  expect(await met('alma|apple (object)')).toBe(0); // only in the second, still hidden
  await one(page, 2).click();
  await expect.poll(() => met('alma|apple (object)')).toBe(1);
});

test('a sentence without a clip has no button, is skipped, and is never hidden', async ({ page }) => {
  await shortClips(page);
  await page.route('**/__data.json*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(`"${S2}"`, 'null') });
  });
  await page.goto('/read');
  await page.locator(`main a[href="${STORY}"]`).first().click();
  await page.waitForURL(`**${STORY}`);
  await expect(one(page, 1)).toBeVisible();
  await expect(one(page, 2)).toHaveCount(0);
  await expect(one(page, 3)).toBeVisible();
  await page.getByRole('button', { name: 'Listen first' }).click();
  await expect(sentence(page, 2).locator('[data-word]').first()).toBeVisible();
  const seen = await highlighted(page);
  await play(page).click();
  await expect.poll(seen).toEqual(['s1', ...all(10, 3)]);
});

test('a sentence that has only one voice plays in that one', async ({ page }) => {
  const asked = await shortClips(page, (path) => path === male(S2));
  await page.goto(STORY);
  await bar(page).getByRole('button', { name: 'Male voice', exact: true }).click();
  const seen = await highlighted(page);
  await play(page).click();
  await expect.poll(async () => (await seen()).slice(0, 4)).toEqual(all(4));
  expect(asked).toContain(male(S1));
  expect(asked).toContain(S2);
  expect(asked).not.toContain(S1);
  expect(asked).toContain(male(S4));
  await expect(chip(page)).toHaveCount(0);
});

test('another voice says the current sentence again, and either switch changes both', async ({ page }) => {
  await page.goto(STORY);
  await play(page).click();
  await hold(page);
  await bar(page).getByRole('button', { name: 'Male voice', exact: true }).click();
  await hold(page);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Male voice', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(plain(await element(page, (a) => new URL(a.src).pathname))).toBe(male(S1));
  await expect.poll(() => element(page, (a) => a.played.length)).toBeGreaterThan(0);
  await expect(pause(page)).toBeVisible();
  await expect(sentence(page, 1)).toHaveAttribute('aria-current', 'true');

  await pause(page).click();
  await page.getByRole('banner').getByRole('button', { name: 'Female voice' }).click();
  await play(page).click();
  expect(plain(await element(page, (a) => new URL(a.src).pathname))).toBe(S1);
});

test.describe('a real-life dialogue', () => {
  const src = async (page: Page) => plain(await element(page, (a) => new URL(a.src).pathname));
  const choose = (page: Page, voice: 'Female' | 'Male') => page.getByRole('banner').getByRole('button', { name: `${voice} voice`, exact: true }).click();

  for (const voice of ['Female', 'Male'] as const)
    test(`${voice} chosen: a is the woman and b the man`, async ({ page }) => {
      const asked = await shortClips(page);
      await page.goto(DIALOGUE);
      await choose(page, voice);
      await expect(bar(page).getByRole('button', { name: /voice/ })).toHaveCount(0);
      await expect(bar(page).getByText('In a dialogue each speaker keeps their own voice.')).toBeVisible();
      const seen = await highlighted(page);
      await play(page).click();
      await expect.poll(seen).toEqual(all(5));
      await expect(play(page)).toBeVisible();
      expect([...new Set(asked)]).toEqual([
        HELLO,
        male(HELLO),
        audioUrlFor('Mennyibe kerül?'),
        male(audioUrlFor('A kenyér hatszáz forint.')),
        audioUrlFor('Köszönöm szépen, viszontlátásra!')
      ]);
    });

  test('another choice in the middle of a line leaves it playing', async ({ page }) => {
    await page.goto(DIALOGUE);
    await one(page, 2).click();
    await hold(page);
    await expect.poll(() => element(page, (a) => a.currentTime)).toBeGreaterThan(0);
    const at = await element(page, (a) => a.currentTime);
    for (const voice of ['Male', 'Female'] as const) await choose(page, voice);
    expect(await src(page)).toBe(male(HELLO));
    expect(await element(page, (a) => a.currentTime)).toBeGreaterThanOrEqual(at);
    await expect(pause(page)).toBeVisible();
  });

  test('a clip that cannot be loaded is not replaced by the other voice', async ({ page }) => {
    const asked = await shortClips(page, (path) => path === HELLO);
    await page.goto(DIALOGUE);
    await choose(page, 'Male');
    await one(page, 1).click();
    await expect(sentence(page, 1).getByTitle('Audio failed to play')).toBeVisible();
    expect([...new Set(asked)]).toEqual([HELLO]);
  });

  for (const way of ['dictation', 'shadow'])
    test(`${way} plays the speaker's voice`, async ({ page }) => {
      await shortClips(page);
      await page.goto(`${DIALOGUE}/${way}`);
      await choose(page, 'Male');
      await page.getByRole('button', { name: 'Play the sentence' }).click();
      expect(await src(page)).toBe(HELLO);
    });

  test('the review card of a phrase plays the voice of who says it', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-dialogue-${crypto.randomUUID()}@example.com` });
    await page.goto(DIALOGUE);
    expect((await page.request.post(`${DIALOGUE}/review`, { data: { cardId: 'phrase:story-dialogue-test:1' } })).ok()).toBe(true);
    await page.goto('/review');
    await choose(page, 'Male');
    await expect(page.getByRole('button', { name: 'Hear the phrase' })).toBeVisible();
    expect(await src(page)).toBe(HELLO);
  });

  test('a story outside the series follows the choice, also with speaker labels', async ({ page }) => {
    const asked = await shortClips(page);
    await page.goto('/read/story-smoke-test');
    await bar(page).getByRole('button', { name: 'Male voice', exact: true }).click();
    await one(page, 1).click();
    await expect.poll(() => [...new Set(asked)]).toEqual([male(S2)]);
  });
});

test('leaving the page stops it', async ({ page }) => {
  await page.goto(STORY);
  await play(page).click();
  await hold(page);
  const audio = await page.locator('audio').elementHandle();
  await page.getByRole('link', { name: 'Stories' }).click();
  await page.waitForURL('**/read');
  await expect.poll(() => audio!.evaluate((a) => (a as HTMLAudioElement).paused)).toBe(true);
});

test('scrolls without motion for those who ask for none', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await shortClips(page);
  await page.addInitScript(() => {
    const log: unknown[] = ((window as never as { scrolls: unknown[] }).scrolls = []);
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      log.push((options as ScrollIntoViewOptions)?.behavior);
      scroll.call(this, options);
    };
  });
  const scrolls = () => page.evaluate(() => (window as never as { scrolls: unknown[] }).scrolls);
  for (const [reducedMotion, behaviour] of [['reduce', 'instant'], ['no-preference', 'smooth']] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(STORY);
    await one(page, 1).click();
    expect(await scrolls()).toEqual([behaviour]);
  }
});

for (const [width, height] of [[390, 844], [1280, 800]]) {
  test(`the bar works from the keyboard and covers nothing, ${width} px wide`, { tag: '@a11y' }, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height });
    await page.goto(STORY);
    await page.getByRole('button', { name: 'Listen first' }).focus();
    // The bar comes before the story.
    for (const name of ['Previous sentence', 'Play the story']) {
      await page.keyboard.press('Tab');
      await expect(bar(page).getByRole('button', { name })).toBeFocused();
    }
    const status = bar(page).getByRole('status');
    await expect(status).toHaveText('');
    await page.keyboard.press('Space');
    await hold(page);
    await expect(status).toHaveText('Playing');
    await expect(pause(page)).toBeFocused();
    await expectNoA11yViolations(page);
    if (browserName === 'chromium') await shots(page, 'R03', 'player', sentence(page, 1));
    await page.setViewportSize({ width, height });
    await page.keyboard.press('Space');
    await expect(status).toHaveText('Sentence 1 of 10, paused');
    for (const [name, n] of [['Next sentence', 2], ['Next sentence', 3], ['Previous sentence', 2]] as const) {
      await bar(page).getByRole('button', { name }).press('Enter');
      await expect(status).toHaveText(`Sentence ${n} of 10, paused`);
    }

    const clear = async (what: ReturnType<typeof sentence>) => {
      const [it, over] = [(await what.boundingBox())!, (await bar(page).boundingBox())!];
      return it.y >= 0 && it.y + it.height <= over.y;
    };
    await one(page, 10).click(); // scrolls to its sentence
    await hold(page);
    await expect.poll(() => clear(sentence(page, 10))).toBe(true);
    const finish = page.getByRole('button', { name: 'I have finished the story' });
    await page.evaluate(() => scrollTo(0, 0));
    await finish.focus();
    await expect.poll(() => clear(finish)).toBe(true);
    // The end of the page can be scrolled clear of the bar too.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => clear(page.getByRole('contentinfo').getByRole('link', { name: 'Source code' }))).toBe(true);
  });
}

test('the plain text and the hidden text are accessible', { tag: '@a11y' }, async ({ page, browserName }) => {
  await page.goto(TAP);
  await one(page, 2).click();
  await hold(page);
  await expectNoA11yViolations(page);
  if (browserName === 'chromium') await shots(page, 'R03', 'plain-text', sentence(page, 2));
  await page.goto(STORY);
  await page.getByRole('button', { name: 'Listen first' }).click();
  await play(page).click();
  await bar(page).getByRole('button', { name: 'Next sentence' }).click();
  await hold(page);
  await expectNoA11yViolations(page);
  if (browserName === 'chromium') await shots(page, 'R03', 'listen-first', sentence(page, 2));
});

test('no clip counts against the first load', async ({ page }) => {
  const asked = await shortClips(page);
  await page.goto(STORY);
  await expectWithinBudget(page);
  expect(asked).toEqual([]);
});

test('signed in: listening never moves the saved place back or finishes the story, and the finish still counts once', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-listening-${crypto.randomUUID()}@example.com` });
  await shortClips(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(STORY);
  expect((await page.request.post(`${STORY}/progress`, { data: { position: 6 } })).ok()).toBe(true);
  await page.reload();
  await waitForHydration(page);
  const sent: { position: number; readingId?: string }[] = [];
  page.on('request', (r) => void (r.url().endsWith('/progress') && sent.push(r.postDataJSON())));
  const seen = await highlighted(page);
  for (const rounds of [1, 2]) {
    await play(page).click();
    await expect.poll(async () => (await seen()).length).toBe(rounds * 10);
    await expect(play(page)).toBeVisible();
  }
  await expect.poll(() => sent.at(-1)?.position).toBe(9);
  expect(sent.every((s) => s.position > 6 && !s.readingId)).toBe(true);

  await page.getByRole('button', { name: 'I have finished the story' }).click();
  await expect(page.getByTestId('finished')).toBeVisible();
  const before = sent.length;
  await play(page).click();
  await expect.poll(async () => (await seen()).length).toBe(30);
  await expect(play(page)).toBeVisible();
  expect(sent).toHaveLength(before);
  expect(sent.filter((s) => s.readingId)).toHaveLength(1);
  const { stories, words } = await (await page.request.get('/account/export')).json();
  expect(stories).toEqual([expect.objectContaining({ status: 'finished', lastPosition: 9 })]);
  expect(words.find((w: { senseKey: string }) => w.senseKey === 'very').exposures).toBe(5);
});

test.describe('read-along: the word that is being said', () => {
  // The committed times of the fixture's real clips (audio-timings/), as the server reads them.
  const TIMINGS: Record<string, { ms: number[] }> = Object.assign(
    {},
    ...readdirSync(new URL('../audio-timings/', import.meta.url)).filter((n) => n.endsWith('.json')).map((name) => JSON.parse(readFileSync(new URL(`../audio-timings/${name}`, import.meta.url), 'utf8')))
  );
  /** A moment of each word of a clip, in seconds: just before its time, where the reader has already marked it. */
  const moments = (url: string) => {
    const { ms } = TIMINGS[plain(url).replace(/^\/audio\/|\.mp3$/g, '')];
    return ms.flatMap((start, i) => (i % 2 ? [] : [start / 1000 - 0.05]));
  };
  const marked = (page: Page) => page.locator('[data-speaking]');
  const seek = (page: Page, seconds: number) => page.locator('audio').evaluate((a, s) => void ((a as HTMLAudioElement).currentTime = s), seconds);
  const words = (page: Page) => sentence(page, 1).locator('[data-word]');

  test('is marked at its time, in either voice, and nothing moves', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(STORY);
    await expect(marked(page)).toHaveCount(0);
    for (const [voice, url] of [['Female', S1], ['Male', male(S1)]] as const) {
      await bar(page).getByRole('button', { name: `${voice} voice`, exact: true }).click();
      await play(page).click();
      await hold(page);
      await pause(page).click();
      const times = moments(url);
      expect(times).toHaveLength(await words(page).count());
      for (const [i, time] of times.entries()) {
        const where = () => words(page).nth(i).boundingBox();
        const before = await where();
        await seek(page, time);
        await expect(words(page).nth(i).locator('[data-speaking]')).toHaveCount(1);
        await expect(marked(page)).toHaveCount(1);
        expect(await where()).toEqual(before);
      }
      expect(await marked(page).evaluate((e) => getComputedStyle(e).transitionDuration)).toBe('0s');
      await seek(page, 0);
      await expect(marked(page)).toHaveCount(0);
    }
  });

  for (const speed of ['0.75×', '1×'])
    test(`follows the clip while it plays at ${speed}`, async ({ page }) => {
      await page.goto(STORY);
      await bar(page).getByRole('button', { name: speed, exact: true }).click();
      await page.evaluate(() => {
        const seen: number[] = ((window as never as { marks: number[] }).marks = []);
        const words = [...document.querySelectorAll('#s1 [data-word]')];
        new MutationObserver((changes) => {
          for (const { target } of changes)
            if ((target as Element).hasAttribute('data-speaking')) seen.push(words.indexOf((target as Element).closest('[data-word]')!));
        }).observe(document.querySelector('#s1')!, { subtree: true, attributeFilter: ['data-speaking'] });
      });
      await one(page, 1).click();
      await expect.poll(() => element(page, (a) => a.ended)).toBe(true);
      await expect(marked(page)).toHaveCount(0);
      const seen = await page.evaluate(() => (window as never as { marks: number[] }).marks);
      // A busy machine may miss a short word between two frames, but never the order.
      expect(seen).toEqual([...new Set(seen)].sort((a, b) => a - b));
      expect(seen.length).toBeGreaterThan(moments(S1).length / 2);
    });

  test('a clip without times highlights its sentence only', async ({ page }) => {
    await page.goto(STORY);
    await one(page, 3).click();
    await expect.poll(() => element(page, (a) => a.currentTime)).toBeGreaterThan(0.6);
    await expect(sentence(page, 3)).toHaveAttribute('aria-current', 'true');
    await expect(marked(page)).toHaveCount(0);
  });

  test('in the plain text and in reading aloud', async ({ page }) => {
    await page.goto(TAP);
    await one(page, 1).click();
    await hold(page);
    await pause(page).click();
    const url = await element(page, (a) => new URL(a.src).pathname);
    await seek(page, moments(url)[1]);
    await expect(marked(page)).toHaveCount(1);
    await expect(sentence(page, 1).locator('[data-at]').nth(1)).toHaveAttribute('data-speaking');

    await page.goto('/read/story-picture-test');
    await page.getByRole('button', { name: 'Reading aloud' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Play this sentence' }).click();
    await hold(page);
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await seek(page, moments(await element(page, (a) => new URL(a.src).pathname))[1]);
    await expect(dialog.locator('[data-speaking]')).toHaveCount(1);
  });

  test('a take that is not to be had plays as the clip is now, with its sentence marked only', async ({ page }) => {
    await page.route('**/audio/take/**', (route) => route.fulfill({ status: 404 }));
    await page.goto(STORY);
    await one(page, 1).click();
    await expect.poll(() => element(page, (a) => a.currentTime)).toBeGreaterThan(0.6);
    expect(await element(page, (a) => new URL(a.src).pathname)).toBe(S1);
    await expect(sentence(page, 1)).toHaveAttribute('aria-current', 'true');
    await expect(marked(page)).toHaveCount(0);
    await expect(chip(page)).toHaveCount(0);
  });

  test.describe('with a saved recording of another take', () => {
    test.use({ serviceWorkers: 'allow' });

    /** How long what the player gets for sentence 1 is. */
    const heard = async (page: Page) => {
      await page.reload();
      await waitForHydration(page);
      await one(page, 1).click();
      await expect.poll(() => element(page, (a) => a.currentTime)).toBeGreaterThan(0.2);
      return element(page, (a) => a.duration);
    };
    const save = async (page: Page) => {
      await page.getByRole('button', { name: 'Save for offline' }).click();
      await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible({ timeout: 40_000 });
    };
    /** What was saved before the recording was made again: the same address, other bytes. */
    const age = (page: Page) =>
      page.evaluate(
        async ([path, bytes]) => {
          const files = await caches.open('lh-files');
          for (const key of await files.keys())
            if (key.url.endsWith(path as string)) await files.put(key, new Response(new Uint8Array(bytes as number[]), { headers: { 'Content-Type': 'audio/mpeg' } }));
        },
        [S1, [...TWO]] as const
      );

    test('the take that was timed comes from the site, with its words marked', async ({ page }) => {
      await page.goto(STORY);
      await save(page);
      const real = await heard(page); // the saved take is the timed one
      await expect(marked(page)).toHaveCount(1);
      await age(page);
      expect(await heard(page)).toBeCloseTo(real, 1);
      await expect(marked(page)).toHaveCount(1);
    });

    test('without the site it plays as saved, with no word marked', async ({ page }) => {
      const { url, app } = await startApp({}); // its own, to be stopped
      try {
        await page.goto(`${url}${STORY}`);
        await save(page);
        await age(page);
        // The timed take was never played here, so the browser's own cache does not have it either.
        app.kill();
        await expect.poll(() => fetch(`${url}/health`).then(() => 'reached', () => 'gone')).toBe('gone');
        expect(await heard(page)).toBeLessThan(1);
        await expect(marked(page)).toHaveCount(0);
      } finally {
        app.kill();
      }
    });
  });
});
