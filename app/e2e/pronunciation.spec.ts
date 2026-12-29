import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { WITH_LANGUAGES } from './helpers/languages';
import { answerWhich, fakePron, sayItDrill, sayWord } from './helpers/say-it';
import { shots } from './helpers/screens';
import { test, expect } from './helpers/test';

test.use({
  // launchOptions here replace the ones in playwright.config.ts, so the two for sound are repeated.
  launchOptions: { args: ['--mute-audio', '--disable-audio-output', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }
});

let drill: Awaited<ReturnType<typeof sayItDrill>>;
test.beforeAll(async () => void (drill = await sayItDrill()));
test.afterAll(() => drill?.remove());

/** Signs the page in, and returns the headers: `page.request` does not send those of the page. */
async function signIn(page: Page) {
  const headers = { 'X-Forwarded-User': `e2e-pron-${randomUUID()}@example.com` };
  await page.setExtraHTTPHeaders(headers);
  return headers;
}
const NEUTRAL = 'No remark. Play the word again and compare it with how you said it.';
const NOT_CHECKED = 'We could not check this one. Play the word again and compare it yourself.';
const SENTENCE_NOT_CHECKED = 'We could not check a sound in this one. Play the sentence again and compare it yourself.';

/** A copy of the app with this service, or without one. */
async function withApp(pronUrl: string | undefined, run: (url: string) => Promise<void>, more = {}) {
  const { url, app } = await startApp({ PRON_BASE_URL: pronUrl, ...more });
  try {
    await run(url);
  } finally {
    app.kill();
  }
}

/** The scripts and the page data loaded so far that have anything of the hints in them. */
function loadedHints(page: Page) {
  const found: Promise<string | false>[] = [];
  page.on('response', (r) => {
    if (r.request().resourceType() === 'script') found.push(r.text().then((t) => /say-it-hint|sound-hint|Report this hint/.test(t) && r.url(), () => false));
  });
  return async () => (await Promise.all(found)).filter(Boolean);
}

const speak = async (page: Page, url: string) => {
  await page.goto(`${url}/learn/a1-alphabet`);
  const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
  await ex.getByTestId('record').click();
  await page.waitForTimeout(700);
  await ex.getByTestId('stop').click();
  await expect(ex.getByTestId('feedback')).toBeVisible();
  return ex;
};

test('saying a word gives one hint, and nothing is written, marked or transcribed', { tag: '@a11y' }, async ({ page }) => {
  const pron = await fakePron({ other: true });
  await withApp(pron.url, async (url) => {
    const headers = await signIn(page);
    const posts: string[] = [];
    page.on('request', (r) => void (r.method() === 'POST' && posts.push(new URL(r.url()).pathname)));
    await sayWord(page, url + drill.path);
    const step = page.getByTestId('say-it');
    const [word, other] = (await step.locator('p').first().innerText()).endsWith('fél') ? ['fél', 'fel'] : ['fel', 'fél'];
    const hint = page.getByTestId('say-it-hint');
    await expect(hint).toContainText(`This sounded like ${other} (`);
    await expect(hint).toContainText('Automatic feedback, may be wrong.');
    await expect(hint.getByRole('button', { name: /^play: / })).toHaveCount(2);
    await expect(step.getByRole('button', { name: 'Report this hint' })).toBeVisible();
    await expect(step).not.toContainText(/correct|wrong word|score|%/i);
    expect(pron.asked.filter((a) => a.path !== '/health')).toEqual([{ path: '/word', words: { expected: word, other }, starts: 'RIFF' }]);

    // Only the answer to the drill itself is kept, and no speech recognition was asked.
    await expect.poll(() => posts.filter((p) => p.startsWith('/api/')).sort()).toEqual(['/api/attempts', '/api/pronounce']);
    const account = async () => (await page.request.get(`${url}/account/export`, { headers })).json();
    await expect.poll(async () => (await account()).attemptLog.length).toBe(1);
    const { exportedAt: _, ...before } = await account();
    await step.getByRole('button', { name: '● Say it again' }).click();
    await page.waitForTimeout(500);
    await step.getByRole('button', { name: '■ Stop' }).click();
    await expect(hint).toBeVisible();
    const { exportedAt: __, ...after } = await account();
    expect(after).toEqual(before);

    await expectNoA11yViolations(page);
    await shots(page, 'Z03', 'word-hint', step);
  });
  pron.close();
});

test('no remark is one neutral line', { tag: '@a11y' }, async ({ page }) => {
  const pron = await fakePron({ other: false });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    await sayWord(page, url + drill.path);
    await expect(page.getByTestId('say-it-hint')).toContainText(NEUTRAL);
    await expect(page.getByRole('button', { name: 'Report this hint' })).toHaveCount(0);
    await expectNoA11yViolations(page);
    await shots(page, 'Z03', 'word-no-remark', page.getByTestId('say-it'));
  });
  pron.close();
});

