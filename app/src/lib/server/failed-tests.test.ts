import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

function failures(report: object | null, log = '') {
  const dir = mkdtempSync(join(tmpdir(), 'failed-tests-'));
  const [json, output] = [join(dir, 'r.json'), join(dir, 'r.log')];
  if (report) writeFileSync(json, JSON.stringify(report));
  writeFileSync(output, log);
  return execFileSync('node', ['scripts/failed-tests.mjs', json, output], { encoding: 'utf8' }).trim().split('\n');
}

it('names the failed tests of a vitest report, and a file whose hook failed', () => {
  const t = (title: string, status: string, failureMessages: string[] = []) => ({ ancestorTitles: ['', 'import'], title, status, failureMessages });
  const report = {
    testResults: [
      { name: `${process.cwd()}/src/a.test.ts`, status: 'failed', message: '', assertionResults: [t('fine', 'passed'), t('retires', 'failed', ['\u001b[31merror: deadlock detected\u001b[0m\n    at x'])] },
      { name: `${process.cwd()}/src/b.test.ts`, status: 'failed', message: 'connect ECONNREFUSED', assertionResults: [t('later', 'skipped')] }
    ]
  };
  expect(failures(report)).toEqual(['src/a.test.ts import > retires: error: deadlock detected', 'src/b.test.ts: connect ECONNREFUSED']);
});

it('names the failed and flaky tests of a Playwright report', () => {
  const spec = (title: string, status: string, message?: string) => ({
    title, file: 'x.spec.ts', line: 7, tests: [{ projectName: 'chromium', status, results: [message ? { error: { message } } : {}, {}] }]
  });
  const suites = [{ title: 'x.spec.ts', specs: [spec('works', 'expected')], suites: [{ title: 'exam', specs: [spec('saves', 'unexpected', '\nError: gone\nCall log:'), spec('loads', 'flaky', 'Error: slow')] }] }];
  expect(failures({ suites, errors: [] })).toEqual(['[chromium] x.spec.ts:7 exam > saves: Error: gone', '[chromium] x.spec.ts:7 exam > loads: Error: slow']);
});

it('gives the last error of the output when the run failed outside every test', () => {
  const log = 'Error: expected by a test\n⎯ Unhandled Errors ⎯\nError: Connection terminated\n';
  expect(failures({ testResults: [] }, log)).toEqual(['no test failed, but the run did: Error: Connection terminated']);
  expect(failures(null, log)).toEqual(['no test failed, but the run did: Error: Connection terminated']);
});
