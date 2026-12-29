import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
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

/** A copy of the app with this service, or without one. */
async function withApp(pronUrl: string | undefined, run: (url: string) => Promise<void>) {
  const { url, app } = await startApp({ PRON_BASE_URL: pronUrl });
  try {
    await run(url);
  } finally {
    app.kill();
  }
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
      await answerWhich(page, url + drill.path);
      await expect(page.getByRole('button', { name: /^(Next|See your score)$/ })).toBeVisible();
      await expect(page.getByTestId('say-it')).toHaveCount(0);
      const ex = await speak(page, url);
      await expect(ex).toContainText('I heard:');
      await expect(ex.getByTestId('sound-hint')).toHaveCount(0);
      if (address) return;
      expect((await page.request.post(`${url}/api/pronounce`, { multipart: { word: 'fel', other: 'fél' }, headers: { ...headers, Origin: url } })).status()).toBe(404);
      await page.goto(`${url}/help`);
      await expect(page.getByRole('heading', { name: 'Saying the words of a sound pair' })).toHaveCount(0);
      await page.goto(`${url}/about`);
      await expect(page.getByText('a second speech model')).toHaveCount(0);
    });
  });
}

test('a service that does not answer delays no result, and ends in the neutral line', async ({ page }) => {
  const pron = await fakePron({}, { hang: true });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    const ex = await speak(page, url); // the result is there while the service still hangs
    expect(pron.asked.map((a) => a.path)).not.toContain('/word');
    await expect(ex.getByTestId('sound-hint')).toHaveCount(0);
    await sayWord(page, url + drill.path);
    await expect(page.getByTestId('say-it-hint')).toContainText(NEUTRAL);
  });
  pron.close();
});

test('a speaking exercise shows the hint beside its result, and the result stays', { tag: '@a11y' }, async ({ page }) => {
  const pron = await fakePron({ remark: { word: 'kilenc', sound: 'e', heard: 'é' } });
  await withApp(pron.url, async (url) => {
    await signIn(page);
    const ex = await speak(page, url);
    await expect(ex.getByTestId('sound-hint')).toContainText('In kilenc, the e sounded like é.');
    await expect(ex.getByTestId('sound-hint')).toContainText('Automatic feedback, may be wrong.');
    await expect(ex).toContainText('MOCK_TRANSCRIPT');
    expect(pron.asked.filter((a) => a.path !== '/health')).toEqual([{ path: '/sentence', words: { text: 'Nyolc, kilenc, tíz.' }, starts: 'RIFF' }]);
    await expectNoA11yViolations(page);
    await shots(page, 'Z03', 'sentence-hint', ex);
    await page.goto(`${url}/about`);
    await expect(page.getByText('a second speech model')).toBeVisible();
  });
  pron.close();
});
