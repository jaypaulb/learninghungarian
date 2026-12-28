// Prints one line per failed test, its name and the first line of its error, for the end of verify.sh:
//   node scripts/failed-tests.mjs <report.json of vitest or Playwright> [<output of the run>]
// When no test failed but the run did (an error outside every test), the last error line of the output.
import { existsSync, readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';

const [report, log] = process.argv.slice(2);
const line = (/** @type {string | undefined} */ text) =>
  stripVTControlCharacters(text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? 'no error message';
const file = (/** @type {string} */ path) => path.replace(`${process.cwd()}/`, '');

/** @type {string[]} */
const failures = [];
/** @type {(suite: any, titles: string[]) => void} */
const walk = (suite, titles) => {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) {
      if (test.status !== 'unexpected' && test.status !== 'flaky') continue;
      const error = test.results.find((/** @type {any} */ r) => r.error)?.error.message;
      failures.push(`[${test.projectName}] ${spec.file}:${spec.line} ${[...titles, spec.title].join(' > ')}: ${line(error)}`);
    }
  }
  for (const inner of suite.suites ?? []) walk(inner, [...titles, inner.title]);
};

if (existsSync(report)) {
  const r = JSON.parse(readFileSync(report, 'utf8'));
  for (const suite of r.suites ?? []) walk(suite, []);
  for (const error of r.errors ?? []) failures.push(line(error.message));
  for (const f of r.testResults ?? []) {
    const failed = f.assertionResults.filter((/** @type {any} */ t) => t.status === 'failed');
    for (const t of failed) {
      failures.push(`${file(f.name)} ${[...t.ancestorTitles, t.title].filter(Boolean).join(' > ')}: ${line(t.failureMessages[0])}`);
    }
    // A file that did not load, or a hook that failed.
    if (f.status === 'failed' && !failed.length) failures.push(`${file(f.name)}: ${line(f.message)}`);
  }
}
if (!failures.length && log && existsSync(log)) {
  const errors = stripVTControlCharacters(readFileSync(log, 'utf8')).split('\n').filter((l) => /^\s*(\w*Error|error)\b.*:/.test(l));
  failures.push(`no test failed, but the run did: ${line(errors.at(-1))}`);
}
for (const f of failures) console.log(f);
