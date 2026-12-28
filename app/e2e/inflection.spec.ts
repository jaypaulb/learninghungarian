import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const table = (page: Page, name: string | RegExp) => page.getByRole('table', { name });
/** The cells of the row with this label. */
const cells = (page: Page, name: string | RegExp, label: string | RegExp) =>
  table(page, name).getByRole('row').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).getByRole('cell');
/** The page itself never scrolls sideways. */
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PHONE = { width: 390, height: 844 };

test('a noun has a table of its cases, and one of its possessive forms behind a button', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/dictionary/ház');
  await expect(table(page, 'Cases').getByRole('columnheader')).toHaveText(['Singular', 'Plural']);
  await expect(cells(page, 'Cases', /^in · inessive$/)).toHaveText(['házban', 'házakban']);
  await expect(cells(page, 'Cases', /essive modal/)).toHaveText([/no form/, /no form/]);
  await expect(page.getByTestId('conjugation-rule')).toHaveCount(0);

  const owner = table(page, 'With an owner: my, your, …');
  await expect(owner).toBeHidden();
  await page.getByText('With an owner: my, your, …').first().click();
  await expect(cells(page, 'With an owner: my, your, …', 'my')).toHaveText(['házam', 'házaim']);
  await expectNoA11yViolations(page);
  await shots(page, 'W09', 'possessive', owner);
  await page.setViewportSize(PHONE);
  expect(await overflow(page)).toBe(0);
  await expectWithinBudget(page);
  await shots(page, 'W09', 'noun', table(page, 'Cases'));
});

test('a verb has its two conjugations side by side, below the rule for choosing', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/dictionary/olvas');
  await expect(table(page, 'Present').getByRole('columnheader')).toHaveText(['Indefinite', 'Definite']);
  await expect(cells(page, 'Present', 'I')).toHaveText(['olvasok', 'olvasom']);
  await expect(cells(page, 'Past', 'they')).toHaveText(['olvastak', 'olvasták']);
  await expect(cells(page, 'Conditional: would', 'I')).toHaveText(['olvasnék', 'olvasnám']);
  await expect(cells(page, /^Commands and wishes/, 'he, she, it')).toHaveText(['olvasson', 'olvassa']);
  await expect(cells(page, 'Infinitive and participles', /infinitive/)).toHaveText(['olvasni']);
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'W09', 'verb', table(page, 'Present'));
  await shots(page, 'W09', 'verb-commands', table(page, /^Commands and wishes/));

  await page.getByTestId('conjugation-rule').getByRole('link').click();
  await page.waitForURL('**/learn/a2-definite-conjugation');
  await expect(page.getByRole('main')).toContainText('Olvasok egy könyvet');
});

test('a table that is too wide scrolls in its own box, with its row labels in place', { tag: '@a11y' }, async ({ page }) => {
  await page.setViewportSize({ width: 240, height: 700 });
  await page.goto('/dictionary/olvas');
  expect(await overflow(page)).toBe(0);
  const box = page.getByRole('group', { name: 'Conditional: would' });
  await expect(box).toHaveAttribute('tabindex', '0');
  await expectNoA11yViolations(page);
  const label = box.getByRole('rowheader').first();
  const before = (await label.boundingBox())!.x;
  expect(await box.evaluate((e) => ((e.scrollLeft = 1000), e.scrollLeft))).toBeGreaterThan(0);
  expect((await label.boundingBox())!.x).toBeCloseTo(before, 0);
});

const ORDER = 'the more usual one comes first';
const ANOTHER = 'A form of a less common word that is also spelled';

test('a cell with several forms has the usual one first, and no word about another meaning', async ({ page }) => {
  await page.goto('/dictionary/ajtó');
  await page.getByText('With an owner: my, your, …').first().click();
  await expect(cells(page, 'With an owner: my, your, …', 'his, her, its').first()).toHaveText(/^\s*ajtaja\s*ajtója\s*$/);
  const forms = page.getByTestId('forms').first();
  await expect(forms).toContainText(ORDER);
  await expect(forms).not.toContainText(ANOTHER);
});

test('the forms of a less common word spelled the same are marked', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/dictionary/szó');
  const plural = cells(page, 'Cases', /^nominative$|· nominative$/).last();
  // The usual plural of szó (word). szók is the plural of the note sol, and a rare one of the word.
  await expect(plural).toHaveText(/^\s*szavak\s*szók\* \(another word\)\s*szó-k\* \(another word\)\s*$/);
  await expect(page.getByTestId('forms').first()).toContainText(`${ANOTHER} szó. The more common word has it rarely or not at all.`);
  await expectNoA11yViolations(page);
  await shots(page, '319', 'szo', plural);
  await shots(page, '319', 'szo-note', page.getByText(ANOTHER).first());
  await page.setViewportSize(PHONE);
  expect(await overflow(page)).toBe(0);
});

