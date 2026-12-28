// Seeds dict_entries and dict_forms from the Wiktionary extract (kaikki.org, CC BY-SA).
// Run by command, never at container start:
//   npm run dict:import -- --file <path.jsonl[.gz]> | --url <address> [--force] [--unless-full]
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import pg from 'pg';
import { stripDiacritics } from './plain.mjs';
import { entryForms, key } from './tags.mjs';

const SOURCE = 'wiktionary-hu';
/** Part of the revision: raise it when the mapping changes, so the same file is imported again. */
const IMPORTER = 1;
const BATCH = 1000;

const plain = (/** @type {string} */ s) => stripDiacritics(s.normalize('NFC').toLowerCase());

/** The dictionary row fields of one extract entry. */
function entryOf(/** @type {any} */ d) {
  const glosses = (d.senses ?? []).map((/** @type {any} */ s) => s.glosses?.at(-1)).filter(Boolean);
  const sounds = d.sounds ?? [];
  return {
    lemma: d.word,
    pos: d.pos,
    glosses: [...new Set(glosses)],
    ipa: sounds.find((/** @type {any} */ s) => s.ipa)?.ipa ?? null,
    audio: sounds.flatMap((/** @type {any} */ s) => s.mp3_url ?? s.ogg_url ?? [])
  };
}

/**
 * Replaces the dictionary with these JSON lines, inside the caller's transaction.
 * @param {import('pg').ClientBase} client
 * @param {AsyncIterable<string> | Iterable<string>} lines
 */
export async function importDictionary(client, lines) {
  // DELETE, not TRUNCATE: readers keep seeing the old data until the commit.
  await client.query('DELETE FROM dict_forms');
  await client.query('DELETE FROM dict_entries');

  /** @type {Map<string, any>} one row per word and part of speech (the source splits by origin) */
  const entries = new Map();
  const merged = new Set();
  /** @type {any[]} */
  let newEntries = [];
  /** @type {any[]} */
  let newForms = [];
  /** @type {number[]} */
  let ids = [];
  let forms = 0;
  let unmapped = 0;
  /** @type {Map<string, number>} */
  const unmappedTags = new Map();

  const row = (/** @type {any} */ e) => ({
    id: e.id,
    lemma: e.lemma,
    lemma_plain: plain(e.lemma),
    pos: e.pos,
    glosses: e.glosses,
    glosses_text: e.glosses.join('; '),
    ipa: e.ipa,
    audio: e.audio.length ? e.audio : null,
    source_url: `https://en.wiktionary.org/wiki/${encodeURIComponent(e.lemma.replaceAll(' ', '_'))}#Hungarian`
  });
  const insert = (/** @type {string} */ table, /** @type {string} */ columns, /** @type {any[]} */ rows) =>
    client.query(
      `INSERT INTO ${table} (${columns}) SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table}, $1)`,
      [JSON.stringify(rows)]
    );
  const flush = async () => {
    // Entries first: the forms refer to them.
    if (newEntries.length) {
      await insert('dict_entries', 'id, lemma, lemma_plain, pos, glosses, glosses_text, ipa, audio, source_url', newEntries.map(row));
      newEntries = [];
    }
    if (newForms.length) {
      await insert('dict_forms', 'form, form_plain, entry_id, tags, raw_tags', newForms);
      newForms = [];
    }
  };

  for await (const line of lines) {
    if (!line) continue;
    const d = JSON.parse(line);
    if (d.lang_code !== 'hu' || !d.word || !d.pos) continue;
    const found = entryOf(d);
    const id = `${found.lemma}\n${found.pos}`;
    let entry = entries.get(id);
    if (entry) {
      entry.glosses = [...new Set([...entry.glosses, ...found.glosses])];
      entry.audio = [...new Set([...entry.audio, ...found.audio])];
      entry.ipa ??= found.ipa;
      merged.add(entry);
    } else {
      if (!ids.length) {
        const r = await client.query(`SELECT nextval('dict_entries_id_seq')::int AS id FROM generate_series(1, ${BATCH})`);
        ids = r.rows.map((x) => x.id).reverse();
      }
      entry = { ...found, id: ids.pop(), forms: new Set() };
      entries.set(id, entry);
      newEntries.push(entry);
    }
    for (const f of entryForms(d.forms ?? [])) {
      const k = key(f);
      if (entry.forms.has(k)) continue;
      entry.forms.add(k);
      forms++;
      if (f.rawTags.length) unmapped++;
      for (const t of f.rawTags) unmappedTags.set(t, (unmappedTags.get(t) ?? 0) + 1);
      newForms.push({ form: f.form, form_plain: plain(f.form), entry_id: entry.id, tags: f.tags, raw_tags: f.rawTags });
      if (newForms.length >= BATCH) await flush();
    }
    if (newEntries.length >= BATCH) await flush();
  }
  await flush();
  if (!entries.size) throw new Error('No Hungarian entries in the input: nothing was changed.');

  for (const e of merged) {
    const r = row(e);
    await client.query('UPDATE dict_entries SET glosses=$2, glosses_text=$3, ipa=$4, audio=$5 WHERE id=$1', [
      r.id,
      JSON.stringify(r.glosses),
      r.glosses_text,
      r.ipa,
      r.audio && JSON.stringify(r.audio)
    ]);
  }
  const top = [...unmappedTags].sort((a, b) => b[1] - a[1]).slice(0, 10);
  return { entries: entries.size, forms, unmapped, topUnmapped: top };
}

