// Audio for the words that have a level (W12): each headword, and its first example sentence.
//   npm run dict:audio -- --dry-run                 what is missing, and what it would cost
//   npm run dict:audio -- --bundle dict-1           make what is missing, then link it
//     ... --limit <n>                               at most n new clips this run
//     ... --words-only                              no example sentences
//     ... --no-recordings                           only the generated clips: nothing from Commons
//   npm run dict:audio -- --link-only               no downloads, no key: the database from the manifest
// audio-manifest.json is the record of what exists; dict_audio and sentences.audio_id are filled
// from it, so a second run makes only what is missing, and another database needs only --link-only.
// Clips are keyed by their text: a sentence that becomes a word's first example needs one new clip.
// Needs ffmpeg, the dictionary and the sentences; generating needs ELEVENLABS_API_KEY.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { audioId, quotaCheck } from '../audio-lib.mjs';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, clipName, hasVoice, loadManifest } from '../audio-manifest.mjs';
import { KEY, buyTake, lockDownloads, makeClip, subscription, unpaid } from '../audio-synth.mjs';
import { takeImportTurn } from '../import-lock.mjs';
import { CommonsStop, commonsInfo, commonsTitle, download } from './commons.mjs';

const RAW_DIR = process.env.AUDIO_RAW_DIR ?? 'dist-audio/raw';
/** What Commons said about each file, so that a second run does not ask again. */
const COMMONS_CACHE = 'dist-audio/commons-meta.json';

/** Levelled words, the most frequent first. */
export const LEVELLED = `SELECT id, lemma, audio FROM dict_entries WHERE level IS NOT NULL AND retired_at IS NULL
  ORDER BY freq_rank NULLS LAST, id`;

/**
 * Each levelled word's first example as its page shows it (server/dict/page.ts): the first certain
 * sentence, else the first suggested one. The order of examplesFor.
 */
export const FIRST_EXAMPLES = `SELECT DISTINCT ON (e.id) e.id AS entry_id, s.hu, s.audio_id, l.certain, e.freq_rank
  FROM dict_entries e
  JOIN sentence_lemmas l ON l.entry_id = e.id
  JOIN sentences s ON s.id = l.sentence_id
  WHERE e.level IS NOT NULL AND e.retired_at IS NULL
  ORDER BY e.id, l.certain DESC, s.level, length(s.hu), s.id`;

/** A lone consonant letter: ElevenLabs answers it with an empty file, so it is not sent. */
const unspeakable = (/** @type {string} */ text) => /^(?![aáeéiíoóöőuúüű])\p{L}$/iu.test(text);

/** A part of a huge Wiktionary page, taken for a headword ("i/languages A to L"): not a word, so not spoken. */
const pageName = (/** @type {string} */ text) => text.includes('/languages ');

/**
 * Where a clip's download waits until it is listed. A recording's name says which recording it is,
 * credit included: after a dictionary import picks another file, the old download is not taken for it.
 * @param {{ voice: string, text: string, recording?: { url: string, author: string, licence: string, sourceUrl: string } }} job
 */
export function rawName({ voice, text, recording: r }) {
  const which = r ? `-${audioId(JSON.stringify([commonsTitle(r.url), r.author, r.licence, r.sourceUrl]))}` : '';
  return `${voice}-${audioId(text)}${which}.mp3`;
}

/** The voice a generated headword gets: the two voices by turns, the same on every run. */
export const wordVoice = (/** @type {string} */ lemma) => (parseInt(audioId(lemma).slice(0, 2), 16) % 2 ? 'm' : 'n');

/**
 * The listed clip that says `text`, as `<voice>/<id>`: a human recording first (words only), then any
 * generated one, the course's included. Its credit when it is a recording.
 * @param {import('../audio-manifest.mjs').Manifest} manifest
 */
export function clipFor(manifest, /** @type {string} */ text, { recordings = true } = {}) {
  const id = audioId(text);
  const clips = manifest[id]?.files ?? [];
  for (const voice of [...(recordings ? ['commons'] : []), 'f', 'n', 'm']) {
    const clip = clips.find((c) => c.voice === voice);
    if (!clip) continue;
    const audio = `${voice}/${id}`;
    return voice === 'commons'
      ? { audio, source: 'commons', author: clip.author, licence: clip.licence, sourceUrl: clip.sourceUrl }
      : { audio, source: 'tts', author: null, licence: null, sourceUrl: null };
  }
  return null;
}

/**
 * Makes dict_audio and sentences.audio_id say what the manifest says, in one transaction.
 * @param {import('pg').ClientBase} client
 * @param {import('../audio-manifest.mjs').Manifest} manifest
 */
