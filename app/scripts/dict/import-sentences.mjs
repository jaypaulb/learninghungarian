// Seeds sentences and sentence_lemmas from the corpus of build-sentences.mjs (Tatoeba, CC BY 2.0 FR
// and CC0). Run by command, never at container start; import the dictionary first.
//   npm run dict:sentences:import -- --file <path.jsonl[.gz]> | --url <address> [--unless-full]
// Sentences keep their id across imports; one that left the corpus is deleted.
// Every pair needs an `ok` in content/wordlists/sentence-screening.tsv for its exact texts. A link stays
// certain only in the dictionary revision the corpus was built with.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import pg from 'pg';
import { takeImportTurn } from '../import-lock.mjs';
import { LEVELS } from './levels.mjs';
import { SCREENING_FILE, parseScreening, screenedOut } from './screen-sentences.mjs';
import { LICENCE_URLS, WHITE_SPACE } from './sentence-licences.mjs';

const FIELDS = ['hu', 'en', 'source', 'sourceId', 'author', 'licence', 'enSourceId', 'enAuthor', 'enLicence', 'level', 'sourceUrl', 'licenceUrl', 'enSourceUrl', 'enLicenceUrl', 'dictRevision'];
const FULL = 5000;
const NOT_BLANK = new RegExp(`[^${WHITE_SPACE}]`, 'u');

/** The rows of a corpus file. Throws unless every one carries its credit. */
export function parseSentences(/** @type {string} */ text) {
  const rows = text
    .split('\n')
    .filter(Boolean)
    .map((line, i) => {
      const row = JSON.parse(line);
      const missing = FIELDS.filter((f) => typeof row[f] !== 'string' || !NOT_BLANK.test(row[f]) || row[f] === '\\N');
      if (missing.length) throw new Error(`sentence ${i + 1}: missing ${missing.join(', ')}`);
      const licences = LICENCE_URLS[row.licence] === row.licenceUrl && LICENCE_URLS[row.enLicence] === row.enLicenceUrl && !!row.licenceUrl && !!row.enLicenceUrl;
      const words = Array.isArray(row.words) && row.words.length && row.words.every((/** @type {any} */ w) => w.lemma && w.pos && typeof w.certain === 'boolean');
      if (!licences || !words || !LEVELS.includes(row.level)) throw new Error(`sentence ${i + 1}: bad licence, level or words`);
      return row;
    });
  if (!rows.length) throw new Error('No sentences in the input: nothing was changed.');
  return rows;
}

const readScreening = () => parseScreening(readFileSync(SCREENING_FILE, 'utf8'));

/**
 * Inside the caller's transaction. Words the dictionary lacks are not linked. Throws, before any
 * change, if a pair was not judged `ok` as it stands.
 */
export async function importSentences(
  /** @type {import('pg').ClientBase} */ client,
  /** @type {any[]} */ rows,
  screening = readScreening()
) {
  const out = rows.filter((r) => screenedOut(r, screening));
  if (out.length) {
    throw new Error(
      `${out.length} of ${rows.length} sentences have no "ok" screening verdict for their texts ` +
        `(first: Tatoeba ${out[0].sourceId}): nothing was changed.`
    );
  }
  const dictionary = (await client.query("SELECT revision FROM dict_meta WHERE source = 'wiktionary-hu'")).rows[0]?.revision ?? null;
  const data = JSON.stringify(rows);
  const table = `jsonb_to_recordset($1) AS s(hu text, en text, source text, "sourceId" text, author text, licence text,
    "enSourceId" text, "enAuthor" text, "enLicence" text, "licenceUrl" text, "enLicenceUrl" text, level text, words jsonb, "dictRevision" text)`;
  await client.query(
    `INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url, level)
     SELECT hu, en, source, "sourceId", author, licence, "licenceUrl", "enSourceId", "enAuthor", "enLicence", "enLicenceUrl", level FROM ${table}
     ON CONFLICT (source, source_id) DO UPDATE SET hu = excluded.hu, en = excluded.en, author = excluded.author,
       licence = excluded.licence, licence_url = excluded.licence_url, en_licence_url = excluded.en_licence_url, en_source_id = excluded.en_source_id, en_author = excluded.en_author,
       en_licence = excluded.en_licence, level = excluded.level,
       -- a clip says one text: an edited sentence loses it until dict:audio runs again
       audio_id = CASE WHEN sentences.hu = excluded.hu THEN sentences.audio_id END`,
    [data]
  );
  // Only sources that are in the file: another source's sentences are left alone.
  await client.query(
    `DELETE FROM sentences x WHERE x.source IN (SELECT source FROM ${table})
       AND NOT EXISTS (SELECT 1 FROM ${table} WHERE s.source = x.source AND s."sourceId" = x.source_id)`,
    [data]
  );
  await client.query(
    `DELETE FROM sentence_lemmas l USING sentences x WHERE x.id = l.sentence_id AND x.source IN (SELECT source FROM ${table})`,
    [data]
  );
  const links = await client.query(
    `INSERT INTO sentence_lemmas (sentence_id, entry_id, certain)
     SELECT x.id, e.id, coalesce(bool_or(w.certain AND s."dictRevision" = $2), false) FROM ${table}
       JOIN sentences x ON x.source = s.source AND x.source_id = s."sourceId"
       CROSS JOIN jsonb_to_recordset(s.words) AS w(lemma text, pos text, certain boolean)
       JOIN dict_entries e ON e.lemma = w.lemma AND e.pos = w.pos AND e.retired_at IS NULL
     GROUP BY x.id, e.id`,
    [data, dictionary]
  );
  const downgraded = rows.reduce((n, r) => n + (r.dictRevision === dictionary ? 0 : r.words.filter((/** @type {any} */ w) => w.certain).length), 0);
  return { sentences: rows.length, links: links.rowCount, words: rows.reduce((n, r) => n + r.words.length, 0), downgraded };
}

async function main() {
  const { values } = parseArgs({
    options: { file: { type: 'string' }, url: { type: 'string' }, 'unless-full': { type: 'boolean' } }
  });
  const { file, url } = values;
  if (Boolean(file) === Boolean(url)) throw new Error('Give one of --file <path> or --url <address>.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  let data;
  if (file) data = readFileSync(file);
  else {
    const response = await fetch(/** @type {string} */ (url));
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
  }
  // By content, not name: fetch may already have unpacked it.
  const rows = parseSentences((data[0] === 0x1f && data[1] === 0x8b ? gunzipSync(data) : data).toString('utf8'));

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const have = (await client.query('SELECT count(*)::int AS n FROM sentences')).rows[0].n;
    if (values['unless-full'] && have > FULL) return console.log(`Sentences kept: ${have}.`);
    if (!(await client.query('SELECT 1 FROM dict_entries LIMIT 1')).rowCount) throw new Error('Import the dictionary first.');
    await takeImportTurn(client);
    await client.query('BEGIN');
    try {
      const stats = await importSentences(client, rows);
      await client.query('COMMIT');
      await client.query('ANALYZE sentences, sentence_lemmas');
      console.log(`Sentence import OK: ${stats.sentences} sentences, ${stats.links} of ${stats.words} word links found in the dictionary.`);
      if (stats.downgraded) console.log(`${stats.downgraded} certain links are suggestions only: the corpus was built with another dictionary revision.`);
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
