import { execFileSync } from 'node:child_process';
import pg from 'pg';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';
import { startApp } from './helpers/app';
import { rightAnswer } from './helpers/drill';

// A new address on every run: the database keeps what earlier runs did.
test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-word-${Date.now()}@example.com` } });

const popover = (page: Page) => page.getByTestId('word-popover');
/** A tappable word, by its exact spelling. */
const word = (page: Page, text: string) => page.locator('button[aria-haspopup="dialog"]').getByText(text, { exact: true }).first();
const lookups = (page: Page) => {
  const sent: string[] = [];
  page.on('request', (r) => void (new URL(r.url()).pathname === '/api/word' && sent.push(r.url())));
  return sent;
};

test('a tapped word shows its meaning, endings and level; Escape closes it', { tag: '@a11y' }, async ({ page }) => {
  const sent = lookups(page);
  await page.goto('/learn/a1-vowel-harmony');
  const button = word(page, 'házban');
  await button.hover();
  expect(sent).toEqual([]); // nothing is asked before a tap

  await button.click();
  await expect(popover(page)).toContainText('house');
  await expect(popover(page).getByTestId('parts')).toHaveText('ház·ban');
  await expect(popover(page)).toContainText('our estimate');
  await expect(popover(page)).not.toContainText('Worked out automatically');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expectNoA11yViolations(page);
  await shots(page, 'W06', 'certain', button);

  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('it works with the keyboard alone', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const button = word(page, 'kertben');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'About the word kertben' })).toBeFocused();
  await expect(popover(page)).toContainText('garden');
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await page.keyboard.press('Space');
  await expect(popover(page)).toBeVisible();
});

test('one popover at a time, one request a tap, and the same word is not asked twice', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const sent = lookups(page);
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
  await word(page, 'kertben').click();
  await expect(popover(page)).toHaveCount(1);
  await expect(popover(page)).toContainText('garden');
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
  expect(sent).toHaveLength(2);

  // A tap on the page closes it and gives the word the focus back.
  await page.getByRole('heading', { level: 1 }).click();
  await expect(popover(page)).toHaveCount(0);
  await expect(word(page, 'házban')).toBeFocused();
});

test('a request in flight is abandoned when another word is tapped', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.route('**/api/word?form=h%C3%A1zban*', () => {}); // never answered
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('Looking up');
  await word(page, 'kertben').click();
  await expect(popover(page)).toContainText('garden');
  await expect.poll(() => failed.filter((u) => u.includes('/api/word'))).toHaveLength(1);
});

test('a spelling with several readings says so and keeps the others one tap away', async ({ page }) => {
  await page.goto('/learn/a1-pronouns-questions');
  await word(page, 'Ki').click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Worked out automatically. This spelling can be read in more than one way.');
  const readings = popover(page).locator('details');
  expect(await readings.count()).toBeGreaterThan(1);
  await expect(readings.first()).toHaveAttribute('open', '');
  await expect(readings.nth(1)).not.toHaveAttribute('open', '');
  await readings.nth(1).locator('summary').click();
  await expect(readings.nth(1)).toHaveAttribute('open', '');
  await expect(popover(page)).toBeVisible();
});

test('a reading the language model chose is worded as a guess', async ({ page }) => {
  // The tests' stand-in for the language service chooses nothing, so the server's answer is marked here.
  await page.route('**/api/word*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), chosenByModel: true } });
  });
  await page.goto('/learn/a1-numbers');
  const button = word(page, 'vagy');
  await button.click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Probably the first reading below');
  expect(await popover(page).locator('details').count()).toBeGreaterThan(1);
  await shots(page, 'W06', 'suggested', button);
});

test('a form with an owner and a case ending is worked out, not certain', async ({ page }) => {
  await page.goto('/learn/b1-possession-with-cases');
  const button = word(page, 'lakásomban');
  await button.click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Worked out automatically');
  await expect(popover(page)).toContainText('Worked out from the form with an owner and a case ending.');
  await shots(page, 'W06', 'composed', button);
});

test('a word the dictionary lacks is called unknown', async ({ page }) => {
  await page.goto('/learn/a1-pronouns-questions');
  const button = word(page, 'tanár');
  await button.click();
  await expect(popover(page)).toContainText('Ismeretlen szó');
  await expect(popover(page)).toContainText('We have no entry for this yet.');
  await shots(page, 'W06', 'unknown', button);
});

test('a failed look-up says so and can be tried again', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.route('**/api/word*', (route) => route.fulfill({ status: 500 }));
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('Couldn’t look that up.');
  await page.unroute('**/api/word*');
  await popover(page).getByRole('button', { name: 'Try again' }).click();
  await expect(popover(page)).toContainText('house');
});

test('a sentence with tappable words is still the same sentence', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-pronouns-questions');
  const sentence = page.locator('p[lang="hu"]').filter({ hasText: 'Ki ez' });
  await expect(sentence).toHaveText('Ki ez? — Ő Anna. Ő tanár.', { useInnerText: true });
  // A button's name is the word alone, so nothing but "button" comes between the words and their punctuation.
  expect(await sentence.getByRole('button').allInnerTexts()).toEqual(['Ki', 'ez', 'Ő', 'Anna', 'Ő', 'tanár']);
  for (const button of await sentence.getByRole('button').all()) await expect(button).not.toHaveAttribute('aria-label');
  await expectNoA11yViolations(page);
});

test('a word tapped before the scripts have run does not break the page', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/learn/a1-vowel-harmony', { waitUntil: 'commit' });
  await word(page, 'házban').click();
  release();
  await waitForHydration(page);
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
});

test('no word of an exercise can be tapped before it is answered', async ({ page }) => {
  await page.goto('/learn/a1-greetings');
  await expect(page.locator('button[aria-haspopup="dialog"]').first()).toBeVisible();
  await expect(page.locator('[data-exercise-id] [aria-haspopup="dialog"]')).toHaveCount(0);

  const card = page.locator('[data-exercise-type="card_flip"]');
  await card.getByRole('button', { name: 'flip card:' }).click();
  await expect(card.locator('[aria-haspopup="dialog"]')).toHaveCount(0);
  await card.getByRole('button', { name: 'Knew it' }).click();
  await expect(card.locator('[aria-haspopup="dialog"]').first()).toBeVisible();

  const dialogue = page.locator('[data-exercise-type="dialogue"]');
  await dialogue.getByRole('textbox').first().fill('zzz');
  await dialogue.getByRole('button', { name: 'Check' }).first().click();
  await expect(dialogue.getByTestId('feedback-0')).toBeVisible();
  await expect(dialogue.locator('[aria-haspopup="dialog"]')).toHaveCount(0);
});

test('a finished dialogue line can be tapped, whole words and all', async ({ page }) => {
  await page.goto('/learn/a1-smoke-test');
  const dialogue = page.locator('[data-exercise-type="dialogue"]');
  await expect(dialogue.locator('[aria-haspopup="dialog"]')).toHaveCount(0);
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  const { rows } = await db.query("select payload from exercises where lesson_id = 'a1-smoke-test' and type = 'dialogue'");
  await db.end();
  await dialogue.getByRole('textbox').first().fill(rows[0].payload.gaps[0].answer);
  await dialogue.getByRole('button', { name: 'Check' }).first().click();
  await expect(dialogue.locator('[aria-haspopup="dialog"]').first()).toBeVisible();
});

test('a drill’s sentence can be tapped only after the answer', async ({ page }) => {
  await page.goto('/practice/drill-inessive');
  await expect(page.getByTestId('round-progress')).toBeVisible();
  await expect(page.locator('main [aria-haspopup="dialog"]')).toHaveCount(0);
  await page.getByLabel('answer').fill(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await page.getByTestId('solution').locator('[aria-haspopup="dialog"]').first().click();
  await expect(popover(page)).toBeVisible();
});

test('checkpoints and the placement test start with nothing to tap', async ({ page }) => {
  await page.goto('/assess/a1-assessment');
  await expect(page.locator('[data-exercise-type]').first()).toBeVisible();
  await expect(page.locator('main [aria-haspopup="dialog"]')).toHaveCount(0);
  await page.goto('/placement');
  await expect(page.locator('main [aria-haspopup="dialog"]')).toHaveCount(0);
});

test('a lesson with tappable words stays within the budget', async ({ page }) => {
  // A lesson with examples and word tables; the alphabet lesson of the release check has none.
  await page.goto('/learn/a1-greetings');
  await expect(page.locator('button[aria-haspopup="dialog"]').first()).toBeVisible();
  await expectWithinBudget(page);
});

test.describe('with an empty dictionary, as the live site has', () => {
  const name = `${process.env.LH_DB}_empty`;
  const admin = async (sql: string) => {
    const db = new pg.Client(process.env.DATABASE_URL);
    await db.connect();
    await db.query(sql);
    await db.end();
  };
  let site: Awaited<ReturnType<typeof startApp>>;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin(`CREATE DATABASE ${name}`);
    const DATABASE_URL = process.env.DATABASE_URL!.replace(/[^/]+$/, name);
    for (const script of ['scripts/migrate.js', 'scripts/import-content.js']) {
      execFileSync(process.execPath, [script], { env: { ...process.env, DATABASE_URL, IMPORT_DRAFTS: '1' } });
    }
    site = await startApp({ DATABASE_URL });
  });
  test.afterAll(async () => {
    // Wait for it to stop: dropping a database under a running app crashes it, noisily.
    if (site) await new Promise((stopped) => (site.app.once('exit', stopped), site.app.kill()));
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });

  test('lessons show plain text, with no buttons on the words', async ({ page }) => {
    await page.goto(`${site.url}/learn/a1-vowel-harmony`);
    await expect(page.getByText('a házban — a kertben')).toBeVisible();
    await expect(page.locator('[aria-haspopup="dialog"]')).toHaveCount(0);
    await page.goto(`${site.url}/help`);
    await expect(page.getByRole('heading', { name: 'Tap a word' })).toHaveCount(0);
  });
});
