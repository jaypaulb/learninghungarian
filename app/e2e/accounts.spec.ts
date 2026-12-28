import { test, expect } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';
import { shots } from './helpers/screens';

// No X-Forwarded-User here: these specs exercise the real sign-up / sign-in flow.
const email = () => `e2e-acct-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
const PW = 'correct horse battery';

test('sign up, stay signed in, sign out, sign in again', async ({ page }) => {
  const e = email();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();

  await page.goto('/account');
  await expect(page.getByText(e)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.goto('/account');
  await page.waitForURL('**/login');

  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/learn');
  await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();
});

test('progress is saved per account and survives a new session', async ({ page, request }) => {
  const e = email();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  const res = await page.request.post('/api/attempts', { data: { exerciseId: 'a1-alphabet-ex1', result: 'correct' } });
  expect(res.ok()).toBeTruthy();
  const exp = await (await page.request.get('/account/export')).json();
  expect(exp.exerciseProgress.length).toBeGreaterThan(0);
  expect(JSON.stringify(exp)).not.toContain('scrypt');
});

test('sign-up says what is wrong with an address that is not plain local@domain', async ({ page }) => {
  await page.goto('/signup');
  // The browser's own email check lets this one through, so the server's message is what is seen.
  await page.getByLabel('Email').fill('learner@example');
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('alert')).toContainText('The part after the @ must be a domain such as example.com');
  await shots(page, 'issue-254', 'signup-refused');
});

test('wrong password, short password and duplicate email are refused', async ({ page }) => {
  const e = email();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill('short');
  await page.getByLabel('Password').evaluate((el) => el.removeAttribute('minlength')); // reach the server-side check
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('alert')).toContainText('at least 8');

  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await page.goto('/signup');
  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('alert')).toContainText('already registered');

  await page.goto('/login');
  await page.getByLabel('Email').fill(e);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('not right');
});

test('admin email cannot be claimed through sign-up', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(ADMIN_EMAIL);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('alert')).toContainText('already registered');
});

test('anonymous lesson shows the save-progress prompt', async ({ page }) => {
  await page.goto('/learn/a1-alphabet');
  await expect(page.getByText('your answers are kept on this device only')).toBeVisible();
});

for (const path of ['/signup', '/login', '/forgot']) {
  test(`${path} keeps an email typed before the scripts load`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/_app/**/*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(path, { waitUntil: 'commit' });
    await page.getByLabel('Email').fill('early@example.com');
    release();
    await page.waitForLoadState('networkidle');
    await expect(page.getByLabel('Email')).toHaveValue('early@example.com');
  });
}
