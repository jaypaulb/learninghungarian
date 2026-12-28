import { test, expect, waitForHydration } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';

const email = `e2e-reset-${crypto.randomUUID()}@example.com`;

test('forgot password: request, admin sets a new one, user signs in with it', async ({ page, browser }) => {
  // account exists with an old password
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('old-password-1');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(/\/learn/);
  await page.context().clearCookies();

  // asks for a reset; answer is the same shape for any address
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.waitForURL('**/forgot'); // the sign-in page has an Email field too
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Ask for a new password' }).click();
  await expect(page.getByTestId('forgot-sent')).toBeVisible();

  // admin sets the password
  const adminCtx = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL } });
  const ap = await adminCtx.newPage();
  await ap.goto('/admin/resets');
  await waitForHydration(ap);
  const row = ap.getByTestId('reset-row').filter({ hasText: email }).first();
  await row.getByRole('button', { name: 'New password' }).click();
  const fresh = (await ap.getByTestId('reset-password').textContent())!.trim();
  expect(fresh.length).toBeGreaterThanOrEqual(8);
  await adminCtx.close();

  // old password dead, new one works
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('old-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Password').fill(fresh);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/learn/);
});

test('non-admin cannot open the resets page', async ({ request }) => {
  const res = await request.get('/admin/resets', { headers: { 'X-Forwarded-User': 'someone@example.com' } });
  expect(res.status()).toBe(403);
});
