// The level gate for stories (docs/story-authoring.md, "The level check"):
//   npm run stories:check [-- file.yaml ...]     every story, drafts included, without a file
// Records each pass beside the story (x.pass): commit it.
// Needs the language service and the full dictionary: scripts/dev-setup.sh --with-nlp --with-dictionary
import { rmSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createServer } from 'vite';
import { contentTypes, readStory } from './content-types.mjs';
import { checkStory, percent } from './story-check.mjs';
import { passFile, passHash, storyLists } from './story-pass.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const FULL_DICTIONARY = 20_000; // entries; the sample has 2,000 (scripts/dict/import-kaikki.mjs)
const setup = 'Run scripts/dev-setup.sh --with-nlp --with-dictionary, then source scripts/dev-env.sh.';

function print(/** @type {any} */ story, /** @type {import('./story-check.mjs').Report} */ r) {
  const section = (/** @type {string} */ title, /** @type {string[]} */ lines) => {
    if (lines.length) console.log(`\n${title}\n${lines.map((l) => `  - ${l}`).join('\n')}`);
  };
  const line = (/** @type {{ at: string, message: string }} */ f) => `${f.at}: ${f.message}`;
  const words = story.sentences.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + s.tokens.length, 0);
  console.log(`\n${story.id} (${story.level}): ${r.errors.length ? 'FAILED' : 'passed'}\n`);
  console.log('| Sentences | Words | Counted | At the level | Share | Errors | Warnings |');
  console.log('|---|---|---|---|---|---|---|');
  console.log(`| ${story.sentences.length} | ${words} | ${r.total} | ${r.known} | ${percent(r)} | ${r.errors.length} | ${r.warnings.length} |`);
  section('Errors', r.errors.map(line));
  section('Warnings', r.warnings.map(line));
  section('Words not on the list for this level', r.offList.map((w) => `${w.at} "${w.word}" (${w.lemma}): ${w.level}`));
  section('Forms not proved, chosen by the language service or worked out: check them', r.byModel.map(line));
  section("Only the author's word for these: check them", r.byAuthor.map(line));
  section('Names and sound words, not counted', r.uncounted.length ? [[...new Set(r.uncounted)].join(', ')] : []);
}

/** Runs `work` with the app's look-up and language client, after making sure that both are the real ones. */
export async function withServices(/** @type {(services: { candidates: any, resolve: any, analyze: any }) => Promise<void>} */ work) {
  if (!process.env.NLP_BASE_URL) throw new Error(`NLP_BASE_URL is not set, and the mock knows no grammar. ${setup}`);
  if (!process.env.DATABASE_URL) throw new Error(`DATABASE_URL is not set. ${setup}`);
  // The app's own look-up and client, which are TypeScript and use its path aliases.
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error'
  });
  try {
    const { candidates, resolve } = await vite.ssrLoadModule('/src/lib/server/dict/lookup.ts');
    const { analyze } = await vite.ssrLoadModule('/src/lib/server/nlp/client.ts');
    const { getDb } = await vite.ssrLoadModule('/src/lib/server/db/index.ts');
    try {
      const { rows } = await getDb().execute('SELECT coalesce(sum(entries), 0)::int AS n FROM dict_meta');
      if (rows[0].n < FULL_DICTIONARY) throw new Error(`the database has ${rows[0].n} dictionary words, not the full dictionary. ${setup}`);
      await work({ candidates, resolve, analyze });
    } finally {
      await getDb().$client.end();
    }
  } finally {
    await vite.close();
  }
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  const type = contentTypes.find((t) => t.name === 'stories');
  const stories = files.length ? files.map((file) => ({ ...readStory(file), file })) : type?.discover(CONTENT_DIR, { includeDrafts: true });
  const lists = storyLists();
  let failed = 0;
  await withServices(async ({ candidates, analyze }) => {
    /** @type {Map<string, Promise<any>>} */
    const seen = new Map();
    const lookup = (/** @type {string} */ form) => {
      if (!seen.has(form)) seen.set(form, candidates(form));
      return /** @type {Promise<any>} */ (seen.get(form));
    };
    for (const story of stories) {
      const report = await checkStory(story, lists, lookup, analyze);
      print(story, report);
      if (report.errors.length) failed++;
      if (!resolve(story.file).startsWith(resolve(CONTENT_DIR, 'stories') + sep)) continue;
      // The import takes a story that is not a draft only with this record.
      if (report.errors.length) rmSync(passFile(story.file), { force: true });
      else writeFileSync(passFile(story.file), `${passHash(story, lists)}\n`);
    }
  });
  console.log(`\nstories:check: ${stories.length - failed} of ${stories.length} stories passed.`);
  process.exitCode = failed ? 1 : 0;
}
