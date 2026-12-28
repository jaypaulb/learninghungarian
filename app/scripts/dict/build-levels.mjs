// Ranks the dictionary's words by frequency and writes content/wordlists/levels.tsv (CC BY-SA 4.0).
// Needs the full dictionary and the language service (scripts/dev-setup.sh --with-nlp --with-dictionary):
//   npm run dict:levels [-- --frequency <hu_50k.txt>]
// How a level is assigned: docs/word-engine/README.md.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import pg from 'pg';
import { takeImportTurn } from '../import-lock.mjs';
import { contentTypes } from '../content-types.mjs';
import { readLines } from './import-kaikki.mjs';
import { HEADER, LEVELS, LEVELS_FILE, applyLevels, parseLevels, readLabelledLists, readThemes } from './levels.mjs';

// Pinned, so that a rebuild gives the same list.
const URL_50K =
  'https://raw.githubusercontent.com/hermitdave/FrequencyWords/525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/hu/hu_50k.txt';
const RANK_LIMITS = [600, 1500, 3000, 5000]; // the last rank of A1, A2, B1, B2
const BATCH = 500;
// Parts of speech that are not words of running text; used only where a spelling has nothing else.
const LABELS = ['vulgar', 'offensive', 'derogatory', 'slur'];
const NOT_WORDS = new Set(['character', 'symbol', 'punct', 'suffix', 'prefix', 'infix', 'interfix', 'circumfix', 'abbrev']);
export const UD_POS = /** @type {Record<string, string[]>} */ ({
  NOUN: ['noun'], PROPN: ['name'], VERB: ['verb'], AUX: ['verb'], ADJ: ['adj'], ADV: ['adv'],
  PRON: ['pron'], DET: ['article', 'det', 'pron'], ADP: ['postp'], CCONJ: ['conj'], SCONJ: ['conj'],
  NUM: ['num'], INTJ: ['intj'], PART: ['particle']
});
const POS_ORDER = ['verb', 'noun', 'adj', 'adv', 'pron', 'conj', 'num', 'article', 'det', 'postp', 'particle', 'intj', 'name'];
const STOP = new Set(['to', 'a', 'an', 'the', 'of', 'or', 'be', 'before', 'also', 'i', 'you', 'it']);

/** @typedef {{ lemma: string, pos: string, gloss: string }} Entry */

/** Words only, unless there is nothing else under this spelling. */
const words = (/** @type {Entry[]} */ list) => {
  const found = list.filter((e) => !NOT_WORDS.has(e.pos));
  return found.length ? found : list;
};

/**
 * The entry that the count of a surface form belongs to, or null.
 * @param {Entry[]} candidates every entry this spelling is a form of
 * @param {{ lemma: string, pos: string } | undefined} analysis of the bare form, needed when there are several
 */
export function pickEntry(candidates, analysis) {
  let found = words(candidates);
  if (found.length < 2) return found[0] ?? null;
  if (new Set(found.map((e) => e.lemma)).size > 1) {
    found = found.filter((e) => e.lemma.toLowerCase() === analysis?.lemma.toLowerCase());
  }
  const wanted = UD_POS[analysis?.pos ?? ''] ?? [];
  const score = (/** @type {Entry} */ e) =>
    (wanted.includes(e.pos) ? wanted.indexOf(e.pos) : 100) * 100 + (POS_ORDER.indexOf(e.pos) + 1 || 99);
  return found.sort((a, b) => score(a) - score(b))[0] ?? null;
}

/** Of homographs, those whose meaning shares a word with `english`; all of them if none does. */
export function byMeaning(/** @type {Entry[]} */ entries, /** @type {string} */ english) {
  const found = words(entries);
  const want = (english.replace(/\(.*?\)/g, ' ').toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => !STOP.has(w));
  const matching = found.filter((e) => want.some((w) => new RegExp(`\\b${w}\\b`, 'i').test(e.gloss)));
  return matching.length ? matching : found;
}

