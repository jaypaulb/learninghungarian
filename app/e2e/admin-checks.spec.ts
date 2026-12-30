import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { shots } from './helpers/screens';

const as = (email: string) => ({ 'X-Forwarded-User': email });

async function sql(query: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(query, values)).rows;
  } finally {
    await client.end();
  }
}

test('only an administrator can open the checks', async ({ request }) => {
  expect((await request.get('/admin/checks')).status()).toBe(403);
  const learner = `e2e-checks-${crypto.randomUUID()}@example.com`;
  expect((await request.get('/admin/checks', { headers: as(learner) })).status()).toBe(403);
});

test('an administrator answers a check, changes the answer, and finds it after a reload', { tag: '@a11y' }, async ({ browser }) => {
  const id = `e2e-${crypto.randomUUID()}`;
  const tag = id.slice(4, 12);
  const question = `Does the first recording play? (test ${tag})`;
  const unsafe = `Switch the example area on? (test ${tag})`;
  // Before every other row, so that the pictures show these.
  await sql(
    `INSERT INTO owner_checks (id, section, position, question, detail, link) VALUES
       ($1, 'Try it yourself', -3, $2, E'Open the lesson and play the first recording.\\nIt takes a minute.', '/learn'),
       ($3, 'Try it yourself', -2, 'Is a second question shown under the same heading?', '', NULL),
       ($4, 'Decide', -1, $5, 'It stays off until you say Yes.', 'javascript:alert(1)')`,
    [id, question, `${id}-b`, `${id}-c`, unsafe]
  );
  const context = await browser.newContext({ extraHTTPHeaders: as(ADMIN_EMAIL) });
  try {
    const page = await context.newPage();
    await page.goto('/admin/checks');
    await waitForHydration(page);
    const row = page.getByTestId('check').filter({ hasText: question });
    await expect(row.getByRole('link', { name: 'Open it in a new tab' })).toHaveAttribute('href', '/learn');
    // Only a page of the site or an https address becomes a link.
    await expect(page.getByTestId('check').filter({ hasText: unsafe }).getByRole('link')).toHaveCount(0);
    await expect(row.getByTestId('check-answer')).toHaveCount(0);

    await row.getByRole('button', { name: 'Yes' }).click();
    await expect(row.getByTestId('check-answer')).toHaveText('You answered Yes.');
    await expect(row.getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true');

    await row.getByLabel('Note (optional)').fill('The second recording is quiet.');
    await row.getByRole('button', { name: 'No' }).click();
    await expect(row.getByTestId('check-answer')).toHaveText('You answered No.');
    await expect(page.getByTestId('checks-answered')).toHaveText(/^\d+ of \d+ answered$/);

    await page.reload();
    await waitForHydration(page);
    await expect(row.getByTestId('check-answer')).toHaveText('You answered No.');
    await expect(row.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true');
    await expect(row.getByLabel('Note (optional)')).toHaveValue('The second recording is quiet.');
    expect(await sql('SELECT answer, note, answered_at IS NOT NULL AS dated FROM owner_checks WHERE id = $1', [id])).toEqual([
      { answer: 'n', note: 'The second recording is quiet.', dated: true }
    ]);

    await shots(page, 'admin-checks', 'admin-checks');
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoA11yViolations(page);
    }
  } finally {
    await context.close();
    await sql('DELETE FROM owner_checks WHERE id LIKE $1', [`${id}%`]);
  }
});

test('an answer that is neither Yes nor No, or for a row that is not there, changes nothing', async ({ request, baseURL }) => {
  const id = `e2e-${crypto.randomUUID()}`;
  await sql(`INSERT INTO owner_checks (id, section, question) VALUES ($1, 'Decide', 'Is a wrong answer refused?')`, [id]);
  try {
    const send = (form: Record<string, string>) =>
      request.post('/admin/checks?/answer', { headers: { ...as(ADMIN_EMAIL), Origin: baseURL!, Accept: 'text/html' }, form });
    expect((await send({ id, answer: 'maybe' })).status()).toBe(400);
    expect((await send({ id: `${id}-none`, answer: 'y' })).status()).toBe(404);
    expect(await sql('SELECT answer FROM owner_checks WHERE id = $1', [id])).toEqual([{ answer: null }]);
  } finally {
    await sql('DELETE FROM owner_checks WHERE id = $1', [id]);
  }
});
