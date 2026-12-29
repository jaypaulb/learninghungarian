// Seeds dict_entries and dict_forms from the Wiktionary extract (kaikki.org, CC BY-SA).
// Run by command, never at container start:
// Ends by copying the levels of content/wordlists/levels.tsv onto the words.
//   npm run dict:import -- --file <path.jsonl[.gz]> | --url <address> [--force] [--unless-full]
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createGunzip } from 'node:zlib';
import pg from 'pg';
import { takeImportTurn } from '../import-lock.mjs';
import { applyLevels, readLevelsFile } from './levels.mjs';
import { stripDiacritics } from './plain.mjs';
import { entryForms, formPageOf, pageOf } from './tags.mjs';
import { placeForms, readUsual } from './usual.mjs';

const SOURCE = 'wiktionary-hu';
/** Part of the revision: raise it when the mapping or usual-forms.tsv changes, so the same file is imported again.
 * Then run `npm run grammar:check` against the full dictionary and commit the new .pass files. */
export const IMPORTER = 10;
const BATCH = 1000;
/** The place in its cell of a form that only a page of its own gives (formPageOf): after the word's table. */
const FROM_PAGE = 99;
/** Entries of several words whose commoner word is not the source's first one: its number, from 0. */
const COMMONER = new Map([
  ['mi\tpron', 1], // what (we)
  ['nem\tnoun', 1], // sex, gender (a no)
  ['házi\tnoun', 1], // homework (the household)
  ['szak\tnoun', 1], // branch, major (part, stage)
  ['villi\tnoun', 1], // tram (fairy)
  ['kölni\tnoun', 1], // cologne (person from Cologne)
  ['perjel\tnoun', 1], // slash (prior)
  ['kövi\tadj', 1] // next (petrophilic)
]);

const plain = (/** @type {string} */ s) => stripDiacritics(s.normalize('NFC').toLowerCase());

/** Another revision may read a word differently: sentence links are suggestions until they are imported again. */
export async function dropCertainty(
  /** @type {import('pg').ClientBase} */ client,
  /** @type {string | undefined} */ before,
  /** @type {string} */ after
) {
  if (before !== after) await client.query('UPDATE sentence_lemmas SET certain = false WHERE certain');
}

/** The dictionary row fields of one extract entry. */
function entryOf(/** @type {any} */ d) {
  const glosses = (d.senses ?? []).map((/** @type {any} */ s) => s.glosses?.at(-1)).filter(Boolean);
  const sounds = d.sounds ?? [];
  return {
    lemma: d.word,
    sourceWord: d.sourceWord ?? d.word,
    pos: d.pos,
    glosses: [...new Set(glosses)],
    formOf: pageOf(d),
    ipa: sounds.find((/** @type {any} */ s) => s.ipa)?.ipa ?? null,
    audio: sounds.flatMap((/** @type {any} */ s) => s.mp3_url ?? s.ogg_url ?? [])
  };
}

/**
 * Brings the dictionary up to date with these JSON lines, inside the caller's transaction. Words
 * keep their id, frequency rank and level; a word that left the source is marked retired. A page for
 * a single inflected form (formPageOf) is no word: its spelling goes to the word it is a form of.
 * A page that stays an entry says in `form_of` which words it is a form of (pageOf).
 * @param {import('pg').ClientBase} client
 * @param {AsyncIterable<string> | Iterable<string>} lines
 */
