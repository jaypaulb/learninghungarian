// What a learner does before the page's scripts load must not be lost.
import { test, expect, waitForHydration } from './helpers/test';
import { shots } from './helpers/screens';
import type { BrowserContext, Page } from '@playwright/test';

const address = () => `e2e-early-${crypto.randomUUID()}@example.com`;
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': address() }));

/** Holds the page's scripts back until the returned function is called. */
async function holdScripts(page: Page) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/_app/**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  return async () => {
    release();
    await waitForHydration(page);
  };
}

/** A real account with a session cookie, not the test header. */
async function signUp(page: Page, context: BrowserContext) {
  await context.setExtraHTTPHeaders({});
  const email = address();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a long test password');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL((u) => u.pathname !== '/signup');
  return email;
}

test('a sign-up sent before the scripts load says that it did not work, and can be sent again', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({}); // a visitor
  const email = address();
  const release = await holdScripts(page);
  await page.goto('/signup', { waitUntil: 'commit' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a long test password');
  await page.getByRole('button', { name: 'Create an account' }).click(); // well within the two seconds
  await expect(page.getByRole('alert')).toHaveText('That did not go through. Please try again.');
  await expect(page.getByLabel('Email')).toHaveValue(email);

  await release();
  await expect(page.getByLabel('Email')).toHaveValue(email); // still there once the page has its scripts
  await page.getByLabel('Password').fill('a long test password');
  await page.getByRole('button', { name: 'Create an account' }).click(); // the page holds it for the two seconds
  await page.waitForURL('**/learn');
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();
});

for (const { path, email, other, button, error } of [
  { path: '/login', email: 'nobody@example.com', other: 'Password', button: 'Sign in', error: 'Email or password is not right.' },
  { path: '/login/recovery', email: 'nobody@example.com', other: 'Recovery code', button: 'Continue', error: 'Email or recovery code is not right' },
  // the browser accepts an address without a dot, the server does not
  { path: '/forgot', email: 'nobody@localhost', other: null, button: 'Ask for a new password', error: 'email' }
]) {
  test(`${path} keeps the address on an error page before the scripts load`, async ({ page, context }) => {
    await context.setExtraHTTPHeaders({}); // a visitor
    const release = await holdScripts(page);
    await page.goto(path, { waitUntil: 'commit' });
    await page.getByLabel('Email').fill(email);
    if (other) await page.getByLabel(other, { exact: true }).fill('wrong-wrong');
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(error);
    await expect(page.getByLabel('Email')).toHaveValue(email);
    await release();
    await expect(page.getByLabel('Email')).toHaveValue(email);
  });
}

test('an exam takes no answer until it can save it', async ({ page }) => {
  await page.goto('/exams/sample-how-it-works/run');
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);

  const release = await holdScripts(page);
  await page.reload({ waitUntil: 'commit' });
  const answer = page.getByLabel('Question 2: your answer');
  await expect(answer).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Jó napot kívánok!' })).toBeDisabled();
  await expect(page.locator('main select').first()).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Finish section' })).toBeDisabled();
  await expect(page.getByTestId('exam-loading')).toContainText('the clock is already running');
  await shots(page, 'I225', 'exam-loading');

  // The questions stay where they are when the line goes.
  const top = async () => (await answer.boundingBox())!.y;
  const before = await top();
  await release();
  await expect(page.getByTestId('exam-loading')).toBeHidden();
  expect(await top()).toBe(before);
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer') && r.ok());
  await answer.fill('sört');
  await saved;
  await page.reload();
  await expect(answer).toHaveValue('sört');
});

test('a drop-down takes no choice until it can be marked and saved', async ({ page }) => {
  const release = await holdScripts(page);
  await page.goto('/learn/a1-smoke-test', { waitUntil: 'commit' });
  const select = page.locator('[data-exercise-type="dropdown"] select').first();
  await expect(select).toBeDisabled();
  await release();
  await expect(select).toBeEnabled();
});

test('a can-do statement cannot be ticked until the tick can be saved', async ({ page }) => {
  const release = await holdScripts(page);
  await page.goto('/can-do', { waitUntil: 'commit' });
  const box = page.getByRole('checkbox').first();
  await expect(box).toBeDisabled();
  await release();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
  await box.check();
  await saved;
  await page.reload();
  await expect(box).toBeChecked();
});

test('a device name is not thrown away by an early press of “Add a passkey”', async ({ page, context }) => {
  await signUp(page, context);
  await page.goto('/account');
  await page.getByLabel('Current password').fill('a long test password');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('button', { name: 'Add a passkey' })).toBeEnabled();

  const release = await holdScripts(page);
  await page.reload({ waitUntil: 'commit' });
  await page.getByLabel('Name this device').fill('My phone');
  await expect(page.getByRole('button', { name: 'Add a passkey' })).toBeDisabled();
  await page.getByLabel('Name this device').press('Enter'); // a disabled default button blocks this too
  await release();
  await expect(page.getByLabel('Name this device')).toHaveValue('My phone');
});

test('an account can be deleted without scripts, and this device’s answers go with it', async ({ page, context }) => {
  const email = await signUp(page, context);
  await page.route('**/_app/**/*.js', (route) => route.abort());
  await page.goto('/account', { waitUntil: 'load' });
  // A list left on this device. No script of the page runs, so nothing merges it away first.
  await page.evaluate(() =>
    localStorage.setItem(
      'lh.guest.v1',
      JSON.stringify([{ exerciseId: 'x', result: 'correct', eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }])
    )
  );
  const really = page.getByRole('button', { name: 'Really delete' });
  await expect(really).toBeHidden();
  await page.getByText('Delete my account').click();
  await shots(page, 'I225', 'account-delete');
  await page.getByText('Cancel').click();
  await expect(really).toBeHidden();
  await page.getByText('Delete my account').click();
  await really.click();
  await page.waitForURL((u) => u.pathname === '/');
  expect((await context.cookies()).map((c) => c.name)).not.toContain('session');

  await page.unroute('**/_app/**/*.js');
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('lh.guest.v1'))).toBeNull();
  const signIn = await page.request.post('/login', { form: { email, password: 'a long test password' }, headers: { Accept: 'text/html' }, maxRedirects: 0 });
  expect(signIn.status()).toBe(400); // the account is gone
});

// These need no change: typing is kept, and nothing is sent until a button that only scripts answer.
for (const [path, label] of [
  ['/learn/a1-smoke-test', 'answer'],
  ['/learn/a1-smoke-test', 'transformed sentence'],
  ['/tutor', 'message']
]) {
  test(`“${label}” typed before the scripts load is kept`, async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto(path, { waitUntil: 'commit' });
    const input = page.getByLabel(label, { exact: true }).first();
    await input.fill('typed early');
    await input.press('Enter');
    await release();
    await expect(input).toHaveValue('typed early');
    // The page holds it too, not only the box.
    if (path === '/tutor') await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  });
}
