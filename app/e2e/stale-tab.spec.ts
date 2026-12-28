import type { Page } from '@playwright/test';
import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// No X-Forwarded-User: real sessions, in two tabs of one browser.
const PW = 'correct horse battery';
// Every sign-up takes two seconds, and each test has accounts of its own.
test.describe.configure({ mode: 'parallel' });
const newEmail = (who: string) => `e2e-tab-${who}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;

async function submit(page: Page, path: '/signup' | '/login', email: string) {
  await page.goto(path);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: path === '/signup' ? 'Create an account' : 'Sign in', exact: true }).click();
  await page.waitForURL('**/learn');
}

async function signUp(page: Page, who: string) {
  const email = newEmail(who);
  await submit(page, '/signup', email);
  return email;
}

async function signOut(page: Page) {
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/');
}

/** Coming back to a tab. Playwright keeps every page focused, so the browser does not send this itself. */
const comeBack = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('focus')));

/** The addresses of what a page sends that can change something. */
function sends(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => void (r.method() !== 'GET' && urls.push(new URL(r.url()).pathname)));
  return urls;
}

const notice = (page: Page) => page.getByTestId('account-notice');
const ticks = (page: Page) => page.getByRole('checkbox', { checked: true });
const exported = async (page: Page) => (await page.request.get('/account/export')).json();
const marker = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'lh_account')?.value;

/** Tab 1 on the can-do list of A, who has ticked the first statement. */
async function canDoOfA(page: Page) {
  const a = await signUp(page, 'a');
  await page.goto('/can-do');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
  await page.getByRole('checkbox').first().check();
  await saved;
  return a;
}

test('A to B: a tick on the old page is refused, and saved to B once the page is B’s', async ({ page, context }) => {
  await canDoOfA(page);
  const sent = sends(page);
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');

  await expect(ticks(page)).toHaveCount(1); // still A's page
  await page.getByRole('checkbox').nth(1).click();
  await expect(notice(page)).toContainText(`Another account is signed in now. This page was loaded again for ${b}. Your last change was not saved.`);
  await expect(ticks(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  expect((await exported(page)).settings).toEqual([]);

  const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
  await page.getByRole('checkbox').nth(1).check();
  await saved;
  await page.reload();
  await expect(ticks(page)).toHaveCount(1);
  await expect(page.getByRole('checkbox').nth(1)).toBeChecked();
});

for (const event of ['focus', 'visibilitychange', 'pageshow']) {
  test(`A to B: the page becomes B’s on ${event}`, async ({ page, context }) => {
    await canDoOfA(page);
    const second = await context.newPage();
    await signOut(second);
    const b = await signUp(second, 'b');
    await page.evaluate((name) => void (name === 'visibilitychange' ? document : window).dispatchEvent(new Event(name)), event);
    await expect(notice(page)).toContainText(`loaded again for ${b}.`);
    await expect(notice(page)).not.toContainText('not saved');
    await expect(ticks(page)).toHaveCount(0);
    if (event === 'focus') await shots(page, 'stale-tab', 'loaded-again');
    await notice(page).getByRole('button', { name: 'OK' }).click();
    await expect(notice(page)).toBeHidden();
  });
}

test('A to B: following a link on the old page ends on B’s page', async ({ page, context }) => {
  await canDoOfA(page);
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  await page.getByRole('link', { name: 'Curriculum' }).click();
  await page.waitForURL('**/learn');
  await expect(notice(page)).toContainText(b);
});

test('A to signed out: a tick is refused and the page becomes the visitor’s', async ({ page, context }) => {
  await canDoOfA(page);
  const sent = sends(page);
  await signOut(await context.newPage());
  await page.getByRole('checkbox').nth(1).click();
  await expect(notice(page)).toContainText('You are signed out now. This page was loaded again. Your last change was not saved.');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in', exact: true }).first()).toBeVisible();
  expect(sent).toEqual([]);
});

test('A to signed out: a page only for accounts goes to the sign-in page', async ({ page, context }) => {
  const a = await signUp(page, 'a');
  await page.goto('/account');
  await signOut(await context.newPage());
  await comeBack(page);
  await page.waitForURL('**/login');
  await expect(notice(page)).toContainText('You are signed out now.');
  await expect(page.getByText(a)).toHaveCount(0);
});

test('signed out to A: the visitor’s page becomes A’s', async ({ page, context }) => {
  await page.goto('/can-do');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const a = await signUp(await context.newPage(), 'a');
  await comeBack(page);
  await expect(notice(page)).toContainText(`You are signed in now. This page was loaded again for ${a}.`);
  await expect(page.getByRole('checkbox').first()).toBeVisible();
});

test('signed out to A: what a visitor wrote is not sent as A', async ({ page, context }) => {
  await page.goto('/learn/a1-smoke-test');
  await page.getByRole('button', { name: /Suggest a correction/ }).click();
  const message = page.getByLabel(/What's wrong/);
  await message.fill('The second example is not clear.');
  await signUp(await context.newPage(), 'a');
  const sent = sends(page);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(notice(page)).toContainText('You are signed in now. This page is from before that.');
  await expect(page.getByText('You are signed in now. This was not saved.')).toBeVisible();
  await expect(message).toHaveValue('The second example is not clear.');
  expect(sent).toEqual([]);
});

test('the same account signing out and in again changes nothing', async ({ page, context }) => {
  const a = await canDoOfA(page);
  const before = await marker(page);
  const second = await context.newPage();
  await signOut(second);
  expect(await marker(page)).toBeUndefined();
  await submit(second, '/login', a);
  expect(await marker(page)).toBe(before);
  await comeBack(page);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
  await page.getByRole('checkbox').nth(1).check();
  await saved;
  await expect(notice(page)).toBeHidden();
});

test('what the learner has typed stays until they load the page again', { tag: '@a11y' }, async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/tutor');
  await page.getByLabel('message').fill('Szia!');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('chat-log')).toContainText('MOCK_TUTOR_REPLY');
  await page.getByLabel('message').fill('Kérek egy kávét');
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  const sent = sends(page);

  await comeBack(page);
  await expect(notice(page)).toContainText('Copy anything you want to keep');
  await expect(page.getByLabel('message')).toHaveValue('Kérek egy kávét');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('tutor-error')).toHaveText('Another account is signed in now. This was not saved.');
  await expect(page.getByLabel('message')).toHaveValue('Kérek egy kávét');
  await expect(page.getByTestId('chat-log')).toContainText('MOCK_TUTOR_REPLY');
  expect(sent).toEqual([]);
  await expectNoA11yViolations(page);
  await shots(page, 'stale-tab', 'something-typed');

  await notice(page).getByRole('button', { name: 'Load the page again' }).click();
  await expect(notice(page)).toContainText(`loaded again for ${b}.`);
  await expect(page.getByLabel('message')).toHaveValue('');
  await expect(page.getByTestId('chat-log')).not.toContainText('MOCK_TUTOR_REPLY');
  await expectNoA11yViolations(page);
});

test('the notice goes away when the first account is back', async ({ page, context }) => {
  const a = await signUp(page, 'a');
  await page.goto('/tutor');
  await page.getByLabel('message').fill('Szia!');
  const second = await context.newPage();
  await signOut(second);
  await comeBack(page);
  await expect(notice(page)).toContainText('You are signed out now.');
  await submit(second, '/login', a);
  await comeBack(page);
  await expect(notice(page)).toBeHidden();
  await expect(page.getByLabel('message')).toHaveValue('Szia!');
});

test('an exam under way: the last answer is refused, said so, and what A saved stays A’s', async ({ page, context }) => {
  const a = await signUp(page, 'a');
  const run = '/exams/sample-how-it-works/run';
  await page.goto(run);
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);
  const answer = page.getByLabel('Question 2: your answer');
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer') && r.request().postData()!.includes('"beer":"sört"'));
  await answer.fill('sört');
  await saved;

  const second = await context.newPage();
  await signOut(second);
  await signUp(second, 'b');
  const sent = sends(page);
  await answer.fill('sörök');
  await expect(page.getByRole('alert').filter({ hasText: 'your last answer was not counted' })).toBeVisible();
  await expect(notice(page)).toContainText('Copy anything you want to keep');
  await expect(answer).toHaveValue('sörök');

  // Handing in is refused as well, and B has no exam open.
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
  await expect(answer).toHaveValue('sörök');
  expect(sent).toEqual([]);
  await notice(page).getByRole('button', { name: 'Load the page again' }).click();
  await expect(page.getByRole('button', { name: 'Start the exam' })).toBeVisible();

  await signOut(second);
  await submit(second, '/login', a);
  await second.goto(run);
  await expect(second.getByLabel('Question 2: your answer')).toHaveValue('sört');
});

test('a placement test under way is not thrown away unasked', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/placement');
  await page.getByRole('button', { name: 'Start the test' }).click();
  await signOut(await context.newPage());
  await comeBack(page);
  await expect(notice(page)).toContainText('Copy anything you want to keep');
  await expect(page.getByRole('heading', { name: 'Question 1' })).toBeVisible();
});

test('“Delete my account” on A’s old page does not delete B', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/account');
  await page.getByText('Delete my account').click();
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  const sent = sends(page);
  await page.getByRole('button', { name: /Really delete/ }).click();
  await expect(notice(page)).toContainText(`loaded again for ${b}. Your last change was not saved.`);
  await expect(page.getByText('Delete my account')).toBeVisible();
  expect(sent).toEqual([]);
  expect((await exported(page)).user.email).toBe(b);
});

test('A’s recovery codes do not stay on the page for B', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/account');
  await page.getByLabel('Current password').fill(PW);
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('button', { name: 'Create recovery codes' }).click();
  await expect(page.getByText('Save these now.')).toBeVisible();
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  await comeBack(page);
  await expect(notice(page)).toContainText(b);
  await expect(page.getByText('Save these now.')).toBeHidden();
  await expect(page.getByTestId('confirm')).toBeVisible();
});

test('a session that was ended elsewhere: the first refusal turns the page into the visitor’s', async ({ page }) => {
  const a = await canDoOfA(page);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = $1)', [a]); // as the admin's reset does
  await db.end();
  await page.getByRole('checkbox').nth(1).click();
  await expect(notice(page)).toContainText('You are signed out now. This page was loaded again. Your last change was not saved.');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect(await marker(page)).toBeUndefined();
});

for (const how of ['hides the cookie from', 'throws at']) {
  test(`a browser that ${how} scripts: no reload, saving works, and the server still refuses`, async ({ page, context }) => {
    await signUp(page, 'a');
    await page.addInitScript((throws) => {
      const get = () => {
        if (throws) throw new DOMException('no cookies here', 'SecurityError');
        return '';
      };
      Object.defineProperty(document, 'cookie', { get, set: () => {} });
    }, how === 'throws at');
    let loads = 0;
    page.on('request', (r) => void (r.isNavigationRequest() && loads++));
    await page.goto('/can-do');
    for (let i = 0; i < 3; i++) await comeBack(page);
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
    await page.getByRole('checkbox').first().check();
    await saved;
    await expect(notice(page)).toBeHidden();
    expect(loads).toBe(1);
    // following a link works too
    await page.getByRole('link', { name: 'Curriculum' }).click();
    await page.waitForURL('**/learn');
    await page.goto('/can-do');

    const second = await context.newPage();
    await signOut(second);
    const b = await signUp(second, 'b');
    await page.getByRole('checkbox').nth(1).click();
    await expect(notice(page)).toContainText(`loaded again for ${b}. Your last change was not saved.`);
    expect((await exported(second)).settings).toEqual([]);
  });
}

test('what A’s page had queued is not sent for B', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/can-do');
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let posts = 0;
  await page.route('**/api/can-do', async (route) => {
    posts += 1;
    const response = await route.fetch();
    await held;
    await route.fulfill({ response }).catch(() => {}); // the page that asked may be gone
  });
  await page.getByRole('checkbox').nth(0).check();
  await page.getByRole('checkbox').nth(1).check(); // waits for the answer to the first
  await expect.poll(() => posts).toBe(1);

  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  await comeBack(page);
  await expect(notice(page)).toContainText(b);
  await expect(ticks(page)).toHaveCount(0);
  release();
  await page.waitForLoadState('networkidle');
  expect(posts).toBe(1);
  expect((await exported(second)).settings).toEqual([]);
});

test('A’s marker put back over B’s session by a slow answer: the server refuses A’s page', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.goto('/account');
  await page.getByText('Delete my account').click();
  const canDo = await context.newPage();
  await canDo.goto('/can-do');
  await waitForHydration(canDo);
  const old = (await context.cookies()).find((c) => c.name === 'lh_account')!;
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');

  await context.addCookies([old]);
  const refused = canDo.waitForResponse((r) => r.url().endsWith('/api/can-do'));
  await canDo.getByRole('checkbox').first().click();
  expect((await refused).status()).toBe(409);
  await expect(notice(canDo)).toContainText(`loaded again for ${b}. Your last change was not saved.`);
  expect((await exported(second)).settings).toEqual([]);

  // a form the browser sends itself
  await context.addCookies([old]);
  const answer = page.waitForResponse((r) => r.request().method() === 'POST');
  await page.getByRole('button', { name: /Really delete/ }).click();
  expect((await answer).status()).toBe(409);
  await expect(page.getByText('This was not saved')).toBeVisible();
  expect((await exported(second)).user.email).toBe(b);
});

test('without scripts, A’s old account page does not delete B either', async ({ page, context }) => {
  await signUp(page, 'a');
  await page.route('**/_app/**/*.js', (route) => route.abort());
  await page.goto('/account', { waitUntil: 'load' });
  await page.getByText('Delete my account').click();
  const second = await context.newPage();
  await signOut(second);
  const b = await signUp(second, 'b');
  await page.getByRole('button', { name: /Really delete/ }).click();
  await expect(page.getByText('This was not saved')).toBeVisible();
  expect((await exported(second)).user.email).toBe(b);
});

test('the cookie is not the session, names nobody, and goes when the account is deleted', async ({ page }) => {
  const a = await signUp(page, 'a');
  const cookies = await page.context().cookies();
  const [session, account] = ['session', 'lh_account'].map((name) => cookies.find((c) => c.name === name)!);
  expect(account.httpOnly).toBe(false);
  expect(session.httpOnly).toBe(true);
  expect(account.value).not.toContain(session.value);
  expect(decodeURIComponent(account.value)).not.toContain(a.split('@')[0]);
  const { user } = await exported(page);
  expect(account.value).not.toContain(user.id);

  await page.goto('/account');
  await page.getByText('Delete my account').click();
  await page.getByRole('button', { name: /Really delete/ }).click();
  await page.waitForURL('**/');
  expect(await marker(page)).toBeUndefined();
});

test('the header that signs tests in sets the cookie too', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': newEmail('header-a') });
  await page.goto('/can-do');
  const first = await marker(page);
  expect(first).toBeTruthy();
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': newEmail('header-b') });
  await page.goto('/can-do');
  expect(await marker(page)).not.toBe(first);
  await expect(notice(page)).toBeHidden();
});
