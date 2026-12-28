// Conversation practice. The shared test stack has the mock AI; the conversations that reach their
// feedback run on a copy of the app whose model is a small stand-in started here.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';
import { allowMicrophone, holdMicrophone, microphoneAsked } from './helpers/microphone';

const email = () => `e2e-talk-${crypto.randomUUID()}@example.com`;
// The microphone is Chromium's silent stand-in. launchOptions replace the config's, so muted again.
test.use({ launchOptions: { args: ['--mute-audio', '--disable-audio-output', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

const feedback = {
  corrections: [{ line: 0, said: 'Kérek egy kávé.', better: 'Kérek egy kávét.', why: 'What you ask for takes -t.', skill: 'accusative' }],
  words: [{ hu: 'kávé', en: 'coffee' }]
};
const replies = ['Rendben. Tejjel kéri?', 'Ötszáz forint lesz.', 'Szívesen. Viszontlátásra! [[END]]'];

let model: Server;
let on: Awaited<ReturnType<typeof startApp>>;
let off: Awaited<ReturnType<typeof startApp>>;
test.beforeAll(async () => {
  model = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const { messages } = JSON.parse(body);
      const content = messages[0].content.startsWith('You check')
        ? // One answer per goal of the scenario, which the prompt numbers.
          JSON.stringify({ goalsMet: messages[0].content.match(/^\d+\. /gm).map(() => true), ...feedback })
        : // Which reply follows from how far the conversation is, so tests can run side by side.
          replies[(messages.length - 2) / 2];
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((done) => model.listen(0, '127.0.0.1', done));
  const route = { provider: 'openai-compat', model: 'stand-in', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}` };
  on = await startApp({
    AI_PROVIDER: undefined,
    AI_ROUTES: JSON.stringify({ conversation_turn: route, explain_mistake: route }),
    PUBLIC_FEATURES: 'speak'
  });
  off = await startApp({ AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined, AI_BASE_URL: undefined, AI_ROUTES: '{"conversation_turn":"none"}', PUBLIC_FEATURES: 'speak' });
});
test.afterAll(() => {
  on?.app.kill();
  off?.app.kill();
  model?.close();
});

const reply = (page: Page) => page.getByRole('textbox', { name: 'Your reply in Hungarian' });
const USED_UP = 'You have used today’s allowance of spoken replies. The text is still here, and there is more tomorrow.';
const bubbles = (page: Page) => page.getByTestId('conversation').getByRole('listitem');
async function say(page: Page, text: string, lines: number) {
  await reply(page).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(bubbles(page)).toHaveCount(lines);
}

/** Saves the pictures for the pull request, and, for `help`, the copy the manual shows. */
async function picture(page: Page, name: string, centre?: Locator, packageId = 'S03') {
  await shots(page, packageId, name, centre);
  if (name !== 'conversation') return;
  const help = fileURLToPath(new URL('../src/routes/help/screens/', import.meta.url));
  mkdirSync(help, { recursive: true });
  for (const width of [390, 1280]) {
    copyFileSync(fileURLToPath(new URL(`../../docs/screens/S03/${name}-${width}.png`, import.meta.url)), `${help}speak-${width}.png`);
  }
}

test('a typed conversation reaches its goals, gives feedback and adds a word to review', async ({ page }) => {
  const headers = { 'X-Forwarded-User': email() };
  await page.setExtraHTTPHeaders(headers);
  await page.goto(`${on.url}/speak`);
  await expect(page.getByRole('link', { name: 'Ordering a coffee' })).toBeVisible();
  await expect(page.getByTestId('speak-unavailable')).toHaveCount(0);
  await picture(page, 'list');

  await page.getByRole('link', { name: 'Ordering a coffee' }).click();
  await expect(bubbles(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Hints' }).click();
  await expect(page.getByTestId('hints')).toContainText('Mennyibe kerül?');
  await page.getByRole('button', { name: 'Hints' }).click();

  // The letter buttons write where the cursor is.
  await reply(page).fill('Kérek egy kv');
  await reply(page).press('ArrowLeft');
  await page.getByRole('group', { name: 'Hungarian letters' }).getByRole('button', { name: 'á' }).click();
  await expect(reply(page)).toHaveValue('Kérek egy káv');

  await say(page, 'Kérek egy kávé.', 3);
  await say(page, 'Mennyibe kerül?', 5);
  await picture(page, 'conversation', page.getByTestId('conversation'));
  await expectNoA11yViolations(page);

  // Coming back picks the conversation up where it was.
  await page.reload();
  await expect(bubbles(page)).toHaveCount(5);
  const spoke = page.waitForResponse('**/api/speak');
  await page.getByRole('button', { name: 'Play: Ötszáz forint lesz.' }).click();
  expect((await spoke).status()).toBe(200);

  await reply(page).fill('Köszönöm, viszontlátásra!');
  await page.getByRole('button', { name: 'Send' }).click();
  const result = page.getByTestId('talk-feedback');
  await expect(result).toContainText('Kérek egy kávét.');
  await expect(reply(page)).toHaveCount(0);
  await picture(page, 'feedback', result);
  await expectNoA11yViolations(page);

  await result.getByRole('button', { name: 'Add to my review: kávé' }).click();
  await expect(result.getByRole('button', { name: 'Added: kávé' })).toBeDisabled();
  const exported = await (await page.request.get(`${on.url}/account/export`, { headers })).json();
  expect(exported.srs).toHaveLength(1);
  expect(exported.conversations).toHaveLength(1);

  await page.goto(`${on.url}/speak`);
  await expect(page.getByTestId('done-a1-coffee')).toBeVisible();
});

for (const [level, id] of [['A1', 'a1-food-shop'], ['A2', 'a2-plumber'], ['B1', 'b1-film-opinion'], ['B2', 'b2-phones-at-school']]) {
  test(`a scenario of level ${level} runs from its opening to feedback on every goal`, async ({ page }) => {
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
    await page.goto(`${on.url}/speak`);
    const card = page.locator(`section[aria-labelledby="level-${level}"] li:has(a[href="/speak/${id}"])`);
    const goals = await card.locator('ul li').allTextContents();
    expect(goals.length).toBeGreaterThanOrEqual(2);
    await card.getByRole('link').click();
    await expect(bubbles(page)).toHaveCount(1);

    // The learner has nothing but the scenario's own phrases.
    await page.getByRole('button', { name: 'Hints' }).click();
    const phrases = await page.getByTestId('hints').locator('span[lang="hu"]').allTextContents();
    expect(phrases.length).toBeGreaterThanOrEqual(replies.length);
    if (level === 'B2') await picture(page, 'scenario', page.getByTestId('hints'), 'S04');
    await say(page, phrases[0], 3);
    await say(page, phrases[1], 5);
    await reply(page).fill(phrases[2]);
    await page.getByRole('button', { name: 'Send' }).click();

    const result = page.getByTestId('talk-feedback');
    for (const goal of goals) await expect(result).toContainText(`✓ Met: ${goal}`);
    await page.goto(`${on.url}/speak`);
    await expect(page.getByTestId(`done-${id}`)).toBeVisible();
    if (level === 'A1') await picture(page, 'list', undefined, 'S04');
  });
}

test('a spoken reply is shown for correction before it is sent', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await page.goto('/speak/a1-coffee');
  await page.getByRole('button', { name: 'Speak your reply' }).click();
  await page.waitForTimeout(700); // capture some fake-mic audio
  await page.getByRole('button', { name: 'Stop recording' }).click();
  await expect(page.getByTestId('heard')).toContainText('MOCK_TRANSCRIPT');
  await expect(reply(page)).toHaveValue('MOCK_TRANSCRIPT');
  await expect(bubbles(page)).toHaveCount(1); // nothing is sent by itself
  await say(page, 'Kérek egy teát.', 3);
});

test('a reply that cannot be spoken stays readable', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await page.route('**/api/speak', (route) => route.fulfill({ status: 503, json: { message: 'Spoken replies are unavailable right now.' } }));
  await page.goto('/speak/a1-coffee');
  const asked = page.waitForRequest('**/api/speak');
  await bubbles(page).getByRole('button', { name: /^Play:/ }).click();
  expect((await asked).postDataJSON()).toMatchObject({ voice: 'f' });
  await expect(page.getByTestId('speak-error')).toHaveText('The voice is not available right now.');
  await expect(bubbles(page)).toHaveCount(1);
  await expect(reply(page)).toBeEnabled();
  await picture(page, 'speak-unavailable', page.getByTestId('speak-error'), '336');

  await page.unroute('**/api/speak');
  await page.route('**/api/speak', (route) => route.fulfill({ status: 429, json: { message: USED_UP } }));
  await bubbles(page).getByRole('button', { name: /^Play:/ }).click();
  await expect(page.getByRole('alert')).toHaveText(USED_UP);
  await expectNoA11yViolations(page);
  await picture(page, 'speak-allowance', page.getByTestId('speak-error'), '336');
});

test('feedback that cannot be read is reported, and the conversation is kept', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await page.goto('/speak/a2-doctor');
  await say(page, 'Fáj a fejem.', 3); // the mock provider's answer is not the JSON asked for
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page.getByTestId('speak-error')).toContainText('The feedback could not be prepared');
  await expect(bubbles(page)).toHaveCount(3);
  // Still open: a reload offers the feedback again.
  await page.reload();
  await expect(bubbles(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Finish and get feedback' })).toBeVisible();
});

test('with the AI off, a visitor and a learner get the situations, phrases and written dialogues', async ({ page }) => {
  await page.goto(`${off.url}/speak`);
  await expect(page.getByTestId('speak-unavailable')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Written dialogues' })).toBeVisible();
  expect(await page.locator('section[aria-labelledby="dialogues"] a').count()).toBeGreaterThan(0);
  await picture(page, 'off-list');
  await expectNoA11yViolations(page);

  await page.getByRole('link', { name: "At the doctor's" }).click();
  await expect(page.getByTestId('speak-unavailable')).toBeVisible();
  await expect(page.getByTestId('hints')).toContainText('Fáj a torkom.');
  await expect(reply(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Play:/ })).toHaveCount(0);
  await picture(page, 'off-scenario');

  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await page.goto(`${off.url}/speak/a2-doctor`);
  await expect(reply(page)).toHaveCount(0);
  const spoke = page.waitForResponse('**/api/speak');
  await page.getByRole('button', { name: 'Play: Fáj a torkom.' }).click();
  expect((await spoke).status()).toBe(200);
});

test('a visitor is asked to sign up, and the pages are public, light and accessible @a11y', async ({ page }) => {
  await page.goto('/speak');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await page.goto('/speak/a1-coffee');
  await expect(page.getByTestId('speak-signin')).toBeVisible();
  await expect(reply(page)).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expectNoA11yViolations(page);
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/speak<');
  expect(sitemap).not.toContain('/speak/a1-coffee');
  await page.goto('/help');
  await expect(page.getByRole('region', { name: 'Speak', exact: true }).getByRole('img')).toBeVisible();
});

test('silence after a misheard recording leaves the line marked as heard', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await page.goto(`${on.url}/speak/a1-coffee`);
  await waitForHydration(page);
  let heard = 'Kérek egy kávé.';
  await page.route('**/api/conversation/transcribe', (route) => route.fulfill({ json: { transcript: heard } }));
  const speak = async () => {
    await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
    await page.getByRole('button', { name: '■ Stop recording' }).click();
  };
  await speak();
  await expect(reply(page)).toHaveValue(heard);
  heard = ' ';
  await speak();
  await expect(page.getByText('Nothing was heard.')).toBeVisible();
  await expect(reply(page)).toHaveValue('Kérek egy kávé.');
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/conversation') && r.postData()!.includes('"say"'));
  await page.getByRole('button', { name: 'Send' }).click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'Kérek egy kávé.', spoken: true });
});

test('a microphone allowed after the page was left records nothing', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await holdMicrophone(page);
  await page.goto(`${on.url}/speak/a1-coffee`);
  await waitForHydration(page);
  await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
  // The conversation is started before the microphone is asked for: leave only once it has been.
  await microphoneAsked(page);
  await page.getByRole('link', { name: /All situations/ }).click();
  await expect(page.getByRole('link', { name: 'Ordering a coffee' })).toBeVisible();
  expect(await allowMicrophone(page)).toEqual({ tracks: ['ended'], started: 0 });
});

test('a microphone allowed after the conversation was finished records nothing', async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email() });
  await holdMicrophone(page);
  await page.goto(`${on.url}/speak/a1-coffee`);
  await waitForHydration(page);
  await say(page, 'Jó napot! Kérek egy kávé.', 3);
  await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
  await page.getByRole('button', { name: 'Finish and get feedback' }).click();
  await expect(page.getByRole('button', { name: 'Finish and get feedback' })).toHaveCount(0);
  expect(await allowMicrophone(page)).toEqual({ tracks: ['ended'], started: 0 });
});
