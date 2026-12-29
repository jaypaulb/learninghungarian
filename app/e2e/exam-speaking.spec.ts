import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';
import { allowMicrophone, holdMicrophone } from './helpers/microphone';
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

const EXAM = '/exams/sample-speaking';
const learner = (name: string) => ({ 'X-Forwarded-User': `e2e-${name}-${crypto.randomUUID()}@example.com` });

// The microphone is Chromium's silent stand-in. launchOptions replace the config's, so muted again.
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio', '--disable-audio-output'] },
  permissions: ['microphone']
});

const reply = (page: Page) => page.getByLabel('Your reply in Hungarian');
const talk = (page: Page) => page.getByTestId('talk');
async function send(page: Page, text: string) {
  const lines = await talk(page).getByRole('listitem').count();
  await reply(page).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(talk(page).getByRole('listitem')).toHaveCount(lines + 2);
}
async function start(page: Page, url = '') {
  await page.goto(`${url}${EXAM}/run`);
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await waitForHydration(page);
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
  await page.waitForURL(/\/results\//);
  await waitForHydration(page);
}

test('the three stages with an examiner and another candidate, and the marks', async ({ page }) => {
  await page.setExtraHTTPHeaders(learner('oral'));
  await start(page);

  await expect(page.getByRole('heading', { name: 'Stage 1 of 3: Warm-up' })).toBeVisible();
  await expect(talk(page)).toContainText('Jó napot kívánok! Hogy van ma?');
  await send(page, 'Köszönöm, jól.');
  await shots(page, 'E08', 'stage-1-warm-up', talk(page));

  await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
  await expect(page.getByRole('heading', { name: 'Stage 2 of 3: Guided conversation' })).toBeVisible();
  await send(page, 'Szombaton szeretek főzni.');
  await send(page, 'Menjünk a parkba!');
  await expect(talk(page).locator('[data-role="partner"]').first()).toContainText('Other candidate');
  await expect(talk(page).locator('[data-role="examiner"]').first()).toContainText('Examiner');
  // The examiner speaks in the voice the learner chose, the other candidate in the other one.
  for (const [role, voice] of [['examiner', 'f'], ['partner', 'm']]) {
    const spoke = page.waitForResponse('**/api/speak');
    await talk(page).locator(`[data-role="${role}"]`).first().getByRole('button', { name: /^Play:/ }).click();
    expect((await spoke).status()).toBe(200);
    expect((await spoke).request().postDataJSON()).toMatchObject({ voice });
  }
  // The learner's allowance is used up: said in words, and the talk goes on.
  const usedUp = 'You have used today’s allowance of spoken replies. The text is still here, and there is more tomorrow.';
  await page.route('**/api/speak', (route) => route.fulfill({ status: 429, json: { message: usedUp } }));
  await page.getByRole('banner').getByRole('button', { name: 'Male voice', exact: true }).click();
  await talk(page).locator('[data-role="examiner"]').first().getByRole('button', { name: /^Play:/ }).click();
  await expect(page.getByRole('alert')).toHaveText(usedUp);
  await page.unroute('**/api/speak');
  await page.getByRole('banner').getByRole('button', { name: 'Female voice' }).click();

  // Spoken: what was heard is put in the box, and nothing is sent by itself.
  await page.getByRole('button', { name: '🎤 Speak your reply' }).press('Space');
  await expect(page.getByRole('button', { name: '■ Stop recording' })).toBeFocused();
  // A clip stopped as it starts holds no audio and is refused as unreadable: talk for a second.
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: '■ Stop recording' }).click();
  await expect(page.getByTestId('heard')).toContainText('MOCK_TRANSCRIPT');
  await expect(reply(page)).toHaveValue('MOCK_TRANSCRIPT');
  await expectNoA11yViolations(page);
  await shots(page, 'E08', 'stage-2-conversation', page.getByTestId('heard'));
  await reply(page).fill('');

  // A reload keeps the stage and what was said.
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByRole('heading', { name: /^Stage 2 of 3/ })).toBeVisible();
  await expect(talk(page)).toContainText('Menjünk a parkba!');

  await page.getByRole('button', { name: /^Go on to stage 3/ }).click();
  await expect(page.getByTestId('montage').getByRole('img')).toHaveCount(4);
  // The pictures are not in git: a checkout that has not pulled them can only be checked for the names.
  const listed = Object.keys(JSON.parse(readFileSync(new URL('../image-manifest.json', import.meta.url), 'utf8')));
  for (const img of await page.getByTestId('montage').getByRole('img').all()) {
    const file = (await img.getAttribute('src'))!.replace('/img/', '');
    expect(listed).toContain(file);
    if (!existsSync(new URL(`../static/img/${file}`, import.meta.url))) continue;
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  }
  await send(page, 'A képen emberek bicikliznek.');
  await expect(talk(page).locator('[data-role="partner"]')).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'E08', 'stage-3-pictures', page.getByTestId('montage'));

  await finish(page);
  await expect(page.locator('[data-section="speaking"]')).toContainText('Not scored');
  await expect(page.getByTestId('verdicts').locator('li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Get feedback on your speaking' }).click();
  // 3 of 5 on each of the four criteria is 15 of 25.
  await expect(page.locator('[data-section="speaking"]')).toContainText('15 of 25 points (60%)');
  await expect(page.getByTestId('speaking-marks')).toContainText('not an official mark');
  await expect(page.getByTestId('not-assessed')).toContainText('not assessed');
  await expect(page.locator('[data-verdict="international"]')).toContainText('Estimate: at or above this mark');
  await expect(page.locator('[data-verdict="international"]')).toContainText('without pronunciation and fluency');
  await expectNoA11yViolations(page);
  await shots(page, 'E08', 'results-marked', page.getByTestId('speaking-marks'));

  await page.goto(EXAM);
  await expect(page.getByRole('link', { name: /15 of 25 points/ })).toBeVisible();
  await expect(page.getByText('Speaking was scored by an AI model.')).toBeVisible();
});

