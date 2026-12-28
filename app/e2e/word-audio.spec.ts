import pg from 'pg';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';
import { expectWithinBudget } from './helpers/perf';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-word-audio-${crypto.randomUUID()}@example.com` } });

// The clips themselves are not needed: nothing is played.
const HEADWORD = 'commons/00000000000000000000';
const SENTENCE = 'n/00000000000000000000';

// `kert` (garden) gets a recording and a certain example of the test's own: no sentence of the sample
// is certain. `alma` (apple) has neither clip.
test.beforeAll(async () => {
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  try {
    const { rows } = await db.query("SELECT id FROM dict_entries WHERE lemma = 'kert' AND pos = 'noun'");
    await db.query(
      `INSERT INTO dict_audio (entry_id, audio_id, source, author, licence, source_url)
       VALUES ($1, $2, 'commons', 'Test Speaker', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:Test.ogg')
       ON CONFLICT (entry_id) DO UPDATE SET audio_id = excluded.audio_id, source = excluded.source,
         author = excluded.author, licence = excluded.licence, source_url = excluded.source_url`,
      [rows[0].id, HEADWORD]
    );
    const sentence = await db.query(
      `INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url, level, audio_id)
       VALUES ('A kert szép.', 'The garden is beautiful.', 'e2e-audio', '1', 'Test Writer', 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/',
         '2', 'Test Translator', 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/', 'A1', $1)
       ON CONFLICT (source, source_id) DO UPDATE SET audio_id = excluded.audio_id RETURNING id`,
      [SENTENCE]
    );
    await db.query('INSERT INTO sentence_lemmas (sentence_id, entry_id, certain) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [sentence.rows[0].id, rows[0].id]);
    await db.query("DELETE FROM dict_audio WHERE entry_id IN (SELECT id FROM dict_entries WHERE lemma = 'alma')");
    await db.query(
      "UPDATE sentences SET audio_id = NULL WHERE id IN (SELECT l.sentence_id FROM sentence_lemmas l JOIN dict_entries e ON e.id = l.entry_id WHERE e.lemma = 'alma')"
    );
  } finally {
    await db.end();
  }
});

test('a tapped word plays its recording and its example, each with its credit', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const word = page.locator('[data-at]').getByText('kertben', { exact: true }).first();
  await word.click();
  const popover = page.getByTestId('word-popover');

  await expect(popover.getByRole('button', { name: 'play: Hear kert' })).toBeVisible();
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
  await page.goto(`/dictionary/${encodeURIComponent('kert')}`);
  const section = page.getByTestId('word-section').first();
  await expect(section.getByRole('button', { name: 'play: Hear kert' })).toBeVisible();
  await expect(section.locator(`audio[src="/audio/${HEADWORD}.mp3"]`)).toHaveCount(1);
  await expect(section.getByTestId('recording-credit')).toHaveText('Recording: Test Speaker, CC BY-SA 3.0');
  const first = section.getByTestId('example').first();
  await expect(first.locator(`audio[src="/audio/${SENTENCE}.mp3"]`)).toHaveCount(1);
  await expect(section.getByRole('button', { name: 'play: Hear the example' })).toHaveCount(1);
  await expectNoA11yViolations(page);
  await shots(page, 'W12', 'word-page');
  await expectWithinBudget(page);
});

test('a word without audio shows no button on its page', async ({ page }) => {
  await page.goto('/dictionary/alma');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('alma');
  await expect(page.getByTestId('word-section').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Hear/ })).toHaveCount(0);
  await expect(page.locator('audio')).toHaveCount(0);
});