test('a search for such a form says whose it is, and that it is rare for the common word', async ({ page }) => {
  await page.goto('/dictionary?q=szók');
  await expect(page.getByTestId('form-of').first()).toHaveText(/szók\s+is a form of another word spelled\s+szó, and of this one \(rare\)/);
  await shots(page, '319', 'search-szok');
  await page.goto('/dictionary?q=szélek');
  await expect(page.getByTestId('form-of').first()).toHaveText(/szélek\s+is a form of another word spelled\s+szél\s*$/);
});

test('a word without forms says so', async ({ page }) => {
  await page.goto('/dictionary/tele');
  await expect(page.getByTestId('forms').filter({ hasText: 'No table for this word yet' })).toBeVisible();
});

test('/conjugate finds verbs only, and leads to the tables', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/conjugate');
  await expect(page).toHaveTitle('Hungarian verb conjugator: both conjugations, explained');
  await expect(page.getByTestId('conjugation-rule')).toBeVisible();
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'W09', 'conjugate-start');
  const box = page.getByRole('searchbox');
  await box.fill('qqqq');
  await expect(page.getByRole('status')).toContainText('No verb found for “qqqq”');
  await box.fill('vár');
  await expect(page.getByRole('status')).toContainText('found for “vár”');
  await expect(page.locator('main ul').filter({ hasText: 'castle' })).toHaveCount(0);
  await box.fill('olvasom');
  const olvas = page.getByRole('region', { name: 'Verbs' }).getByRole('link', { name: /olvas/ }).first();
  await expect(olvas).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'W09', 'conjugate');
  await olvas.click();
  await page.waitForURL('**/dictionary/olvas#verb-forms');
  await expect(page.getByRole('heading', { name: 'Forms' })).toBeInViewport();
  await page.goBack();
  await expect(box).toHaveValue('olvasom');
});

test('/conjugate leads from the page of a verb form to the tables of its verb', async ({ page }) => {
  // hívén has a page of its own, without tables, and is not in the tables of hisz.
  await page.goto('/conjugate');
  const box = page.getByRole('searchbox');
  await box.fill('hívén');
  await expect(page.getByRole('status')).toContainText('1 verb found for “hívén”');
  await expect(page.getByTestId('form-of')).toHaveText(/hívén\s+is a form of\s+hisz/);
  await page.locator('a[href="/dictionary/hisz#verb-forms"]').click();
  await expect(page.locator('#verb-forms')).toBeInViewport();
  await expect(page.getByRole('table', { name: 'Present' })).toBeVisible();
  // The verb of mert, mer, is not in the sample, only in the full dictionary, the one that has "macska".
  const full = (await page.request.get('/dictionary/macska')).ok();
  await page.goto('/conjugate?q=mert');
  await expect(page.getByRole('status')).toContainText(full ? 'found for “mert”' : 'No verb found for “mert”');
  await expect(page.locator('a[href="/dictionary/mer#verb-forms"]')).toHaveCount(full ? 1 : 0);
});

test('an adjective has the possessive table too, though the dictionary gives it no such forms', async ({ page }) => {
  await page.goto('/dictionary/szép');
  await page.getByText('With an owner: my, your, …').first().click();
  await expect(table(page, 'With an owner: my, your, …').getByRole('cell').filter({ hasText: 'no form' })).toHaveCount(12);
});

test('/conjugate is in the sitemap and keeps no copy of a signed-in learner’s page', async ({ request, baseURL }) => {
  expect(await (await request.get('/sitemap.xml')).text()).toContain(`<loc>${baseURL}/conjugate</loc>`);
  const headers = { 'X-Forwarded-User': `e2e-conjugate-${crypto.randomUUID()}@example.com` };
  expect((await request.get('/conjugate', { headers })).headers()['cache-control']).toBe('private, no-store');
  expect((await request.get('/conjugate')).headers()['cache-control']).toBeUndefined();
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });
  test('/conjugate is a plain form', async ({ page }) => {
    await page.goto('/conjugate', { waitUntil: 'load' });
    await page.getByRole('searchbox').fill('read');
    await page.getByRole('searchbox').press('Enter');
    await expect(page).toHaveURL(/\/conjugate\?q=read$/);
    await expect(page.locator('a[href="/dictionary/olvas#verb-forms"]')).toBeVisible();
  });
});
