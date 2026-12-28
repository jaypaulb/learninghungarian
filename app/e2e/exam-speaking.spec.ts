import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';
import type { Page } from '@playwright/test';

const EXAM = '/exams/sample-speaking';
const learner = (name: string) => ({ 'X-Forwarded-User': `e2e-${name}-${crypto.randomUUID()}@example.com` });

// The microphone is Chromium's silent stand-in. launchOptions replace the config's, so muted again.
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio'] },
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

  // Spoken: what was heard is put in the box, and nothing is sent by itself.
  await page.getByRole('button', { name: '🎤 Speak your reply' }).click();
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
  for (const img of await page.getByTestId('montage').getByRole('img').all()) {
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  }
  await send(page, 'A képen emberek bicikliznek.');
  await expect(talk(page).locator('[data-role="partner"]')).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'E08', 'stage-3-pictures', page.getByTestId('montage'));

  await finish(page);
  await expect(page.locator('[data-section="speaking"]')).toContainText('Not marked');
  await expect(page.getByTestId('verdicts').locator('li')).toHaveCount(0);
  await page.getByRole('button', { name: 'Get feedback on your speaking' }).click();
  // 3 of 5 on each of the four criteria is 15 of 25.
  await expect(page.locator('[data-section="speaking"]')).toContainText('15 of 25 points (60%)');
  await expect(page.getByTestId('speaking-marks')).toContainText('not an official mark');
  await expect(page.getByTestId('not-assessed')).toContainText('not assessed');
  await expect(page.locator('[data-verdict="international"]')).toContainText('Estimate: above this mark');
  await expect(page.locator('[data-verdict="international"]')).toContainText('without pronunciation and fluency');
  await expectNoA11yViolations(page);
  await shots(page, 'E08', 'results-marked', page.getByTestId('speaking-marks'));

  await page.goto(EXAM);
  await expect(page.getByRole('link', { name: /15 of 25 points/ })).toBeVisible();
});

test('with no AI the stages are self-practice and nothing is marked or sent', async ({ page }) => {
  const { url, app } = await startApp({ AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined, AI_BASE_URL: undefined, AI_ROUTES: '{"conversation_turn":"none","exam_scoring":"none"}' });
  try {
    await page.setExtraHTTPHeaders(learner('oral-off'));
    const sent: string[] = [];
    page.on('request', (r) => void (/\/run\/(speak|transcribe)|\/api\/speak/.test(r.url()) && r.postData()?.includes('audio') && sent.push(r.url())));
    await start(page, url);
    await expect(page.getByTestId('speaking-practice')).toContainText('not marked');
    await page.getByRole('button', { name: /^Go on to stage 2/ }).click();
    await page.getByRole('button', { name: '🎤 Record yourself' }).click();
    await page.getByRole('button', { name: '■ Stop recording' }).click();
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
    await expect(page.locator('[data-section="speaking"]')).toContainText('Not marked');
    await expectNoA11yViolations(page);
    await shots(page, 'E08', 'results-unmarked', page.getByTestId('speaking-unmarked'));
    expect(sent).toEqual([]);
  } finally {
    app.kill();
  }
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