test('with no AI the stages are self-practice and nothing is marked or sent', async ({ page }) => {
  const { url, app } = await startApp({ AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined, AI_BASE_URL: undefined, AI_ROUTES: '{"conversation_turn":"none","exam_scoring":"none"}' });
  try {
    await page.setExtraHTTPHeaders(learner('oral-off'));
    const sent: string[] = [];
    page.on('request', (r) => void (/\/run\/(speak|transcribe)|\/api\/speak/.test(r.url()) && r.postData()?.includes('audio') && sent.push(r.url())));
    await start(page, url);
    await expect(page.getByTestId('speaking-practice')).toContainText('not scored');
    await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
    await expect(page.getByRole('heading', { name: /^Stage 2/ })).toBeFocused();
    const record = page.getByRole('button', { name: '🎤 Record yourself' });
    await record.press('Space');
    await expect(page.getByRole('button', { name: '■ Stop recording' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(record).toBeFocused();
    await expect(page.getByTestId('take')).toHaveAttribute('src', /^blob:/);
    await page.getByText('Check yourself', { exact: true }).click();
    await page.getByTestId('samples').getByText('A sample answer').click();
    await expect(page.getByTestId('samples')).toContainText('Szombaton szeretek kirándulni.');
    await expectNoA11yViolations(page);
    await shots(page, 'E08', 'practice-conversation', page.getByTestId('take'));
    await page.getByRole('button', { name: /^Go on to stage 3/ }).click();
    await expect(page.getByTestId('montage').getByRole('img')).toHaveCount(4);
    await shots(page, 'E08', 'practice-pictures', page.getByTestId('montage'));
    await finish(page);
    await expect(page.getByTestId('speaking-unmarked')).toContainText('left out of your score');
    await expect(page.getByRole('button', { name: 'Get feedback on your speaking' })).toHaveCount(0);
    await expect(page.locator('[data-section="speaking"]')).toContainText('Not scored');
    await expectNoA11yViolations(page);
    await shots(page, 'E08', 'results-unmarked', page.getByTestId('speaking-unmarked'));
    expect(sent).toEqual([]);
    await page.goto(`${url}${EXAM}`);
    const attempt = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /practice, not scored/ }) });
    await expect(attempt).toBeVisible();
    await expect(attempt).not.toContainText('pass rule');
    await expect(attempt).toContainText('Speaking was not scored and is left out.');
  } finally {
    app.kill();
  }
});

