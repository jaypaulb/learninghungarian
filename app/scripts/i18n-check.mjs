// What is missing, out of date or wrong in the translations of app/i18n/ (docs/content-authoring.md, "Other languages").
//   npm run i18n:check                          the report; fails on mistakes, only warns about the rest
//   npm run i18n:check -- --strict              fails on missing and out-of-date translations too
//   npm run i18n:check -- add de a1-numbers     adds the texts that have none, to be filled in; also `course`, `interface`
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { contentTypes, loadSkills, loadYaml } from './content-types.mjs';
import { interfaceTexts, mistakes, same, slots, translatable } from './i18n.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const ROOT = join(app, 'i18n');

export const languages = () => readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

/** Every English text of the interface that goes through the translator. */
function interfaceFields() {
  const sources = readdirSync(join(app, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.(svelte|ts)$/.test(f) && !f.endsWith('.test.ts') && f !== join('lib', 'i18n.ts'))
    .map((f) => join(app, 'src', f));
  const texts = [...sources, join(app, 'scripts/email-address.mjs')].flatMap((f) => interfaceTexts(readFileSync(f, 'utf8')));
  return [...new Set(texts)].sort().map((en) => ({ path: en, en }));
}

/**
 * What there is to translate, by file: `lessons/a1-numbers` -> its fields. Drafts are left out.
 * @returns {Map<string, import('./i18n.mjs').Field[]>}
 */
export function wanted() {
  const course = /** @type {import('./content-types.mjs').ContentType} */ (contentTypes.find((c) => c.name === 'course'));
  const { modules, lessons, assessments } = course.discover(join(app, 'content'), { includeDrafts: false });
  const field = (/** @type {string} */ path, /** @type {string | undefined} */ en) => (en ? [{ path, en }] : []);
  return new Map([
    ['interface', interfaceFields()],
    [
      'course',
      [
        ...modules.flatMap((/** @type {any} */ m) => [...field(`modules[${m.id}].title`, m.title), ...field(`modules[${m.id}].description`, m.description)]),
        ...lessons.flatMap((/** @type {any} */ l) => field(`lessons[${l.id}].title`, l.title)),
        ...loadSkills(join(app, 'content')).flatMap((s) => field(`skills[${s.id}].name`, s.name))
      ]
    ],
    ...assessments.map((/** @type {any} */ a) => [`assessments/${a.id}`, [...field('title', a.title), ...field('description', a.description), ...translatable(a)]]),
    ...lessons.map((/** @type {any} */ l) => [
      `lessons/${l.id}`,
      [...l.objectives.flatMap((/** @type {string} */ o, /** @type {number} */ i) => field(`objectives[${i}]`, o)), ...translatable(l)]
    ])
  ]);
}

/** @param {string} lang @param {string} name */
function load(lang, name) {
  const path = join(ROOT, lang, `${name}.yaml`);
  return { path, doc: existsSync(path) ? loadYaml(path) : null };
}

/**
 * @param {string} lang
 * @param {ReturnType<typeof wanted>} all
 */
export function check(lang, all = wanted()) {
  const report = { errors: /** @type {string[]} */ ([]), stale: /** @type {string[]} */ ([]), missing: /** @type {string[]} */ ([]), unused: /** @type {string[]} */ ([]), unreviewed: /** @type {string[]} */ ([]), notStarted: /** @type {string[]} */ ([]), done: 0 };
  for (const f of readdirSync(join(ROOT, lang), { recursive: true, encoding: 'utf8' })) {
    if (f.endsWith('.yaml') && !all.has(f.slice(0, -'.yaml'.length))) report.unused.push(`${lang}/${f}: there is no such lesson or checkpoint`);
  }
  for (const [name, fields] of all) {
    const { doc } = load(lang, name);
    const at = (/** @type {string} */ path) => `${lang}/${name}.yaml ${path}`;
    if (!doc) {
      report.notStarted.push(name);
      continue;
    }
    if (!Array.isArray(doc.reviews)) report.errors.push(`${at('reviews')}: say who has reviewed this file, [] for nobody`);
    else if (!doc.reviews.length) report.unreviewed.push(`${lang}/${name}.yaml`);
    const paths = new Set(fields.map((f) => f.path));
    for (const path of Object.keys(doc.strings)) if (!paths.has(path)) report.unused.push(at(path));
    for (const { path, en, hu } of fields) {
      const entry = doc.strings[path];
      const to = name === 'interface' ? entry : entry?.[lang];
      if (to == null) report.missing.push(at(path));
      else if (name !== 'interface' && !same(entry.en, en)) report.stale.push(at(path));
      else {
        report.done++;
        // A text with a number can have one translation per plural form.
        for (const one of name === 'interface' && typeof to === 'object' ? Object.values(to) : [to]) {
          for (const m of mistakes(en, one, hu)) report.errors.push(`${at(path)}: ${m}`);
          if (name === 'interface' && !same(slots(String(en)), slots(String(one)))) report.errors.push(`${at(path)}: the {names} differ`);
        }
      }
    }
  }
  return report;
}

/** Adds what has no translation yet, empty. @param {string} lang @param {string} what */
function add(lang, what) {
  const all = wanted();
  const name = [what, `lessons/${what}`, `assessments/${what}`].find((n) => all.has(n));
  if (!name) throw new Error(`${what}: there is no such lesson or checkpoint`);
  const { path, doc } = load(lang, name);
  const strings = { ...doc?.strings };
  for (const f of all.get(name) ?? []) strings[f.path] ??= name === 'interface' ? null : { en: f.en, [lang]: null };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stringify({ reviews: doc?.reviews ?? [], strings }, { lineWidth: 110 }));
  console.log(path);
}

/** The lines of a file with many of them become one line. @param {string[]} lines */
function byFile(lines) {
  const files = Map.groupBy(lines, (l) => l.split(' ')[0]);
  return [...files].flatMap(([file, of]) => (of.length > 20 ? [`${file}: ${of.length} texts`] : of));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [first, lang, ...names] = process.argv.slice(2);
  if (first === 'add') names.forEach((name) => add(lang, name));
  else {
    const all = wanted();
    let bad = false;
    for (const lang of languages()) {
      const r = check(lang, all);
      const list = (/** @type {string} */ title, /** @type {string[]} */ lines) => lines.length && console.log(`\n${title} (${lines.length})\n  ${lines.join('\n  ')}`);
      console.log(`${lang}: ${r.done} texts translated; ${r.stale.length} out of date and ${r.missing.length} missing, shown in English; ${r.notStarted.length} files not started`);
      list('WRONG: must be put right', r.errors);
      list('Out of date: the English has changed since', r.stale);
      list('Missing', byFile(r.missing));
      list('Belongs to nothing any more: remove', r.unused);
      list('Not reviewed by anybody', r.unreviewed);
      bad ||= r.errors.length > 0 || (first === '--strict' && r.stale.length + r.missing.length > 0);
    }
    process.exitCode = bad ? 1 : 0;
  }
}
