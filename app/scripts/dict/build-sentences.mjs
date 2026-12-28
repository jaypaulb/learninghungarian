// Builds the example sentence corpus from Tatoeba's weekly exports (text CC BY 2.0 FR, some CC0),
// keeping each sentence's author and source id in both languages.
// Needs the full dictionary and the language service (scripts/dev-setup.sh --with-nlp --with-dictionary):
//   npm run dict:sentences [-- --out <corpus.jsonl.gz>] [--sample] [--unscreened]
// Only pairs that screen-sentences.mjs has judged `ok` are kept; --unscreened also takes the ones not
// yet judged, to make the file to screen next. Which word a link is certain for is the look-up's call.
// Downloads and cached analyses stay in ~/.cache/magyarul/tatoeba. Selection: docs/word-engine/README.md.
import { execFileSync } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import pg from 'pg';
import { createServer } from 'vite';
import { takeImportTurn } from '../import-lock.mjs';
import { checkSpelling } from '../qa-checks.mjs';
import { LICENCE_URLS, sentenceUrl } from './sentence-licences.mjs';
import { UD_POS } from './build-levels.mjs';
import { readLines } from './import-kaikki.mjs';
import { LEVELS, readLabelledLists, readLevelsFile } from './levels.mjs';
import { SCREENING_FILE, parseScreening, screenedOut } from './screen-sentences.mjs';

const BASE = 'https://downloads.tatoeba.org/exports';
const FILES = [
  'per_language/hun/hun_sentences_detailed.tsv.bz2',
  'per_language/eng/eng_sentences_detailed.tsv.bz2',
  'per_language/hun/hun-eng_links.tsv.bz2',
  'per_language/hun/hun_tags.tsv.bz2',
  'per_language/eng/eng_tags.tsv.bz2',
  'per_language/hun/hun_sentences_CC0.tsv.bz2',
  'per_language/eng/eng_sentences_CC0.tsv.bz2',
  'users_sentences.csv',
  'user_languages.tar.bz2'
];
/** Tags of sentences that are wrong, rude, dated or written as word games. */
const BAD_TAG =
  /vulgar|közönséges|sexual|offensive|swear|rude|slang|slur|@|ungrammatical|unnatural|incorrect|not a sentence|not really a sentence|free translation|old-fashioned|archaic|obsolete|dialect|eszperente|aszparanta|alliteration|wordplay|play on words|tongue|palindrome|pangram|not .*true|stereotype|blödsinn|comment on sentence/i;
export const MIN_WORDS = 3;
export const MAX_WORDS = 12;
export const PER_WORD = 5;
export const TOP_WORDS = 5000;
export const MAX_SENTENCES = 15_000;
const SAMPLE = 500;
const SAMPLE_FILE = new URL('./sample-sentences.jsonl', import.meta.url);
// The dictionary files a verbal prefix as `meg-`; in a sentence it may stand alone (`értem meg`).
const PREFIX_POS = new Set(['ADV', 'PART']);

/** The blocklist and the words excluded.tsv keeps out of the levels. */
export const readBlocklists = (/** @type {string} */ dir) => ({
  blocklist: new Set(
    readFileSync(join(dir, 'blocklist.txt'), 'utf8')
      .split('\n')
      .map((l) => l.trim().toLowerCase())
      .filter((l) => l && !l.startsWith('#'))
  ),
  excluded: readLabelledLists(dir).excluded
});

export const wordsOf = (/** @type {string} */ text) => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** Self-harm or a wish to die said without any blocklisted word. */
export const SELF_HARM =
  /\b(?:kill(?:s|ed|ing)?\s+(?:my|your|him|her|them|our)sel(?:f|ves)|(?:take|takes|took|taken|taking)\s+(?:my|your|his|her|their|our)\s+own\s+li(?:fe|ves)|(?:want|wants|wanted|wish to|would rather)\s+(?:to\s+)?die)\b/i;

/**
 * Levels belong to spellings, as in allowedLemmas (src/lib/server/dict/levels.ts): the lowest of the
 * word's parts of speech. (The list ranks the article `a` under the pronoun, so by entry it has none.)
 */
export function spellingLevels(/** @type {{ lemma: string, level: string | null }[]} */ rows) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const { lemma, level } of rows) {
    const now = found.get(lemma);
    if (level && (!now || LEVELS.indexOf(level) < LEVELS.indexOf(now))) found.set(lemma, level);
  }
  return found;
}