test('silence after a misheard recording leaves the line marked as heard', async ({ page }) => {
  await page.setExtraHTTPHeaders(learner('oral-silence'));
  await start(page);
  await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
  const speak = async () => {
    await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
    await page.getByRole('button', { name: '■ Stop recording' }).click();
  };
  let heard = 'MOCK_TRANSCRIPT';
  await page.route('**/run/transcribe*', (route) => route.fulfill({ json: { transcript: heard } }));
  await speak();
  await expect(reply(page)).toHaveValue(heard);
  heard = ' ';
  await speak();
  await expect(page.getByText('Nothing was heard.')).toBeVisible();
  await expect(reply(page)).toHaveValue('MOCK_TRANSCRIPT');
  await expect(page.getByTestId('heard')).toContainText('MOCK_TRANSCRIPT');
  const sent = page.waitForRequest((r) => r.url().endsWith('/run/speak'));
  await page.getByRole('button', { name: 'Send' }).click();
  expect((await sent).postDataJSON()).toMatchObject({ text: 'MOCK_TRANSCRIPT', spoken: true });
});

test('a microphone allowed after the stage was left records nothing', async ({ page }) => {
  await page.setExtraHTTPHeaders(learner('oral-late'));
  await holdMicrophone(page);
  await start(page);
  await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
  await expect(page.getByRole('button', { name: 'Waiting for the microphone…' })).toBeDisabled();
  await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
  await expect(page.getByRole('heading', { name: /^Stage 2 of 3/ })).toBeVisible();
  expect(await allowMicrophone(page)).toEqual({ tracks: ['ended'], started: 0 });
  await expect(page.getByRole('button', { name: '🎤 Speak your reply' })).toBeEnabled();
});

test("a microphone allowed after the stage's time ran out records nothing", async ({ page }) => {
  await page.setExtraHTTPHeaders(learner('oral-timeout'));
  await holdMicrophone(page);
  await page.clock.install();
  await start(page);
  await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
  await page.clock.fastForward('03:01'); // the warm-up is three minutes
  await expect(page.getByText(/time for this stage is up/i)).toBeVisible();
  expect(await allowMicrophone(page)).toEqual({ tracks: ['ended'], started: 0 });
});

test('a recording and a line are refused outside a speaking section', async ({ page, baseURL }) => {
  const headers = { ...learner('oral-refused'), Origin: baseURL! };
  const attemptId = crypto.randomUUID();
  const say = await page.request.post(`${EXAM}/run/speak`, { headers, data: { action: 'say', attemptId, sectionId: 'speaking', stage: 0, n: 0, text: 'Szia!', spoken: false } });
  expect(say.status()).toBe(404);
  const rec = await page.request.post(`${EXAM}/run/transcribe?attemptId=${attemptId}&sectionId=speaking`, {
    headers,
    multipart: { audio: { name: 'a.webm', mimeType: 'audio/webm', buffer: Buffer.from('x') } }
  });
  expect(rec.status()).toBe(404);
});

test('each pass rule names only the AI estimates it counts', async ({ page }) => {
  await page.setExtraHTTPHeaders(learner('both'));
  await page.goto('/exams/fixture-both/run');
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await waitForHydration(page);
  await page.getByLabel('Your text for task 1').fill('Szia Anna! Szombaton jössz a parkba?');
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
  await page.getByRole('button', { name: /^Start “Speaking”/ }).click();
  await waitForHydration(page);
  await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
  await send(page, 'Szombaton szeretek olvasni.');
  await finish(page);
  await expect(page.locator('[data-section="writing"]')).toContainText('15 of 25 points');
  await page.getByRole('button', { name: 'Get feedback on your speaking' }).click();
  await expect(page.locator('[data-section="talk"]')).toContainText('15 of 25 points');

  const rule = (id: string) => page.locator(`[data-verdict="${id}"]`);
  await expect(rule('written')).toContainText('AI model’s estimate for Writing.');
  await expect(rule('written')).toContainText('Passed');
  await expect(rule('written')).not.toContainText('Speaking');
  await expect(rule('oral')).toContainText('AI model’s estimate for Speaking.');
  await expect(rule('oral')).toContainText('without pronunciation and fluency');
  await expect(rule('oral')).not.toContainText('Writing');
  await expect(rule('all')).toContainText('AI model’s estimate for Writing, Speaking.');
  await expect(rule('all')).toContainText('Estimate: at or above this mark');
});
