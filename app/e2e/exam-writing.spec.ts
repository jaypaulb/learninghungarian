// The writing section of a mock exam. With the mock AI on the test stack; with the AI off, as on the
// live site, on a copy of the app of its own.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';
import { GRACE_MS, MAX_TEXT } from '../src/lib/engine/exam-rules';

const EXAM = '/exams/fixture-writing';
const TEXT = 'Kedves Balázs! Örülök, hogy jössz. Májusban gyere, mert akkor szép az idő.\nHozz kabátot! Üdv: Sam';
const SECOND = 'Sziasztok! Új vagyok a környéken. Hol van a legjobb pékség?';

// A new address on every run: the database keeps what earlier runs did.
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-exam-writing-${crypto.randomUUID()}@example.com` }));

const box = (page: Page, task: 1 | 2) => page.getByLabel(`Your text for task ${task}`);
const attemptId = (page: Page) => page.locator('input[name="attemptId"]').inputValue();

async function db<T>(work: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}
const stored = (id: string) => db(async (c) => (await c.query('select answers from exam_attempts where id = $1', [id])).rows[0].answers);

async function finish(page: Page) {
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
}

/** Starts the exam, answers the one question rightly and opens the writing section. */
async function toWriting(page: Page, site = '') {
  await page.goto(`${site}${EXAM}/run`);
  await waitForHydration(page);
  await page.getByRole('button', { name: 'Start the exam' }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);
  await page.getByLabel('Question 1: your answer').fill('sört');
  await finish(page);
  await page.getByRole('button', { name: /^Start “Writing”/ }).click();
  await expect(box(page, 1)).toBeVisible();
  await waitForHydration(page);
}

test('every character typed during a slow save reaches the server, and a reload keeps it', async ({ page }) => {
  await toWriting(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let sent = 0;
  await page.route('**/run/answer', async (route) => {
    sent++;
    await held;
    await route.continue().catch(() => {});
  });
  await box(page, 1).pressSequentially('Kedves ');
  await expect.poll(() => sent).toBe(1); // one request at a time: the rest is typed while it waits
  await box(page, 1).pressSequentially('Balázs!');
  release();
  const id = await attemptId(page);
  await expect.poll(async () => (await stored(id)).advice).toBe('Kedves Balázs!');

  // The accent buttons save too, and the reload shows everything.
  await page.getByRole('group', { name: 'Hungarian letters for task 1' }).getByRole('button', { name: 'ő' }).click();
  await box(page, 2).fill(SECOND);
  await page.reload();
  await waitForHydration(page);
  await expect(box(page, 1)).toHaveValue('Kedves Balázs!ő');
  await expect(box(page, 2)).toHaveValue(SECOND);
  await expect.poll(async () => (await stored(id)).advice).toBe('Kedves Balázs!ő');
});

test('at zero the text is handed in whole, also what no save had delivered', async ({ page }) => {
  await page.clock.install();
  await toWriting(page);
  const id = await attemptId(page);
  await page.route('**/run/answer', (route) => route.fulfill({ status: 503 }));
  await box(page, 1).fill(TEXT);
  await expect(page.getByRole('alert')).toContainText('not saved yet');
  await page.unroute('**/run/answer');
  await expect.poll(async () => (await stored(id)).advice).toBe(TEXT);
  const [m, s] = (await page.getByTestId('clock').innerText()).split(':').map(Number);
  await db((c) =>
    c.query(`update exam_attempts set state = jsonb_set(state, '{sections,writing,startedAt}', to_jsonb($2::text)) where id = $1`, [
      id,
      new Date(Date.now() - 40 * 60_000 - 10_000).toISOString()
    ])
  );
  await page.clock.fastForward(m * 60_000 + s * 1000 + 10_000);
  await page.waitForURL(/\/results\//);
  await expect(page.locator('[data-task="advice"]').getByTestId('marked-text')).toHaveText(TEXT);
});

test('what is typed while a save hangs is sent at zero, inside the grace time', async ({ page }) => {
  await page.clock.install();
  await toWriting(page);
  const id = await attemptId(page);
  let first = true;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/run/answer', async (route) => {
    if (first) {
      first = false;
      await held;
    }
    await route.continue().catch(() => {});
  });
  await box(page, 1).fill('Kedves');
  await box(page, 1).fill(TEXT); // waits behind the first save
  const [m, s] = (await page.getByTestId('clock').innerText()).split(':').map(Number);
  await page.clock.fastForward(m * 60_000 + s * 1000);
  await expect.poll(async () => (await stored(id)).advice).toBe(TEXT);
  release();
});

const toZero = async (page: Page) => {
  const [m, s] = (await page.getByTestId('clock').innerText()).split(':').map(Number);
  await page.clock.fastForward(m * 60_000 + s * 1000);
};

test('the last save at zero says that another tab holds a newer text, and does not hand in over it', async ({ page }) => {
  await page.clock.install();
  await toWriting(page);
  const id = await attemptId(page);
  let first = true;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/run/answer', async (route) => {
    if (first) {
      first = false;
      await held;
    }
    await route.continue().catch(() => {});
  });
  await box(page, 1).fill(TEXT);
  const newer = await page.request.post(`${EXAM}/run/answer`, {
    data: { attemptId: id, sectionId: 'writing', answers: { advice: SECOND }, revisions: { advice: Date.now() + 3_600_000 } }
  });
  expect(newer.status()).toBe(200);
  await toZero(page);
  await expect(page.getByRole('alert')).toContainText('A newer answer from another tab');
  await page.clock.fastForward(GRACE_MS + 2000);
  await expect(box(page, 1)).toHaveValue(TEXT); // still in front of the learner
  expect(page.url()).toContain('/run');
  release();
});

test('a refusal that the last save resolves lets the section be handed in', async ({ page, context }) => {
  await page.clock.install();
  await toWriting(page);
  // AccountCheck looks again on `pageshow`: swapped before that, the cookie makes a still empty page reload.
  await page.waitForLoadState();
  const [mine] = (await context.cookies()).filter((c) => c.name === 'lh_account');
  await context.addCookies([{ ...mine, value: 'somebody-else' }]);
  await box(page, 1).fill(TEXT);
  await expect(page.getByText('was not counted')).toBeVisible();
  await context.addCookies([mine]); // signed in again, in another tab
  await toZero(page);
  await expect(page.getByText('was not counted')).toHaveCount(0);
  await page.clock.fastForward(GRACE_MS + 2000);
  await page.waitForURL(/\/results\//);
  await expect(page.locator('[data-task="advice"]').getByTestId('marked-text')).toHaveText(TEXT);
});

test('a text longer than the limit is stored cut, never refused', async ({ page }) => {
  await toWriting(page);
  const id = await attemptId(page);
  const res = await page.request.post(`${EXAM}/run/answer`, {
    data: { attemptId: id, sectionId: 'writing', answers: { advice: 'a'.repeat(MAX_TEXT + 500) }, revisions: { advice: 1 } }
  });
  expect(res.status()).toBe(200);
  expect((await stored(id)).advice).toHaveLength(MAX_TEXT);
});

test('a finished exam is scored on the five criteria and judged', async ({ page }) => {
  await page.goto(EXAM);
  await expect(page.getByTestId('writing-before')).toContainText('sent to an AI provider');
  await page.goto(`${EXAM}/run`);
  await expect(page.getByTestId('exam-notice')).toContainText('study aid');
  await expect(page.getByRole('link', { name: 'ECL exam regulations' })).toBeVisible();
  await toWriting(page);
  await expect(page.getByTestId('writing-marking')).toContainText('leave out anything private');
  await expect(box(page, 1)).toHaveAttribute('spellcheck', 'false');
  expect(await page.content()).not.toContain('átalakítót'); // a word of the model answer
  await box(page, 1).fill(TEXT);
  await box(page, 2).fill(SECOND);
  await expect(page.getByTestId('word-count').first()).toContainText('16 words · 74 more to reach the target');
  await expectNoA11yViolations(page);
  await shots(page, 'E07', 'section', box(page, 1));
  await finish(page);
  await page.waitForURL(/\/results\//);

  // The mock gives 3 of 5 for every criterion: 15 of 25, which is 60%.
  await expect(page.locator('[data-section="writing"]')).toContainText('15 of 25 points (60%)');
  await expect(page.locator('[data-verdict="each"]')).toContainText('Passed');
  await expect(page.locator('[data-verdict="each"]')).toContainText('AI model’s estimate for Writing');
  await expect(page.getByTestId('ai-label')).toContainText('A human examiner may score differently');
  await expect(page.getByTestId('left-out')).toHaveCount(0);
  const first = page.locator('[data-task="advice"]');
  await expect(first.getByTestId('scores').locator('dt')).toHaveCount(5);
  await expect(first).toContainText('15 of 25');
  await first.getByTestId('marked-text').getByRole('button', { name: 'Kedves' }).click();
  await expect(first.getByTestId('correction')).toContainText('Kedves!');
  await first.getByText('A model answer').click();
  await expect(first.getByTestId('model-answer')).toContainText('átalakítót');
  await expectNoA11yViolations(page);
  await shots(page, 'E07', 'result-scored', first.getByTestId('scores'));
  await shots(page, 'E07', 'result-scored-verdict', page.getByTestId('verdicts'));

  // Opening the result again asks the model for nothing.
  let asked = 0;
  page.on('request', (r) => void (r.url().endsWith('/mark') && asked++));
  await page.reload();
  await waitForHydration(page);
  await expect(page.locator('[data-section="writing"]')).toContainText('15 of 25 points');
  expect(asked).toBe(0);
  await page.goto(EXAM);
  await expect(page.getByTestId('past-attempts')).toContainText('Writing was scored by an AI model');
});

test('a text started without the notice about the AI is never sent to one', async ({ page }) => {
  await toWriting(page);
  const id = await attemptId(page);
  await db((c) => c.query(`update exam_attempts set state = state - 'aiNotice' where id = $1`, [id]));
  await box(page, 1).fill(TEXT);
  await finish(page);
  await page.waitForURL(/\/results\//);
  await expect(page.getByTestId('not-marked')).toContainText('not sent to an AI');
  const res = await page.request.post(`${new URL(page.url()).pathname}/mark`, { data: {} });
  expect(await res.json()).toEqual({ busy: false });
  expect((await db((c) => c.query('select scores from exam_attempts where id = $1', [id]))).rows[0].scores.writing).toBeUndefined();
});

test.describe('with the AI off', () => {
  let site: Awaited<ReturnType<typeof startApp>>;
  test.beforeAll(async () => void (site = await startApp({ AI_ROUTES: '{"exam_scoring":"none"}' })));
  test.afterAll(() => void site?.app.kill());

  test('two sections that were not scored are both named in the result', async ({ page }) => {
    await page.goto(`${site.url}/exams/fixture-both/run`);
    for (const name of ['Start the exam', /^Start “Speaking”/]) {
      await page.getByRole('button', { name }).click();
      await expect(page.getByTestId('clock')).toBeVisible();
      await waitForHydration(page);
      await finish(page);
    }
    await expect(page.getByTestId('left-out')).toHaveText('Writing and Speaking were not scored, so the pass rules are applied to the scored sections only.');
  });

  test('the section is written, marked "not scored" and left out of the verdict', async ({ page }) => {
    await page.goto(site.url + EXAM);
    await expect(page.getByTestId('writing-before')).toContainText('not scored');
    await shots(page, 'E07', 'before-ai-off');
    await toWriting(page, site.url);
    await expect(page.getByTestId('writing-marking')).toContainText('not sent to an AI');
    await box(page, 1).fill(TEXT);
    await finish(page);
    await page.waitForURL(/\/results\//);
    await waitForHydration(page);

    await expect(page.getByTestId('not-marked')).toContainText('switched off');
    await expect(page.locator('[data-section="writing"]')).toContainText('Not scored');
    await expect(page.getByTestId('left-out')).toHaveText('Writing was not scored, so the pass rules are applied to the scored sections only.');
    await expect(page.locator('[data-verdict="each"]')).toContainText('Passed');
    await expect(page.getByTestId('scores')).toHaveCount(0);
    await expect(page.getByTestId('ai-label')).toHaveCount(0);
    await shots(page, 'E07', 'result-ai-off-verdict');
    const first = page.locator('[data-task="advice"]');
    await expect(first.getByTestId('self-check').getByRole('checkbox')).toHaveCount(10); // 4 points, length, 5 criteria
    await expect(first.getByTestId('model-answer')).toContainText('átalakítót');
    await expect(page.locator('[data-task="forum"]')).toContainText('0 words');
    await expectNoA11yViolations(page);
    await shots(page, 'E07', 'result-ai-off', first.getByTestId('self-check'));
    await page.goto(site.url + EXAM);
    await expect(page.getByTestId('past-attempts')).toContainText('Writing was not scored');
    await shots(page, 'E07', 'history-ai-off', page.getByTestId('past-attempts'));
    // The manual's picture is this state: it is what the live site shows.
    for (const width of [390, 1280]) {
      copyFileSync(
        fileURLToPath(new URL(`../../docs/screens/E07/result-ai-off-${width}.png`, import.meta.url)),
        fileURLToPath(new URL(`../src/routes/help/screens/exams-${width}.png`, import.meta.url))
      );
    }
    await page.goto(`${site.url}/help`);
    await expect(page.getByRole('heading', { name: 'Mock exams', exact: true })).toBeVisible();
  });
});
