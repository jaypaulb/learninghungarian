import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import pg from 'pg';
import { parse } from 'yaml';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { testAudio } from './helpers/by-ear';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const REAL = ['vowel-length', 'consonant-length', 'gy-ty-ny', 's-sz-zs-cs'].map((n) => parse(readFileSync(`content/drills/sounds-${n}.yaml`, 'utf8')));
/** A draft whose words no other drill has: only its clips are ever confirmed here. */
const FIXTURE = 'drill-sounds-smoke-test';
const CONFIRMED = ['f', 'f2', 'm2'];
const id = (word: string) => createHash('sha1').update(word).digest('hex').slice(0, 20);
const WORDS = Object.fromEntries(['mar', 'már', 'lep', 'lép', 'lövés', 'lövész'].map((w) => [id(w), w]));

// `mar` and `már`: three voices confirmed, one refused, the rest unanswered. `lep` and `lép`: two voices. The third pair: none.
test.beforeAll(async () => {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query(
    `INSERT INTO content_reviews (item_id, content_hash, hu, verdict)
     SELECT i.id, i.content_hash, i.hu, CASE WHEN split_part(i.ref, '/', 1) = 'm' THEN 'fix' ELSE 'ok' END FROM review_items i
     WHERE i.kind = 'audio' AND i.owner_id = $1 AND i.current
       AND (i.hu IN ('mar', 'már') AND split_part(i.ref, '/', 1) IN ('f', 'f2', 'm2', 'm') OR i.hu IN ('lep', 'lép') AND split_part(i.ref, '/', 1) IN ('f', 'f2'))
       AND NOT EXISTS (SELECT 1 FROM content_reviews c WHERE c.content_hash = i.content_hash)`,
    [FIXTURE]
  );
  await db.end();
});

/** The words of the clips on the page, each as [voice, word]. */
const clips = (page: Page) =>
  page.locator('[data-exercise-type] audio').evaluateAll((all) => all.map((a) => a.getAttribute('src')!.match(/\/audio\/([^/]+)\/([0-9a-f]+)\.mp3\?v=[0-9a-f]{12}$/)!.slice(1)));

async function answer(page: Page, right = true) {
  const words = (await clips(page)).map(([, clip]) => WORDS[clip]);
  const truth = words.length === 1 ? words[0] : words[0] === words[1] ? 'Same' : 'Different';
  const options = words.length === 1 ? ['mar', 'már'] : ['Same', 'Different'];
  const name = right ? truth : options.find((o) => o !== truth)!;
  await page.locator('[data-exercise-type]').getByRole('button', { name, exact: true }).click();
}

test('without confirmed clips the hub and the page say that native speakers are checking', async ({ page }) => {
  await page.goto('/practice');
  for (const { id: drill, title } of REAL) {
    const row = page.getByRole('listitem').filter({ has: page.locator(`a[href="/practice/${drill}"]`) });
    await expect(row, title).toContainText('Being checked by native speakers');
  }
  await expect(page.getByRole('listitem').filter({ has: page.locator('a[href="/practice/drill-inessive"]') })).not.toContainText('Being checked');
  for (const { id: drill, title } of REAL) {
    await page.goto(`/practice/${drill}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByTestId('checking')).toContainText('Being checked by native speakers');
    await expect(page.locator('audio, [data-exercise-type]')).toHaveCount(0);
  }
  await expectWithinBudget(page);
});

test('an answer to a real pair counts even while its clips are not confirmed, and to no other pair', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-sounds-${randomUUID()}@example.com` });
  const accountId = (await (await page.request.get('/account/export')).json()).user.id;
  const send = (ref: string) => page.request.post('/api/attempts', { data: { ref, result: 'correct', eventId: randomUUID(), accountId } });
  // The confirmation may have been withdrawn while the learner was in the round.
  for (const ref of [`drill:${REAL[0].id}:which:hat-hát-hat`, `drill:${FIXTURE}:which:lep-lép-lep`]) expect((await send(ref)).status(), ref).toBe(200);
  for (const ref of [`drill:${REAL[0].id}:which:lep-lép-lep`, `drill:${FIXTURE}:which:lep-lép-mar`]) expect((await send(ref)).status(), ref).toBe(404);
});

