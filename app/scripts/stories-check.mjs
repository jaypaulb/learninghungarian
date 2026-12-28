// The level gate for stories (docs/story-authoring.md, "The level check"):
//   npm run stories:check [-- file.yaml ...]     every story, drafts included, without a file
// Needs the language service and the full dictionary: scripts/dev-setup.sh --with-nlp --with-dictionary
import { join } from 'node:path';
import { createServer } from 'vite';
import { contentTypes, readGrammarLevels, readStory } from './content-types.mjs';
import { courseVocab } from './dict/build-levels.mjs';
import { readLabelledLists, readLevelsFile } from './dict/levels.mjs';
import { checkStory, percent } from './story-check.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const FULL_DICTIONARY = 20_000; // entries; the sample has 2,000 (scripts/dict/import-kaikki.mjs)
const setup = 'Run scripts/dev-setup.sh --with-nlp --with-dictionary, then source scripts/dev-env.sh.';

/** The lists a story is judged against, read from the committed files. */
export function storyLists(contentDir = CONTENT_DIR) {
  /** @type {import('./story-check.mjs').Lists['words']} */
  const words = new Map();
  for (const { lemma, pos, level } of readLevelsFile()) {
    if (!words.has(lemma)) words.set(lemma, new Map());
    words.get(lemma)?.set(pos, /** @type {any} */ (level));
  }
  return {
    words,
    excluded: readLabelledLists(join(contentDir, 'wordlists')).excluded,
    grammar: readGrammarLevels(contentDir),
    setPhrases: courseVocab(contentDir).map(({ front, level }) => ({
      words: front.replace(/\([^)]*\)/g, ' ').toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? [],
      level: /** @type {any} */ (level)
    }))
  };
}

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

if (import.meta.main) {
  if (!process.env.NLP_BASE_URL) throw new Error(`NLP_BASE_URL is not set, and the mock knows no grammar. ${setup}`);
  if (!process.env.DATABASE_URL) throw new Error(`DATABASE_URL is not set. ${setup}`);
  const files = process.argv.slice(2);
  const type = contentTypes.find((t) => t.name === 'stories');
  const stories = files.length ? files.map((file) => readStory(file)) : type?.discover(CONTENT_DIR, { includeDrafts: true });
  const lists = storyLists();

  // The app's own look-up and client, which are TypeScript and use its path aliases.
  const vite = await createServer({
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error'
  });
  let failed = 0;
  try {
    const { candidates } = await vite.ssrLoadModule('/src/lib/server/dict/lookup.ts');
    const { analyze } = await vite.ssrLoadModule('/src/lib/server/nlp/client.ts');
    const { getDb } = await vite.ssrLoadModule('/src/lib/server/db/index.ts');
    try {
      const { rows } = await getDb().execute('SELECT coalesce(sum(entries), 0)::int AS n FROM dict_meta');
      if (rows[0].n < FULL_DICTIONARY) throw new Error(`the database has ${rows[0].n} dictionary words, not the full dictionary. ${setup}`);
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
      }
    } finally {
      await getDb().$client.end();
    }
  } finally {
    await vite.close();
  }
  console.log(`\nstories:check: ${stories.length - failed} of ${stories.length} stories passed.`);
  process.exitCode = failed ? 1 : 0;
}