export async function importDictionary(client, lines) {
  // The forms are collected in the database, not in memory, and compared with what is there at the end.
  await client.query(
    'CREATE TEMP TABLE dict_stage (form text, form_plain text, entry_id integer, tags text[], raw_tags text[], uncertain boolean, position smallint, other_word boolean)'
  );

  /** @type {Map<string, any>} one row per word and part of speech (the source splits by origin) */
  const entries = new Map();
  const merged = new Set();
  /** @type {any[]} */
  let newEntries = [];
  /** @typedef {import('./tags.mjs').Form & { position: number, otherWord: boolean }} Placed */
  /** @type {{ entry: any, forms: Placed[] }[]} */
  let pending = [];
  let pendingForms = 0;
  const usual = readUsual();
  /** @type {typeof pending} the forms of lines that are only an inflected form (pageOf), until all lines are read */
  const ofPages = [];

  const row = (/** @type {any} */ e) => ({
    lemma: e.lemma,
    lemma_plain: plain(e.lemma),
    pos: e.pos,
    glosses: e.glosses,
    glosses_text: e.glosses.join('; '),
    ipa: e.ipa,
    audio: e.audio.length ? e.audio : null,
    source_url: `https://en.wiktionary.org/wiki/${encodeURIComponent(e.sourceWord.replaceAll(' ', '_'))}#Hungarian`,
    form_of: e.formOf?.length ? e.formOf : null
  });
  const columns = 'lemma, lemma_plain, pos, glosses, glosses_text, ipa, audio, source_url, form_of';
  const flush = async () => {
    // Entries first: the forms need their ids.
    if (newEntries.length) {
      const r = await client.query(
        `INSERT INTO dict_entries (${columns})
         SELECT ${columns} FROM jsonb_populate_recordset(NULL::dict_entries, $1)
         ON CONFLICT (lemma, pos) DO UPDATE SET glosses = excluded.glosses, glosses_text = excluded.glosses_text,
           ipa = excluded.ipa, audio = excluded.audio, source_url = excluded.source_url, form_of = excluded.form_of,
           retired_at = NULL
         RETURNING id, lemma, pos`,
        [JSON.stringify(newEntries.map(row))]
      );
      for (const x of r.rows) entries.get(`${x.lemma}\n${x.pos}`).id = x.id;
      newEntries = [];
    }
    if (pending.length) {
      const rows = pending.flatMap(({ entry, forms }) =>
        forms.map((f) => ({
          form: f.form,
          form_plain: plain(f.form),
          entry_id: entry.id,
          tags: f.tags,
          raw_tags: f.rawTags,
          uncertain: f.uncertain,
          position: f.position,
          other_word: f.otherWord
        }))
      );
      await client.query('INSERT INTO dict_stage SELECT * FROM jsonb_populate_recordset(NULL::dict_stage, $1)', [
        JSON.stringify(rows)
      ]);
      pending = [];
      pendingForms = 0;
    }
  };

  /** @type {Map<string, { line: Buffer, pos: string, of: NonNullable<ReturnType<typeof formPageOf>> }[]>} held until all words are known */
  const pages = new Map();
  const prefixed = new Map();
  const middle = new Map();
  let perish;

  const add = async (/** @type {any} */ d) => {
    const found = entryOf(d);
    const id = `${found.lemma}\n${found.pos}`;
    const word = `${found.lemma}\t${found.pos}`; // the key of usual-forms.tsv and COMMONER
    let entry = entries.get(id);
    if (entry) {
      entry.glosses = [...new Set([...entry.glosses, ...found.glosses])];
      entry.audio = [...new Set([...entry.audio, ...found.audio])];
      entry.ipa ??= found.ipa;
      // One line with a meaning of its own makes the whole entry a word.
      entry.formOf = entry.formOf && found.formOf && [...new Set([...entry.formOf, ...found.formOf])];
      merged.add(entry);
    } else {
      entry = found;
      entries.set(id, entry);
      newEntries.push(entry);
    }
    const listed = entryForms(d);
    if (listed.length) {
      // Words spelled alike share the entry: the forms of all but the commonest are another word's.
      const page = !!found.formOf?.length;
      entry.tables ??= 0;
      const otherWord = !page && entry.tables !== (COMMONER.get(word) ?? 0);
      if (!page && listed.some((f) => !f.tags.includes('alternative'))) entry.tables++;
      const forms = placeForms(listed, usual.get(word)).map((f) => ({ ...f, otherWord }));
      (page ? ofPages : pending).push({ entry, forms });
      if (!page) pendingForms += forms.length;
    }
    if (pendingForms >= BATCH || newEntries.length >= BATCH) await flush();
  };

  for await (const line of lines) {
    if (!line) continue;
    const d = JSON.parse(line);
    if (d.lang_code !== 'hu' || !d.word || !d.pos) continue;
    if (d.word.includes('/languages ')) continue;
    if (d.pos === 'verb') {
      // The extract can name a prefixed verb twice without giving it a page.
      for (const link of d.derived ?? []) {
        if (link.sense === 'With verbal prefixes' && link.word?.endsWith(d.word)) prefixed.set(link.word, d.word);
      }
      for (const sense of d.senses ?? []) {
        for (const example of sense.examples ?? []) {
          const word = /^Middle-voice counterpart: (\p{L}+)$/u.exec(example.text)?.[1];
          if (word) middle.set(word, d.word);
        }
      }
      // These form pages would put back the readings excluded from the verb tables.
      if (d.word === 'gyerünk' && d.senses?.[0]?.form_of?.[0]?.word === 'jön') {
        await add({ ...d, pos: 'intj', senses: [{ glosses: ["let's go, come on"] }] });
        continue;
      }
      if (d.word === 'írott' && d.senses?.[0]?.form_of?.[0]?.word === 'ír') continue;
      // The source identifies the second verb as a variant of vész. Keep its table with that verb.
      if (d.word === 'vesz' && d.senses?.[0]?.glosses?.includes('alternative form of vész and veszik')) {
        perish = d;
        continue;
      }
    }
    const of = formPageOf(d);
    const id = `${d.word}\n${d.pos}`;
    // Copied: a line is a slice of the read buffer, and holding it would hold the whole buffer.
    if (of) pages.set(id, [...(pages.get(id) ?? []), { line: Buffer.from(line), pos: d.pos, of }]);
    else await add(d);
  }
  if (perish) {
    const senses = entries.has('vész\nverb') ? [] : [{ glosses: ['to perish'] }];
    await add({ ...perish, word: 'vész', senses, sounds: [] });
  }
  for (const [word, counterpart] of middle) {
    const base = prefixed.get(word);
    if (!base || entries.has(`${word}\nverb`) || pages.has(`${word}\nverb`)) continue;
    // Both links attest the headword, but neither supplies a conjugation.
    const gloss = `Middle-voice counterpart of ${counterpart}, prefixed form of ${base}`;
    await add({ word, pos: 'verb', sourceWord: base, senses: [{ glosses: [gloss] }] });
  }
  await flush();

  // Words by spelling, before any page joins them: a page cannot be the word of another page.
  /** @type {Map<string, any[]>} */
  const words = new Map();
  for (const e of entries.values()) words.set(e.lemma, [...(words.get(e.lemma) ?? []), e]);
  /** @type {any[]} */
  const attach = [];
  let formPages = 0;
  for (const [id, lines] of pages) {
    const targets = lines.flatMap(({ pos, of }) =>
      of.flatMap(({ lemma, form }) => {
        const found = words.get(lemma) ?? [];
        const same = found.filter((e) => e.pos === pos);
        return (same.length ? same : found).map((entry) => ({ entry, form }));
      })
    );
    // Also a word of its own under this part of speech, or a form of nothing we have: keep it.
    if (entries.has(id) || !targets.length) {
      for (const { line } of lines) await add(JSON.parse(String(line)));
      continue;
    }
    formPages++;
    for (const { entry, form } of targets) {
      // The source has a -kor page for six words only. The look-up composes them all alike.
      if (form.tags.includes('temporal')) continue;
      attach.push({
        form: form.form,
        form_plain: plain(form.form),
        entry_id: entry.id,
        tags: form.tags,
        raw_tags: form.rawTags,
        uncertain: form.uncertain,
        position: FROM_PAGE,
        other_word: false
      });
    }
  }
  // számat is a form of száj (mouth), not of the word szám (number) whose entry its page shares.
  for (const { entry, forms } of ofPages) {
    pending.push({ entry, forms: entry.formOf?.length ? forms : forms.map((f) => ({ ...f, uncertain: true })) });
    pendingForms += forms.length;
    if (pendingForms >= BATCH) await flush();
  }
  await flush();
  if (!entries.size) throw new Error('No Hungarian entries in the input: nothing was changed.');
  // Only where the word's own table does not have the spelling: the table's analyses are the better ones.
  const attached = await client.query(
    `INSERT INTO dict_stage SELECT * FROM jsonb_populate_recordset(NULL::dict_stage, $1) a
     WHERE NOT EXISTS (SELECT 1 FROM dict_stage s WHERE s.entry_id = a.entry_id AND s.form = a.form)`,
    [JSON.stringify(attach)]
  );

  for (const e of merged) {
    const r = row(e);
    await client.query('UPDATE dict_entries SET glosses=$2, glosses_text=$3, ipa=$4, audio=$5, form_of=$6 WHERE id=$1', [
      e.id,
      JSON.stringify(r.glosses),
      r.glosses_text,
      r.ipa,
      r.audio && JSON.stringify(r.audio),
      r.form_of
    ]);
  }
  const ids = [...entries.values()].map((e) => e.id);
  await client.query('UPDATE dict_entries SET retired_at = now() WHERE retired_at IS NULL AND id <> ALL($1::int[])', [ids]);

  // One row per (form, entry, tags), the certain reading first, then the first word's. Forms of retired words are left as they are.
  await client.query(
    `CREATE TEMP TABLE dict_new AS SELECT DISTINCT ON (form, entry_id, tags) * FROM dict_stage
     ORDER BY form, entry_id, tags, uncertain, other_word, position`
  );
  await client.query('CREATE INDEX ON dict_new (form, entry_id, tags)');
  await client.query('ANALYZE dict_new');
  await client.query(
    `DELETE FROM dict_forms f WHERE f.entry_id = ANY($1::int[]) AND NOT EXISTS
       (SELECT 1 FROM dict_new n WHERE n.form = f.form AND n.entry_id = f.entry_id AND n.tags = f.tags)`,
    [ids]
  );
  await client.query(
    `INSERT INTO dict_forms (form, form_plain, entry_id, tags, raw_tags, uncertain, position, other_word)
     SELECT form, form_plain, entry_id, tags, raw_tags, uncertain, position, other_word FROM dict_new
     ON CONFLICT (form, entry_id, tags) DO UPDATE SET raw_tags = excluded.raw_tags, uncertain = excluded.uncertain,
       position = excluded.position, other_word = excluded.other_word
     WHERE (dict_forms.raw_tags, dict_forms.uncertain, dict_forms.position, dict_forms.other_word)
       IS DISTINCT FROM (excluded.raw_tags, excluded.uncertain, excluded.position, excluded.other_word)`
  );

  const stats = await client.query(
    `SELECT count(*)::int AS forms, count(*) FILTER (WHERE uncertain)::int AS uncertain,
       count(*) FILTER (WHERE raw_tags <> '{}')::int AS unmapped FROM dict_new`
  );
  const top = await client.query(
    'SELECT t, count(*)::int AS n FROM dict_new, unnest(raw_tags) t GROUP BY t ORDER BY n DESC, t LIMIT 10'
  );
  await client.query('DROP TABLE dict_stage, dict_new');
  return { entries: entries.size, formPages, attached: attached.rowCount, ...stats.rows[0], topUnmapped: top.rows.map((r) => [r.t, r.n]) };
}

