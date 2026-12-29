import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/test';
import { fixedDate, sameDay, now } from './helpers/fixed-date';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { startApp } from './helpers/app';
import { WITH_LANGUAGES } from './helpers/languages';
import { shots } from './helpers/screens';
import { dayOf, mondayOf, plusDays } from '../src/lib/habit/days';

// A new address for every test and run: the database keeps what earlier runs did.

test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-habit-${crypto.randomUUID()}@example.com` }));

sameDay('the goal bar, last week’s card and the progress page', async ({ page }) => {
  const lastWeek = `${plusDays(mondayOf(dayOf(now)), -1)}T12:00:00Z`;
  const answer = async (n: number, result: string, occurredAt?: string) =>
    expect((await page.request.post('/api/attempts', { data: { exerciseId: `a1-alphabet-ex${n}`, result, occurredAt } })).ok()).toBeTruthy();
  for (const n of [1, 2, 3, 4, 5]) await answer(n, 'correct', lastWeek);
  for (const n of [1, 2, 3]) await answer(n, 'correct');

  await page.goto('/');
  const goal = page.getByTestId('goal');
  await expect(goal).toContainText('Today: 3 of 10 minutes');
  await expect(goal.getByRole('progressbar')).toHaveAttribute('value', '3');
  await expect(goal.getByTestId('habit-line')).toContainText('of the last 7 days');
  const week = page.getByTestId('week-card');
  await expect(week).toContainText('Days active 1');
  await expect(week).toContainText('Minutes 5');
  await shots(page, 'X02', 'goal', goal);
  await shots(page, 'X02', 'week-card', week);
  // The grammar point's name follows the language, with the noun's capital letter in German.
  await expect(week).toContainText('practise sounds and spelling.');
  const { url, app } = await startApp({ ...fixedDate, ...WITH_LANGUAGES });
  try {
    await page.context().addCookies([{ name: 'lang', value: 'de', url }]);
    await page.goto(url);
    await expect(week).toContainText('Laute und Schreibung üben.');
  } finally {
    app.kill();
  }
  await page.context().clearCookies({ name: 'lang' });
  await page.goto('/');

  await goal.getByRole('link', { name: 'Your progress' }).click();
  await expect(page.getByTestId('progress-minutes-in-total')).toHaveText('8');
  await expect(page.getByTestId('progress-words-you-know')).toHaveText('0');
  await expect(page.getByTestId('progress-lessons')).toContainText('A1');
});

test('the goal is chosen on the account page', async ({ page }) => {
  await page.goto('/account');
  const habit = page.getByTestId('habit');
  await habit.getByLabel('Minutes a day').selectOption('20');
  await habit.getByRole('button', { name: 'Save the goal' }).click();
  await expect(habit.getByRole('status')).toHaveText('Saved: 20 minutes a day.');
  await page.goto('/');
  await expect(page.getByTestId('goal')).toContainText('of 20 minutes');
  await expect(page.getByTestId('habit-line')).toHaveCount(0); // nothing is said before there is something
  await expect(page.getByTestId('week-card')).toHaveCount(0);
});

test('the reminder downloads as a calendar file', async ({ page }) => {
  await page.goto('/account');
  await page.getByLabel('Time of day').fill('07:45');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add a daily study reminder to my calendar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('magyarul-reminder.ics');
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*DTSTART:\d{8}T074500\r\n[\s\S]*RRULE:FREQ=DAILY\r\n[\s\S]*END:VCALENDAR\r\n$/);
  expect(text).toContain(`URL:${new URL(page.url()).origin}/`);
  expect((await page.request.get('/account/reminder?time=25:00')).status()).toBe(400);
});

test('the statistics are the owner’s alone', async ({ page, context }) => {
  expect((await page.goto('/admin/stats'))?.status()).toBe(403);
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': ADMIN_EMAIL });
  await page.goto('/admin/stats');
  await expect(page.getByRole('heading', { name: 'Statistics' })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.locator('tbody tr')).toHaveCount(12);
  await expect(table).not.toContainText('@');
  // The columns say which days they measure.
  for (const days of ['7 to 13', '30 to 36']) await expect(table.getByRole('columnheader', { name: `Active again in days ${days}` })).toBeVisible();
  await shots(page, 'X02', 'admin-stats');
});

test('the progress page needs an account', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({});
  await page.goto('/progress');
  await expect(page).toHaveURL(/\/login$/);
});

test('Today, progress, account and statistics are accessible', { tag: '@a11y' }, async ({ page, context }) => {
  expect((await page.request.post('/api/attempts', { data: { exerciseId: 'a1-alphabet-ex1', result: 'correct' } })).ok()).toBeTruthy();
  for (const path of ['/', '/progress', '/account']) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': ADMIN_EMAIL });
  await page.goto('/admin/stats');
  await expectNoA11yViolations(page);
});
