import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { STATE_CHANGING } from './helpers/state-changing';
import { shots } from './helpers/screens';

const account = () => ({ 'X-Forwarded-User': `class-${crypto.randomUUID()}@example.com` });

const actions = STATE_CHANGING.filter((path) => path.startsWith('/classes?/'));
const menuName = 'Classes Osztályok';

test('the classes switch controls navigation, routes and form actions', async ({ page, request }) => {
  const headers = account();
  const off = await startApp({ PUBLIC_FEATURES: 'read,exams,write,speak' });
  try {
    await page.setExtraHTTPHeaders(headers);
    for (const path of ['/more', '/account', '/help']) {
      await page.goto(off.url + path);
      await expect(page.locator('a[href^="/classes"]')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(/Osztályok|\bclasses\b|join a class|teach a class/i);
    }
    expect((await request.get(off.url + '/classes', { headers })).status()).toBe(404);
    const sitemap = await request.get(off.url + '/sitemap.xml');
    expect(sitemap.ok()).toBe(true);
    expect(await sitemap.text()).not.toContain('/classes');
    for (const action of actions) {
      expect((await request.post(off.url + action, { headers, form: { name: 'Evening' } })).status(), action).toBe(404);
    }
    const data = await (await request.get(off.url + '/account/export', { headers })).json();
    expect(data.classes).toEqual([]);
    expect(data.classAssignments).toEqual([]);
    expect(data.classMemberships).toEqual([]);
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await nav.locator('summary').click();
    await nav.getByRole('link', { name: menuName }).click();
    await expect(page.getByRole('heading', { name: 'Your classes' })).toBeVisible();
  } finally {
    off.app.kill();
  }
});

test('preview, agree, see assigned work and leave without sharing a profile', async ({ page, request }) => {
  const teacher = account();
  const learner = account();
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/more');
  await page.getByRole('main').getByRole('link', { name: menuName }).click();
  await page.getByLabel('Class name').fill('Evening group');
  await page.getByRole('button', { name: 'Create class' }).click();
  const code = await page.getByTestId('code').innerText();
  await waitForHydration(page);
  const classId = await page.locator('form[action="?/assign"] input[name="classId"]').inputValue();
  const select = page.getByLabel('Lesson or story');
  await select.selectOption('lesson:a1-alphabet');
  await page.getByLabel('Due date').fill('2030-01-15');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('Due 2030-01-15')).toBeVisible();
  await waitForHydration(page);
  const story = await select.locator('option[value^="story:"]').first().getAttribute('value');
  await select.selectOption(story!);
  await page.getByLabel('Due date').fill('2030-01-22');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByText('Due 2030-01-22')).toBeVisible();
  const join = { code, classId, nickname: 'Sam' };
  const membership = async () => (await (await request.get('/account/export', { headers: learner })).json()).classMemberships;
  expect((await request.post('/classes?/join', { headers: { ...learner, Accept: 'text/html' }, form: join })).status()).toBe(400);
  expect((await request.post('/classes?/assign', {
    headers: { ...learner, Accept: 'text/html' }, form: { classId, item: 'lesson:a1-numbers', due: '2030-01-16' }
  })).status()).toBe(400);
  await page.setExtraHTTPHeaders(learner);
  await page.goto('/account');
  await page.getByRole('link', { name: 'Join a class' }).click();
  await page.getByLabel('Join code').fill(code);
  await page.getByRole('button', { name: 'Preview class' }).click();
  await expect(page.getByRole('heading', { name: 'Join Evening group?' })).toBeVisible();
  await waitForHydration(page);
  expect(await membership()).toEqual([]);
  await expect(page.getByText(/only your nickname, completion and first-try accuracy/)).toBeVisible();
  await expect(page.getByText(/Your email, answers, writing, conversations and other activity stay private/)).toBeVisible();
  await expect(page.locator('#join a[href^="/learn/"]')).toHaveCount(1);
  await expect(page.locator('#join a[href^="/read/"]')).toHaveCount(1);
  await page.getByLabel('Class nickname').fill('Sam');
  await shots(page, 'Z04', 'consent', page.locator('#join'));
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Join class' }).click();
  await expect(page.getByRole('button', { name: 'Leave class' })).toBeVisible();
  await expect(page.getByTestId('code')).toHaveCount(0);
  await waitForHydration(page);
  for (const path of ['/learn/a1-alphabet', '/read/' + story!.slice('story:'.length)]) {
    const link = page.locator(`main a[href="${path}"]`);
    const title = await link.innerText();
    await link.click();
    await page.waitForURL('**' + path);
    await expect(page.locator('main h1')).toContainText(title);
    if (path.startsWith('/learn/')) {
      await page.emulateMedia({ media: 'print' });
      await expect(page.getByRole('heading', { name: 'Answer key' })).toBeVisible();
      await expect(page.locator('header')).toBeHidden();
      await page.emulateMedia({ media: 'screen' });
    }
    await page.goto('/classes');
  }
  await request.post('/api/attempts', { headers: learner, data: { exerciseId: 'a1-alphabet-ex1', result: 'correct' } });
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/classes');
  await expect(page.getByRole('table')).toHaveCount(2);
  await expect(page.getByRole('cell', { name: '100%' })).toBeVisible();
  expect(await page.content()).not.toContain(learner['X-Forwarded-User']);
  await page.getByTestId('code').evaluate((node) => node.textContent = '••••••••••••••••••••');
  await shots(page, 'Z04', 'teacher', page.getByRole('heading', { name: 'Members and results' }));
  await page.setExtraHTTPHeaders(learner);
  await page.goto('/classes');
  await page.getByRole('button', { name: 'Leave class' }).click();
  await expect(page.getByRole('button', { name: 'Leave class' })).toHaveCount(0);
  expect(await membership()).toEqual([]);
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/classes');
  await expect(page.getByText('No learners have joined yet.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('a teacher confirms a new code and removes a member', async ({ page, request }) => {
  const teacher = account();
  const learner = account();
  await request.post('/classes?/create', { headers: teacher, form: { name: 'Evening group' } });
  await page.setExtraHTTPHeaders(teacher);
  await page.goto('/classes');
  const code = await page.getByTestId('code').innerText();
  const classId = await page.locator('form[action="?/assign"] input[name="classId"]').inputValue();
  const form = { code, classId, nickname: 'Sam', agree: 'yes' };
  await request.post('/classes?/join', { headers: learner, form });
  await page.goto('/classes');
  await page.getByText('Replace join code', { exact: true }).click();
  const replace = page.getByRole('button', { name: 'Confirm new code' });
  await expect(replace).toBeVisible();
  await page.getByTestId('code').evaluate((node) => node.textContent = '••••••••••••••••••••');
  await shots(page, 'Z04', 'replace-code', replace);
  await replace.click();
  await expect(page.getByTestId('code')).toHaveText(/^[\w-]{20}$/);
  await waitForHydration(page);
  expect(await page.getByTestId('code').innerText()).not.toBe(code);
  const old = await request.post('/classes?/preview', { headers: { ...learner, Accept: 'text/html' }, form });
  expect(old.status()).toBe(400);
  await page.getByText('Remove Sam', { exact: true }).click();
  const remove = page.getByRole('button', { name: 'Confirm removal of Sam' });
  await expect(remove).toBeVisible();
  await page.getByTestId('code').evaluate((node) => node.textContent = '••••••••••••••••••••');
  await shots(page, 'Z04', 'remove-member', remove);
  await remove.click();
  await expect(page.getByText('No learners have joined yet.')).toBeVisible();
  expect((await (await request.get('/account/export', { headers: learner })).json()).classMemberships).toEqual([]);
});

test('classes require sign-in', async ({ page, request }) => {
  await page.goto('/classes');
  await expect(page).toHaveURL(/\/login/);
  for (const action of actions)
    expect((await request.post(action, { form: { name: 'Morning' } })).status(), action).toBe(401);
});

test('class forms are accessible', { tag: '@a11y' }, async ({ page, request }) => {
  const headers = account();
  await request.post('/classes?/create', { headers, form: { name: 'Morning group' } });
  await page.setExtraHTTPHeaders(headers);
  await page.goto('/classes');
  await expect(page.getByLabel('Due date')).toBeVisible();
  await expectNoA11yViolations(page);
});

test('all class forms refuse a submission from a stale account', async ({ request }) => {
  const headers = account();
  for (const action of actions) {
    const response = await request.post(action, { headers, form: { name: 'Evening', lh_account: 'another-account' } });
    expect(response.status(), action).toBe(409);
  }
  expect((await (await request.get('/account/export', { headers })).json()).classes).toEqual([]);
});

test.describe('with the offline app', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the teacher roster is never saved or replayed offline', async ({ page, context, request }) => {
    const headers = account();
    await request.post('/classes?/create', { headers, form: { name: 'Evening group' } });
    await context.setExtraHTTPHeaders(headers);
    await page.goto('/classes');
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    const code = await page.getByTestId('code').innerText();
    const classId = await page.locator('form[action="?/assign"] input[name="classId"]').inputValue();
    const nickname = 'Private roster member';
    await request.post('/classes?/join', { headers: account(), form: { code, classId, nickname, agree: 'yes' } });
    const response = await page.goto('/classes');
    expect(response?.headers()['cache-control']).toContain('no-store');
    await expect(page.getByText('Remove ' + nickname, { exact: true })).toBeVisible();
    await expect(page.getByTestId('save-offline')).toHaveCount(0);
    expect(await page.evaluate(async () => !!(await caches.match('/classes')))).toBe(false);
    expect(await (await request.get('/api/offline')).json()).not.toHaveProperty('/classes');
    await context.setOffline(true);
    await expect(page.getByTestId('needs-connection')).toBeVisible();
    await page.goto('/classes', { waitUntil: 'load' });
    await expect(page.getByRole('heading', { name: 'This needs a connection' })).toBeVisible();
    expect(await page.content()).not.toContain(nickname);
  });
});
