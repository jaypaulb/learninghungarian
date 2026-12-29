import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

// "Ez" (this) and "nagyon" (very) are met for the fourth time in sentences 8 and 9: at first 5 of the
// 46 words have their English hidden.
const STORY = '/read/story-reader-test';
const NEXT = '/read/story-reader-test-2'; // B1, the next of the series

const sentence = (page: Page, n: number) => page.locator(`#s${n}`);
const word = (page: Page, n: number, text: string) => sentence(page, n).locator('[data-word]').filter({ hasText: new RegExp(`^\\W*${text}\\b`) });
const hidden = (page: Page) => page.getByRole('button', { name: /tap to check$/ });
const popover = (page: Page) => page.getByTestId('word-popover');
const finish = (page: Page) => page.getByRole('button', { name: 'I have finished the story' });
const exported = async (page: Page) => (await page.request.get('/account/export')).json();

test.describe('a visitor', () => {
  test('reads with English under every word, which hides at the fourth meeting and comes back at a tap', { tag: '@a11y' }, async ({ page }) => {
    await page.goto(STORY);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ez a kávé nagyon finom! This coffee is really good!');
    await expect(page.getByText('draft', { exact: true })).toBeVisible();
    await expect(word(page, 3, 'nagyon')).toContainText('very');
    await expect(word(page, 2, 'kávét').locator('span.text-action')).toHaveText('t');
    // As a screen reader gets it: the word, its meaning, the next word.
    await expect(sentence(page, 2).locator('[data-word]').first()).toHaveText("Kérek:I'd like;");

    await expect(hidden(page)).toHaveCount(5);
    await shots(page, 'R02', 'interlinear');
    const ez = word(page, 8, 'Ez');
    await expect(ez.getByText('this')).not.toBeVisible();
    await expect(word(page, 6, 'Ez').getByText('this')).toBeVisible();
    await shots(page, 'R02', 'interlinear-hidden', ez);
    await expectNoA11yViolations(page);

    await ez.click();
    await expect(ez.getByText('this')).toBeVisible();
    await expect(ez).toBeFocused();
    await expect(hidden(page)).toHaveCount(2); // the word stays shown in the rest of the story
    await shots(page, 'R02', 'interlinear-revealed', ez);
    await expectNoA11yViolations(page);

    await expect(page.getByText("I'd like a coffee and two apples.")).not.toBeVisible();
    await sentence(page, 2).getByText('Show sentence').click();
    await expect(page.getByText("I'd like a coffee and two apples.")).toBeVisible();
  });

  test('chooses never, 8 times, or all at once', async ({ page }) => {
    await page.goto(STORY);
    const choice = page.getByLabel('Hide a word’s English');
    await expect(choice).toHaveValue('3');
    await page.getByRole('button', { name: 'Hide all English' }).click();
    await expect(hidden(page)).toHaveCount(45);
    await expect(word(page, 4, 'Anna')).toContainText('Anna.:Anna'); // a name never hides
    await word(page, 1, 'kávét').click();
    await expect(hidden(page)).toHaveCount(42);
    await page.getByRole('button', { name: 'Show all English' }).click();
    await expect(hidden(page)).toHaveCount(0);

    await page.goto(STORY);
    await choice.selectOption('8');
    await expect(hidden(page)).toHaveCount(0);
    await finish(page).click();
    await page.reload();
    await waitForHydration(page);
    await expect(choice).toHaveValue('8');
    await expect(word(page, 10, 'nagyon')).toHaveAccessibleName(/tap to check/); // the tenth meeting
    await expect(word(page, 3, 'nagyon')).toContainText('very');
    await choice.selectOption('never');
    await expect(hidden(page)).toHaveCount(0);
    await page.reload();
    await waitForHydration(page);
    await expect(choice).toHaveValue('0');
    await expect(hidden(page)).toHaveCount(0);
  });

  test('keeps the counts in the browser: a word met before hides from the start after a reload', async ({ page }) => {
    await page.goto(STORY);
    await expect(word(page, 3, 'nagyon')).toContainText('very');
    for (let n = 1; n <= 10; n++) await sentence(page, n).scrollIntoViewIfNeeded();
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('lh.read.words.v1') ?? '{}')['nagyon|very'] ?? 0);
    await expect.poll(stored).toBe(5);
    await page.reload();
    await waitForHydration(page);
    await expect(word(page, 3, 'nagyon')).toHaveAccessibleName(/tap to check/);
    await word(page, 3, 'nagyon').click();
    // The look starts the count again.
    expect(await stored()).toBeLessThan(5);
    await expect(word(page, 10, 'nagyon')).toContainText('very');
  });

  test('tap mode follows the marked paragraph starts and interlinear keeps every sentence', async ({ page }) => {
    await page.goto(STORY);
    await expect(page.getByTestId('interlinear').locator('li')).toHaveCount(10);
    await page.getByRole('button', { name: 'Tap for help' }).click();
    const tap = page.getByTestId('tap');
    const paragraphs = tap.locator('p');
    await expect(paragraphs).toHaveCount(7);
    expect(await paragraphs.evaluateAll((ps) => ps.map((p) => p.querySelector('[id]')?.id))).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's8']);
    await shots(page, '303', 'tap', paragraphs.last());
  });

  test('shows the dash of a speech that goes on only once, and words keep their meanings', async ({ page }) => {
    await page.goto('/read/story-a-borond');
    const sentence = page.getByTestId('tap').locator('#s20');
    await expect(sentence).toHaveText(/^Olyan levelet írt/);
    await sentence.locator('[data-at]').first().click();
    await expect(popover(page).getByTestId('story-gloss')).toHaveText('Here: such');
  });

  test('taps words of the plain text at B1, and can switch the mode of any story', { tag: '@a11y' }, async ({ page }) => {
    await page.goto(NEXT);
    await expect(page.getByRole('button', { name: 'Tap for help' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('tap').locator('p')).toHaveCount(3);
    await expect(page.getByTestId('tap')).toContainText('Most jövök haza a boltból. A kulcs az asztalon van. A barátomtól jövök.');
    await shots(page, 'R02', 'tap');
    const kulcs = page.locator('[data-at]').getByText('kulcs', { exact: true }).first();
    const open = async () => {
      if (!(await popover(page).count())) await kulcs.click();
      await expect(popover(page).getByTestId('story-gloss')).toHaveText('Here: key');
      await expect(popover(page)).not.toContainText('Looking up');
    };
    await open();
    await expectNoA11yViolations(page);
    // The story's own meaning comes first, the dictionary after it.
    await expect(popover(page)).toHaveText(/^\s*Here: key.*\S/s);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'English under words' }).click();
    await expect(word(page, 1, 'boltból')).toContainText('out of the shop');
    await expect(popover(page)).toHaveCount(0);
    await page.goto(STORY);
    await page.getByRole('button', { name: 'Tap for help' }).click();
    const kave = page.locator('[data-at]').getByText('kávé', { exact: true }).first();
    const openKave = async () => {
      if (await popover(page).count()) await page.keyboard.press('Escape');
      await kave.click();
      await expect(popover(page)).toContainText('noun');
    };
    await openKave();
    await expect(popover(page)).toHaveText(/^\s*Here: coffee.*kávé.*noun/s);
    await shots(page, 'R02', 'tap-panel', kave, openKave);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await expectNoA11yViolations(page);
  });

  test('reads with the keyboard alone', async ({ page }) => {
    await page.goto(STORY);
    const tabTo = async (name: RegExp) => {
      for (let n = 0; n < 80; n++) {
        await page.keyboard.press('Tab');
        const focused = page.locator(':focus');
        if (name.test((await focused.innerText().catch(() => '')).replace(/\s+/g, ' '))) return focused;
      }
      throw new Error(`Tab never reached ${name}`);
    };
    await tabTo(/^Show sentence 1 /);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Good day! A coffee, please.')).toBeVisible();
    // Only words to check are Tab stops; the focus stays on the word that is checked.
    await tabTo(/^Ez .*tap to check$/);
    await page.keyboard.press('Space');
    await expect(word(page, 8, 'Ez')).toBeFocused();
    await expect(word(page, 8, 'Ez')).toContainText('this');
    await tabTo(/^Show sentence 8 /);
    await tabTo(/^nagyon .*tap to check$/);
    await tabTo(/^I have finished the story$/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'You finished the story.' })).toBeFocused();
    await tabTo(/^Next story/);
    await page.keyboard.press('Enter');
    await page.waitForURL(`**${NEXT}`);
    await tabTo(/^$/); // the switch, whose name is its label
    while (!(await page.getByRole('switch').evaluate((e) => e === document.activeElement))) await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await tabTo(/^boltból$/);
    await page.keyboard.press('Enter');
    await expect(popover(page)).toContainText('out of the shop');
    await page.keyboard.press('Escape');
    await expect(page.locator(':focus')).toHaveText('boltból');
  });

  test('gives a screen reader each word with its meaning, and never a hidden one', async ({ page }) => {
    await page.goto(STORY);
    await expect(hidden(page)).toHaveCount(5);
    const heard = async (n: number) => (await sentence(page, n).ariaSnapshot()).replace(/\s+/g, ' ').replace(/ ([:;,])/g, '$1');
    expect(await heard(3)).toContain('Ez: this; a: the; kávé: coffee; nagyon: very; finom!: tasty;');
    const tree = await heard(9);
    expect(tree).toContain('button "Ez, tap to check"');
    expect(tree).toContain('button "nagyon, tap to check"');
    expect(tree).toContain('drága!: expensive;');
    expect(tree).not.toMatch(/this|very/);
  });

  test('gets all the English without scripts', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(STORY);
    await expect(page.locator('[data-gloss]')).toHaveCount(46);
    await expect(hidden(page)).toHaveCount(0);
    await expect(finish(page)).toBeDisabled();
    await sentence(page, 2).getByText('Show sentence').click();
    await expect(page.getByText("I'd like a coffee and two apples.")).toBeVisible();
    await context.close();
  });

  test('sends nothing about the reading, and is led on at the end', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => void (r.method() === 'POST' && sent.push(r.url())));
    await page.goto(STORY);
    await word(page, 8, 'Ez').click();
    await finish(page).click();
    await expect(page.getByTestId('finished')).toContainText('Szép munka! (Nice work!)');
    await page.getByRole('link', { name: 'Next story: Most jövök haza a boltból.' }).click();
    await page.waitForURL(`**${NEXT}`);
    await finish(page).click(); // the new story starts unfinished, and is the last of its series
    await expect(page.getByRole('link', { name: /^Next story/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to the stories' }).click();
    await page.waitForURL('**/read');
    await expect(page.getByRole('link', { name: 'Ez a kávé nagyon finom!' }).first()).toBeVisible(); // also on the "Start here" card
    expect(sent).toEqual([]);
  });

  test('stays within the budget, with the word panel open too', async ({ page }) => {
    for (const path of ['/read', STORY, NEXT]) {
      await page.goto(path);
      await expectWithinBudget(page);
    }
    const before = await page.evaluate(() => performance.getEntriesByType('resource').length);
    await page.locator('[data-at]').getByText('kulcs', { exact: true }).first().click();
    await expect(popover(page)).not.toContainText('Looking up');
    await expect(popover(page)).toBeVisible();
    const { requests, js } = await page.evaluate(() => {
      const all = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return { requests: all.length + 1, js: all.filter((r) => r.name.endsWith('.js')).reduce((n, r) => n + r.encodedBodySize, 0) };
    });
    console.log(`${NEXT} with the panel: ${requests} requests (${before + 1} before), ${js} bytes of JavaScript`);
    expect(requests).toBeLessThan(25);
    expect(js).toBeLessThan(200_000);
  });
});