test('a visitor is told an account is needed, and cannot record', async ({ page }) => {
  await answerWhich(page, drill.path);
  await expect(page.getByTestId('say-it')).toContainText('needs an account');
  await expect(page.getByTestId('say-it').getByRole('button')).toHaveCount(0);
  expect((await page.request.post('/api/pronounce', { multipart: { word: 'fel', other: 'fél' } })).status()).toBe(401);
  await shots(page, 'Z03', 'visitor', page.getByTestId('say-it'));
});

for (const [name, address] of [['switched off', undefined], ['unreachable', 'http://127.0.0.1:9']] as const) {
  test(`with the service ${name}, the drill and the speaking exercise are as before`, async ({ page }) => {
    await withApp(address, async (url) => {
      const headers = await signIn(page);
      const hints = loadedHints(page);
      await answerWhich(page, url + drill.path);
      await expect(page.getByRole('button', { name: /^(Next|See your score)$/ })).toBeFocused();
      await expect(page.getByTestId('say-it')).toHaveCount(0);
      const ex = await speak(page, url);
      await expect(ex).toContainText('I heard:');
      if (address) return void (await expect(ex.getByTestId('sound-hint')).toHaveText(SENTENCE_NOT_CHECKED));
      await expect(ex.getByTestId('sound-hint')).toHaveCount(0);
      expect(await hints()).toEqual([]);
      expect(await page.content()).not.toContain('pronunciation:');
      expect((await page.request.post(`${url}/api/pronounce`, { multipart: { word: 'fel', other: 'fél' }, headers: { ...headers, Origin: url } })).status()).toBe(404);
      await page.goto(`${url}/help`);
      await expect(page.getByRole('heading', { name: 'Saying the words of a sound pair' })).toHaveCount(0);
      await page.goto(`${url}/about`);
      await expect(page.getByText('a second speech model')).toHaveCount(0);
      await page.goto(`${url}/credits`);
      await expect(page.getByRole('row', { name: /Common Voice/ })).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText(/wav2vec2|FLEURS|hints/i);
    });
  });
}

test('a service that does not answer delays no result, and the page says that nothing was checked', async ({ page }) => {
  const pron = await fakePron({}, { hang: true });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    const ex = await speak(page, url); // the result is there while the service still hangs
    expect(pron.asked.map((a) => a.path)).not.toContain('/word');
    await expect(ex.getByTestId('sound-hint')).toHaveCount(0);
    await sayWord(page, url + drill.path);
    const hint = page.getByTestId('say-it-hint');
    await expect(hint).toContainText(NOT_CHECKED, { timeout: 10_000 }); // the site waits five seconds for a word
    await expect(hint).not.toContainText(/no remark|may be wrong/i);
    await expect(page.getByRole('button', { name: 'Report this hint' })).toHaveCount(0);
    await expectNoA11yViolations(page);
    await shots(page, 'Z03', 'word-not-checked', page.getByTestId('say-it'));
  });
  pron.close();
});

for (const [name, judged, line] of [
  ['nothing was wrong', true, 'No remark on the sound we checked. Play the sentence again and compare it with how you said it.'],
  ['nothing could be judged', false, SENTENCE_NOT_CHECKED],
  ['the sentence has no such sound', null, null]
] as const) {
  test(`a speaking exercise when ${name}`, { tag: '@a11y' }, async ({ page }) => {
    const pron = await fakePron({ judged });
    await withApp(pron.url, async (url) => {
      await signIn(page);
      const answered = page.waitForResponse('**/api/pronounce');
      const ex = await speak(page, url);
      await (await answered).finished();
      if (!line) return void (await expect(ex.getByTestId('sound-hint')).toHaveCount(0));
      await expect(ex.getByTestId('sound-hint')).toHaveText(line);
      await expect(ex.getByRole('button', { name: 'Report this hint' })).toHaveCount(0);
      await expectNoA11yViolations(page);
      await shots(page, 'Z03', judged ? 'sentence-no-remark' : 'sentence-not-checked', ex);
    });
    pron.close();
  });
}

