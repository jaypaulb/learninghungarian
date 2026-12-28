// How complete the dictionary is for the words that have a level (W12).
//   npm run dict:coverage      prints, and writes docs/word-engine/coverage.md
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { takeImportTurn } from '../import-lock.mjs';
import { FIRST_EXAMPLES } from './build-audio.mjs';
import { commonsTitle } from './commons.mjs';

// "Has a table" is what the word page draws, so its own rule is used. Plain node needs help with the
// app's two kinds of import inside those files.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('$lib/')) return next(new URL(`../../src/lib/${specifier.slice(5)}.ts`, import.meta.url).href, context);
    if (specifier === './tags' && context.parentURL?.endsWith('.ts')) return next('./tags.ts', context);
    return next(specifier, context);
  }
});
const { formTables } = await import('../../src/lib/server/dict/tables.ts');

const REPORT = new URL('../../../docs/word-engine/coverage.md', import.meta.url);
/** The epic's targets, as shares of the levelled words. */
const TARGETS = /** @type {Record<string, number>} */ ({ 'headword audio': 0.95, 'example audio': 0.85 });

/** @param {import('pg').ClientBase} client */
export async function coverage(client) {
  const { rows } = await client.query(`
    WITH first AS (${FIRST_EXAMPLES})
    SELECT e.id, e.lemma, e.pos, e.level, e.audio, a.source,
      cardinality(ARRAY(SELECT jsonb_array_elements_text(e.glosses))) > 0 AS "meaning",
      first.entry_id IS NOT NULL AS "example",
      coalesce(first.certain, false) AS "certain example",
      a.entry_id IS NOT NULL AS "headword audio",
      first.audio_id IS NOT NULL AS "example audio"
    FROM dict_entries e
    LEFT JOIN dict_audio a ON a.entry_id = e.id
    LEFT JOIN first ON first.entry_id = e.id
    WHERE e.level IS NOT NULL AND e.retired_at IS NULL
    ORDER BY e.freq_rank NULLS LAST, e.lemma, e.pos`);
  const forms = await client.query(
    'SELECT entry_id, form, tags, uncertain, position, other_word AS "otherWord" FROM dict_forms WHERE entry_id = ANY($1)',
    [rows.map((r) => r.id)]
  );
  const formsOf = Map.groupBy(forms.rows, (f) => f.entry_id);
  for (const r of rows) r.table = formTables(r.pos, formsOf.get(r.id) ?? []).length > 0;
  const measures = ['meaning', 'table', 'example', 'certain example', 'headword audio', 'example audio'];
  // What a learner hears, each word in one group.
  const heard = { 'human recording': 0, 'generated voice': 0, 'recording still to download': 0, nothing: 0 };
  for (const r of rows) {
    if (r.source === 'commons') heard['human recording']++;
    else if (r.source === 'tts') heard['generated voice']++;
    else if ((r.audio ?? []).some(commonsTitle)) heard['recording still to download']++;
    else heard.nothing++;
  }
  return {
    heard,
    total: rows.length,
    measures: measures.map((name) => ({
      name,
      have: rows.filter((r) => r[name]).length,
      missing: rows.filter((r) => !r[name]).slice(0, 50).map((r) => `${r.lemma} (${r.pos}, ${r.level})`)
    }))
  };
}

export function report(/** @type {Awaited<ReturnType<typeof coverage>>} */ { total, measures, heard }, /** @type {string} */ revision) {
  const pc = (/** @type {number} */ n) => `${(total ? (100 * n) / total : 0).toFixed(1)}%`;
  const rows = measures.map(({ name, have }) => {
    const target = TARGETS[name];
    const verdict = !target ? '' : have >= target * total ? `met (${target * 100}%)` : `**below ${target * 100}%**`;
    return `| ${name} | ${have} | ${total - have} | ${pc(have)} | ${verdict} |`;
  });
  const lists = measures
    .filter((m) => m.missing.length)
    .map((m) => `### Without ${m.name} (first ${m.missing.length}, most frequent first)\n\n${m.missing.join(', ')}\n`);
  return `# Dictionary coverage

Made by \`npm run dict:coverage\` (from \`app/\`), for the ${total} live dictionary entries that have a level.
Dictionary revision \`${revision}\`. An "example" is what the word's page shows first: a sentence whose
link to the word is certain, else a computer-matched one (labelled so on the page); "example audio"
means that sentence has a clip. The popover shows certain examples only.

| Has | Words | Missing | Share | Target |
|---|---|---|---|---|
${rows.join('\n')}

## Headword audio by kind

| Heard for the word | Words |
|---|---|
${Object.entries(heard).map(([kind, n]) => `| ${kind} | ${n} |`).join('\n')}

A recording still to download is a Wikimedia Commons file the dictionary links and the manifest lacks:
until it arrives the word has no audio button. "Nothing" includes single consonant letters, which the
speech service cannot say.

## What is missing

${lists.join('\n')}`;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await takeImportTurn(client);
    const revision = (await client.query("SELECT revision FROM dict_meta WHERE source = 'wiktionary-hu'")).rows[0]?.revision ?? 'none';
    const text = report(await coverage(client), revision);
    writeFileSync(REPORT, text);
    console.log(text.split('\n## What is missing')[0]);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
