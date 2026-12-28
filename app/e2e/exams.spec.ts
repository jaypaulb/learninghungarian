import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { expectWithinBudget } from './helpers/perf';
import type { Page } from '@playwright/test';
import pg from 'pg';
import { GRACE_MS } from '../src/lib/engine/exam-rules';

const SAMPLE = '/exams/sample-how-it-works';
const FIXTURE = '/exams/fixture-short-clock';
// A new address on every run: the database keeps what earlier runs did.
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-exam-${crypto.randomUUID()}@example.com` }));

const clock = (page: Page) => page.getByTestId('clock');
const seconds = async (page: Page) => {
  const [m, s] = (await clock(page).innerText()).split(':').map(Number);
  return m * 60 + s;
};
/** Starts the exam or a section. The form loads a new page, and what is done before its scripts are attached is lost. */
const start = async (page: Page, name: string | RegExp = 'Start the exam') => {
  await page.getByRole('button', { name }).click();
  await expect(clock(page)).toBeVisible();
  await waitForHydration(page);
};
const finish = async (page: Page) => {
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
};

// The fixture's first section lasts a minute. No test waits for it, or has to be quicker than it:
// they stop the pages' clock and move it, and the server's, to the moment they are about.
const attemptId = (page: Page) => page.locator('input[name="attemptId"]').inputValue();
const stopClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10_000);
/** For every page of the test: to the moment when the clock of this one reaches 0:00. */
const toZero = async (page: Page) => page.clock.fastForward((await seconds(page)) * 1000);
/** For the server: the first section ended this long ago. */
async function serverPastEnd(id: string, ms: number) {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rowCount } = await db.query(
    `update exam_attempts set state = jsonb_set(state, '{sections,quick,startedAt}', to_jsonb($2::text)) where id = $1`,
    [id, new Date(Date.now() - 60_000 - ms).toISOString()]
  );
  await db.end();
  expect(rowCount).toBe(1);
}
const handingIn = (page: Page) => page.getByText('Time is up. Handing in…');

test('a visitor sees the hub and is asked to sign in to sit an exam', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto('/exams');
  await expect(page.getByRole('link', { name: 'Sample exam: how a mock exam works' })).toBeVisible();
  await expectWithinBudget(page);
  await page.goto(`${SAMPLE}/run`);
  await expect(page).toHaveURL(/\/login/);
  await context.close();
});

test('the sitemap lists the hub and published papers, not drafts', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain(`${SAMPLE}</loc>`);
  expect(xml).toContain('/exams</loc>');
  expect(xml).not.toContain('fixture-short-clock');
});

test('the sample exam from start to result', async ({ page, baseURL }) => {
  await page.goto(`${SAMPLE}/run`);
  await expect(page.getByText('Exam sat in Hungary, state-recognised')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'E02', 'start');

  await start(page);
  await page.getByRole('radio', { name: 'Jó napot kívánok!' }).check();
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer') && r.request().postData()!.includes('"beer":"sört"'));
  await page.getByLabel('Question 2: your answer').fill('sört');
  await saved;
  // The matching question is saved after each choice. Reloading before the last save is in could lose it.
  const matched = page.waitForResponse((r) => r.url().endsWith('/run/answer') && /"greetings":\[\d+,\d+,/.test(r.request().postData()!));
  await page.getByLabel('Jó reggelt!', { exact: false }).and(page.locator('select')).selectOption({ label: 'Good morning!' });
  await page.getByLabel('Jó éjszakát!', { exact: false }).and(page.locator('select')).selectOption({ label: 'Good night!' });
  await matched;
  await expect(page.getByTestId('feedback')).toHaveCount(0);

  // A reload keeps the answers, and the clock goes on from where it was.
  const before = await seconds(page);
  await expect.poll(() => seconds(page)).toBeLessThan(before);
  await page.reload();
  await expect(page.getByLabel('Question 2: your answer')).toHaveValue('sört');
  await expect(page.getByRole('radio', { name: 'Jó napot kívánok!' })).toBeChecked();
  expect(await seconds(page)).toBeLessThan(before);

  await finish(page);
  await start(page, /^Start “Listening”/);
  await expect(page.getByTestId('plays-left').first()).toHaveText('2 of 2 plays left');
  expect(await page.content()).not.toMatch(/Kérek egy kávét|\/audio\//);
  await page.getByRole('button', { name: 'Play the recording' }).first().click();
  await expect(page.getByTestId('plays-left').first()).toHaveText('1 of 2 plays left');
  await page.getByRole('radio', { name: 'Good day!' }).check();
  await page.getByRole('radio', { name: 'Ordering drinks' }).check();
  await page.getByLabel('Question 3: choose').selectOption('a coffee');
  await expectNoA11yViolations(page);
  await shots(page, 'E02', 'section');

  await finish(page);
  await page.waitForURL(/\/results\//);
  // 4 of 5 in the quiz (one match pair unanswered) and 3 of 3 in listening.
  await expect(page.locator('[data-section="questions"]')).toContainText('4 of 5 points (80%)');
  await expect(page.locator('[data-section="listening"]')).toContainText('3 of 3 points (100%)');
  await expect(page.locator('[data-verdict="hungary-state"]')).toContainText('Passed');
  await expect(page.locator('[data-verdict="international"]')).toContainText('Passed');
  await expect(page.locator('[data-review="greetings"]')).toContainText('partly right');
  await expect(page.locator('[data-review="greetings"]')).toContainText('Viszlát! → Goodbye!');
  await expect(page.getByText('The recording said:')).toHaveCount(2);
  await expectNoA11yViolations(page);
  await shots(page, 'E02', 'results');

  await page.goto(SAMPLE);
  await expect(page.getByRole('link', { name: /7 of 8 points/ })).toBeVisible();
  // A finished attempt takes no more answers.
  const attemptId = (await page.getByRole('link', { name: /7 of 8 points/ }).getAttribute('href'))!.split('/').pop();
  const late = await page.request.post(`${SAMPLE}/run/answer`, {
    headers: { Origin: baseURL! },
    data: { attemptId, sectionId: 'listening', answers: { order: 0 } }
  });
  expect(late.status()).toBe(409);
});

test('the clock hands a section in at zero, and a recording plays only as often as stated', async ({ page, baseURL }) => {
  await page.clock.install();
  await page.goto(`${FIXTURE}/run`);
  await expect(page.getByRole('listitem').filter({ hasText: 'Speaking' })).toContainText('15 min · 25 points');
  await start(page);
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer'));
  await page.getByLabel('Question 1: your answer').fill('kávét'); // one of the accepted answers
  expect((await saved).ok()).toBe(true);

  // At zero nothing more can be typed. After the grace time the section is handed in as it stood.
  await stopClock(page);
  await expect(page.getByLabel('Question 1: your answer')).toBeEnabled();
  await toZero(page);
  await expect(clock(page)).toHaveText('0:00');
  await expect(page.getByLabel('Question 1: your answer')).toBeDisabled();
  await expect(handingIn(page)).toBeVisible();
  await serverPastEnd(await attemptId(page), GRACE_MS + 1000);
  await page.clock.fastForward(GRACE_MS + 1000);
  await page.clock.resume();
  await start(page, /^Start “One play”/);
  const attempt = await attemptId(page);
  const play = (accountId?: string) =>
    page.request.post(`${FIXTURE}/run/play`, {
      headers: { Origin: baseURL! },
      data: { attemptId: attempt, accountId, sectionId: 'once', part: 0, voice: 'f' }
    });
  await page.getByRole('button', { name: 'Play the recording' }).click();
  await expect(page.getByTestId('plays-left')).toHaveText('0 of 1 play left');
  await expect(page.getByRole('button', { name: /Play/ })).toBeDisabled();
  expect((await play()).status()).toBe(403);
  await page.reload();
  await expect(page.getByTestId('plays-left')).toHaveText('0 of 1 play left');
  await expect(page.getByRole('button', { name: 'Play the recording' })).toBeDisabled();

  // An answer given in another account is refused.
  const foreign = await page.request.post(`${FIXTURE}/run/answer`, {
    headers: { Origin: baseURL! },
    data: { attemptId: attempt, accountId: '00000000-0000-4000-8000-000000000000', sectionId: 'once', answers: { heard: 0 } }
  });
  expect(foreign.status()).toBe(409);

  await finish(page);
  await start(page, /^Start “Speaking”/);
  await finish(page);
  await page.waitForURL(/\/results\//);
  await expect(page.locator('[data-section="quick"]')).toContainText('1 of 1 points');
  await expect(page.locator('[data-section="talk"]')).toContainText('Not scored');
});

test('/exams is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/exams');
  await expectNoA11yViolations(page);
  await page.goto(SAMPLE);
  await expectNoA11yViolations(page);
});

test('two tabs: the last answer typed in one is not cut off by the other handing in at zero', async ({ page, context }) => {
  await page.clock.install(); // one clock for both tabs
  await page.goto(`${FIXTURE}/run`);
  await start(page);
  const other = await context.newPage(); // left alone, so it has nothing of its own to hand in
  await other.goto(`${FIXTURE}/run`);
  await waitForHydration(other);
  const handedIn: string[] = [];
  context.on('request', (r) => void (r.url().endsWith('?/finish') && handedIn.push(r.url())));

  // The answer is still on its way when the other tab's clock reaches zero.
  let arrive = () => {};
  const held = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('**/run/answer', async (route) => {
    await held;
    await route.continue();
  });
  await stopClock(page);
  await page.getByLabel('Question 1: your answer').fill('sört');
  await toZero(other);
  await expect(clock(other)).toHaveText('0:00');
  await expect(handingIn(other)).toBeVisible();
  expect(handedIn).toEqual([]);

  // It arrives within the grace time, and counts.
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer'));
  await serverPastEnd(await attemptId(page), 0);
  arrive();
  expect((await saved).status()).toBe(200);

  await serverPastEnd(await attemptId(page), GRACE_MS + 1000);
  await page.clock.fastForward(GRACE_MS + 10_000); // the tabs' clocks differ by what each took to load
  await page.clock.resume();
  await start(page, /^Start “One play”/);
  await finish(page);
  await start(page, /^Start “Speaking”/);
  await finish(page);
  await page.waitForURL(/\/results\/[^?]+$/);
  await expect(page.locator('[data-section="quick"]')).toContainText('1 of 1 points');
  await expect(page.getByTestId('exam-notice')).toContainText('not the official exam');
});

// Issue 242: the reloaded page must not depend on the save having reached the server.
for (const fault of ['slow', 'failing'] as const) {
  test(`an answer survives a reload and hand-in while saving is ${fault}`, async ({ page, baseURL }) => {
    // Counted in the page: Playwright now and then does not see the request a page sends as it unloads.
    await page.addInitScript(() => {
      const real = window.fetch;
      window.fetch = (input, init) => {
        const request = new Request(input, init);
        if (request.url.endsWith('/run/answer')) {
          const accounts = JSON.parse(sessionStorage.getItem('test.sent') ?? '[]');
          sessionStorage.setItem('test.sent', JSON.stringify([...accounts, request.headers.get('x-account')]));
        }
        return real(input, init);
      };
    });
    await page.goto(`${SAMPLE}/run`);
    await start(page);

    // Nothing sent to be saved reaches the server until the exam is over.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const sent: Record<string, string>[] = [];
    await page.route('**/run/answer', async (route) => {
      sent.push(await route.request().allHeaders());
      if (fault === 'failing') return route.fulfill({ status: 503 });
      await held;
      await route.continue().catch(() => {}); // the page that sent it may be gone
    });
    await page.getByLabel('Question 2: your answer').fill('sört');
    await expect.poll(() => sent.length).toBeGreaterThan(0);

    await page.reload();
    await waitForHydration(page);
    await expect(page.getByLabel('Question 2: your answer')).toHaveValue('sört');
    if (fault === 'failing') await expect(page.getByRole('alert')).toContainText('not saved yet');
    // What goes out as the page unloads must pass the same checks as any other save.
    const accounts = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('test.sent') ?? '[]') as (string | null)[]);
    await expect.poll(async () => (await accounts()).length).toBeGreaterThanOrEqual(3); // first save, on leaving, and again
    for (const account of await accounts()) expect(account).toEqual(expect.any(String));
    for (const headers of sent) expect(headers).toMatchObject({ origin: new URL(baseURL!).origin, 'x-account': expect.any(String) });

    await finish(page);
    await start(page, /^Start “Listening”/);
    await finish(page);
    await page.waitForURL(/\/results\/[^?]+$/);
    await expect(page.locator('[data-review="beer"]')).toContainText('sört');
    release();
  });
}

test('a learner is told when an answer is too late to count', async ({ page }) => {
  await page.goto(`${FIXTURE}/run`);
  await start(page);
  const id = await attemptId(page);
  await page.route('**/run/answer', async (route) => {
    await serverPastEnd(id, GRACE_MS + 1000);
    await route.continue();
  });
  await page.getByLabel('Question 1: your answer').fill('sört');
  await expect(page.getByRole('alert')).toContainText('was not counted');
});

// Issue 256: the save loop must neither forget an answer nor stop.
test('a choice made while the save of the one before is being confirmed is saved too', async ({ page }) => {
  // The first confirmation has arrived, but the page has not finished reading it.
  await page.addInitScript(() => {
    const json = Response.prototype.json;
    Response.prototype.json = async function () {
      const body = await json.call(this);
      Response.prototype.json = json;
      await new Promise<void>((resolve) => Object.assign(window, { finishReading: resolve }));
      return body;
    };
  });
  await page.goto(`${SAMPLE}/run`);
  await start(page);
  const choose = (left: string, label: string) => page.getByLabel(left, { exact: false }).and(page.locator('select')).selectOption({ label });
  await choose('Jó reggelt!', 'Good morning!');
  await page.waitForFunction(() => 'finishReading' in window);
  await choose('Jó éjszakát!', 'Good night!');
  const both = page.waitForRequest((r) => r.url().endsWith('/run/answer') && /"greetings":\[\d+,\d+,/.test(r.postData()!), { timeout: 15_000 });
  await page.evaluate(() => (window as unknown as { finishReading: () => void }).finishReading());
  expect((await (await both).response())!.status()).toBe(200);
});

for (const fault of ['refused for another account', 'answered with something that is not JSON'] as const) {
  test(`after a save is ${fault}, it and later answers are still sent`, async ({ page, context }) => {
    await page.goto(`${SAMPLE}/run`);
    await start(page);
    // AccountCheck looks again on `pageshow`: swapped before that, the cookie makes a still empty page reload.
    await page.waitForLoadState();
    const [mine] = (await context.cookies()).filter((c) => c.name === 'lh_account');
    const other = fault === 'refused for another account';
    let answered = 0;
    if (other) await context.addCookies([{ ...mine, value: 'somebody-else' }]);
    else
      await page.route('**/run/answer', (route) => {
        answered++;
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Sign in to this network</p>' });
      }, { times: 1 });
    await page.getByLabel('Question 2: your answer').fill('sört');
    if (other) await expect(page.getByText('was not counted')).toBeVisible();
    else await expect.poll(() => answered).toBe(1);

    if (other) await context.addCookies([mine]); // signed in again, in another tab
    await page.getByRole('radio', { name: 'Jó napot kívánok!' }).check();
    await expect(page.locator('[data-unsaved]')).toHaveCount(0);
    await expect(page.getByText('was not counted')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('lh.exam.'))))
      .toEqual([]); // nothing is left to send
    await page.reload();
    await expect(page.getByLabel('Question 2: your answer')).toHaveValue('sört');
    await expect(page.getByRole('radio', { name: 'Jó napot kívánok!' })).toBeChecked();
  });
}

test('an answer the server refuses for another account is still there after a reload', async ({ page }) => {
  await page.goto(`${SAMPLE}/run`);
  await start(page);
  await page.route('**/run/answer', (route) => route.fulfill({ status: 409, json: { code: 'wrong_account', message: 'refused' } }));
  await page.getByLabel('Question 2: your answer').fill('sört');
  await expect(page.getByText('was not counted')).toBeVisible();
  await page.unroute('**/run/answer');
  const saved = page.waitForResponse((r) => r.url().endsWith('/run/answer') && r.ok());
  await page.reload();
  await expect(page.getByLabel('Question 2: your answer')).toHaveValue('sört');
  await saved;
});
