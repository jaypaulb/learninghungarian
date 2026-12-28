import type { APIRequestContext, CDPSession, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

const email = () => `e2e-passkey-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
const PW = 'correct horse battery';

/** Chromium's virtual authenticator: a device with a screen lock that says yes at once. */
async function authenticator(page: Page): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });
  return { cdp, authenticatorId };
}

async function signUp(page: Page) {
  const address = email();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  return address;
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
}

const section = (page: Page) => page.getByTestId('passkeys');

/** Opens the account page, ready for changes. */
async function confirmed(page: Page) {
  await page.goto('/account');
  const step = page.getByTestId('confirm');
  if (await step.isVisible()) {
    await step.getByLabel('Current password').fill(PW);
    await step.getByRole('button', { name: 'Confirm' }).click();
  }
  await expect(page.getByText('Confirmed. You can change')).toBeVisible();
}

async function addPasskey(page: Page, name: string) {
  await confirmed(page);
  await section(page).getByLabel('Name this device').fill(name);
  await section(page).getByRole('button', { name: 'Add a passkey' }).click();
  await expect(section(page).getByRole('listitem').filter({ hasText: name })).toBeVisible();
}

async function createCodes(page: Page) {
  await confirmed(page);
  await page.getByRole('button', { name: 'Create recovery codes' }).click();
  const items = page.getByTestId('recovery-codes').getByRole('listitem');
  await expect(items).toHaveCount(8);
  return items.allInnerTexts();
}

async function recover(page: Page, address: string, code: string) {
  await page.goto('/login/recovery');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Recovery code').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('add a passkey, sign in with it, remove it', async ({ page, baseURL }) => {
  const { cdp, authenticatorId } = await authenticator(page);
  const address = await signUp(page);
  await addPasskey(page, 'My laptop');
  await expect(section(page)).toContainText('not used yet');
  await expectNoA11yViolations(page);
  await section(page).scrollIntoViewIfNeeded();
  await shots(page, 'X04', 'account-passkeys');

  const exported = await (await page.request.get('/account/export')).text();
  expect(exported).not.toContain('My laptop');

  await signOut(page);
  await page.goto('/login');
  const finished = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/passkeys/sign-in'));
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await page.waitForURL('**/learn');
  await page.goto('/account');
  await expect(page.getByText(address)).toBeVisible();
  await expect(section(page)).toContainText('last used');

  // the same answer from the authenticator is worth nothing the second time
  const replay = await page.request.put('/api/passkeys/sign-in', {
    headers: { Origin: baseURL!, 'Content-Type': 'application/json' },
    data: (await finished).postData()!
  });
  expect(replay.status()).toBe(400);

  // the new session has to confirm again, and the passkey can do that
  await expect(section(page).getByRole('button')).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'X04', 'confirm');
  await page.getByTestId('confirm').getByRole('button', { name: 'Use a passkey' }).click();
  await expect(page.getByText('Confirmed. You can change')).toBeFocused();

  // the same device again
  await section(page).getByLabel('Name this device').fill('Again');
  await section(page).getByRole('button', { name: 'Add a passkey' }).click();
  await expect(section(page).getByRole('alert')).toContainText('already has a passkey');

  await section(page).getByRole('button', { name: 'Remove My laptop' }).click();
  await expect(section(page).getByRole('listitem')).toHaveCount(0);
  expect((await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials).toHaveLength(1);
  await signOut(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await expect(page.getByRole('alert')).toContainText('did not work');

  // the password never stopped working
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/learn');
});

test('a device that does not check who holds it is refused', async ({ page }) => {
  const { cdp, authenticatorId } = await authenticator(page);
  await signUp(page);
  await addPasskey(page, 'My phone');
  await signOut(page);
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await expect(page.getByRole('alert')).toContainText('No passkey was used');
});

test('an account without a password keeps its last passkey', async ({ page }) => {
  await authenticator(page);
  const address = await signUp(page);
  await addPasskey(page, 'Only one');
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('UPDATE users SET password_hash = NULL WHERE email = $1', [address]);
  await db.end();
  await section(page).getByRole('button', { name: 'Remove Only one' }).click();
  await expect(section(page).getByRole('alert')).toContainText('no password');
  await page.reload();
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
});

test('a session alone cannot change how the account signs in', async ({ page, baseURL }) => {
  await authenticator(page);
  await signUp(page);
  await addPasskey(page, 'Mine');
  // what a thief of the session cookie has
  const { cookies } = await page.context().storageState();
  await page.context().clearCookies({ name: 'confirmed' });
  const headers = { Origin: baseURL!, 'Content-Type': 'application/json' };
  expect((await page.request.post('/api/passkeys', { headers, data: {} })).status()).toBe(403);
  expect((await page.request.put('/api/passkeys', { headers, data: { name: 'x', response: {} } })).status()).toBe(403);

  // the page was open since before: both forms are refused, and the step comes back
  await section(page).getByRole('button', { name: 'Remove Mine' }).click();
  const step = page.getByTestId('confirm');
  await expect(step.getByRole('alert')).toContainText('again');
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
  await step.getByLabel('Current password').fill('not the password');
  await step.getByRole('button', { name: 'Confirm' }).click();
  await expect(step.getByRole('alert')).toContainText('not right');

  await confirmed(page);
  await page.context().clearCookies({ name: 'confirmed' });
  await page.getByRole('button', { name: 'Create recovery codes' }).click();
  await expect(step).toBeVisible();
  await expect(page.getByTestId('recovery-codes')).toContainText('no codes yet');

  // the proof of one session is worth nothing in the next
  await signOut(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await page.waitForURL('**/learn');
  await page.context().addCookies(cookies.filter((c) => c.name === 'confirmed'));
  expect((await page.request.post('/api/passkeys', { headers, data: {} })).status()).toBe(403);
});

test('the permission to choose a new password ends with the session that used the code', async ({ page }) => {
  const address = await signUp(page);
  const [code] = await createCodes(page);
  await signOut(page);
  await recover(page, address, code);
  await page.waitForURL('**/account/password');
  const permission = (await page.context().cookies()).filter((c) => c.name === 'new_password');
  expect(permission).toHaveLength(1);

  await signOut(page);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('new_password');
  await page.goto('/login');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/learn');
  await page.context().addCookies(permission); // even if a copy was kept
  await page.goto('/account/password');
  await page.waitForURL('**/account');
});

test('a recovery code signs in once and leads to a new password', async ({ page, browser }) => {
  const address = await signUp(page);
  const codes = await createCodes(page);
  await expectNoA11yViolations(page);
  await page.getByTestId('recovery-codes').scrollIntoViewIfNeeded();
  await shots(page, 'X04', 'recovery-codes');

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download as text' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('magyarul-recovery-codes.txt');
  const text = readFileSync(await file.path(), 'utf8');
  for (const code of codes) expect(text).toContain(code);

  await page.reload();
  await expect(page.getByTestId('recovery-codes')).toContainText('You have 8 unused codes');
  await expect(page.getByText(codes[0])).toBeHidden();
  // a session alone does not open the new-password page
  await page.goto('/account/password');
  await page.waitForURL('**/account');

  const lost = await browser.newContext();
  const p = await lost.newPage();
  await recover(p, address, codes[0]);
  await p.waitForURL('**/account/password');
  await expectNoA11yViolations(p);
  await shots(p, 'X04', 'new-password');
  await p.getByLabel('New password').fill('a brand new password');
  await p.getByRole('button', { name: 'Save new password' }).click();
  await p.waitForURL('**/account');
  await expect(p.getByTestId('recovery-codes')).toContainText('You have 7 unused codes');
  await p.goto('/account/password'); // once only
  await p.waitForURL('**/account');
  await lost.close();

  // the first browser was signed out, and the code is spent
  await page.goto('/account');
  await page.waitForURL('**/login');
  await recover(page, address, codes[0]);
  await expect(page.getByRole('alert')).toContainText('used before');

  await page.goto('/login');
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill('a brand new password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/learn');
});

test('new recovery codes stop the old ones', async ({ page }) => {
  const address = await signUp(page);
  const [old] = await createCodes(page);
  const [fresh] = await createCodes(page);
  await signOut(page);
  await recover(page, address, old);
  await expect(page.getByRole('alert')).toBeVisible();
  await recover(page, address, fresh);
  await page.waitForURL('**/account/password');
});

test('the sign-in and forgot-password pages lead to recovery codes', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Use a passkey' })).toBeVisible();
  await shots(page, 'X04', 'sign-in');
  await page.goto('/forgot');
  await shots(page, 'X04', 'forgot-password');
  await page.getByRole('link', { name: 'Use a recovery code' }).click();
  await expect(page.getByRole('heading', { name: 'Use a recovery code' })).toBeVisible();
  await shots(page, 'X04', 'use-a-recovery-code');
});

for (const path of ['/login', '/login/recovery', '/forgot', '/signup']) {
  test(`${path} is accessible`, { tag: '@a11y' }, async ({ page }) => {
    await page.goto(path);
    await expectNoA11yViolations(page);
  });
}

test.describe('sign-up protection', () => {
  const canSignIn = async (request: APIRequestContext, origin: string, address: string) => {
    const res = await request.post('/login', {
      headers: { Origin: origin, Accept: 'text/html' },
      form: { email: address, password: PW },
      maxRedirects: 0
    });
    return res.status() === 303;
  };

  const REFUSED = 'That did not go through. Please try again.';

  test('a form sent at once, or with a bad stamp, is refused alike and makes no account', async ({ request, baseURL }) => {
    const address = email();
    const html = await (await request.get('/signup')).text();
    const shownAt = /name="shown_at" value="([^"]+)"/.exec(html)![1];
    for (const token of [shownAt, '', `${Date.now() - 60_000}.forged`]) {
      const res = await request.post('/signup', {
        headers: { Origin: baseURL!, Accept: 'text/html' },
        form: { email: address, password: PW, subject: '', shown_at: token },
        maxRedirects: 0
      });
      expect(res.status()).toBe(400);
      expect(res.headers()['set-cookie'] ?? '').not.toContain('session=');
      const page = await res.text();
      expect(page).toContain(REFUSED);
      expect(page).toContain(`value="${address}"`);
      expect(/name="shown_at" value="([^"]+)"/.exec(page)![1]).not.toBe(token); // a new one, to try again with
    }
    expect(await canSignIn(request, baseURL!, address)).toBe(false);
  });

  test('a page left open for hours still signs up', async ({ page }) => {
    await page.goto('/signup');
    await page.clock.setFixedTime(Date.now() + 3 * 3_600_000);
    await page.getByLabel('Email').fill(email());
    await page.getByLabel('Password').fill(PW);
    const renewed = page.waitForResponse((r) => r.url().includes('/signup/__data.json'));
    await page.getByRole('button', { name: 'Create an account' }).click();
    await renewed;
    await page.waitForURL('**/learn');
    await expect(page.getByRole('link', { name: 'Account' })).toBeVisible();
  });

  test('a form with the hidden field filled in is refused and makes no account', async ({ page, baseURL }) => {
    const address = email();
    await page.goto('/signup');
    await expect(page.locator('[name="subject"]')).toBeHidden();
    await page.locator('[name="subject"]').evaluate((el: HTMLInputElement) => (el.value = 'Cheap offers'));
    await page.getByLabel('Email').fill(address);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await expect(page.getByRole('alert')).toHaveText(REFUSED);
    await expect(page.getByLabel('Email')).toHaveValue(address);
    expect(await canSignIn(page.request, baseURL!, address)).toBe(false);
  });
});
