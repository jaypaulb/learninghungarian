// The language of the explanations: German for the interface and A1, English for the rest.
import type { Locator, Page } from '@playwright/test';
import pg from 'pg';
import { expect, waitForHydration } from './helpers/test';
import { test } from './helpers/languages';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const LESSON = '/learn/a1-alphabet';
const exercise = (page: Page, n: number) => page.locator(`[data-exercise-id="a1-alphabet-ex${n}"]`);
const note = (page: Page) => page.getByTestId('translation-note');

const MACHINE = /Maschinell übersetzt, noch nicht von Muttersprachlern geprüft\..*Machine-translated, not yet checked by a native speaker\./s;
/** What a screen reader takes this text to be in: the nearest `lang` around the innermost element that has it. */
const langOf = (text: Locator) => text.last().evaluate((el) => el.closest('[lang]')!.getAttribute('lang'));

/** The choice at the foot of the page. The start page of a visitor has a second one at the top. */
async function choose(page: Page, language: string) {
  const button = page.getByRole('contentinfo').getByRole('button', { name: language });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}
/** All Hungarian of a lesson's page: what is marked as such, without the notes in another language in it, and every word that can be tapped. */
const hungarian = (page: Page) =>
  page.locator('main [lang="hu"], main [data-at]').evaluateAll((all) =>
    all.map((el) => {
      const copy = el.cloneNode(true) as Element;
      copy.querySelectorAll('[lang]:not([lang="hu"])').forEach((note) => note.remove());
      return copy.textContent;
    })
  );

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
  await expect(note(page)).toContainText(MACHINE);
  await expect(page.getByTestId('in-english')).toHaveCount(0);
  expect(JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!)).toMatchObject({ inLanguage: 'de' });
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
  await expect(note(page)).toContainText(MACHINE);
  await expect(note(page)).toContainText('Dieser Teil des Kurses ist noch nicht übersetzt.');
  await expect(page.getByTestId('in-english')).toHaveCount(0); // said once, for all of it
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!);
  expect(await langOf(page.getByRole('heading', { level: 1 }).getByText(title!))).toBe('en');
  await shots(page, 'Z05', 'lesson-in-english');
  await expectNoA11yViolations(page);

  await page.goto('/about');
  await expect(note(page)).toContainText(MACHINE);
  await expect(note(page)).toContainText('Diese Seite ist noch nicht übersetzt.');
  await expect(page.locator('[lang="en"]').filter({ has: page.getByRole('heading', { level: 1, name: 'About, privacy and data' }) })).toHaveCount(1);
  await expectNoA11yViolations(page);

  // The citizenship exam: English around Hungarian questions, on every kind of page of the track.
  for (const path of ['/exams/citizenship', '/exams/citizenship/europe', '/exams/citizenship/europe/quiz', '/exams/citizenship-mock-1']) {
    await page.goto(path);
    await expect(note(page)).toContainText('Diese Seite ist noch nicht übersetzt.');
    expect(await langOf(page.getByRole('heading', { level: 1 }))).toBe('en');
    await expectNoA11yViolations(page);
  }

  await page.goto('/help');
  await expect(note(page)).toContainText('Diese Seite ist noch nicht übersetzt.');
  expect(await langOf(page.getByRole('main').getByRole('heading', { name: 'Without a connection' }))).toBe('en');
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

  await page.goto('/learn/a2-modal-verbs');
  await expect(note(page)).toBeVisible();
  await expect(note(page)).toContainText(MACHINE);
  await expect(note(page)).toContainText('Dieser Teil des Kurses ist noch nicht übersetzt.');
});

