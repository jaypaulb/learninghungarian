// The level word lists (content/wordlists/): reading them, and copying levels.tsv onto the dictionary.
// Plain JS, shared by the dictionary and content importers, the builder and the app.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const SOURCES = ['course', 'theme', 'frequency'];
export const HEADER = 'lemma\tpos\trank\tlevel\tsource';

/** The rows of levels.tsv; `level` is null for a word that is only ranked. Lines starting with # are comments. Throws on anything malformed. */
export function parseLevels(/** @type {string} */ text) {
  const [header, ...lines] = text.split('\n').filter((l) => l && !l.startsWith('#'));
  if (header !== HEADER) throw new Error(`levels.tsv: the header must be "${HEADER.replaceAll('\t', ' ')}"`);
  return lines.map((line) => {
    const [lemma, pos, rank, level, source, ...rest] = line.split('\t');
    if (!lemma || (level !== '' && !LEVELS.includes(level)) || !SOURCES.includes(source) || !/^\d*$/.test(rank) || rest.length) {
      throw new Error(`levels.tsv: bad line "${line}"`);
    }
    return { lemma, pos, rank: rank ? Number(rank) : null, level: level || null, source };
  });
}

/** `word<TAB>English meaning` per line, no word twice. */
export function readWordList(/** @type {string} */ path) {
  const seen = new Set();
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((line) => {
      const [word, english, ...rest] = line.split('\t');
      if (!word?.trim() || !english?.trim() || rest.length || seen.has(word)) {
        throw new Error(`${path}: bad or repeated line "${line}"`);
      }
      seen.add(word);
      return { word, english };
    });
}

/**
 * The reviewed lists about words the source calls vulgar, offensive or derogatory: `excluded` ones
 * get a rank but no level, `kept` ones have only a secondary rude sense.
 */
export function readLabelledLists(/** @type {string} */ dir) {
  const words = (/** @type {string} */ name) => {
    const path = join(dir, name);
    return new Set(existsSync(path) ? readWordList(path).map((w) => w.word) : []);
  };
  const excluded = words('excluded.tsv');
  const kept = words('kept.tsv');
  const both = [...excluded].filter((w) => kept.has(w));
  if (both.length) throw new Error(`${dir}: both excluded and kept: ${both.join(', ')}`);
  return { excluded, kept };
}

/** Every theme list: `word<TAB>English meaning` per line. */
export function readThemes(/** @type {string} */ dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((file) => {
      if (!file.endsWith('.txt')) throw new Error(`${join(dir, file)}: theme lists are .txt files`);
      return readWordList(join(dir, file)).map((w) => ({ ...w, theme: file.slice(0, -4) }));
    });
}

/**
 * Makes freq_rank and level of the dictionary say what these rows say, inside the caller's
 * transaction. Retired words, and words the file does not name, lose both.
 * @param {import('pg').ClientBase} client
 * @param {ReturnType<typeof parseLevels>} rows
 */
export async function applyLevels(client, rows) {
  if (!rows.length) throw new Error('levels.tsv has no rows: ranks and levels were left as they are.');
  const json = JSON.stringify(rows);
  const table = 'jsonb_to_recordset($1) AS l(lemma text, pos text, rank int, level text)';
  await client.query(
    `UPDATE dict_entries e SET freq_rank = l.rank, level = l.level FROM ${table}
     WHERE e.lemma = l.lemma AND e.pos = l.pos AND e.retired_at IS NULL AND (e.freq_rank, e.level) IS DISTINCT FROM (l.rank, l.level)`,
    [json]
  );
  await client.query(
    `UPDATE dict_entries e SET freq_rank = NULL, level = NULL
     WHERE (e.freq_rank IS NOT NULL OR e.level IS NOT NULL)
       AND (e.retired_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM ${table} WHERE l.lemma = e.lemma AND l.pos = e.pos))`,
    [json]
  );
}

export const LEVELS_FILE = new URL('../../content/wordlists/levels.tsv', import.meta.url);
export const readLevelsFile = () => parseLevels(readFileSync(LEVELS_FILE, 'utf8'));

/** @typedef {{ lemma: string, pos: string, gloss: string }} Entry */

// Parts of speech that are not words of running text; used only where a spelling has nothing else.
const NOT_WORDS = new Set(['character', 'symbol', 'punct', 'suffix', 'prefix', 'infix', 'interfix', 'circumfix', 'abbrev']);
const STOP = new Set(['to', 'a', 'an', 'the', 'of', 'or', 'be', 'before', 'also', 'i', 'you', 'it']);

/** Words only, unless there is nothing else under this spelling. */
export const words = (/** @type {Entry[]} */ list) => {
  const found = list.filter((e) => !NOT_WORDS.has(e.pos));
  return found.length ? found : list;
};

/** Of homographs, those whose meaning shares a word with `english`; all of them if none does. */
export function byMeaning(/** @type {Entry[]} */ entries, /** @type {string} */ english) {
  const found = words(entries);
  const want = (english.replace(/\(.*?\)/g, ' ').toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !STOP.has(w));
  const matching = found.filter((e) => want.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(e.gloss)));
  return matching.length ? matching : found;
}
