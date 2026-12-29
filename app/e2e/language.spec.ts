// The language of the explanations: German for the interface and A1, English for the rest.
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const LESSON = '/learn/a1-alphabet';
const exercise = (page: Page, n: number) => page.locator(`[data-exercise-id="a1-alphabet-ex${n}"]`);
const note = (page: Page) => page.getByTestId('translation-note');

/** The choice at the foot of the page. The start page of a visitor has a second one at the top. */
async function choose(page: Page, language: string) {
  const button = page.getByRole('contentinfo').getByRole('button', { name: language });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}
/** All Hungarian of a lesson's page: what is marked as such, and every word that can be tapped. */
const hungarian = (page: Page) => page.locator('main [lang="hu"], main [data-at]').allTextContents();

test('a visitor reads an A1 lesson in German, with its Hungarian unchanged', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-greetings'); // examples and a table of phrases, all with recordings
  await expect(note(page)).toHaveCount(0);
  const before = await hungarian(page);
  expect(before.length).toBeGreaterThan(5);
  const sound = page.locator('audio').first();
  const recording = await sound.getAttribute('src');

  await choose(page, 'Deutsch');
  await expect(page).toHaveURL(/\/learn\/a1-greetings$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Begrüßungen und Höflichkeitsformeln');
  expect(await hungarian(page)).toEqual(before);
  await expect(sound).toHaveAttribute('src', recording!);

  await page.goto(LESSON);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(note(page)).toContainText('Maschinell übersetzt, noch nicht muttersprachlich geprüft.');
  await expect(note(page)).toContainText('Machine-translated, not yet checked by a native speaker.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Das ungarische Alphabet und seine Laute');
  await expect(exercise(page, 1)).toContainText('Wie wird das „s“ in „Budapest“ tatsächlich ausgesprochen?');
  await exercise(page, 1).getByRole('button', { name: 'wie deutsches „sch“' }).click();
  await expect(exercise(page, 1).getByTestId('feedback')).toContainText('Richtig!');
  await shots(page, 'Z05', 'lesson', exercise(page, 1));
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);

  await page.goto('/learn');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kursübersicht');
  await expect(page.getByRole('link', { name: 'Vokalharmonie' })).toBeVisible();
  await shots(page, 'Z05', 'curriculum');
  await expectNoA11yViolations(page);

  await choose(page, 'English');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Curriculum');
  await expect(note(page)).toHaveCount(0);
});

test('what is not translated yet is in English and says so', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a2-modal-verbs');
  const title = await page.getByRole('heading', { level: 1 }).textContent();
  await choose(page, 'Deutsch');
  await expect(note(page)).toContainText('Dieser Teil des Kurses ist noch nicht übersetzt.');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!);
  await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'en');
  await shots(page, 'Z05', 'lesson-in-english');
  await expectNoA11yViolations(page);

  await page.goto('/about');
  await expect(note(page)).toContainText('Diese Seite ist noch nicht übersetzt.');
  await expect(page.locator('[lang="en"]').filter({ has: page.getByRole('heading', { level: 1, name: 'About, privacy and data' }) })).toHaveCount(1);
  await expectNoA11yViolations(page);
});

test('a lesson prints in German, and the sheet says who translated it', async ({ page }) => {
  await page.goto(LESSON);
  await choose(page, 'Deutsch');
  await expect(page.getByRole('button', { name: 'Drucken' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lösungen' })).toBeVisible();
  await expect(note(page)).toBeVisible();
  await expect(page.locator('nav:visible, button:visible, input:visible, select:visible')).toHaveCount(0);
});

test('the start page and the pages for signing in are in German', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Deutsch' }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ungarisch, von null bis B2. Kostenlos.');
  await shots(page, 'Z05', 'start');
  await expectNoA11yViolations(page);
  await page.goto('/login');
  await page.getByLabel('E-Mail').fill('nobody@example.com');
  await page.getByLabel('Passwort').fill('wrong horse battery');
  await page.getByRole('main').getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByText('E-Mail oder Passwort stimmt nicht.')).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto('/signup');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Konto anlegen');
  await expectNoA11yViolations(page);
});

test('someone who reads English is sent no German', async ({ request }) => {
  const get = async (headers = {}) => (await request.get(LESSON, { headers })).text();
  expect(await get()).not.toContain('Kursübersicht');
  expect(await get({ Cookie: 'lang=de' })).toContain('Kursübersicht');
  const german = await request.get(LESSON, { headers: { Cookie: 'lang=de' } });
  expect(german.headers()['cache-control']).toBe('private, no-store');
});

test.describe('signed in', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-language-${crypto.randomUUID()}@example.com` } });

  test('the choice is kept in the account, and Today is in German', { tag: '@a11y' }, async ({ page }) => {
    await page.goto('/');
    await choose(page, 'Deutsch');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Willkommen zurück.');
    await expect(page.getByTestId('continue')).toContainText('Das ungarische Alphabet und seine Laute');
    await shots(page, 'Z05', 'today');
    await expectNoA11yViolations(page);
    await expectWithinBudget(page);

    await page.context().clearCookies(); // another device
    await page.goto(LESSON);
    await expect(note(page)).toContainText('Maschinell übersetzt');
    await choose(page, 'English');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome back.');
  });

  test('an explanation is asked for in German, about the exercise as it was shown', async ({ page }) => {
    await page.goto(LESSON);
    await choose(page, 'Deutsch');
    await exercise(page, 1).getByRole('button', { name: 'wie deutsches „ß“' }).click();
    await exercise(page, 1).getByRole('button', { name: 'Erklär mir das' }).click();
    const panel = exercise(page, 1).getByTestId('explanation');
    await expect(panel).toContainText('wie deutsches „ß“');
  });
});

test('switched off, there is no choice, and one made before counts for nothing', async ({ page }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: '' });
  try {
    await page.context().addCookies([{ name: 'lang', value: 'de', url }]);
    await page.goto(url + LESSON);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Hungarian alphabet & sounds');
    await expect(page.getByTestId('language')).toHaveCount(0);
    await expect(note(page)).toHaveCount(0);
    expect((await page.request.post(`${url}/language`, { headers: { Origin: url }, form: { lang: 'de' } })).status()).toBe(404);
  } finally {
    app.kill();
  }
});