test('every text says which language it is in', async ({ page }) => {
  const main = page.getByRole('main');
  const sheet = main.locator('ol.list-decimal').first();
  await page.goto('/learn/a1-greetings');
  await choose(page, 'Deutsch');
  await waitForHydration(page);
  const first = page.locator('[data-exercise-id="a1-greetings-ex1"]');
  expect(await langOf(first.getByText('Du betrittst um 14 Uhr'))).toBe('de');
  expect(await langOf(first.getByText('Jó napot kívánok!'))).toBe('hu');
  // Hungarian with a note in brackets: the note is German.
  const second = page.locator('[data-exercise-id="a1-greetings-ex2"]');
  expect(await langOf(second.getByText('szépen!'))).toBe('hu');
  expect(await langOf(second.getByText('(Vielen Dank!)'))).toBe('de');
  expect(await langOf(main.getByRole('cell').getByText('Guten Tag!'))).toBe('de');
  await page.emulateMedia({ media: 'print' });
  expect(await langOf(sheet.getByText('Jó napot kívánok!'))).toBe('hu');
  expect(await langOf(sheet.getByText('(Vielen Dank!)'))).toBe('de');
  expect(await langOf(main.locator('ol.list-decimal').last().getByText('Jó napot kívánok!'))).toBe('hu');
  await page.emulateMedia({ media: null });

  await page.goto('/learn/a1-adjectives');
  const small = main.getByRole('cell', { name: 'kicsi (klein)' });
  expect(await langOf(small.getByText('kicsi'))).toBe('hu');
  expect(await langOf(small.getByText('(klein)'))).toBe('de');

  // What a lesson leads to: the card is German, a story Hungarian and English, and a page that is not translated English.
  const cards = main.getByRole('region', { name: 'So geht’s weiter' });
  await expect(cards.getByRole('heading', { level: 3 })).toHaveText(['Lesen', 'Schlag nach', 'Üben']);
  expect(await langOf(cards.getByText('Eine kurze Fragerunde'))).toBe('de');
  expect(await cards.getByRole('link').first().locator('span').evaluateAll((all) => all.map((el) => el.lang))).toEqual(['hu', 'en']);
  expect(await langOf(cards.getByRole('link').last().locator('span').first())).toBe('en');

  await page.goto('/assess/a1-assessment');
  const checkpoint = (n: number) => page.locator(`[data-exercise-id="a1-assessment-q${n}"]`);
  expect(await langOf(checkpoint(2).getByText('a ház'))).toBe('hu');
  expect(await langOf(checkpoint(2).getByText('(im Haus)'))).toBe('de');
  expect(await langOf(checkpoint(1).getByText('„ß“ in „Fuß“'))).toBe('de');

  // In English for want of a translation, with controls that are in German.
  await page.goto('/learn/a2-modal-verbs');
  const modal = (n: number) => page.locator(`[data-exercise-id="a2-modal-verbs-ex${n}"]`);
  expect(await langOf(modal(1).getByText('means:'))).toBe('en');
  expect(await langOf(modal(1).getByText('I can swim.'))).toBe('en');
  expect(await langOf(modal(2).getByText('Holnap'))).toBe('hu');
  expect(await langOf(modal(2).getByText('(I have to work tomorrow.)'))).toBe('en');
  expect(await langOf(modal(2).locator('option', { hasText: 'dolgozom' }))).toBe('hu');
  expect(await langOf(modal(2).getByRole('combobox', { name: 'auswählen' }))).toBe('de');
  expect(await langOf(main.getByText('stays the same for every'))).toBe('en');
  await page.goto('/grammar/vowel-harmony');
  expect(await langOf(main.getByRole('heading', { level: 1 }))).toBe('en');
  expect(await langOf(main.getByRole('button', { name: 'Drucken' }))).toBe('de');

  await page.goto('/dictionary/nincsilyenszo');
  await expect(note(page)).toContainText('Diese Seite ist noch nicht übersetzt.');
  expect(await langOf(page.getByText('We have no page for'))).toBe('en');
});

test('an exercise whose English has changed is in English, all of it, and says so', { tag: '@a11y' }, async ({ page }) => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const ID = 'a1-family-ex1';
  const { payload } = (await db.query('SELECT payload FROM exercises WHERE id = $1', [ID])).rows[0];
  try {
    await db.query('UPDATE exercises SET payload = $2 WHERE id = $1', [ID, JSON.stringify({ ...payload, hint: 'A new hint.' })]);
    await page.goto('/learn/a1-family');
    await choose(page, 'Deutsch');
    const changed = page.locator(`[data-exercise-id="${ID}"]`);
    await expect(changed.getByTestId('in-english')).toContainText('Noch nicht übersetzt: auf Englisch.');
    await expect(page.getByRole('main').getByTestId('in-english').locator('visible=true')).toHaveCount(1); // only there
    expect(await langOf(changed.getByText('is your…'))).toBe('en');
    expect(await langOf(changed.getByRole('button', { name: 'younger sister' }).getByText('younger sister'))).toBe('en');
    expect(await langOf(changed.getByText('Noch nicht übersetzt'))).toBe('de');
    expect(await langOf(page.locator('[data-exercise-id="a1-family-ex2"]').getByText('Meine Mutter ist', { exact: false }))).toBe('de');
    await shots(page, 'Z05', 'exercise-in-english', changed);
    await expectNoA11yViolations(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('main').getByTestId('in-english').locator('visible=true')).toHaveCount(1);
  } finally {
    await db.query('UPDATE exercises SET payload = $2 WHERE id = $1', [ID, JSON.stringify(payload)]);
    await db.end();
  }
});