test('a round of 20 from one confirmed pair: both tasks, scored and recorded', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-sounds-${randomUUID()}@example.com` });
  await testAudio(page);
  const res = await page.goto(`/practice/${FIXTURE}`);
  expect(res!.headers()['cache-control']).toBe('private, no-store');
  for (let n = 1; n <= 20; n++) {
    await expect(page.getByTestId('round-progress')).toHaveText(`${n} of 20`);
    const play = page.getByRole('button', { name: /^play: / }).last();
    await play.click();
    await expect.poll(() => page.locator('[data-exercise-type] audio').last().evaluate((a: HTMLAudioElement) => a.played.length)).toBeGreaterThan(0);
    await answer(page, n !== 1);
    await expect(page.getByTestId('feedback')).toContainText(n === 1 ? 'Not quite' : 'Correct!');
    await page.getByRole('button', { name: /Next|See your score/ }).click();
  }
  await expect(page.getByTestId('round-result').getByRole('heading', { level: 2 })).toHaveText('19 of 20 right first time');
  const data = async () => (await page.request.get('/account/export')).json();
  await expect.poll(async () => (await data()).attemptLog.length).toBe(20);
  const { attemptLog, skills } = await data();
  expect([...new Set(attemptLog.map((a: { ref: string }) => a.ref.replace(`drill:${FIXTURE}:`, '')))].sort()).toEqual([
    'same:mar-már-different', 'same:mar-már-same', 'which:mar-már-mar', 'which:mar-már-már'
  ]);
  expect(skills).toEqual([expect.objectContaining({ tag: 'vowel-length' })]);
});

test('only confirmed clips are played, also for a visitor who chose the other voice', async ({ page }) => {
  // Choosing the male voice swaps /f/ for /m/ on the rest of the site, and here the /m/ clips were refused.
  await page.addInitScript(() => localStorage.setItem('voice', 'm'));
  await testAudio(page);
  const heard = new Set<string>();
  let before: string[] = [];
  await page.goto(`/practice/${FIXTURE}`);
  for (let n = 1; n <= 20; n++) {
    await expect(page.getByTestId('round-progress')).toHaveText(`${n} of 20`);
    const now = await clips(page);
    for (const [voice, clip] of now) {
      heard.add(voice);
      expect(['mar', 'már']).toContain(WORDS[clip]);
    }
    expect(now.map(String).filter((c) => before.includes(c))).toEqual([]);
    before = now.map(String);
    await answer(page);
    await page.getByRole('button', { name: /Next|See your score/ }).click();
  }
  expect([...heard].filter((voice) => !CONFIRMED.includes(voice))).toEqual([]);
});

test('a listener answers clips only, with a plain yes or no', async ({ browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL }, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/review-queue');
  await waitForHydration(page);
  await page.getByRole('link', { name: /sound clips only/ }).click();
  const item = page.getByTestId('review-item');
  await expect(item).toContainText('Jól hallható a különbség?');
  await expect(item).toContainText('not “');
  await expect(item.locator('audio')).toHaveAttribute('src', /\/audio\/[a-z0-9-]+\/[0-9a-f]{20}\.mp3\?v=[0-9a-f]{12}$/);
  await expectNoA11yViolations(page);
  await shots(page, 'P08', 'listener');
  const src = (await item.locator('audio').getAttribute('src'))!;
  await page.getByRole('button', { name: /^Nem/ }).click();
  await expect(item.locator('audio')).not.toHaveAttribute('src', src);
  await expect(page).toHaveURL(/kind=audio/);
  // Taken back, so that no real clip keeps an answer.
  await page.getByRole('button', { name: /Visszavonás/ }).click();
  await expect(item.locator('audio')).toHaveAttribute('src', src);

  await page.goto('/admin/reviews');
  await expect(page.getByTestId('coverage-audio')).toContainText('Sound clips');
  await expect(page.getByTestId('coverage-row').filter({ hasText: 'audio' })).toHaveCount(0);
  await expectNoA11yViolations(page);
  await shots(page, 'P08', 'coverage', page.getByTestId('coverage-audio'));
  await context.close();
});

test('the sound pairs are accessible, and pictured', { tag: '@a11y' }, async ({ page }) => {
  await testAudio(page);
  await page.goto('/practice');
  await expectNoA11yViolations(page);
  await shots(page, 'P08', 'hub-being-checked', page.locator(`a[href="/practice/${REAL[0].id}"]`));
  await page.goto(`/practice/${REAL[0].id}`);
  await expectNoA11yViolations(page);
  await shots(page, 'P08', 'drill-being-checked');
  for (const [count, name] of [[1, 'which'], [2, 'same']] as const) {
    await expect(async () => {
      await page.goto(`/practice/${FIXTURE}`);
      await expect(page.locator('[data-exercise-type] audio')).toHaveCount(count, { timeout: 100 });
    }).toPass();
    await expectNoA11yViolations(page);
    await answer(page);
    await expect(page.getByTestId('solution')).toBeVisible();
    await expectNoA11yViolations(page);
    await shots(page, 'P08', name);
  }
  await page.goto('/credits');
  await expect(page.getByRole('heading', { name: 'Recordings from Wikimedia Commons' })).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'P08', 'credits-recordings', page.getByRole('heading', { name: 'Recordings from Wikimedia Commons' }));
});
