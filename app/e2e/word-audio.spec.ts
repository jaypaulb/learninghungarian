import pg from 'pg';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-word-audio-${crypto.randomUUID()}@example.com` } });

// The clips themselves are not needed: nothing is played.
const HEADWORD = 'commons/00000000000000000000';
const SENTENCE = 'n/00000000000000000000';

// `ház` (house) of the sample dictionary gets a recording, and its first sample sentence a clip.
test.beforeAll(async () => {
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  try {
    const { rows } = await db.query("SELECT id FROM dict_entries WHERE lemma = 'ház' AND pos = 'noun'");
    await db.query(
      `INSERT INTO dict_audio (entry_id, audio_id, source, author, licence, source_url)
       VALUES ($1, $2, 'commons', 'Test Speaker', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:Test.ogg')
       ON CONFLICT (entry_id) DO UPDATE SET audio_id = excluded.audio_id, source = excluded.source,
         author = excluded.author, licence = excluded.licence, source_url = excluded.source_url`,
      [rows[0].id, HEADWORD]
    );
    // The order of examplesFor.
    await db.query(
      `UPDATE sentences SET audio_id = $2 WHERE id = (SELECT s.id FROM sentences s JOIN sentence_lemmas l ON l.sentence_id = s.id
         WHERE l.entry_id = $1 AND l.certain ORDER BY s.level, length(s.hu), s.id LIMIT 1)`,
      [rows[0].id, SENTENCE]
    );
  } finally {
    await db.end();
  }
});

test('a tapped word plays its recording and its example, each with its credit', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const word = page.locator('[data-at]').getByText('házban', { exact: true }).first();
  await word.click();
  const popover = page.getByTestId('word-popover');

  await expect(popover.getByRole('button', { name: 'play: Hear ház' })).toBeVisible();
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