test('a visitor who suggests a correction is told in German that this needs an account', async ({ page }) => {
  await page.goto('/learn/a1-family');
  await choose(page, 'Deutsch');
  await waitForHydration(page);
  await page.getByRole('button', { name: 'Korrektur oder Verbesserung vorschlagen' }).click();
  await page.getByRole('textbox', { name: 'Was stimmt nicht' }).fill('x');
  await page.getByRole('button', { name: 'Senden' }).click();
  await expect(page.getByRole('alert').getByText('Du bist nicht angemeldet.')).toBeVisible();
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

test('a tab from before the language was changed shows a page and its controls in one language, and says so', async ({ page, context }) => {
  await page.goto('/learn');
  await waitForHydration(page);
  const other = await context.newPage();
  await other.goto('/learn');
  await choose(other, 'Deutsch');

  await page.evaluate(() => ((window as unknown as { same: boolean }).same = true));
  await page.getByRole('main').getByRole('link', { name: 'Greetings' }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Begrüßungen und Höflichkeitsformeln');
  await expect(note(page)).toContainText(MACHINE);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('main').getByRole('button', { name: 'Drucken' })).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('Lernen');

  await choose(other, 'English');
  await page.getByRole('banner').getByRole('link', { name: 'Lernen' }).or(page.getByRole('navigation').getByRole('link', { name: 'Lernen' })).filter({ visible: true }).first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Curriculum');
  await expect(note(page)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('banner')).toContainText('Learn');
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true); // never loaded again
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

  test('a session goes on in the language chosen now, also with the choice switched off', async ({ page }) => {
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-language-${crypto.randomUUID()}@example.com` });
    await page.goto('/');
    await choose(page, 'Deutsch');
    await page.getByRole('link', { name: 'Starten' }).click();
    await expect(page.getByTestId('session-bar')).toContainText('Lektion: Das ungarische Alphabet und seine Laute, die Erklärung und Übungen 1 bis');
    const session = await page.evaluate(() => sessionStorage.getItem('lh.session')!);
    await page.goto('/');
    await choose(page, 'English');
    await expect(page.getByRole('link', { name: 'Carry on' })).toBeVisible();
    await expect(page.getByTestId('step-lesson')).toContainText('Lesson: The Hungarian alphabet & sounds, the explanation and exercises 1 to');
    await choose(page, 'Deutsch');
    await expect(page.getByTestId('step-lesson')).toContainText('Lektion: Das ungarische Alphabet');

    const { url, app } = await startApp({ PUBLIC_FEATURES: '' });
    try {
      await page.goto(url);
      await page.evaluate((s) => sessionStorage.setItem('lh.session', s), session);
      await page.reload();
      await expect(page.getByRole('link', { name: 'Carry on' })).toBeVisible();
      await expect(page.getByTestId('step-lesson')).toContainText('Lesson: The Hungarian alphabet & sounds, the explanation and exercises 1 to');
    } finally {
      app.kill();
    }
  });

  test('an explanation is asked for in German, about the exercise as it was shown', async ({ page }) => {
    await page.goto(LESSON);
    await choose(page, 'Deutsch');
    await exercise(page, 1).getByRole('button', { name: 'wie deutsches „ß“' }).click();
    await exercise(page, 1).getByRole('button', { name: 'Erklär mir das' }).click();
    const panel = exercise(page, 1).getByTestId('explanation');
    // The test's tutor gives back what it was asked, and the language it was to answer in.
    await expect(panel).toContainText('Expected answer: wie deutsches „sch“');
    await expect(panel).toContainText('any meanings in German.');
    await expect(panel).toContainText('Explain in German');
  });

  test('an explanation is in the language of the exercise on the page, not in one chosen since in another tab', async ({ page, context }) => {
    await page.goto(LESSON);
    await choose(page, 'English');
    await exercise(page, 1).getByRole('button', { name: "like English 's'" }).click();
    const other = await context.newPage();
    await other.goto('/learn');
    await choose(other, 'Deutsch');
    await exercise(page, 1).getByRole('button', { name: 'Explain this' }).click();
    const panel = exercise(page, 1).getByTestId('explanation');
    await expect(panel).toContainText("Expected answer: like English 'sh'");
    await expect(panel).toContainText('Explain in English');
  });

  test('a session begun in English is sent no German, and has it once German is chosen', async ({ page }) => {
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-language-${crypto.randomUUID()}@example.com` });
    const res = await page.goto('/');
    expect(await res!.text()).not.toContain('Das ungarische Alphabet');
    await waitForHydration(page);
    await page.getByRole('link', { name: 'Start' }).click();
    await expect(page.getByTestId('session-bar')).toContainText('Lesson: The Hungarian alphabet & sounds, the explanation');
    await choose(page, 'Deutsch'); // on the step's page
    await expect(page.getByTestId('session-bar')).toContainText('Lektion: Das ungarische Alphabet und seine Laute, die Erklärung');
    await page.goto('/');
    await expect(page.getByTestId('step-lesson')).toContainText('Lektion: Das ungarische Alphabet');
  });

  test('the feedback form of a page in English is marked as German', async ({ page }) => {
    for (const path of ['/grammar/vowel-harmony', '/read/story-reader-test']) {
      await page.goto(path);
      await choose(page, 'Deutsch');
      await waitForHydration(page);
      const main = page.getByRole('main');
      const open = main.getByRole('button', { name: 'Korrektur oder Verbesserung vorschlagen' });
      expect(await langOf(open), path).toBe('de');
      await open.click();
      expect(await langOf(main.getByRole('button', { name: 'Senden', exact: true })), path).toBe('de');
      await choose(page, 'English');
    }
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
