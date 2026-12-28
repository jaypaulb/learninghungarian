// The dictionary check of the grammar pages (docs/content-authoring.md, "Grammar guide pages"):
//   npm run grammar:check [-- content/grammar/x.yaml ...]     every page, drafts included, without a file
// Records each pass beside the page (x.pass): commit it.
// Needs the full dictionary at this importer's revision: scripts/dev-setup.sh --with-dictionary
import { resolve } from 'node:path';
import pg from 'pg';
import { checkTables, checkHandTyped, contentTypes, grammarPassHash } from './content-types.mjs';
import { IMPORTER } from './dict/import-kaikki.mjs';
import { recordPass } from './pass.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const FULL_DICTIONARY = 20_000; // entries; the sample has 2,000
const setup = 'Run scripts/dev-setup.sh --with-dictionary, then source scripts/dev-env.sh, then run this again.';

if (!process.env.DATABASE_URL) throw new Error(`DATABASE_URL is not set. ${setup}`);
const type = contentTypes.find((t) => t.name === 'grammar');
const all = /** @type {any[]} */ (type?.discover(CONTENT_DIR, { includeDrafts: true }));
const named = process.argv.slice(2).map((f) => resolve(f));
const missing = named.find((f) => !all.some((d) => resolve(d.file) === f));
if (missing) throw new Error(`${missing}: not a grammar page in ${resolve(CONTENT_DIR, 'grammar')}`);
const docs = named.length ? all.filter((d) => named.includes(resolve(d.file))) : all;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
let failed = 0;
try {
  const { rows } = await client.query("SELECT revision, entries FROM dict_meta WHERE source = 'wiktionary-hu'");
  const { revision = 'none', entries = 0 } = rows[0] ?? {};
  if (entries <= FULL_DICTIONARY) throw new Error(`the database has ${entries} dictionary words, not the full dictionary. ${setup}`);
  if (!revision.startsWith(`v${IMPORTER} `)) {
    throw new Error(`the dictionary is at revision "${revision}", but this code imports revision v${IMPORTER}. ${setup}`);
  }
  for (const d of docs) {
    try {
      await checkTables(client, [d]);
      await checkHandTyped(client, [d]);
      recordPass(d.file, grammarPassHash(d));
      console.log(`${d.id}: passed`);
    } catch (e) {
      failed++;
      recordPass(d.file, null);
      console.log(`${d.id}: FAILED\n${/** @type {Error} */ (e).message}`);
    }
  }
} finally {
  await client.end();
}
console.log(`\ngrammar:check: ${docs.length - failed} of ${docs.length} pages passed.`);
process.exitCode = failed ? 1 : 0;
