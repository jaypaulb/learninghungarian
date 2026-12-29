import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { sameDay } from './helpers/fixed-date';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const PAGES = ['which-exam', 'cultural-knowledge', 'ecl', 'origo', 'citizenship'];
const email = () => `e2e-plan-${crypto.randomUUID()}@example.com`;
const inDays = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

test('every exam page says it is not legal advice, when it was checked, and links the official pages', async ({ page }) => {
  for (const slug of PAGES) {
    await page.goto(`/exams/about/${slug}`);
    await expect(page.getByTestId('checked')).toHaveText('Last checked 29 December 2026. This page is a study aid, not legal advice.');
    await expect(page.locator('main a[rel="external"]').first()).toBeVisible();
    if (slug === 'cultural-knowledge' || slug === 'which-exam') {
      await expect(page.getByRole('link', { name: 'Official page: the cultural knowledge exam (in Hungarian)' }).first())
        .toHaveAttribute('href', 'https://oif.gov.hu/tajekoztatok-magyar-kulturalis-ismereti-vizsga');
    }
    await expectNoA11yViolations(page);
  }
  await page.goto('/exams/about/ecl');
  await shots(page, 'E09', 'exam-page');
  expect((await page.goto('/exams/about/nothing'))?.status()).toBe(404);
});

test('the exam pages are in the sitemap and within budget', async ({ page, request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const slug of PAGES) expect(xml).toContain(`/exams/about/${slug}<`);
  expect(xml).not.toContain('/exams/plan');
  await page.goto('/exams/about/which-exam');
  await expectWithinBudget(page);
});

test('a visitor is sent to sign in', async ({ page }) => {
  await page.goto('/exams/plan');
  await expect(page).toHaveURL(/\/login/);
});

test.describe('signed in', () => {
  let address: string;
  test.beforeEach(async ({ context }) => {
    address = email();
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': address });
  });

  test('make, change and remove a plan; the Today page says one line about it', async ({ page }) => {
    await page.goto('/exams/plan');
    await page.getByLabel('Any date').fill(inDays(200));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    const plan = page.getByTestId('plan');
    await expect(plan).toContainText('ECL, course level B2');
    await expect(plan).toContainText(/About \d+ minutes? a day/);
    await expect(plan.getByTestId('pace')).toContainText('On pace for');
    await expect(page.getByTestId('weeks')).toContainText('mock exam');
    await expect(page.getByTestId('tight')).toBeHidden();
    await expectNoA11yViolations(page);
    await shots(page, 'E09', 'planner');

    await page.getByLabel('Exam', { exact: true }).selectOption('origo');
    await page.getByLabel('Course level to reach').selectOption('A1');
    await page.getByLabel('Any date').fill(inDays(100));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    await expect(page.getByRole('alert')).toHaveText('For Origó, choose level B1, B2.');

    await page.getByLabel('Course level to reach').selectOption('B1');
    await page.getByLabel('Any date').fill(inDays(2));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    await expect(plan).toContainText('Origó, course level B1');
    await expect(page.getByTestId('tight')).toContainText('This date is tight.');
    await expect(plan).toContainText('We have no mock paper for this goal yet.');

    await page.getByRole('button', { name: 'Remove the plan' }).click();
    await expect(plan).toBeHidden();
    await page.goto('/');
    await expect(page.getByTestId('pace')).toBeHidden();
  });

  sameDay('a plan for another exam on an ECL date can be saved again', async ({ page }) => {
    await page.goto('/exams/plan');
    // The last ECL date of the list; any date once they have all passed.
    const date = await page.getByLabel('ECL exam date').locator('option').last().getAttribute('value');
    expect(date).toBeTruthy();
    await page.getByLabel('Exam', { exact: true }).selectOption('citizenship');
    await page.getByLabel('Any date').fill(date!);
    await page.getByRole('button', { name: 'Save the plan' }).click();
    await expect(page.getByTestId('plan')).toContainText('Citizenship');
    await page.reload();
    await waitForHydration(page);
    await expect(page.getByLabel('Any date')).toHaveValue(date!);
    const saved = page.waitForResponse((r) => r.url().includes('?/save'));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    expect(await (await saved).json()).toMatchObject({ type: 'success' });
  });

  test('two weeks on with nothing done, the line says how far behind', async ({ page }) => {
    await page.goto('/exams/plan');
    await page.getByLabel('Any date').fill(inDays(84));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    await expect(page.getByTestId('plan')).toBeVisible();
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await client.query(
        `UPDATE user_settings SET data = jsonb_set(data, '{examPlan,start}', to_jsonb($2::text))
         WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
        [address, inDays(-14)]
      );
    } finally {
      await client.end();
    }
    await page.goto('/');
    await expect(page.getByTestId('pace')).toHaveText(/^About \S+ (lessons?|stor(y|ies)|grammar pages?) behind for \d+ \w+$/);
    await expectNoA11yViolations(page);
    await shots(page, 'E09', 'pace-line');
  });
});
