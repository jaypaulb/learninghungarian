import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// No X-Forwarded-User: these are visitors who sign up and sign in through the forms.
const email = () => `e2e-guest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
const PW = 'correct horse battery';
const LESSON = '/learn/a1-smoke-test';
const QUESTION = 'This device has progress from before you signed in';

const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lh.guest.v1') ?? '[]'));
const exercise = (page: Page, n: number) => page.locator(`[data-exercise-id="a1-smoke-test-ex${n}"]`);

/** Answers the first two exercises of the fixture lesson. */
async function answerTwo(page: Page) {
  await page.goto(LESSON);
  await exercise(page, 1).getByLabel('answer').fill('szia');
  await exercise(page, 1).getByRole('button', { name: 'Check' }).click();
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect(page.getByTestId('done')).toHaveCount(2);
}

async function submit(page: Page, path: '/signup' | '/login', address: string) {
  await page.goto(path);
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: path === '/signup' ? 'Create an account' : 'Sign in' }).click();
  await page.waitForURL('**/learn');
}

const exported = async (page: Page) => (await page.request.get('/account/export')).json();

/** An account with one answer of its own, signed out again. */
async function accountWithProgress(page: Page) {
  const address = email();
  await submit(page, '/signup', address);
  expect((await page.request.post('/api/attempts', { data: { exerciseId: 'a1-smoke-test-ex3', result: 'correct' } })).ok()).toBeTruthy();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
  return address;
}

test('a visitor answers two exercises, reloads and still sees them done', async ({ page }) => {
  const posted: string[] = [];
  page.on('request', (r) => void (r.method() === 'POST' && r.url().includes('/api/') && posted.push(r.url())));
  await answerTwo(page);
  await page.reload();
  await expect(exercise(page, 1).getByTestId('done')).toBeVisible();
  await expect(exercise(page, 2).getByTestId('done')).toBeVisible();
  await expect(page.getByTestId('done')).toHaveCount(2);
  expect(await stored(page)).toHaveLength(2);
  expect(posted).toEqual([]);
});

test('a visitor who signs up keeps the progress', async ({ page }) => {
  await answerTwo(page);
  await submit(page, '/signup', email());
  const lesson = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Pipeline smoke test' }) });
  await expect(lesson.getByTitle('in progress')).toBeVisible();
  await expect.poll(() => stored(page)).toEqual([]);
  await expect(page.getByText(QUESTION)).toBeHidden();
  expect((await exported(page)).attemptLog).toHaveLength(2);
});

test('signing in to an account with progress asks, and Add adds', async ({ page }) => {
  const address = await accountWithProgress(page);
  await answerTwo(page);
  await submit(page, '/login', address);
  await expect(page.getByText(QUESTION)).toBeVisible();
  expect((await exported(page)).attemptLog).toHaveLength(1); // nothing merged yet
  await expectNoA11yViolations(page);
  await shots(page, 'G08', 'merge-question');

  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(QUESTION)).toBeHidden();
  expect(await stored(page)).toEqual([]);
  expect((await exported(page)).attemptLog).toHaveLength(3);
});

test('Discard removes the device progress and leaves the account alone', async ({ page }) => {
  const address = await accountWithProgress(page);
  await answerTwo(page);
  await submit(page, '/login', address);
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText(QUESTION)).toBeHidden();
  await page.reload();
  await expect(page.getByText(QUESTION)).toBeHidden();
  expect(await stored(page)).toEqual([]);
  expect((await exported(page)).attemptLog).toHaveLength(1);
});

test('signing out with the question unanswered clears the device', async ({ page }) => {
  const address = await accountWithProgress(page);
  await answerTwo(page);
  await submit(page, '/login', address);
  await expect(page.getByText(QUESTION)).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
  await expect.poll(() => stored(page)).toEqual([]);
});

test('another account in a second tab does not get the list', async ({ page, context }) => {
  const first = await accountWithProgress(page);
  await answerTwo(page);
  const second = await context.newPage();
  await second.goto('/signup'); // the form is open before anyone signs in
  await waitForHydration(second);

  await submit(page, '/login', first);
  await expect(page.getByText(QUESTION)).toBeVisible();

  const other = email();
  await second.getByLabel('Email').fill(other);
  await second.getByLabel('Password').fill(PW);
  await second.getByRole('button', { name: 'Create an account' }).click();
  await second.waitForURL('**/learn');
  await second.waitForLoadState('networkidle');
  await expect(second.getByText(QUESTION)).toBeHidden();
  expect((await exported(second)).attemptLog).toEqual([]);

  // the question still on the first tab cannot add to the account that is signed in now
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(QUESTION)).toBeHidden();
  expect((await exported(second)).attemptLog).toEqual([]);
  expect(await stored(second)).toHaveLength(2);
});

test('a reload in the middle of adding goes on without asking again', async ({ page }) => {
  const address = await accountWithProgress(page);
  await page.goto(LESSON);
  await page.evaluate(() => {
    const events = Array.from({ length: 150 }, () => ({ exerciseId: 'a1-smoke-test-ex1', result: 'correct', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }));
    localStorage.setItem('lh.guest.v1', JSON.stringify(events));
  });
  let posts = 0;
  await page.route('**/api/progress/merge', (route) => {
    if (route.request().method() === 'POST' && ++posts > 1) return route.abort();
    return route.continue();
  });
  await submit(page, '/login', address);
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('alert')).toContainText('did not work');
  expect(await stored(page)).toHaveLength(50);
  expect((await exported(page)).attemptLog).toHaveLength(101);

  await page.unroute('**/api/progress/merge');
  await page.reload();
  await expect.poll(() => stored(page)).toEqual([]);
  await expect(page.getByText(QUESTION)).toBeHidden();
  expect((await exported(page)).attemptLog).toHaveLength(151);
});

test('signing out from a page without scripts still clears the list', async ({ page }) => {
  const address = await accountWithProgress(page);
  await answerTwo(page);
  await submit(page, '/login', address);
  await expect(page.getByText(QUESTION)).toBeVisible();

  await page.route('**/_app/**/*.js', (route) => route.abort());
  await page.goto('/account', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
  expect(await stored(page)).toHaveLength(2); // nothing has run yet

  await page.unroute('**/_app/**/*.js');
  await page.reload();
  await expect.poll(() => stored(page)).toEqual([]);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('lh_signed_out');
});

test('a visitor is told to sign in before the microphone is touched', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      (window as { micAsked?: boolean }).micAsked = true;
      return Promise.reject(new Error('not in this test'));
    };
  });
  const uploads: string[] = [];
  page.on('request', (r) => void (r.url().endsWith('/api/speech') && uploads.push(r.url())));
  await page.goto('/learn/a1-alphabet');
  const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
  await ex.getByTestId('record').click();
  await expect(ex.getByRole('status')).toContainText('signed-in learners');
  expect(await page.evaluate(() => (window as { micAsked?: boolean }).micAsked)).toBeUndefined();
  expect(uploads).toEqual([]);
});

test('finishing a lesson invites the visitor once', { tag: '@a11y' }, async ({ page }) => {
  await answerTwo(page);
  await expect(page.getByTestId('invite')).toBeHidden();
  await exercise(page, 3).getByRole('button', { name: 'flip card' }).click();
  await exercise(page, 3).getByRole('button', { name: 'Knew it' }).click();
  // the rest through the store, then one more answer in the page finishes the lesson
  await page.evaluate(() => {
    const events = [4, 5, 6, 7].map((n) => ({ exerciseId: `a1-smoke-test-ex${n}`, result: 'correct', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }));
    localStorage.setItem('lh.guest.v1', JSON.stringify([...JSON.parse(localStorage.getItem('lh.guest.v1')!), ...events]));
  });
  await page.reload();
  await expect(page.getByTestId('done')).toHaveCount(7);
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();

  const invite = page.getByTestId('invite');
  await expect(invite).toContainText('Create a free account to keep your progress on every device.');
  await expectNoA11yViolations(page);
  await invite.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await shots(page, 'G08', 'banner');
  await invite.getByRole('button', { name: 'Dismiss' }).click();
  await expect(invite).toBeHidden();

  await page.reload();
  await expect(page.getByTestId('done')).toHaveCount(7);
  await exercise(page, 2).getByRole('button', { name: 'hello (informal)' }).click();
  await expect(page.getByTestId('invite')).toBeHidden();
});

test('the merge endpoint needs an account, known events and the right account', async ({ page, request, baseURL }) => {
  const event = { exerciseId: 'a1-smoke-test-ex1', result: 'correct', eventId: '11111111-1111-4111-8111-111111111111', occurredAt: new Date().toISOString() };
  const headers = { Origin: baseURL! };
  expect((await request.post('/api/progress/merge', { headers, data: { events: [event] } })).status()).toBe(401);
  expect((await request.get('/api/progress/merge')).status()).toBe(401);

  await submit(page, '/signup', email());
  const merge = (data: unknown) => page.request.post('/api/progress/merge', { headers, data });
  expect((await merge({ events: [{ ...event, eventId: undefined }] })).status()).toBe(400);
  expect((await merge({ events: Array(101).fill(event) })).status()).toBe(400);
  expect((await merge({ events: [{ ...event, exerciseId: 'x'.repeat(201) }] })).status()).toBe(400);
  expect((await merge({ events: [{ ...event, exerciseId: 'a1-smoke-test-ex1\0' }] })).status()).toBe(400);
  const data = JSON.stringify({ events: [event] });
  const post = (h: Record<string, string>) => page.request.post('/api/progress/merge', { headers: h, data: Buffer.from(data) });
  // no content type, which SvelteKit's own cross-site check lets through
  expect((await post(headers)).status()).toBe(415);
  expect((await post({ ...headers, 'Content-Type': 'application/jsonp' })).status()).toBe(415);
  expect((await post({ 'Content-Type': 'application/json' })).status()).toBe(403);
  expect((await post({ 'Content-Type': 'application/json', Origin: 'https://other.example.com' })).status()).toBe(403);
  expect((await exported(page)).attemptLog).toEqual([]);
  expect((await merge({ accountId: '00000000-0000-4000-8000-000000000000', events: [event] })).status()).toBe(409);
  expect(await (await merge({ events: [event] })).json()).toEqual({ added: 1 });
  expect(await (await merge({ events: [event] })).json()).toEqual({ added: 0 });
});

test('/about says what a visitor’s browser keeps', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'Without an account' })).toBeVisible();
  await expectNoA11yViolations(page);
});