export async function link(client, manifest) {
  await client.query('BEGIN');
  try {
    const words = (await client.query(LEVELLED)).rows.flatMap(({ id, lemma }) => {
      const clip = clipFor(manifest, lemma);
      return clip ? [{ entry_id: id, audio_id: clip.audio, source: clip.source, author: clip.author, licence: clip.licence, source_url: clip.sourceUrl }] : [];
    });
    await client.query('DELETE FROM dict_audio');
    await client.query('INSERT INTO dict_audio SELECT * FROM jsonb_populate_recordset(NULL::dict_audio, $1)', [JSON.stringify(words)]);
    const sentences = (await client.query('SELECT id, hu FROM sentences')).rows.map(({ id, hu }) => ({
      id,
      audio_id: clipFor(manifest, hu, { recordings: false })?.audio ?? null
    }));
    const spoken = await client.query(
      `UPDATE sentences s SET audio_id = n.audio_id FROM jsonb_to_recordset($1) AS n(id int, audio_id text)
       WHERE s.id = n.id AND s.audio_id IS DISTINCT FROM n.audio_id`,
      [JSON.stringify(sentences)]
    );
    await client.query('COMMIT');
    return { words: words.length, sentences: sentences.filter((s) => s.audio_id).length, changed: spoken.rowCount };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

/**
 * The clips to make: recordings and generated headwords in order of frequency, then sentences.
 * @param {import('../audio-manifest.mjs').Manifest} manifest
 * @param {{ lemma: string, audio: string[] | null }[]} words
 * @param {string[]} examples
 * @param {Record<string, { url: string, author: string, licence: string, sourceUrl: string } | null>} commons by File: title
 */
export function plan(manifest, words, examples, commons) {
  /** @type {{ voice: string, text: string, recording?: NonNullable<typeof commons[string]> }[]} */
  const jobs = [];
  /** @type {Map<string, string[]>} every address of a spelling: homographs share one clip */
  const spellings = new Map();
  for (const { lemma, audio } of words) spellings.set(lemma, [...(spellings.get(lemma) ?? []), ...(audio ?? [])]);
  const usableWords = [];
  for (const [text, addresses] of spellings) {
    if (pageName(text)) continue;
    const address = addresses.find((a) => commons[commonsTitle(a) ?? '']);
    if (address) {
      // Licence and author from the API; the file from the dictionary's address (commons.mjs).
      const recording = { .../** @type {NonNullable<typeof commons[string]>} */ (commons[/** @type {string} */ (commonsTitle(address))]), url: address };
      usableWords.push(text);
      if (!hasVoice(manifest, audioId(text), 'commons')) jobs.push({ voice: 'commons', text, recording });
    } else if (!clipFor(manifest, text) && !unspeakable(text)) jobs.push({ voice: wordVoice(text), text });
  }
  const planned = new Set(jobs.filter((j) => j.voice !== 'commons').map((j) => j.text));
  for (const text of new Set(examples)) {
    if (!planned.has(text) && !clipFor(manifest, text, { recordings: false })) jobs.push({ voice: 'n', text });
  }
  return { jobs, spellings: spellings.size, recorded: usableWords.length };
}

async function connect() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  return client;
}

async function linkNow() {
  const client = await connect();
  try {
    await takeImportTurn(client);
    const n = await link(client, loadManifest());
    console.log(`Linked: ${n.words} words and ${n.sentences} sentences have audio.`);
  } finally {
    await client.end();
  }
}

const readCache = () => (existsSync(COMMONS_CACHE) ? JSON.parse(readFileSync(COMMONS_CACHE, 'utf8')) : {});
function writeCache(/** @type {object} */ cache) {
  mkdirSync('dist-audio', { recursive: true });
  writeFileSync(`${COMMONS_CACHE}.tmp`, JSON.stringify(cache));
  renameSync(`${COMMONS_CACHE}.tmp`, COMMONS_CACHE);
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      'dry-run': { type: 'boolean' }, 'words-only': { type: 'boolean' }, 'link-only': { type: 'boolean' }, 'no-recordings': { type: 'boolean' },
      limit: { type: 'string' }, bundle: { type: 'string' }
    }
  });
  if (args['link-only']) return linkNow();
  const limit = args.limit === undefined ? Infinity : Number(args.limit);
  if (!(limit >= 0)) throw new Error(`--limit must be a number of clips, not "${args.limit}"`);

  const client = await connect();
  let words, examples;
  try {
    // Not while an import is half way through.
    await takeImportTurn(client);
    words = (await client.query(LEVELLED)).rows;
    examples = args['words-only'] ? [] : (await client.query(FIRST_EXAMPLES)).rows.sort((a, b) => (a.freq_rank ?? 1e9) - (b.freq_rank ?? 1e9)).map((r) => r.hu);
  } finally {
    await client.end();
  }
  if (!words.length) throw new Error('No word has a level: import the dictionary first.');

  const cache = readCache();
  const titles = [...new Set(words.flatMap((w) => (w.audio ?? []).map(commonsTitle)).filter((t) => t && !(t in cache)))];
  if (titles.length) {
    console.log(`Asking Commons about ${titles.length} files.`);
    Object.assign(cache, await commonsInfo(/** @type {string[]} */ (titles)));
    writeCache(cache);
  }

  // Before the manifest is read: another audio run in this folder could save over it.
  if (!args['dry-run']) lockDownloads(RAW_DIR);
  const manifest = loadManifest();
  const { jobs: all, spellings, recorded } = plan(manifest, words, examples, cache);
  const jobs = args['no-recordings'] ? all.filter((j) => !j.recording) : all;
  const now = jobs.slice(0, limit === Infinity ? jobs.length : limit);
  const rawFile = (/** @type {typeof jobs[number]} */ j) => join(RAW_DIR, rawName(j));
  const fileOf = (/** @type {typeof jobs[number]} */ j) => join(AUDIO_DIR, clipName(j.voice, audioId(j.text)));
  // A file or a paid download already on disk (an interrupted run) costs nothing.
  const cost = (/** @type {typeof jobs[number]} */ j) => (j.recording || existsSync(fileOf(j)) ? 0 : unpaid(j.voice, j.text, rawFile(j)));
  const chars = (/** @type {typeof jobs} */ list) => list.reduce((n, j) => n + cost(j), 0);
  const isWord = new Set(words.map((w) => w.lemma));
  const missing = {
    recordings: jobs.filter((j) => j.recording).length,
    words: jobs.filter((j) => !j.recording && isWord.has(j.text)),
    sentences: jobs.filter((j) => !j.recording && !isWord.has(j.text))
  };
  console.log(`${words.length} levelled words, ${spellings} spellings, ${recorded} with a usable Commons recording; ${new Set(examples).size} first examples.`);
  console.log(
    `Missing: ${missing.recordings} recordings to download, ${missing.words.length} headwords to generate (${chars(missing.words)} characters), ` +
      `${missing.sentences.length} sentences (${chars(missing.sentences)} characters).`
  );
  console.log(`This run: ${now.length} clips, ${chars(now)} characters.`);

  if (args['dry-run'] || chars(now) > 0) {
    if (!KEY && args['dry-run']) console.log('Allowance not checked: ELEVENLABS_API_KEY is not set.');
    else {
      if (!KEY) throw new Error('ELEVENLABS_API_KEY is not set');
      const quota = quotaCheck(await subscription(), chars(now), Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
      console.log(quota.summary);
      if (!quota.ok && !args['dry-run']) throw new Error('Refusing to start: this run would pass AUDIO_QUOTA_SHARE of the allowance.');
    }
  }
  if (args['dry-run']) return;

  const bundle = args.bundle;
  if (now.length && (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE)) {
    throw new Error(`name the bundle for the new clips: -- --bundle <name> (a-z, 0-9, -; not "${GIT_BUNDLE}")`);
  }

  const recording = async (/** @type {typeof jobs[number]} */ j) => {
    const r = /** @type {NonNullable<typeof j.recording>} */ (j.recording);
    const audio = await download(r.url);
    mkdirSync(RAW_DIR, { recursive: true });
    writeFileSync(`${rawFile(j)}.part`, audio);
    renameSync(`${rawFile(j)}.part`, rawFile(j));
  };
  const make = (/** @type {typeof jobs[number]} */ j) =>
    makeClip(manifest, {
      voice: j.voice,
      text: j.text,
      file: fileOf(j),
      raw: rawFile(j),
      bundle: /** @type {string} */ (bundle),
      // A clip file or a download left by an interrupted run is used, not fetched again.
      take: j.recording
        ? existsSync(rawFile(j)) ? undefined : () => recording(j)
        : existsSync(fileOf(j)) && !existsSync(rawFile(j)) ? undefined : () => buyTake(j.voice, j.text, rawFile(j)),
      ...(j.recording && { credit: { source: 'commons', author: j.recording.author, licence: j.recording.licence, sourceUrl: j.recording.sourceUrl } })
    });

  /** @type {unknown} */
  let failure;
  // One bad clip is left for the next run; five in a row means something is wrong.
  let skipped = 0;
  const each = async (/** @type {typeof jobs} */ queue) => {
    let inARow = 0;
    for (let j; !failure && (j = queue.shift()); ) {
      try {
        await make(j);
        inARow = 0;
      } catch (e) {
        // Commons said stop: the recordings left wait for the next run, the other clips go on.
        if (e instanceof CommonsStop) return console.log(e.message);
        skipped++;
        console.log(`  ! "${j.text}": ${/** @type {Error} */ (e).message.split('\n')[0]}`);
        if (++inARow >= 5) throw new Error('Five clips in a row failed: stopping. Run again later.');
      }
    }
  };
  // Recordings one at a time (Commons asks for that) beside the paid clips, four at a time as generate-audio.
  const recordings = now.filter((j) => j.recording);
  const generated = now.filter((j) => !j.recording);
  try {
    await Promise.all([recordings, generated, generated, generated, generated].map(each).map((p) => p.catch((e) => (failure ??= e))));
  } finally {
    // What was made is linked even when the run stops early.
    await linkNow();
  }
  if (failure) throw failure;
  if (skipped) console.log(`${skipped} clips failed: run again for them.`);
  console.log(`Done. Next: npm run audio:qa, then npm run audio:push -- ${bundle ?? '<bundle>'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