test.describe('signed in', () => {
  test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-reader-${crypto.randomUUID()}@example.com` }));

  test('finishing sends the words once and marks the story; the next reading starts from them', async ({ page }) => {
    const sent: { path: string; body: { position?: number; met?: Record<string, number> } }[] = [];
    page.on('request', (r) => void (r.method() === 'POST' && sent.push({ path: new URL(r.url()).pathname, body: r.postDataJSON() })));
    await page.goto(STORY);
    // Sentences 9 and 10 have the word too, and count only if they are first on the screen after the look.
    const apart = await page.addStyleTag({ content: '#s9 { margin-top: 200vh }' });
    const looked = page.waitForResponse((r) => r.url().endsWith('/api/words/reveal') && r.ok());
    await word(page, 8, 'Ez').click();
    await looked;
    await expect(sentence(page, 9)).not.toBeInViewport();
    await apart.evaluate((style) => (style as Element).remove());
    await finish(page).click();
    await expect(page.getByTestId('finished')).toBeVisible();
    await shots(page, 'R02', 'finished', page.getByTestId('finished'));
    expect(sent.filter((s) => s.body.met)).toHaveLength(1);
    expect(sent.map((s) => s.path).filter((p) => p.startsWith('/api/words/'))).toEqual(['/api/words/reveal']);

    const data = await exported(page);
    expect(data.stories).toEqual([expect.objectContaining({ storyId: 'story-reader-test', status: 'finished', lastPosition: 9, finishedAt: expect.any(String) })]);
    const by = Object.fromEntries(data.words.map((w: { senseKey: string }) => [w.senseKey, w]));
    expect(by.very).toMatchObject({ exposures: 5, reveals: 0 });
    expect(by.this).toMatchObject({ exposures: 2, reveals: 1 }); // sentences 9 and 10, after the look
    expect(await page.evaluate(() => localStorage.getItem('lh.read.words.v1'))).toBeNull();

    await page.reload();
    await waitForHydration(page);
    await expect(page.getByText('You have read this story')).toBeVisible();
    await expect(word(page, 3, 'nagyon')).toHaveAccessibleName(/tap to check/);
  });

  test('a finish or a look that could not be saved can be sent again, and nothing is lost', async ({ page }) => {
    await page.goto(STORY);
    let down = true;
    await page.route('**/api/words/reveal', (route) => (down ? route.fulfill({ status: 503 }) : route.continue()));
    await page.route('**/progress', (route) => (down ? route.abort() : route.continue()));
    await word(page, 9, 'nagyon').click();
    await finish(page).click();
    await expect(page.getByRole('alert')).toHaveText('Couldn’t save that you finished. Check your connection and try again.');
    await expect(page.getByTestId('finished')).toHaveCount(0);
    down = false;
    await finish(page).click();
    await expect(page.getByTestId('finished')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    const data = await exported(page);
    expect(data.stories[0].status).toBe('finished');
    expect(data.words.find((w: { senseKey: string }) => w.senseKey === 'very').reveals).toBe(1);
    expect(data.words.find((w: { senseKey: string }) => w.senseKey === 'coffee (object)').exposures).toBe(3);
  });

  test('a finish whose answer was lost counts once when it is sent again, and a second reading counts again', async ({ page }) => {
    await page.goto(STORY);
    const very = async () => (await exported(page)).words.find((w: { senseKey: string }) => w.senseKey === 'very')?.exposures;
    let lost = 0;
    await page.route('**/progress', async (route) => {
      if (lost || !route.request().postDataJSON().met) return route.continue();
      lost = (await route.fetch()).status(); // the server has it, the page never hears so
      await route.abort();
    });
    await finish(page).click();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(lost).toBe(200);
    expect(await very()).toBe(5);
    await finish(page).click();
    await expect(page.getByTestId('finished')).toBeVisible();
    expect(await very()).toBe(5);

    await page.reload();
    await finish(page).click();
    await expect(page.getByTestId('finished')).toBeVisible();
    expect(await very()).toBe(10);
  });

  test('a story opened again keeps its saved place, however long the first sentences are on the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(STORY);
    await waitForHydration(page);
    expect((await page.request.post(`${STORY}/progress`, { headers: { Origin: new URL(page.url()).origin }, data: { position: 6 } })).ok()).toBe(true);
    const sent: number[] = [];
    await page.clock.install();
    await page.reload();
    await waitForHydration(page);
    page.on('request', (r) => void (r.url().endsWith('/progress') && sent.push(r.postDataJSON().position)));
    await expect(sentence(page, 1)).toBeInViewport({ ratio: 0.5 }); // less does not count as reached
    // Observers are told in the order they were made: once this one is, the page knows what is on the screen.
    await page.evaluate(() => new Promise<void>((seen) => new IntersectionObserver(() => seen()).observe(document.querySelector('#s1')!)));
    await page.clock.runFor(5000); // the place is sent after 1.5 s
    expect(sent).toEqual([]);
    await page.getByRole('link', { name: 'Go on from where you stopped' }).click();
    await expect(sentence(page, 7)).toBeInViewport();
    // Reading on moves it.
    await sentence(page, 10).scrollIntoViewIfNeeded();
    await expect.poll(async () => (await page.clock.runFor(2000), sent.at(-1))).toBe(9);
    expect(Math.min(...sent)).toBeGreaterThan(6);
  });

  test('a story left halfway offers the way back to that place', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto(STORY);
    const saved = page.waitForResponse((r) => r.url().endsWith('/progress') && r.request().postDataJSON().position >= 5 && r.ok());
    await sentence(page, 6).scrollIntoViewIfNeeded();
    await saved;
    const [{ status, lastPosition }] = (await exported(page)).stories;
    expect(status).toBe('started');
    await page.reload();
    await waitForHydration(page);
    await page.getByRole('link', { name: 'Go on from where you stopped' }).click();
    await expect(sentence(page, lastPosition + 1)).toBeInViewport();
  });

  test('a correction to a story can be suggested', async ({ page }) => {
    await page.goto(STORY);
    await page.getByRole('button', { name: /Suggest a correction/ }).click();
    await page.getByLabel(/What's wrong/).fill('A test suggestion.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('feedback-sent')).toBeVisible();
    expect((await exported(page)).feedback).toEqual([expect.objectContaining({ message: 'About the story /read/story-reader-test: A test suggestion.' })]);
  });
});

test('only shared visitor pages may be cached', async ({ request, context }) => {
  const headers = { 'X-Forwarded-User': `e2e-reader-${crypto.randomUUID()}@example.com` };
  const cache = async (path: string, signedIn: boolean) => (await (signedIn ? request.get(path, { headers }) : context.request.get(path))).headers()['cache-control'];
  for (const path of ['/', '/read', STORY]) {
    expect(await cache(path, true), path).toBe('private, no-store');
    expect(await cache(path, false), path).toBe(path === '/' ? undefined : 'public, max-age=300, s-maxage=3600');
  }
  expect(await cache('/api/word?form=k%C3%A1v%C3%A9', true)).toBe('private, no-store');
  expect(await cache('/api/word?form=k%C3%A1v%C3%A9', false)).toBeUndefined();
});

test('an oversized body is refused, and an unknown story is not found', async ({ request }) => {
  const headers = { 'X-Forwarded-User': `e2e-reader-${crypto.randomUUID()}@example.com` };
  expect((await request.post(`${STORY}/progress`, { headers, data: { position: 0, met: { x: 'x'.repeat(600_000) } } })).status()).toBe(413);
  expect((await request.post('/read/story-nope/progress', { headers, data: { position: 0 } })).status()).toBe(404);
  expect((await request.get('/read/story-nope')).status()).toBe(404);
});

test('a draft is not for search engines; the list is in the sitemap; switched off, nothing is reachable', async ({ page, request }) => {
  await page.goto(STORY);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
  expect(data).toMatchObject({ '@type': 'LearningResource', inLanguage: 'hu', educationalLevel: 'A1', timeRequired: 'PT1M' });
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('/read</loc>');
  expect(xml).not.toContain('story-reader-test');

  const { url, app } = await startApp({ PUBLIC_FEATURES: '' });
  try {
    for (const path of ['/read', STORY]) expect((await request.get(`${url}${path}`)).status(), path).toBe(404);
    const headers = { Origin: url, 'X-Forwarded-User': `e2e-reader-${crypto.randomUUID()}@example.com` };
    expect((await request.post(`${url}${STORY}/progress`, { headers, data: { position: 0 } })).status()).toBe(404);
    expect(await (await request.get(`${url}/sitemap.xml`)).text()).not.toContain('/read');
  } finally {
    app.kill();
  }
});

test('the list of stories is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/read');
  await expectNoA11yViolations(page);
  await shots(page, 'R02', 'list');
});
