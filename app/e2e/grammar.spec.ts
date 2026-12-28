import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { rightAnswer } from './helpers/drill';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const TOPIC = '/grammar/inessive';
const TITLE = 'In something: -ban and -ben';

test.describe('signed in', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-grammar-${Date.now()}-${Math.random()}@example.com` } });

  test('a page is found, read, practised and leads to its lesson and back', async ({ page }) => {
    await page.goto('/grammar');
    await page.getByLabel('Search by title').fill('zzz');
    await expect(page.getByRole('status')).toHaveText('0 pages found');
    await page.getByLabel('Search by title').fill('BEN');
    await page.getByRole('link', { name: TITLE }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
    await expect(page.getByRole('cell', { name: 'szobában' })).toBeVisible();
    // Every Hungarian cell and example says so to a screen reader, the ones without audio too.
    await expect(page.locator('main table [lang="hu"]')).toHaveText(
      ['ház', 'házban', 'bolt', 'boltban', 'szoba', 'szobában', 'kert', 'kertben', 'étterem', 'étteremben']
    );
    await expect(page.locator('main p[lang="hu"]').first()).toHaveText('A kulcs a táskámban van.');
    await expect(page.getByRole('button', { name: 'Hear szobában' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Hear it spoken' })).toHaveCount(3);
    await expect(page.locator('head title')).toHaveCount(1);
    await expect(page.locator('meta[name="description"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

    for (let n = 1; n <= 5; n++) {
      await expect(page.getByTestId('round-progress')).toHaveText(`${n} of 5`);
      await page.getByLabel('answer').fill(await rightAnswer(page));
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: /Next|See your score/ }).click();
    }
    await expect(page.getByTestId('round-result')).toContainText('5 of 5 right first time');
    await expect.poll(async () => (await (await page.request.get('/account/export')).json()).attemptLog.length).toBe(5);

    await page.getByRole('button', { name: /Suggest a correction/ }).click();
    await page.getByLabel(/What's wrong/).fill('A test suggestion.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('feedback-sent')).toBeVisible();
    const { feedback } = await (await page.request.get('/account/export')).json();
    expect(feedback).toEqual([expect.objectContaining({ message: 'About the grammar page /grammar/inessive: A test suggestion.' })]);

    await page.getByRole('region', { name: 'Taught in' }).getByRole('link').click();
    await page.waitForURL('**/learn/a2-location-cases');
    await page.getByTestId('grammar-links').getByRole('link', { name: TITLE }).click();
    await expect(page).toHaveURL(new RegExp(`${TOPIC}$`));
  });

});

test('a visitor reads and practises a page, within budget', async ({ page }) => {
  await page.goto('/grammar');
  await expectWithinBudget(page);
  await page.goto(TOPIC);
  await expectWithinBudget(page);
  await expect(page.getByText('your answers are not kept')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' }).last()).toBeVisible();
  await page.getByLabel('answer').fill(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('feedback')).toContainText('Correct!');
});

test('every form of every table is on screen at every width, with a button to touch', async ({ page }) => {
  await page.goto('/grammar');
  const paths = await page.locator('main a[href^="/grammar/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  expect(paths.length).toBeGreaterThan(8);
  for (const path of paths) {
    await page.goto(path);
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const seen = await page.locator('main table').evaluateAll((tables) =>
        tables.map((table) => ({
          hidden: table.parentElement!.scrollWidth - table.parentElement!.clientWidth,
          smallest: Math.min(
            ...[...table.querySelectorAll('button')].flatMap((b) => {
              const area = getComputedStyle(b, '::after');
              return [parseFloat(area.width), parseFloat(area.height)];
            })
          )
        }))
      );
      for (const { hidden, smallest } of seen) {
        expect(hidden, `${path} at ${width}: px to scroll`).toBeLessThanOrEqual(0);
        expect(smallest, `${path} at ${width}: the smallest button`).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test('a wide table becomes cards, and stays a table that names the person of each form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/grammar/past-tense');
  const row = page.getByRole('table').getByRole('row').filter({ hasText: 'olvasott' });
  await expect(row.getByRole('cell')).toHaveCount(8);
  await expect(row.getByRole('cell', { name: 'he, she' })).toContainText('olvasott');
  await expect(row.getByRole('button', { name: 'Hear olvasott' })).toBeVisible();
  // One that fits is a table as before, with its header.
  await page.goto(TOPIC);
  await expect(page.getByRole('columnheader')).toHaveText(['Word', 'Meaning', 'With -ban or -ben']);
});

test('a line never breaks after the hyphen of an ending, and the text is unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, text] of [
    ['/grammar/in-or-on', '-ban and -on go with back words, -ben with front words.'],
    ['/learn/a1-vowel-harmony', 'in the house — in the garden (same suffix, harmonised: -ban/-ben)']
  ]) {
    await page.goto(path);
    const paragraph = page.locator('main p').filter({ hasText: text });
    await expect(paragraph).toHaveCount(1);
    const lines = await paragraph.evaluate((p) => {
      const found: number[] = [];
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        for (const m of walk.currentNode.textContent!.matchAll(/(?<!\p{L})-\p{L}+/gu)) {
          const range = document.createRange();
          range.setStart(walk.currentNode, m.index);
          range.setEnd(walk.currentNode, m.index + m[0].length);
          found.push(range.getClientRects().length);
        }
      }
      return found;
    });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((n) => n === 1), path).toBe(true);
  }
});

test('a link whose title has endings shows its spaces', async ({ page }) => {
  for (const path of ['/grammar', '/grammar/in-or-on', '/learn/a2-location-cases']) {
    await page.goto(path);
    const links = await page
      .locator('main a[href^="/grammar/"]')
      .evaluateAll((all) => all.map((a) => ({ seen: (a as HTMLElement).innerText, written: a.textContent!.trim() })));
    expect(links.some(({ written }) => / -\p{L}/u.test(written)), path).toBe(true);
    for (const { seen, written } of links) expect(seen, path).toBe(written);
  }
});

test('the pages are in the sitemap, and an unknown one is not found', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('/grammar</loc>');
  expect(xml).toContain(`${TOPIC}</loc>`);
  expect((await request.get('/grammar/nope')).status()).toBe(404);
});

test('switched off, nothing of the guide is reachable or listed', async ({ page }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'practice' });
  try {
    for (const path of ['/grammar', TOPIC]) expect((await page.request.get(`${url}${path}`)).status(), path).toBe(404);
    expect(await (await page.request.get(`${url}/sitemap.xml`)).text()).not.toContain('/grammar');
    await page.goto(`${url}/learn/a2-location-cases`);
    await expect(page.locator('a[href^="/grammar"]')).toHaveCount(0);
  } finally {
    app.kill();
  }
});

test('the grammar pages are accessible on a phone and a desktop', { tag: '@a11y' }, async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/grammar');
    await expectNoA11yViolations(page);
    await page.goto(TOPIC);
    await expectNoA11yViolations(page);
    await page.goto('/grammar/past-tense');
    await expectNoA11yViolations(page);
  }
});

test('screenshots', async ({ page }) => {
  await page.goto('/grammar');
  await shots(page, 'P10', 'index');
  await page.goto(TOPIC);
  await shots(page, 'P10', 'topic');
  await shots(page, 'P10', 'practise', page.getByTestId('round-progress'));
  await page.goto('/learn/a2-location-cases');
  await shots(page, 'P10', 'lesson-link');
  for (const topic of ['past-tense', 'possessive-endings']) {
    await page.goto(`/grammar/${topic}`);
    await shots(page, 'P11', `${topic}-table`, page.locator('main table'));
  }
  await page.goto('/grammar/in-or-on');
  await shots(page, 'P11', 'endings-unbroken', page.locator('main p', { hasText: 'Vowel harmony usually picks' }));
  await shots(page, 'P12', 'related-links', page.getByRole('region', { name: 'Related' }));
  await page.goto('/learn/a1-vowel-harmony');
  await shots(page, 'P11', 'lesson-table', page.locator('main table').first());
});
