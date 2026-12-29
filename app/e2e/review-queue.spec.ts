import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

const email = () => `e2e-review-${crypto.randomUUID()}@example.com`;
const as = (who: string) => ({ 'X-Forwarded-User': who });

const PAGES = ['/review-queue', '/admin/reviews', '/admin/reviewers'];

test('a learner and a visitor get nothing: not the page, not the data, not a write', async ({ request }) => {
  for (const headers of [as(email()), {}]) {
    expect((await request.get('/review-queue?kind=usual', { headers })).status()).toBe(403);
    expect(await (await request.get('/review-queue/__data.json?kind=usual', { headers })).text()).toContain('"status":403');
    expect((await request.post('/review-queue?/review&kind=usual', {
      headers: { ...headers, Accept: 'text/html' },
      form: { item: '1', verdict: 'Other order', state: '0.0' }
    })).status()).toBe(403);
    for (const path of PAGES) {
      expect((await request.get(path, { headers })).status(), path).toBe(403);
      const data = await (await request.get(`${path}/__data.json`, { headers })).text();
      expect(data, path).toContain('"status":403');
    }
    for (const path of ['/review-queue?/review', '/admin/reviewers?/grant', '/admin/reviewers?/remove', '/admin/reviews?/again', '/admin/reviews?/settle', '/review-queue?/undo']) {
      const res = await request.post(path, {
        headers: { ...headers, Accept: 'text/html' },
        form: { item: '1', verdict: 'ok', email: headers['X-Forwarded-User'] ?? email(), id: '1' }
      });
      expect(res.status(), path).toBe(403);
    }
  }
});