export function levelOfRank(/** @type {number} */ rank) {
  return LEVELS[RANK_LIMITS.findIndex((limit) => rank <= limit)];
}

/** `word count` per line. */
function readFrequency(/** @type {string} */ text) {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [form, count] = line.split(' ');
      return { form, count: Number(count) };
    });
}

/** The course's `vocab:` items with the level of the first lesson that has each, easiest first. */
export function courseVocab(/** @type {string} */ contentDir) {
  const course = contentTypes.find((t) => t.name === 'course');
  const { lessons } = /** @type {any} */ (course).discover(contentDir, { includeDrafts: false });
  /** @type {Map<string, { front: string, english: string, level: string }>} */
  const found = new Map();
  for (const level of LEVELS) {
    for (const lesson of lessons.filter((/** @type {any} */ l) => l.file.startsWith(join(contentDir, level) + '/'))) {
      for (const item of lesson.srsItems) {
        if (!item.id.startsWith('vocab:') || !item.payload.front) continue;
        const front = item.payload.front.replace(/[?!.…]+$/g, '').trim();
        if (!found.has(front)) found.set(front, { front, english: item.payload.back ?? '', level });
      }
    }
  }
  return [...found.values()];
}

/** Spellings with a sense the source labels as unsuitable. The importer does not keep the labels. */
async function labelledWords(/** @type {string} */ path, /** @type {string} */ revision) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (!revision.endsWith(`sha256:${hash.digest('hex').slice(0, 16)}`)) {
    throw new Error(`${path} is not the file the dictionary was imported from (${revision}): give it with --dictionary.`);
  }
  const found = new Set();
  const input = createReadStream(path);
  for await (const line of readLines(path.endsWith('.gz') ? input.pipe(createGunzip()) : input)) {
    if (!LABELS.some((label) => line.includes(`"${label}"`))) continue;
    const d = JSON.parse(line);
    if (d.lang_code === 'hu' && d.senses?.some((/** @type {any} */ s) => s.tags?.some((/** @type {string} */ t) => LABELS.includes(t)))) {
      found.add(d.word);
    }
  }
  return found;
}

/** The levelled spellings that carry a label and are on neither reviewed list. */
export function unreviewed(
  /** @type {Iterable<string>} */ levelled,
  /** @type {Set<string>} */ labelled,
  /** @type {{ excluded: Set<string>, kept: Set<string> }} */ { excluded, kept }
) {
  return [...new Set(levelled)].filter((w) => labelled.has(w) && !excluded.has(w) && !kept.has(w)).sort();
}

/** Lemma and part of speech of each bare form, asked in batches (the service runs one analysis at a time). */
async function analyseForms(/** @type {string} */ base, /** @type {string[]} */ forms) {
  /** @type {Map<string, { lemma: string, pos: string }>} */
  const result = new Map();
  for (let i = 0; i < forms.length; i += BATCH) {
    const batch = forms.slice(i, i + BATCH);
    let text = '';
    const starts = new Map();
    for (const form of batch) {
      starts.set([...text].length, form); // the service counts code points
      text += `${form}\n\n`;
    }
    const res = await fetch(`${base}/analyze`, {
      method: 'POST',
      signal: AbortSignal.timeout(120_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text })
    });
    if (!res.ok) throw new Error(`language service: HTTP ${res.status}`);
    for (const sentence of (await res.json()).sentences) {
      for (const t of sentence.tokens) if (starts.get(t.start) === t.text) result.set(t.text, t);
    }
    process.stdout.write(`\r  analysed ${Math.min(i + BATCH, forms.length)} of ${forms.length} ambiguous forms`);
  }
  process.stdout.write('\n');
  return result;
}