/**
 * readline starts reading when it is made and drops the lines that arrive before the loop asks for
 * them, so it is made only then: after the slow DELETE.
 * @param {import('node:stream').Readable} stream
 */
export async function* readLines(stream) {
  yield* createInterface({ input: stream, crlfDelay: Infinity });
}

async function main() {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      url: { type: 'string' },
      force: { type: 'boolean' },
      // For dev-setup: leave a full dictionary alone instead of replacing it with the sample.
      'unless-full': { type: 'boolean' }
    }
  });
  const { file, url } = values;
  if (Boolean(file) === Boolean(url)) throw new Error('Give one of --file <path> or --url <address>.');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  let revision;
  let input;
  if (file) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    revision = `sha256:${hash.digest('hex').slice(0, 16)}`;
    input = () => createReadStream(file);
  } else {
    const response = await fetch(/** @type {string} */ (url));
    if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
    revision = response.headers.get('etag') ?? response.headers.get('last-modified') ?? '';
    if (!revision) throw new Error(`${url} has no ETag or Last-Modified: download it and use --file.`);
    const body = response.body;
    input = () => Readable.fromWeb(/** @type {any} */ (body));
  }
  revision = `v${IMPORTER} ${revision}`;

  const started = Date.now();
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT revision, entries FROM dict_meta WHERE source=$1', [SOURCE]);
    if (!values.force && (rows[0]?.revision === revision || (values['unless-full'] && rows[0]?.entries > 20_000))) {
      console.log(`Dictionary kept: ${rows[0].entries} entries, revision ${rows[0].revision}.`);
      return;
    }
    let stream = input();
    if ((file ?? url)?.endsWith('.gz')) {
      const gunzip = createGunzip();
      stream.on('error', (e) => gunzip.destroy(e));
      stream = stream.pipe(gunzip);
    }
    await client.query('BEGIN');
    // readline's async iterator drops errors of its input, so a cut download must fail here.
    let broken;
    stream.on('error', (e) => (broken = e));
    const stats = await importDictionary(client, readLines(stream));
    if (broken) throw broken;
    await client.query(
      `INSERT INTO dict_meta (source, revision, imported_at, entries, forms) VALUES ($1,$2,now(),$3,$4)
       ON CONFLICT (source) DO UPDATE SET revision=$2, imported_at=now(), entries=$3, forms=$4`,
      [SOURCE, revision, stats.entries, stats.forms]
    );
    await client.query('COMMIT');
    const share = ((100 * stats.unmapped) / (stats.forms || 1)).toFixed(2);
    console.log(
      `Dictionary import OK in ${Math.round((Date.now() - started) / 1000)} s: ${stats.entries} entries, ` +
        `${stats.forms} forms, ${stats.unmapped} (${share}%) with an unmapped tag.`
    );
    for (const [tag, n] of stats.topUnmapped) console.log(`  unmapped ${tag}: ${n}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