test('a recording that is too large is not sent, and the largest one gets through', async ({ page }) => {
  const pron = await fakePron();
  await withApp(pron.url, async (url) => {
    const headers = await signIn(page);
    await page.addInitScript(() => {
      const start = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function () {
        start.call(this);
        this.dispatchEvent(new BlobEvent('dataavailable', { data: new Blob([new Uint8Array(600 * 1024)]) }));
      };
    });
    const sent: string[] = [];
    page.on('request', (r) => void (r.method() === 'POST' && /pronounce|speech/.test(r.url()) && sent.push(r.url())));
    const message = 'That recording is too long to send. Try a shorter one.';
    await sayWord(page, url + drill.path);
    await expect(page.getByTestId('say-it')).toContainText(message);
    await page.goto(`${url}/learn/a1-alphabet`);
    const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
    await ex.getByTestId('record').click();
    await ex.getByTestId('stop').click();
    await expect(ex).toContainText(message);
    expect(sent).toEqual([]);

    // The server's own limit and the route's are the same one.
    const post = async (bytes: number) =>
      (await page.request.post(`${url}/api/pronounce`, {
        multipart: { audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.alloc(bytes) }, word: 'fel', other: 'fél' },
        headers: { ...headers, Origin: url }
      })).status();
    expect(await post(508 * 1024)).toBe(415); // read, and it is no recording
    expect(await post(512 * 1024)).toBe(413);
  });
  pron.close();
});

test('a speaking exercise shows the hint beside its result, and the result stays', { tag: '@a11y' }, async ({ page }) => {
  const pron = await fakePron({ remark: { word: 'kilenc', sound: 'e', heard: 'é' } });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    const hints = loadedHints(page);
    const ex = await speak(page, url);
    await expect(ex.getByTestId('sound-hint')).toContainText('In kilenc, the e sounded like é.');
    await expect(ex.getByTestId('sound-hint')).toContainText('Automatic feedback, may be wrong.');
    await expect(ex).toContainText('MOCK_TRANSCRIPT');
    expect(await hints()).not.toEqual([]); // so the same look at a site with the switch off proves something
    expect(pron.asked.filter((a) => a.path !== '/health')).toEqual([{ path: '/sentence', words: { text: 'Nyolc, kilenc, tíz.' }, starts: 'RIFF' }]);
    await expectNoA11yViolations(page);
    await shots(page, 'Z03', 'sentence-hint', ex);
    await page.goto(`${url}/about`);
    await expect(page.getByText('a second speech model')).toBeVisible();
    await expect(page.getByText('that recording is not turned into text')).toContainText('is saved with your report');
    await page.goto(`${url}/credits`);
    for (const name of [/letter model/, /phoneme model/, /FLEURS/]) await expect(page.getByRole('row', { name })).toBeVisible();
  });
  pron.close();
});

test('the hint of a speaking exercise is in the language chosen, and its Hungarian stays marked', { tag: '@a11y' }, async ({ page, context }) => {
  const pron = await fakePron({ remark: { word: 'kilenc', sound: 'e', heard: 'é' } });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    await context.addCookies([{ name: 'lang', value: 'de', url }]);
    const ex = await speak(page, url);
    const hint = ex.getByTestId('sound-hint');
    await expect(hint).toContainText('In kilenc klang das e wie é.');
    await expect(hint).toContainText('Automatische Rückmeldung, sie kann falsch sein.');
    await expect(hint.locator('[lang="hu"]')).toHaveText(['kilenc', 'e', 'é']);
    const report = ex.getByRole('button', { name: 'Diesen Hinweis melden' });
    expect(await report.locator('span').evaluate((el) => el.closest('[lang]')!.getAttribute('lang'))).toBe('de');
    await expectNoA11yViolations(page);
  }, WITH_LANGUAGES);
  pron.close();
});

test('the step comes before Next, keeps the focus on its one button, and asks who is signed in before the microphone', async ({ page }) => {
  const pron = await fakePron();
  await withApp(pron.url, async (url) => {
    await signIn(page);
    // However slowly the step itself arrives, the first question waits for it.
    await page.route('**/*.js', async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes('say-it-hint')) await page.waitForTimeout(1500);
      await route.fulfill({ response });
    });
    await answerWhich(page, url + drill.path);
    const step = page.getByTestId('say-it');
    await expect(step.getByText('Now say it:')).toBeFocused();
    await page.keyboard.press('Tab'); // the clip
    await page.keyboard.press('Tab');
    await expect(step.getByRole('button', { name: '● Record' })).toBeFocused();

    await page.evaluate(() => {
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (what) => ((document.body.dataset.asked = 'yes'), ask(what));
    });
    await page.route('**/api/progress/merge', (route) => route.fulfill({ status: 401, json: {} }), { times: 1 });
    await page.keyboard.press('Enter');
    await expect(step.getByRole('link', { name: 'Create a free account' })).toBeVisible();
    await expect(page.locator('body')).not.toHaveAttribute('data-asked');
    await expect(step.getByRole('button', { name: '● Record' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(step.getByRole('button', { name: '■ Stop' })).toBeFocused();
    await page.waitForTimeout(700); // record something
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('say-it-hint')).toBeVisible();
    await expect(step.getByRole('button', { name: '● Say it again' })).toBeFocused();
  });
  pron.close();
});
