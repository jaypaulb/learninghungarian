// `npm run content:qa`: checks every piece of Hungarian content and writes content-qa-report.md.
// Exit 0: all checked, no error. 1: an error (--strict: or a warning). 2: no error, but not all checked. See docs/content-authoring.md, "Content checks".
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { analyze, spell } from '../src/lib/server/nlp/client.ts';
import { contentTypes, loadYaml, requireQaHooks } from './content-types.mjs';
import { checkAnswerKeys, checkCitations, checkConsistency, checkNumerals, checkRecognition, checkSpelling, checkTranslations, checkUnmarked, parseAllowlist } from './qa-checks.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const CACHE = '.content-qa-cache.json';
const REPORT = 'content-qa-report.md';
const strict = process.argv.includes('--strict');
if (process.argv.slice(2).some((a) => a !== '--strict')) throw new Error('usage: npm run content:qa [-- --strict]');

const strings = [];
const items = [];
const skipped = [];
// The types whose pages carry the "verified by a native speaker" label.
const pages = [];
for (const type of contentTypes) {
  requireQaHooks(type);
  const docs = type.discover(CONTENT_DIR, { includeDrafts: true });
  const own = type.hungarianStrings(docs);
  strings.push(...own);
  if (type.name === 'course' || type.name === 'grammar') pages.push(...own);
  items.push(...type.items(docs));
}
const readText = (/** @type {string} */ file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const readList = (/** @type {string} */ name) => parseAllowlist(readText(`${CONTENT_DIR}/${name}`), `${CONTENT_DIR}/${name}`);
const names = readList('qa-names.txt');
const wrongOptions = readList('qa-wrong-options.txt');
const allowed = { names: names.words, wrongOptions: wrongOptions.words };
// Every YAML file, so that a new content type or a draft cannot slip past.
const yamlDocs = readdirSync(CONTENT_DIR, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.yaml'))
  .map((f) => ({ file: `${CONTENT_DIR}/${f}`, doc: loadYaml(`${CONTENT_DIR}/${f}`) }));
const citations = checkCitations(yamlDocs, readText(`${CONTENT_DIR}/verified-citations.txt`));
const findings = [...citations, ...names.errors, ...wrongOptions.errors, ...checkAnswerKeys(items), ...checkConsistency(items), ...checkTranslations(items)];

// The mock of the language service knows every word, so without an address nothing may be asked of it.
let model;
if (process.env.NLP_BASE_URL) {
  try {
    const res = await fetch(`${process.env.NLP_BASE_URL}/health`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) model = (await res.json()).modelVersion;
  } catch {
    // reported below
  }
}

/** Lemmas from the language service, kept between runs: analysis is the slow part. */
async function lemmas(/** @type {string[]} */ words) {
  let cache = { model, lemmas: /** @type {Record<string, string>} */ ({}) };
  if (existsSync(CACHE)) {
    const old = JSON.parse(readFileSync(CACHE, 'utf8'));
    if (old.model === model) cache = old;
  }
  const todo = words.filter((w) => !(w in cache.lemmas));
  for (let i = 0; i < todo.length; i += 500) {
    const text = todo.slice(i, i + 500).join('\n');
    for (const t of (await analyze(text)).sentences.flatMap((s) => s.tokens)) cache.lemmas[t.text] = t.lemma;
  }
  writeFileSync(CACHE, JSON.stringify(cache));
  return new Map(words.filter((w) => w in cache.lemmas).map((w) => [w, cache.lemmas[w]]));
}

if (model) {
  const spelled = await checkSpelling(strings, spell, allowed);
  findings.push(...spelled);
} else skipped.push('the language service is not running (NLP_BASE_URL): spelling was NOT checked');

// The dictionary, through the app's own readers, which hide retired words.
const vite = await createServer({ optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error' });
try {
  const { liveEntries, liveForms } = await vite.ssrLoadModule('/src/lib/server/dict/live.ts');
  const { getDb } = await vite.ssrLoadModule('/src/lib/server/db/index.ts');
  const { dictEntries, dictForms } = await vite.ssrLoadModule('/src/lib/server/db/schema.ts');
  const { count, inArray, isNull } = await vite.ssrLoadModule('drizzle-orm');
  const spellings = (/** @type {string[]} */ list) => [...new Set(list.flatMap((w) => [w, w.toLowerCase()]))];
  try {
    const known = async (/** @type {string[]} */ list) => {
      if (!list.length) return new Set();
      const all = spellings(list);
      const [forms, entries] = await Promise.all([liveForms(inArray(dictForms.form, all)), liveEntries(inArray(dictEntries.lemma, all))]);
      const have = new Set([...forms.map((f) => f.form), ...entries.map((e) => e.lemma)]);
      return new Set(list.filter((w) => have.has(w) || have.has(w.toLowerCase())));
    };
    const forms = async (/** @type {string[]} */ list) => {
      if (!list.length) return [];
      const [rows, entries] = await Promise.all([liveForms(inArray(dictForms.form, list)), liveEntries(inArray(dictEntries.lemma, list))]);
      return [...rows.filter((r) => !r.uncertain), ...entries.map((e) => ({ form: e.lemma, tags: [] }))];
    };
    const [{ n }] = await getDb().select({ n: count() }).from(dictEntries).where(isNull(dictEntries.retiredAt));
    if (!n) skipped.push('the dictionary is empty: words and numerals were NOT checked');
    else {
      // Both run before either is added: a database that fails half way leaves no half result.
      const found = [
        ...(await checkRecognition(strings, known, model ? lemmas : null, allowed)),
        ...(await checkNumerals(strings, forms)),
        ...(await checkUnmarked(pages, known, model ? lemmas : null, (file) => readFileSync(file, 'utf8'), allowed))
      ];
      findings.push(...found);
      // The same line as the importer's `--unless-full`.
      if (n <= 20_000)
        skipped.push(`the dictionary is a sample (${n} words): a plural after a numeral is only seen for words in it, and most "not in this dictionary" warnings are the sample's gaps (dev-setup.sh --with-dictionary)`);
    }
  } catch (e) {
    const { message, cause } = /** @type {Error & { cause?: Error }} */ (e);
    skipped.push(`the dictionary could not be read, so words and numerals were NOT checked: ${cause?.message ?? message.split('\n')[0]}`);
  } finally {
    if (process.env.DATABASE_URL) await getDb().$client.end();
  }
} finally {
  await vite.close();
}

const errors = findings.filter((f) => f.severity === 'error').length;
const warnings = findings.length - errors;
const byFile = Map.groupBy(findings, (f) => f.file);
writeFileSync(
  REPORT,
  [
    '# Content checks',
    '',
    `${skipped.length ? '**PARTIAL RESULT.** ' : ''}${strings.length} Hungarian strings, ${errors} errors, ${warnings} warnings.`,
    ...skipped.map((s) => `\n- Skipped: ${s}`),
    ...[...byFile.keys()].sort().flatMap((file) => [
      '',
      `## ${file}`,
      '',
      ...byFile.get(file).map((f) => `- ${f.severity} (${f.check}) \`${f.at}\`: ${f.message}`)
    ]),
    ''
  ].join('\n')
);
for (const f of findings.filter((f) => strict || f.severity === 'error')) console.error(`${f.file} ${f.at}: ${f.message}`);
for (const s of skipped) console.log(`content:qa PARTIAL: ${s}`);
console.log(`content:qa: ${errors} errors, ${warnings} warnings in ${strings.length} strings. Report: app/${REPORT}`);
process.exitCode = errors || (strict && warnings) ? 1 : skipped.length ? 2 : 0;