test.describe('a reviewer on a phone', () => {
  const reviewer = email();
  test.use({ extraHTTPHeaders: as(reviewer), viewport: { width: 390, height: 844 } });

  // Five sentences of the test's own, first in the queue: an answer uses a sentence up for good, and two
  // of the content can have the same text. One run at a time, as the queue is the same for everyone.
  const QUEUE = ['Kérek egy kávét és két almát.', 'Ez a kávé nagyon finom!', 'Három kávét kérek.', 'Ez nagyon drága!', 'Köszönöm szépen!'];
  const db = new pg.Client(process.env.DATABASE_URL);
  const removeOurs = () => db.query("DELETE FROM review_items WHERE owner_id = 'e2e-review-queue'"); // their answers go with them
  test.beforeAll(async () => {
    await db.connect();
    await db.query("SELECT pg_advisory_lock(hashtext('e2e-review-queue'))"); // until the connection ends
    await removeOurs(); // what a killed run left
    for (const hu of QUEUE) {
      await db.query(
        "INSERT INTO review_items (kind, owner_id, ref, level, hu, content_hash) VALUES ('story', 'e2e-review-queue', $1, 'A0', $1, $2)",
        [hu, crypto.randomUUID()]
      );
    }
  });
  test.afterAll(async () => {
    await removeOurs();
    await db.end();
  });

  test('confirms two sentences and corrects one', async ({ page, browser }) => {
    expect((await page.goto('/review-queue'))!.status()).toBe(403);

    const admin = await browser.newContext({ extraHTTPHeaders: as(ADMIN_EMAIL) });
    const ap = await admin.newPage();
    await ap.goto('/admin/reviewers');
    await waitForHydration(ap);
    await ap.getByLabel('Email address of the account').fill(reviewer);
    await ap.getByRole('button', { name: 'Make reviewer' }).click();
    await expect(ap.getByTestId('reviewer').filter({ hasText: reviewer })).toBeVisible();

    await page.goto('/more');
    await page.getByRole('link', { name: /Review queue/ }).click();
    await expect(page.getByTestId('review-item')).toBeVisible();
    // The total survives midnight. The page counts only confirmations made today in Hungary.
    const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Budapest' });
    let seen = day();
    const checkCount = async (total: number) => {
      const { rows } = await db.query(
        `SELECT created_at FROM content_reviews WHERE reviewer_id = (SELECT id FROM users WHERE email = $1)
         AND verdict = 'ok' AND dismissed_at IS NULL`,
        [reviewer]
      );
      expect(rows).toHaveLength(total);
      const today = day();
      if (today !== seen) {
        await page.reload();
        await waitForHydration(page);
        seen = today;
      }
      const count = rows.filter((r) => r.created_at.toLocaleDateString('en-CA', { timeZone: 'Europe/Budapest' }) === today).length;
      await expect(page.getByTestId('today').locator('strong')).toHaveText(String(count));
    };
    await checkCount(0);
    await shots(page, 'R05', 'queue');

    await page.getByRole('link', { name: 'Usual forms only' }).click();
    await expect(page.getByRole('button', { name: 'Right order' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Both equally usual' })).toBeVisible();
    await expectNoA11yViolations(page);
    await shots(page, '347', 'usual-forms');
    const pair = await page.getByTestId('hu').innerText();
    await page.getByRole('link', { name: /skip/ }).click();
    await expect(page.getByTestId('hu')).not.toHaveText(pair);
    await expect(page).toHaveURL(/kind=usual/);
    await page.getByRole('button', { name: 'Other order' }).click();
    await expect(page.getByText(/your last answer/)).toContainText('Other order');
    await page.getByRole('button', { name: /undo/ }).click();
    await expect(page.getByTestId('last')).toHaveCount(0);
    await page.getByRole('link', { name: 'Everything' }).click();

    const sentence = page.getByTestId('hu');
    await expect(sentence).toHaveText(QUEUE[0]);
    const one = await sentence.innerText();
    await page.getByRole('button', { name: /^Jó/ }).click();
    await expect(sentence).not.toHaveText(one);
    await checkCount(1);
    await shots(page, 'R05', 'confirmed');
    const two = await sentence.innerText();
    await page.getByRole('button', { name: /^Jó/ }).click();
    await expect(sentence).not.toHaveText(two);
    await checkCount(2);

    const three = await sentence.innerText();
    await page.getByText('Javítás kell').click();
    await page.getByRole('button', { name: /^Mentés/ }).click();
    await expect(page.getByRole('alert')).toContainText('Write the corrected sentence or a note');
    const note = `e2e note ${crypto.randomUUID()}`;
    await page.getByLabel(/Note/).fill(note);
    await expectNoA11yViolations(page);
    await shots(page, 'R05', 'correcting', page.getByRole('button', { name: /^Mentés/ }));
    await page.getByRole('button', { name: /^Mentés/ }).click();
    await expect(sentence).not.toHaveText(three);

    // Undone, the sentence is unanswered again.
    await page.getByRole('button', { name: /^Jó/ }).click();
    await expect(page.getByTestId('last')).not.toHaveText(three);
    await checkCount(3);
    await expect(sentence).not.toHaveText(await page.getByTestId('last').innerText());
    await shots(page, 'R05', 'undo', page.getByRole('button', { name: /Visszavonás/ }));
    await page.getByRole('button', { name: /Visszavonás/ }).click();
    await expect(page.getByTestId('last')).toHaveText(three);
    await checkCount(2);

    const four = await sentence.innerText();
    await page.getByRole('link', { name: /skip/ }).click();
    await expect(sentence).not.toHaveText(four);

    await ap.goto('/admin/reviews');
    await waitForHydration(ap);
    const flag = ap.getByTestId('flagged').filter({ hasText: note });
    await expect(flag).toContainText(three.split('\n')[0]);
    await expect(ap.getByTestId('coverage-total')).toBeVisible();
    await expectNoA11yViolations(ap);
    await shots(ap, 'R05', 'coverage');
    await shots(ap, 'R05', 'correction', flag);
    await flag.getByRole('button', { name: /Ask again/ }).click();
    await expect(flag).toHaveCount(0);

    // A confirmed sentence can be asked again too.
    await ap.getByRole('searchbox').fill(one.split('\n')[0]);
    await ap.getByRole('button', { name: 'Search' }).click();
    const confirmed = ap.getByTestId('answered').filter({ has: ap.getByText(one, { exact: true }) }).first();
    await shots(ap, 'R05', 'answered', confirmed);
    const before = await ap.getByTestId('answered').count();
    await confirmed.getByRole('button', { name: 'Ask again' }).click();
    await expect(ap).toHaveURL(/\/admin\/reviews$/);
    expect(before).toBeGreaterThan(0);

    // Taken away, the role is gone with the next request.
    await ap.goto('/admin/reviewers');
    await waitForHydration(ap);
    await ap.getByRole('button', { name: `Remove ${reviewer}` }).click();
    await expect(ap.getByTestId('reviewer').filter({ hasText: reviewer })).toHaveCount(0);
    expect((await page.request.get('/review-queue')).status()).toBe(403);
    await admin.close();
  });
});

test('the review pages are accessible', { tag: '@a11y' }, async ({ browser }) => {
  const admin = await browser.newContext({ extraHTTPHeaders: as(ADMIN_EMAIL) });
  const page = await admin.newPage();
  for (const path of PAGES) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  await admin.close();
});
