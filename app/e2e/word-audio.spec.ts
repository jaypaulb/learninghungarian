import pg from 'pg';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { expectWithinBudget } from './helpers/perf';
import { testAudio } from './helpers/by-ear';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-word-audio-${crypto.randomUUID()}@example.com` } });

// The clips themselves are not needed: nothing is played.
const HEADWORD = 'commons/00000000000000000000';
const SENTENCE = 'n/00000000000000000000';

// Words and a sentence of this run's own, removed again: no other test's data is touched. `WITH` has a
// recording and a certain example, `WITHOUT` has neither.
const letters = () => [...crypto.getRandomValues(new Uint8Array(8))].map((n) => 'abdegklmnoprst'[n % 14]).join('');
const WITH = `próba${letters()}`;
const WITHOUT = `néma${letters()}`;

async function withDb(run: (db: pg.Client) => Promise<unknown>) {
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  try {
    await run(db);
  } finally {
    await db.end();
  }
}

test.beforeAll(() =>
  withDb(async (db) => {
    // `source_url` 'x': what a killed run leaves is removed by that.
    const word = async (lemma: string) => {
      const { rows } = await db.query(
        `INSERT INTO dict_entries (lemma, lemma_plain, pos, glosses, glosses_text, source_url)
         VALUES ($1, $1, 'noun', '["test word"]', 'test word', 'x') RETURNING id`,
        [lemma]
      );
      await db.query("INSERT INTO dict_forms (form, form_plain, entry_id, tags, raw_tags) VALUES ($1, $1, $2, '{nominative,sg}', '{}')", [lemma, rows[0].id]);
      return rows[0].id as number;
    };
    const id = await word(WITH);
    await word(WITHOUT);
    await db.query(
      `INSERT INTO dict_audio (entry_id, audio_id, source, author, licence, source_url)
       VALUES ($1, $2, 'commons', 'Test Speaker', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:Test.ogg')`,
      [id, HEADWORD]
    );
    const sentence = await db.query(
      `INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url, level, audio_id)
       VALUES ($1, 'A test.', 'e2e-audio', $2, 'Test Writer', 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/',
         '2', 'Test Translator', 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/', 'A1', $3) RETURNING id`,
      [`Ez ${WITH}.`, WITH, SENTENCE]
    );
    await db.query('INSERT INTO sentence_lemmas (sentence_id, entry_id, certain) VALUES ($1, $2, true)', [sentence.rows[0].id, id]);
  })
);

test.afterAll(() =>
  withDb(async (db) => {
    await db.query("DELETE FROM sentences WHERE source = 'e2e-audio' AND source_id = $1", [WITH]);
    // Takes their forms, clips and links with them.
    await db.query('DELETE FROM dict_entries WHERE lemma = ANY($1)', [[WITH, WITHOUT]]);
  })
);

test('a tapped word plays its recording and its example, each with its credit', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(`/dictionary/${encodeURIComponent(WITH)}`);
  // The word in its own example.
  const word = page.getByTestId('example').locator('[data-at]').getByText(WITH, { exact: true });
  await word.click();
  const popover = page.getByTestId('word-popover');

  await expect(popover.getByRole('button', { name: `play: Hear ${WITH}` })).toBeVisible();
  await expect(popover.locator(`audio[src="/audio/${HEADWORD}.mp3"]`)).toHaveCount(1);
  const credit = popover.getByTestId('recording-credit').first();
  await expect(credit).toHaveText('Recording: Test Speaker, CC BY-SA 3.0');
  await expect(credit.getByRole('link', { name: 'CC BY-SA 3.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/3.0/');

  const example = popover.getByTestId('example').first();
  await expect(example.getByRole('button', { name: 'play: Hear the example' })).toBeVisible();
  await expect(example.locator(`audio[src="/audio/${SENTENCE}.mp3"]`)).toHaveCount(1);
  await expect(example).toContainText('Tatoeba');

  await expectNoA11yViolations(page);
  // A change of width closes the popover: open it again, and wait for the fade-in.
  await shots(page, 'W12', 'popover', word, async () => {
    if (await popover.count()) await page.keyboard.press('Escape');
    await word.click();
    await expect(credit).toBeVisible();
    await expect(popover).toBeInViewport();
  });
});

test('a word’s page plays the headword and the first example', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(`/dictionary/${encodeURIComponent(WITH)}`);
  const section = page.getByTestId('word-section').first();
  await expect(section.getByRole('button', { name: `play: Hear ${WITH}` })).toBeVisible();
  await expect(section.locator(`audio[src="/audio/${HEADWORD}.mp3"]`)).toHaveCount(1);
  await expect(section.getByTestId('recording-credit')).toHaveText('Recording: Test Speaker, CC BY-SA 3.0');
  const first = section.getByTestId('example').first();
  await expect(first.locator(`audio[src="/audio/${SENTENCE}.mp3"]`)).toHaveCount(1);
  await expect(section.getByRole('button', { name: 'play: Hear the example' })).toHaveCount(1);
  await expectNoA11yViolations(page);
  await shots(page, 'W12', 'word-page');
  await expectWithinBudget(page);
});

test('starting one clip stops the one that is playing', async ({ page }) => {
  await testAudio(page);
  await page.goto(`/dictionary/${encodeURIComponent(WITH)}`);
  const section = page.getByTestId('word-section').first();
  const headword = section.locator(`audio[src="/audio/${HEADWORD}.mp3"]`);
  await headword.evaluate((a: HTMLAudioElement) => (a.loop = true)); // so that it cannot just end
  await section.getByRole('button', { name: `play: Hear ${WITH}` }).click();
  await expect(headword).toHaveJSProperty('paused', false);
  await section.getByRole('button', { name: 'play: Hear the example' }).click();
  await expect(headword).toHaveJSProperty('paused', true);
});

test('a word without audio shows no button on its page', async ({ page }) => {
  await page.goto(`/dictionary/${encodeURIComponent(WITHOUT)}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(WITHOUT);
  await expect(page.getByTestId('word-section').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Hear/ })).toHaveCount(0);
  await expect(page.locator('audio')).toHaveCount(0);
});
