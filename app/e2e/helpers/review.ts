import pg from 'pg';

// Answering this grammar exercise creates a text card that can never become a sentence gap.
export const FLIP_EXERCISE = 'a1-nouns-articles-ex1';

/** The house example in the sentence fixture is a suggestion on some dictionary imports. */
export async function houseExampleIsCertain() {
  const db = new pg.Client(process.env.DATABASE_URL);
  await db.connect();
  try {
    const { rows } = await db.query(
      `SELECT bool_or(l.certain) AS certain FROM sentence_lemmas l JOIN dict_entries e ON e.id = l.entry_id
       WHERE e.lemma = 'ház' AND e.pos = 'noun' AND e.retired_at IS NULL`
    );
    return rows[0].certain;
  } finally {
    await db.end();
  }
}
