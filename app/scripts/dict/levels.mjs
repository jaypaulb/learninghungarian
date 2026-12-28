// The level word lists (content/wordlists/): reading them, and copying levels.tsv onto the dictionary.
// Plain JS, shared by the dictionary and content importers, the builder and the app.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const SOURCES = ['course', 'theme', 'frequency'];
export const HEADER = 'lemma\tpos\trank\tlevel\tsource';

/** The rows of levels.tsv. Lines starting with # are comments. Throws on anything malformed. */
export function parseLevels(/** @type {string} */ text) {
  const [header, ...lines] = text.split('\n').filter((l) => l && !l.startsWith('#'));
  if (header !== HEADER) throw new Error(`levels.tsv: the header must be "${HEADER.replaceAll('\t', ' ')}"`);
  return lines.map((line) => {
    const [lemma, pos, rank, level, source, ...rest] = line.split('\t');
    if (!lemma || !LEVELS.includes(level) || !SOURCES.includes(source) || !/^\d*$/.test(rank) || rest.length) {
      throw new Error(`levels.tsv: bad line "${line}"`);
    }
    return { lemma, pos, rank: rank ? Number(rank) : null, level, source };
  });
}

/** Every theme list: `word<TAB>English meaning` per line. */
export function readThemes(/** @type {string} */ dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((file) => {
      if (!file.endsWith('.txt')) throw new Error(`${join(dir, file)}: theme lists are .txt files`);
      const seen = new Set();
      return readFileSync(join(dir, file), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [word, english, ...rest] = line.split('\t');
          if (!word?.trim() || !english?.trim() || rest.length || seen.has(word)) {
            throw new Error(`${join(dir, file)}: bad or repeated line "${line}"`);
          }
          seen.add(word);
          return { word, english, theme: file.slice(0, -4) };
        });
    });
}

/**
 * Makes freq_rank and level of the dictionary say what these rows say, inside the caller's
 * transaction. Words the file does not name lose both.
 * @param {import('pg').ClientBase} client
 * @param {ReturnType<typeof parseLevels>} rows
 */
export async function applyLevels(client, rows) {
  if (!rows.length) throw new Error('levels.tsv has no rows: ranks and levels were left as they are.');
  const json = JSON.stringify(rows);
  const table = 'jsonb_to_recordset($1) AS l(lemma text, pos text, rank int, level text)';
  await client.query(
    `UPDATE dict_entries e SET freq_rank = l.rank, level = l.level FROM ${table}
     WHERE e.lemma = l.lemma AND e.pos = l.pos AND (e.freq_rank, e.level) IS DISTINCT FROM (l.rank, l.level)`,
    [json]
  );
  await client.query(
    `UPDATE dict_entries e SET freq_rank = NULL, level = NULL
     WHERE (e.freq_rank IS NOT NULL OR e.level IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM ${table} WHERE l.lemma = e.lemma AND l.pos = e.pos)`,
    [json]
  );
}

export const LEVELS_FILE = new URL('../../content/wordlists/levels.tsv', import.meta.url);
export const readLevelsFile = () => parseLevels(readFileSync(LEVELS_FILE, 'utf8'));