async function main() {
  const { values } = parseArgs({ options: { frequency: { type: 'string' }, dictionary: { type: 'string' } } });
  const nlp = process.env.NLP_BASE_URL;
  if (!process.env.DATABASE_URL || !nlp) {
    throw new Error('DATABASE_URL and NLP_BASE_URL must be set: scripts/dev-setup.sh --with-nlp --with-dictionary');
  }
  let file = values.frequency;
  if (!file) {
    file = join(homedir(), '.cache/magyarul/hu_50k-frequency.txt');
    if (!existsSync(file)) {
      const res = await fetch(URL_50K);
      if (!res.ok) throw new Error(`${URL_50K}: HTTP ${res.status}`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, await res.text());
    }
  }
  const source = readFileSync(file, 'utf8');
  const frequency = readFrequency(source);
  const themes = readThemes('content/wordlists/themes');
  const course = courseVocab('content');
  const lists = readLabelledLists('content/wordlists');

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const meta = (await client.query("SELECT revision, entries FROM dict_meta WHERE source = 'wiktionary-hu'")).rows[0];
    if (!(meta?.entries > 20_000)) throw new Error('Import the full dictionary first: scripts/dev-setup.sh --with-dictionary');

    const dictionary = values.dictionary ?? join(homedir(), '.cache/magyarul/raw-wiktextract-data.jsonl.gz');
    const labelled = await labelledWords(dictionary, meta.revision);

    // Every spelling we have to look up, with the entries it can be.
    const spellings = [...new Set([...frequency.map((f) => f.form), ...[...themes.map((t) => t.word), ...course.map((c) => c.front)].flatMap((w) => [w, w.toLowerCase()])])];
    const lookup = async (/** @type {string} */ sql) => {
      /** @type {Map<string, Entry[]>} */
      const map = new Map();
      const { rows } = await client.query(sql, [spellings]);
      for (const { spelling, glosses, ...entry } of rows) {
        map.set(spelling, [...(map.get(spelling) ?? []), { ...entry, gloss: glosses.join('; ') }]);
      }
      return map;
    };
    const asLemma = await lookup(
      `SELECT e.lemma AS spelling, e.lemma, e.pos, e.glosses FROM dict_entries e
       WHERE e.lemma = ANY($1) AND e.retired_at IS NULL ORDER BY e.pos`
    );
    const asForm = await lookup(
      `SELECT DISTINCT f.form AS spelling, e.lemma, e.pos, e.glosses FROM dict_forms f
       JOIN dict_entries e ON e.id = f.entry_id
       WHERE f.form = ANY($1) AND NOT f.uncertain AND e.retired_at IS NULL ORDER BY 1, 2, 3`
    );
    const candidates = (/** @type {string} */ s) =>
      [...new Map([...(asLemma.get(s) ?? []), ...(asForm.get(s) ?? [])].map((e) => [`${e.lemma}\t${e.pos}`, e])).values()];

    // Rank.
    const ambiguous = frequency.filter((f) => words(candidates(f.form)).length > 1).map((f) => f.form);
    const analyses = await analyseForms(nlp, ambiguous);
    /** @type {Map<string, number>} `lemma<TAB>pos` -> count */
    const counts = new Map();
    let total = 0;
    let assigned = 0;
    let unknown = 0;
    let unresolved = 0;
    for (const { form, count } of frequency) {
      total += count;
      const found = candidates(form);
      const entry = pickEntry(found, analyses.get(form));
      if (entry) {
        assigned += count;
        const key = `${entry.lemma}\t${entry.pos}`;
        counts.set(key, (counts.get(key) ?? 0) + count);
      } else if (found.length) unresolved += count;
      else unknown += count;
    }
    const ranks = new Map(
      [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([key], i) => [key, i + 1])
    );

    // Level: the lowest of course, theme and rank; on a tie the first of those names the source.
    /** @type {Map<string, { level: string, source: string }>} */
    const levels = new Map();
    const give = (/** @type {string} */ key, /** @type {string} */ level, /** @type {string} */ from) => {
      const now = levels.get(key);
      if (!now || LEVELS.indexOf(level) < LEVELS.indexOf(now.level)) levels.set(key, { level, source: from });
    };
    /** The entries a taught or listed word stands for: its own, else those it is a form of. */
    const meant = (/** @type {string} */ word, /** @type {string} */ english) => {
      for (const s of [word, word.toLowerCase()]) {
        const own = asLemma.get(s) ?? asForm.get(s);
        if (own) return byMeaning(own, english);
      }
      return [];
    };
    const missing = [];
    for (const { front, english, level } of course) {
      const found = meant(front, english);
      if (!found.length) missing.push(front);
      for (const e of found) give(`${e.lemma}\t${e.pos}`, level, 'course');
    }
    for (const { word, english } of themes) {
      const found = meant(word, english);
      // Listed words the dictionary lacks stay in the list, so that stories may use them.
      if (!found.length) give(`${word}\t`, 'A1', 'theme');
      for (const e of found) give(`${e.lemma}\t${e.pos}`, 'A1', 'theme');
    }
    for (const [key, rank] of ranks) {
      const level = levelOfRank(rank);
      if (level) give(key, level, 'frequency');
    }

    const spelling = (/** @type {string} */ key) => key.split('\t')[0];
    const unlisted = unreviewed([...levels.keys()].map(spelling), labelled, lists);
    if (unlisted.length) {
      throw new Error(
        `The dictionary calls these words vulgar, offensive or derogatory. Put each on content/wordlists/excluded.tsv ` +
          `or kept.tsv: ${unlisted.join(', ')}`
      );
    }
    // A row for every ranked word, so that its rank is kept where it has no level.
    const rows = [...new Set([...ranks.keys(), ...levels.keys()])]
      .map((key) => {
        const given = lists.excluded.has(spelling(key)) ? undefined : levels.get(key);
        return { key, rank: ranks.get(key) ?? null, level: given?.level ?? '', source: given?.source ?? 'frequency' };
      })
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || (a.key < b.key ? -1 : 1));
    const tsv = [
      '# Level word lists of Magyarul: an estimate, not an official list. Built by `npm run dict:levels`; do not edit.',
      '# Licence CC BY-SA 4.0. From FrequencyWords (https://github.com/hermitdave/FrequencyWords, CC BY-SA 4.0),',
      '# Wiktionary via kaikki.org (CC BY-SA), the Magyarul course and its theme lists.',
      `# Dictionary ${meta.revision}; frequency file sha256:${createHash('sha256').update(source).digest('hex').slice(0, 16)}.`,
      HEADER,
      ...rows.map((r) => `${r.key}\t${r.rank ?? ''}\t${r.level}\t${r.source}`)
    ].join('\n');
    writeFileSync(LEVELS_FILE, `${tsv}\n`);

    await takeImportTurn(client);
    await client.query('BEGIN');
    await applyLevels(client, parseLevels(tsv));
    await client.query('COMMIT');

    const share = (/** @type {number} */ n) => `${((100 * n) / total).toFixed(2)}%`;
    console.log(
      `Assigned ${share(assigned)} of the frequency file's total count to a dictionary word ` +
        `(${share(unknown)} not in the dictionary, ${share(unresolved)} ambiguous and unresolved); ${ranks.size} words ranked.`
    );
    console.log(`Course words with no dictionary entry (${missing.length}): ${missing.join(', ')}`);
    console.log(`Theme words with no dictionary entry: ${rows.filter((r) => r.key.endsWith('\t')).map((r) => r.key.trim()).join(', ')}`);
    console.log(`Wrote ${rows.length} rows, ${rows.filter((r) => !r.level).length} of them with a rank only.`);
    for (const level of LEVELS) {
      const at = rows.filter((r) => r.level === level);
      console.log(`  ${level}: ${at.length} (${['course', 'theme', 'frequency'].map((s) => `${s} ${at.filter((r) => r.source === s).length}`).join(', ')})`);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