/** Why these spellings or dictionary forms may not be shown, or null. */
export function blocked(/** @type {string[]} */ words, /** @type {{ blocklist: Set<string>, excluded: Set<string> }} */ lists) {
  const lower = words.map((w) => w.toLowerCase());
  if (lower.some((w) => lists.excluded.has(w))) return 'a word on excluded.tsv';
  return lower.some((w) => lists.blocklist.has(w)) ? 'a word on the blocklist' : null;
}

/** Shape of a sentence worth showing: 3 to 12 words, a whole sentence, no digits, links or odd characters. */
export function wellFormed(/** @type {string} */ hu) {
  const count = hu.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
  return count >= MIN_WORDS && count <= MAX_WORDS && /^["„“'–-]?\p{Lu}.*[.!?]["”“']?$/u.test(hu) && !/\d|https?:|[@#<>{}|\\*_=]/.test(hu);
}

/**
 * The language service's reading of a token: the link stored as a suggestion where the look-up is not
 * certain.
 * @param {{ text: string, lemma: string, pos: string }} token
 * @param {{ lemma: string, pos: string, reliable: boolean }[]} readings every entry this spelling can be
 * @returns {{ lemma: string, pos: string } | 'prefix' | null} `prefix` is a detached verbal prefix.
 */
export function resolveToken(token, readings) {
  const words = readings.filter((r) => r.pos !== 'prefix');
  const lemma = token.lemma.toLowerCase();
  // A prefix standing alone, unless it is a word of its own here (`tovább`, further).
  const own = words.some((r) => UD_POS[token.pos]?.includes(r.pos) && r.lemma.toLowerCase() === lemma);
  if (!own && PREFIX_POS.has(token.pos) && readings.some((r) => r.pos === 'prefix')) return 'prefix';
  if (words.length === 1) return words[0].reliable ? { lemma: words[0].lemma, pos: words[0].pos } : null;
  // The service's part of speech, in UD_POS's order: `a` as a determiner is the article before the pronoun.
  const found = UD_POS[token.pos]
    ?.map((pos) => words.find((r) => r.reliable && r.pos === pos && r.lemma.toLowerCase() === lemma))
    .find(Boolean);
  return found ? { lemma: found.lemma, pos: found.pos } : null;
}

/** Ids of the sentences with a word the content checks' spelling rejects. */
export async function misspelt(
  /** @type {{ sourceId: string, hu: string }[]} */ pairs,
  /** @type {(words: string[]) => Promise<{ unknown: string[] }>} */ spell
) {
  const strings = pairs.map((p) => ({ text: p.hu, file: p.sourceId, at: 'hu', kind: /** @type {const} */ ('teaching') }));
  return new Set((await checkSpelling(strings, spell)).map((f) => f.file));
}

/** The level of a sentence's vocabulary: the highest among its words, null if one has none. Grammar is not graded. */
export function sentenceLevel(/** @type {(string | null | undefined)[]} */ levels) {
  if (!levels.length || levels.some((l) => !l)) return null;
  return LEVELS[Math.max(...levels.map((l) => LEVELS.indexOf(/** @type {string} */ (l))))];
}

/**
 * Up to PER_WORD sentences for each word, most frequent words first, one round at a time so that the
 * limit cuts fifth examples before first ones. Certain links count; a word with none gets suggestions.
 * @template {{ words: { lemma: string, pos: string, certain: boolean }[] }} T
 * @param {T[]} sentences best first
 * @param {string[]} words `lemma<TAB>pos`, most frequent first
 */
export function select(sentences, words, { perWord = PER_WORD, max = MAX_SENTENCES } = {}) {
  const wanted = new Set(words);
  /** @type {Map<string, T[]>[]} certain, suggested */
  const by = [new Map(), new Map()];
  for (const s of sentences) {
    for (const w of s.words) {
      const map = by[w.certain ? 0 : 1];
      const key = `${w.lemma}\t${w.pos}`;
      if (!wanted.has(key)) continue;
      const list = map.get(key);
      if (list) list.push(s);
      else map.set(key, [s]);
    }
  }
  /** @type {Set<T>} */
  const chosen = new Set();
  /** @type {Map<string, number>} chosen sentences that show this word */
  const have = new Map();
  for (let round = 1; round <= perWord; round++) {
    for (const key of words) {
      if (chosen.size >= max) return [...chosen];
      if ((have.get(key) ?? 0) >= round) continue;
      const certain = by[0].has(key);
      const next = by[certain ? 0 : 1].get(key)?.find((s) => !chosen.has(s));
      if (!next) continue;
      chosen.add(next);
      for (const w of next.words) {
        const k = `${w.lemma}\t${w.pos}`;
        if (w.certain || !by[0].has(k)) have.set(k, (have.get(k) ?? 0) + 1);
      }
    }
  }
  return [...chosen];
}

/** @returns {AsyncGenerator<string[]>} */
async function* tsv(/** @type {string} */ path) {
  for await (const line of readLines(createReadStream(path))) yield line.split('\t');
}

async function download(/** @type {string} */ dir) {
  mkdirSync(dir, { recursive: true });
  for (const file of FILES) {
    const name = file.split('/').pop() ?? file;
    const path = join(dir, name);
    if (!existsSync(path)) {
      console.log(`Fetching ${BASE}/${file}`);
      execFileSync('curl', ['-fsSL', '--retry', '3', '-R', '-o', `${path}.part`, `${BASE}/${file}`], { stdio: 'inherit' });
      renameSync(`${path}.part`, path);
    }
    if (name.endsWith('.tar.bz2')) execFileSync('tar', ['-xjf', path, '-C', dir]);
    else if (name.endsWith('.bz2')) execFileSync('bunzip2', ['-kf', path]);
  }
  return statSync(join(dir, 'hun_sentences_detailed.tsv.bz2')).mtime.toISOString().slice(0, 10);
}

/** Sentences with a translation, both by a named author, that pass everything that needs no dictionary. */
async function readPairs(/** @type {string} */ dir, /** @type {ReturnType<typeof readBlocklists>} */ block, /** @type {Record<string, number>} */ dropped) {
  const path = (/** @type {string} */ f) => join(dir, f);
  const drop = (/** @type {string} */ why) => void (dropped[why] = (dropped[why] ?? 0) + 1);

  const native = new Set();
  for await (const [lang, level, user] of tsv(path('user_languages.csv'))) {
    if (level === '5' && (lang === 'hun' || lang === 'eng')) native.add(`${lang} ${user}`);
  }
  // Ratings by members: -1 is "not OK", 1 is "OK".
  const bad = new Set();
  const ok = new Set();
  for await (const [, id, rating] of tsv(path('users_sentences.csv'))) {
    if (rating === '-1') bad.add(id);
    else if (rating === '1') ok.add(id);
  }
  const cc0 = new Set();
  for (const lang of ['hun', 'eng']) {
    for await (const [id, tag] of tsv(path(`${lang}_tags.tsv`))) {
      if (tag === 'OK') ok.add(id);
      else if (BAD_TAG.test(tag)) bad.add(id);
    }
    for await (const [id] of tsv(path(`${lang}_sentences_CC0.tsv`))) cc0.add(id);
  }
  const licence = (/** @type {string} */ id) => (cc0.has(id) ? 'CC0 1.0' : 'CC BY 2.0 FR');

  /** @type {Map<string, string[]>} */
  const links = new Map();
  const linked = new Set();
  for await (const [hu, en] of tsv(path('hun-eng_links.tsv'))) {
    links.set(hu, [...(links.get(hu) ?? []), en]);
    linked.add(en);
  }
  /** @type {Map<string, { id: string, text: string, author: string }>} */
  const english = new Map();
  for await (const [id, , text, author] of tsv(path('eng_sentences_detailed.tsv'))) {
    if (!linked.has(id) || !author || author === '\\N') continue;
    if (bad.has(id) || !(ok.has(id) || native.has(`eng ${author}`))) continue;
    english.set(id, { id, text: text.normalize('NFC').trim(), author });
  }

  const pairs = [];
  const seen = new Set();
  for await (const [id, , raw, author] of tsv(path('hun_sentences_detailed.tsv'))) {
    const hu = (raw ?? '').normalize('NFC').trim();
    if (!links.has(id)) drop('no English translation');
    else if (!author || author === '\\N') drop('no author name');
    else if (!wellFormed(hu)) drop('not 3 to 12 words, or not a plain whole sentence');
    else if (bad.has(id)) drop('rated not OK, or tagged as rude, wrong or a word game');
    else if (!(ok.has(id) || native.has(`hun ${author}`))) drop('author not a self-declared native, and nobody marked it OK');
    else {
      const translations = /** @type {{ id: string, text: string, author: string }[]} */ (
        links.get(id)?.flatMap((e) => english.get(e) ?? [])
      );
      // The oldest translation that may be shown: usually the one the pair was made from.
      translations.sort((a, b) => Number(a.id) - Number(b.id));
      const unfit = (/** @type {string} */ text) => blocked(wordsOf(text), block) ?? (SELF_HARM.test(text) ? 'a word on the blocklist' : null);
      const en = translations.find((t) => !unfit(t.text));
      const why = unfit(hu) ?? (translations.length && !en ? unfit(translations[0].text) : null);
      if (why) drop(why);
      else if (!en) drop('no translation that is by a native or marked OK');
      else if (seen.has(hu.toLowerCase())) drop('repeated text');
      else {
        seen.add(hu.toLowerCase());
        pairs.push({
          hu,
          en: en.text,
          source: 'tatoeba',
          sourceId: id,
          author,
          licence: licence(id),
          enSourceId: en.id,
          enAuthor: en.author,
          enLicence: licence(en.id)
        });
      }
    }
  }
  return pairs;
}

/** Every entry each of these spellings can be, as written or with a lower-case first letter. */
async function readingsOf(/** @type {pg.Client} */ client, /** @type {string[]} */ tokens) {
  const spellings = [...new Set(tokens.flatMap((t) => [t, t.charAt(0).toLowerCase() + t.slice(1)]))];
  /** @type {Map<string, Map<string, { lemma: string, pos: string, reliable: boolean }>>} */
  const found = new Map();
  const add = (/** @type {{ spelling: string, lemma: string, pos: string, reliable: boolean }} */ { spelling, ...r }) => {
    const map = found.get(spelling) ?? new Map();
    const key = `${r.lemma}\t${r.pos}`;
    if (!map.get(key)?.reliable) map.set(key, r);
    found.set(spelling, map);
  };
  for (let i = 0; i < spellings.length; i += 5000) {
    const some = spellings.slice(i, i + 5000);
    const { rows } = await client.query(
      `SELECT f.form AS spelling, e.lemma, e.pos, NOT f.uncertain AS reliable FROM dict_forms f
         JOIN dict_entries e ON e.id = f.entry_id WHERE f.form = ANY($1) AND e.retired_at IS NULL
       UNION ALL SELECT e.lemma, e.lemma, e.pos, true FROM dict_entries e WHERE e.lemma = ANY($1) AND e.retired_at IS NULL
       UNION ALL SELECT rtrim(e.lemma, '-'), e.lemma, e.pos, true FROM dict_entries e
         WHERE e.pos = 'prefix' AND e.lemma = ANY($2) AND e.retired_at IS NULL`,
      [some, some.map((s) => `${s}-`)]
    );
    rows.forEach(add);
  }
  return (/** @type {string} */ token) => {
    const lower = token.charAt(0).toLowerCase() + token.slice(1);
    return [...new Map([...(found.get(token) ?? []), ...(found.get(lower) ?? [])]).values()];
  };
}

/** @typedef {{ text: string, lemma: string, pos: string }} Token */

/** The language service's words for each text, one request after another, cached on disk. */
async function analyseAll(/** @type {string} */ base, /** @type {string[]} */ texts, /** @type {string} */ dir) {
  const health = await (await fetch(`${base}/health`)).json();
  const cache = join(dir, `analysis-${health.model}-${health.modelVersion}.jsonl`);
  /** @type {Map<string, Token[]>} */
  const done = new Map();
  if (existsSync(cache)) {
    for await (const line of readLines(createReadStream(cache))) {
      // A run that was stopped may leave half a line.
      try {
        const [text, tokens] = JSON.parse(line);
        done.set(text, tokens);
      } catch {
        continue;
      }
    }
  }
  const todo = texts.filter((t) => !done.has(t));
  const started = Date.now();
  console.log(`Language service: ${texts.length - todo.length} sentences cached, ${todo.length} to analyse.`);
  for (let i = 0; i < todo.length; ) {
    let text = '';
    let length = 0; // the service counts code points
    const spans = [];
    while (i < todo.length && spans.length < 200 && length + [...todo[i]].length < 15_000) {
      const size = [...todo[i]].length;
      spans.push({ text: todo[i], start: length, end: length + size, tokens: /** @type {Token[]} */ ([]) });
      text += `${todo[i]}\n\n`;
      length += size + 2;
      i++;
    }
    const res = await fetch(`${base}/analyze`, {
      method: 'POST',
      signal: AbortSignal.timeout(300_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text })
    });
    if (!res.ok) throw new Error(`language service: HTTP ${res.status}`);
    let at = 0;
    for (const sentence of (await res.json()).sentences) {
      for (const t of sentence.tokens) {
        while (at < spans.length - 1 && t.start >= spans[at].end) at++;
        if (/[\p{L}\p{N}]/u.test(t.text)) spans[at].tokens.push({ text: t.text, lemma: t.lemma, pos: t.pos });
      }
    }
    for (const s of spans) done.set(s.text, s.tokens);
    appendFileSync(cache, spans.map((s) => `${JSON.stringify([s.text, s.tokens])}\n`).join(''));
    process.stdout.write(`\r  analysed ${i} of ${todo.length}, ${Math.round((Date.now() - started) / 1000)} s`);
  }
  if (todo.length) process.stdout.write('\n');
  return done;
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, sample: { type: 'boolean' }, unscreened: { type: 'boolean' } } });
  const nlp = process.env.NLP_BASE_URL;
  if (!process.env.DATABASE_URL || !nlp) {
    throw new Error('DATABASE_URL and NLP_BASE_URL must be set: scripts/dev-setup.sh --with-nlp --with-dictionary');
  }
  const started = Date.now();
  const dir = join(homedir(), '.cache/magyarul/tatoeba');
  const exported = await download(dir);
  const out = values.out ?? join(dir, `tatoeba-hu-en-${exported}.jsonl.gz`);
  const block = readBlocklists('content/wordlists');
  const levelRows = readLevelsFile();
  const levels = spellingLevels(levelRows);
  const top = levelRows
    .filter((r) => r.rank && r.rank <= TOP_WORDS)
    .sort((a, b) => /** @type {number} */ (a.rank) - /** @type {number} */ (b.rank))
    .map((r) => `${r.lemma}\t${r.pos}`);

  /** @type {Record<string, number>} */
  const dropped = {};
  const drop = (/** @type {string} */ why) => void (dropped[why] = (dropped[why] ?? 0) + 1);
  const pairs = await readPairs(dir, block, dropped);
  console.log(`${pairs.length} pairs pass the checks that need no dictionary.`);
  const screening = parseScreening(existsSync(SCREENING_FILE) ? readFileSync(SCREENING_FILE, 'utf8') : '');
  const screened = pairs.filter((p) => {
    const why = screenedOut(p, screening, values.unscreened);
    if (why) drop(why);
    return !why;
  });
  // The look-up itself decides what is certain. It is TypeScript with the app's aliases, so Vite loads it.
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const { resolve } = await vite.ssrLoadModule('/src/lib/server/dict/lookup.ts');
  const { spell } = await vite.ssrLoadModule('/src/lib/server/nlp/client.ts');
  /** @type {Map<string, { lemma: string, pos: string } | null>} */
  const sure = new Map();
  const certainly = async (/** @type {string} */ form) => {
    let found = sure.get(form);
    if (found === undefined) {
      const r = await resolve(form);
      found = r.found && r.certain ? { lemma: r.lemma, pos: r.pos } : null;
      sure.set(form, found);
    }
    return found;
  };

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  /** @type {(typeof pairs[number] & { level: string, words: { lemma: string, pos: string, certain: boolean }[], dictRevision: string })[]} */
  const good = [];
  try {
    // Held until the connection ends: no dictionary import may change the words between reading the
    // revision and the last look-up, or links would be labelled with a revision they were not made in.
    await takeImportTurn(client);
    const meta = (await client.query("SELECT entries, revision FROM dict_meta WHERE source = 'wiktionary-hu'")).rows[0];
    if (!(meta?.entries > 20_000)) throw new Error('Import the full dictionary first: scripts/dev-setup.sh --with-dictionary');

    // Cheap first: a sentence with a word the dictionary lacks is not worth analysing.
    const surface = (/** @type {string} */ hu) => hu.match(/\p{L}+(?:-\p{L}+)*/gu) ?? [];
    const readingsBySurface = await readingsOf(client, screened.flatMap((p) => surface(p.hu)));
    const known = screened.filter((p) => {
      if (surface(p.hu).every((w) => readingsBySurface(w).length)) return true;
      drop('a word the dictionary does not have (mostly names)');
      return false;
    });
    const wrong = await misspelt(known, spell);
    const spelt = known.filter((p) => {
      if (!wrong.has(p.sourceId)) return true;
      drop('a word the spelling check does not know');
      return false;
    });
    const analyses = await analyseAll(nlp, spelt.map((p) => p.hu), dir);
    const readings = await readingsOf(client, spelt.flatMap((p) => (analyses.get(p.hu) ?? []).map((t) => t.text)));
    for (const pair of spelt) {
      const words = new Map();
      let ok = true;
      let unsuitable = null;
      for (const token of analyses.get(pair.hu) ?? []) {
        const found = resolveToken(token, readings(token.text));
        if (found === 'prefix') continue;
        const certain = await certainly(token.text);
        const word = certain ?? found;
        unsuitable ??= blocked([token.text, token.lemma, word?.lemma ?? ''], block);
        if (!word) ok = false;
        else {
          const key = `${word.lemma}\t${word.pos}`;
          words.set(key, { ...word, certain: !!certain || !!words.get(key)?.certain });
        }
      }
      const level = sentenceLevel([...words.values()].map((w) => levels.get(w.lemma)));
      if (unsuitable) drop(unsuitable);
      else if (!ok) drop('a word that does not resolve to one dictionary word');
      else if (!level) drop('a word with no level');
      else good.push({ ...pair, level, words: [...words.values()], dictRevision: meta.revision });
    }
  } finally {
    await client.end();
    await vite.close();
  }

  const length = (/** @type {string} */ s) => s.split(/\s+/).length;
  good.sort(
    (a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || length(a.hu) - length(b.hu) || Number(a.sourceId) - Number(b.sourceId)
  );
  const chosen = select(good, top)
    .sort((a, b) => Number(a.sourceId) - Number(b.sourceId))
    // The credit goes with every copy, so the file holds the links themselves.
    .map((r) => ({
      ...r,
      sourceUrl: sentenceUrl(r.sourceId),
      licenceUrl: LICENCE_URLS[r.licence],
      enSourceUrl: sentenceUrl(r.enSourceId),
      enLicenceUrl: LICENCE_URLS[r.enLicence]
    }));
  const lines = (/** @type {object[]} */ rows) => rows.map((r) => `${JSON.stringify(r)}\n`).join('');
  writeFileSync(out, gzipSync(lines(chosen), { level: 9 }));

  if (values.sample) {
    const { readSampleWords } = await import('./sample-words.mjs');
    const words = readSampleWords();
    const sampleTop = top.filter((w) => words.has(w));
    // Every word of a sample sentence is a line of the sample dictionary. A few (`lehet`) are imported there
    // as forms, not entries, so their links are not made in tests.
    const within = chosen.filter((s) => s.words.every((w) => words.has(`${w.lemma}\t${w.pos}`)));
    const sample = select(within, sampleTop, { perWord: PER_WORD, max: SAMPLE }).sort((a, b) => Number(a.sourceId) - Number(b.sourceId));
    writeFileSync(SAMPLE_FILE, lines(sample));
    console.log(`Sample: ${sample.length} sentences (${within.length} use only the sample dictionary's words).`);
  }

  const covered = (/** @type {boolean} */ certainOnly) => {
    const found = new Set(chosen.flatMap((s) => s.words.filter((w) => w.certain || !certainOnly).map((w) => `${w.lemma}\t${w.pos}`)));
    return top.filter((w) => found.has(w)).length;
  };
  console.log(`Export of ${exported}. Dropped:`);
  for (const [why, n] of Object.entries(dropped).sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${why}`);
  console.log(`${good.length} sentences pass everything; ${chosen.length} kept (${LEVELS.map((l) => `${l} ${chosen.filter((s) => s.level === l).length}`).join(', ')}).`);
  console.log(`Of the top ${top.length} words, ${covered(true)} have an example with a certain link, ${covered(false)} counting suggestions.`);
  console.log(`Wrote ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB) in ${Math.round((Date.now() - started) / 1000)} s.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
