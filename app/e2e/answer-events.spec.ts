import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { FLIP_EXERCISE } from './helpers/review';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

test.use({
  // launchOptions here replace the ones in playwright.config.ts, so the two for sound are repeated.
  launchOptions: { args: ['--mute-audio', '--disable-audio-output', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }
});

// A new user for every test: each one counts from zero.
test.beforeEach(async ({ context }, info) => {
  const user = { 'X-Forwarded-User': `e2e-events-${info.testId}-${Date.now()}@example.com` };
  await context.setExtraHTTPHeaders(user);
});

const exported = async (request: APIRequestContext) => (await request.get('/account/export')).json();
const answered = (page: Page, path: string) => page.waitForResponse((r) => r.url().endsWith(path) && r.ok());

test('one spoken answer is counted once', async ({ page }) => {
  await page.goto('/learn/a1-alphabet');
  const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
  const [speech, attempt] = [answered(page, '/api/speech'), answered(page, '/api/attempts')];
  await ex.getByTestId('record').click();
  await page.waitForTimeout(700); // capture some fake-mic audio
  await ex.getByTestId('stop').click();
  await Promise.all([speech, attempt]); // the answer reaches the server twice

  const body = await exported(page.request);
  expect(body.exerciseProgress).toEqual([expect.objectContaining({ exerciseId: 'a1-alphabet-ex10', attempts: 1 })]);
  expect(body.srs).toEqual([expect.objectContaining({ srsItemId: 'vocab:nyolc', reps: 0, lapses: 1 })]);
  expect(body.attemptLog).toHaveLength(1);
});

test('an answer whose reply got lost is sent again and counted once', async ({ page }) => {
  const sent: string[] = [];
  await page.route('**/api/attempts', async (route) => {
    sent.push(route.request().postData()!);
    const response = await route.fetch(); // the server has it
    if (sent.length === 1) await route.abort();
    else await route.fulfill({ response });
  });
  await page.goto('/learn/a1-smoke-test');
  const ex = page.locator('[data-exercise-id="a1-smoke-test-ex1"]');
  const done = answered(page, '/api/attempts');
  await ex.getByLabel('answer').fill('szia');
  await ex.getByRole('button', { name: 'Check' }).click();
  await done;

  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(sent[0]);
  const body = await exported(page.request);
  expect(body.exerciseProgress).toEqual([expect.objectContaining({ attempts: 1 })]);
  expect(body.attemptLog).toEqual([expect.objectContaining({ eventId: JSON.parse(sent[0]).eventId, source: 'lesson' })]);
});

test('a review grade sent twice moves the schedule once', async ({ page }) => {
  await page.request.post('/api/attempts', { data: { exerciseId: FLIP_EXERCISE, result: 'wrong' } });
  await page.goto('/review');
  await page.getByRole('button', { name: 'flip review card' }).click();
  const graded = answered(page, '/api/review');
  await page.getByRole('button', { name: 'Knew it' }).click();
  const grade = (await graded).request().postDataJSON();
  expect((await page.request.post('/api/review', { data: grade })).ok()).toBeTruthy();

  const body = await exported(page.request);
  expect(body.srs).toEqual([expect.objectContaining({ reps: 1, lapses: 1, intervalDays: 1 })]);
  expect(body.attemptLog.map((e: { source: string; ref: string | null }) => [e.source, e.ref])).toEqual([
    ['lesson', null],
    ['review', 'srs:reading:production:grammar:a-vs-az']
  ]);
});

test('a review of an unknown card stores nothing', async ({ page }) => {
  const res = await page.request.post('/api/review', { data: { srsItemId: 'vocab:none', result: 'correct' } });
  expect(res.status()).toBe(404);
  expect((await exported(page.request)).attemptLog).toEqual([]);
});

test('every address refuses an answer that was given in another account', async ({ page, baseURL }) => {
  const answer = {
    exerciseId: 'a1-smoke-test-ex1',
    srsItemId: 'vocab:szia',
    result: 'correct',
    accountId: '00000000-0000-4000-8000-000000000000'
  };
  const responses = [
    await page.request.post('/api/attempts', { data: answer }),
    await page.request.post('/api/review', { data: answer }),
    await page.request.post('/api/speech', {
      headers: { Origin: baseURL! },
      multipart: {
        audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.from([1, 2, 3]) },
        exerciseId: 'a1-alphabet-ex10',
        accountId: answer.accountId
      }
    })
  ];
  for (const res of responses) {
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe('wrong_account');
  }
  expect((await exported(page.request)).attemptLog).toEqual([]);
});

test('an answer is dropped when another account signs in before it is sent again', async ({ page, context }, info) => {
  let sent = 0;
  await page.route('**/api/attempts', async (route) => {
    sent += 1;
    if (sent > 1) return route.continue();
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-events-second-${info.testId}-${Date.now()}@example.com` });
    await route.abort();
  });
  await page.goto('/learn/a1-smoke-test');
  const ex = page.locator('[data-exercise-id="a1-smoke-test-ex1"]');
  const refused = page.waitForResponse((r) => r.url().endsWith('/api/attempts') && r.status() === 409);
  await ex.getByLabel('answer').fill('szia');
  await ex.getByRole('button', { name: 'Check' }).click();
  await refused;

  const body = await exported(page.request); // the second account
  expect(body.user.email).toContain('second');
  expect(body.attemptLog).toEqual([]);
  expect(body.exerciseProgress).toEqual([]);
  expect(sent).toBe(2);

  // the page has read its data again, so the next answer is made for the second account
  // Answering again until it is stored: the reload finishes some time after the refusal.
  await expect(async () => {
    await ex.getByRole('button', { name: 'Check' }).click();
    expect((await exported(page.request)).attemptLog).not.toHaveLength(0);
  }).toPass();
});

test('bad event fields are refused', async ({ page, baseURL }) => {
  const answer = { exerciseId: 'a1-smoke-test-ex1', srsItemId: 'vocab:szia', result: 'correct', eventId: 'nope' };
  for (const path of ['/api/attempts', '/api/review']) {
    expect((await page.request.post(path, { data: answer })).status()).toBe(400);
    const badTime = { ...answer, eventId: undefined, occurredAt: '2026-12-27T12:00:00+99:99' };
    expect((await page.request.post(path, { data: badTime })).status()).toBe(400);
  }
  const speech = await page.request.post('/api/speech', {
    headers: { Origin: baseURL! },
    multipart: {
      audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.from([1, 2, 3]) },
      exerciseId: 'a1-alphabet-ex10',
      ms: 'soon'
    }
  });
  expect(speech.status()).toBe(400);
  expect((await exported(page.request)).attemptLog).toEqual([]);
});

test('/about says that answers are stored', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByText('Individual answers are stored')).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole('heading', { name: 'What we store' }).evaluate((h) => h.scrollIntoView());
  await shots(page, 'G06', 'about');
});
