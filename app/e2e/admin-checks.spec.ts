import pg from 'pg';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { shots } from './helpers/screens';

const as = (email: string) => ({ 'X-Forwarded-User': email });
const learner = () => `e2e-checks-${crypto.randomUUID()}@example.com`;

async function sql(query: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(query, values)).rows;
  } finally {
    await client.end();
  }
}

const stored = (id: string) => sql('SELECT answer, note, answered_at IS NOT NULL AS dated FROM owner_checks WHERE id = $1', [id]);

test('only an administrator can open the checks', async ({ request }) => {
  expect((await request.get('/admin/checks')).status()).toBe(403);
  expect((await request.get('/admin/checks', { headers: as(learner()) })).status()).toBe(403);
});

test('an administrator answers a check, changes the answer, and finds it after a reload', { tag: '@a11y' }, async ({ browser }) => {
  const id = `e2e-${crypto.randomUUID()}`;
  const tag = id.slice(4, 12);
  const question = `Does the first recording play? (test ${tag})`;
  const second = `Is a second question shown under the same heading? (test ${tag})`;
  const unsafe = `Switch the example area on? (test ${tag})`;
  // Before every other row, so that the pictures show these.
  await sql(
    `INSERT INTO owner_checks (id, section, position, question, detail, link) VALUES
       ($1, 'Try it yourself', -3, $2, E'Open the lesson and play the first recording.\\nIt takes a minute.', '/learn'),
       ($3, 'Try it yourself', -2, $4, '', NULL),
       ($5, 'Decide', -1, $6, 'It stays off until you say Yes.', 'javascript:alert(1)')`,
    [id, question, `${id}-b`, second, `${id}-c`, unsafe]
  );
  const context = await browser.newContext({ extraHTTPHeaders: as(ADMIN_EMAIL) });
  try {
    const page = await context.newPage();
    await page.goto('/admin/checks');
    await waitForHydration(page);
    const rows = page.getByTestId('check');
    const row = rows.filter({ hasText: question });
    const yes = row.getByRole('button', { name: 'Yes' });
    const no = row.getByRole('button', { name: 'No' });
    const note = row.getByLabel('Note (optional)');

    // In the order of `position`, under the heading of their section.
    await expect(rows.nth(0)).toContainText(question);
    await expect(rows.nth(1)).toContainText(second);
    await expect(rows.nth(2)).toContainText(unsafe);
    expect((await page.getByRole('heading', { level: 2 }).allTextContents()).slice(0, 2)).toEqual(['Try it yourself', 'Decide']);
    await expect(row.getByRole('group', { name: question })).toBeVisible();
    await expect(row.getByRole('link', { name: 'Open it in a new tab' })).toHaveAttribute('href', '/learn');
    // Only a page of the site or an https address becomes a link.
    await expect(rows.nth(2).getByRole('link')).toHaveCount(0);
    await expect(row.getByTestId('check-answer')).toHaveText('');

    await yes.click();
    await expect(row.getByTestId('check-answer')).toHaveText('You answered Yes.');
    await expect(yes).toHaveAttribute('aria-pressed', 'true');
    await expect(yes).toBeFocused(); // not sent back to the top of the page

    await note.fill('The second recording is quiet.');
    await no.click();
    await expect(row.getByTestId('check-answer')).toHaveText('You answered No.');
    await expect(page.getByTestId('checks-answered')).toHaveText(/^\d+ of \d+ answered$/);

    // Enter in the note saves the note. It must not press Yes, the first button a reader sees.
    await note.fill('Quiet, and it ends early.');
    await note.press('Enter');
    await expect.poll(() => stored(id)).toEqual([{ answer: 'n', note: 'Quiet, and it ends early.', dated: true }]);
    await expect(row.getByTestId('check-answer')).toHaveText('You answered No.');

    await page.reload();
    await waitForHydration(page);
    await expect(row.getByTestId('check-answer')).toHaveText('You answered No.');
    await expect(no).toHaveAttribute('aria-pressed', 'true');
    await expect(note).toHaveValue('Quiet, and it ends early.');

    await shots(page, 'admin-checks', 'admin-checks');
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoA11yViolations(page);
    }

    // An answer that does not arrive says so in its row, and what is typed in the others stays.
    const unsaved = rows.nth(1).getByLabel('Note (optional)');
    await unsaved.fill('Typed and not sent yet.');
    await sql('DELETE FROM owner_checks WHERE id = $1', [`${id}-c`]);
    await rows.nth(2).getByRole('button', { name: 'Yes' }).click();
    await expect(rows.nth(2).getByRole('alert')).toContainText('Not saved');
    await expect(unsaved).toHaveValue('Typed and not sent yet.');
  } finally {
    await context.close();
    await sql('DELETE FROM owner_checks WHERE id LIKE $1', [`${id}%`]);
  }
});

test('a wrong answer, a row that is not there and anyone but an administrator change nothing', async ({ request, baseURL }) => {
  const id = `e2e-${crypto.randomUUID()}`;
  await sql(`INSERT INTO owner_checks (id, section, question) VALUES ($1, 'Decide', 'Is a wrong answer refused?')`, [id]);
  try {
    const send = (form: Record<string, string>, who = ADMIN_EMAIL) =>
      request.post('/admin/checks?/answer', { headers: { ...as(who), Origin: baseURL!, Accept: 'text/html' }, form });
    expect((await send({ id, answer: 'maybe' })).status()).toBe(400);
    expect((await send({ id: `${id}-none`, answer: 'y' })).status()).toBe(404);
    expect((await send({ id, answer: 'y', note: 'Not mine to answer.' }, learner())).status()).toBe(403);
    expect(await stored(id)).toEqual([{ answer: null, note: '', dated: false }]);
    // A note alone is taken, and it is not an answer.
    expect((await send({ id, answer: '', note: 'Asked the teacher first.' })).status()).toBe(200);
    expect(await stored(id)).toEqual([{ answer: null, note: 'Asked the teacher first.', dated: false }]);
  } finally {
    await sql('DELETE FROM owner_checks WHERE id = $1', [id]);
  }
});