/**
 * readline starts reading when it is made and drops the lines that arrive before the loop asks for
 * them, so it is made only then: after the slow DELETE.
 * @param {import('node:stream').Readable} stream
 */
export async function* readLines(stream) {
  yield* createInterface({ input: stream, crlfDelay: Infinity });
}

/** The revision `dict_meta` has after an import of this file. */
export async function revisionOf(/** @type {string} */ file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return `v${IMPORTER} sha256:${hash.digest('hex').slice(0, 16)}`;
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
    revision = await revisionOf(file);
    input = () => createReadStream(file);
  } else {
    const response = await fetch(/** @type {string} */ (url));
    if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
    revision = response.headers.get('etag') ?? response.headers.get('last-modified') ?? '';
    if (!revision) throw new Error(`${url} has no ETag or Last-Modified: download it and use --file.`);
    revision = `v${IMPORTER} ${revision}`;
    const body = response.body;
    input = () => Readable.fromWeb(/** @type {any} */ (body));
  }

  const started = Date.now();
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await takeImportTurn(client);
    const { rows } = await client.query('SELECT revision, entries FROM dict_meta WHERE source=$1', [SOURCE]);
    if (!values.force && (rows[0]?.revision === revision || (values['unless-full'] && rows[0]?.entries > 20_000))) {
      // The level lists can change while the source does not.
      await client.query('BEGIN');
      await applyLevels(client, readLevelsFile());
      await client.query('COMMIT');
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
    await dropCertainty(client, rows[0]?.revision, revision);
    await applyLevels(client, readLevelsFile());
    await client.query('COMMIT');
    // Autovacuum would get to it; until then a search takes several times as long.
    await client.query('ANALYZE dict_entries, dict_forms');
    const share = ((100 * stats.unmapped) / (stats.forms || 1)).toFixed(2);
    console.log(
      `Dictionary import OK in ${Math.round((Date.now() - started) / 1000)} s: ${stats.entries} entries, ` +
        `${stats.forms} forms, ${stats.uncertain} flagged uncertain, ${stats.unmapped} (${share}%) with an unmapped tag.`
    );
    console.log(`  ${stats.formPages} form pages are not entries; ${stats.attached} readings added to their words.`);
    for (const [tag, n] of stats.topUnmapped) console.log(`  unmapped ${tag}: ${n}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
