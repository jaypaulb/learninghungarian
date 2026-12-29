import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';

const root = mkdtempSync(join(tmpdir(), 'audio-merge-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const cwd = join(root, 'app');
mkdirSync(cwd);
const path = join(cwd, 'audio-manifest.json');
const git = (args: string[], input?: string) => execFileSync('git', args, { cwd: root, input, encoding: 'utf8' }).trim();
git(['init', '-q']);

const id = 'a'.repeat(20);
const f = { voice: 'f', sha256: 'first', qa: 'pass' };
const m = { voice: 'm', sha256: 'second' };
const entry = (bundle: string, ...files: object[]) => ({ [id]: { text: 'test', chars: 4, bundle, files } });

function merge(base: object, branch: object, main: object) {
  const stages = [base, branch, main].map((manifest, i) => {
    const hash = git(['hash-object', '-w', '--stdin'], JSON.stringify(manifest));
    return `100644 ${hash} ${i + 1}\tapp/audio-manifest.json\n`;
  });
  git(['update-index', '--index-info'], stages.join(''));
  writeFileSync(path, 'unresolved');
  return spawnSync(process.execPath, [resolve('scripts/audio-merge.mjs')], { cwd, encoding: 'utf8' });
}

// Expected bytes from merge-audio-manifest.py, including the bundle position and trailing newline.
it('combines new voices under the main entry and preserves their bundles', () => {
  const result = merge({}, entry('branch', f), entry('main', m));
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('1 texts / 2 clips, clashes: 0');
  const expected = entry('main', { voice: 'f', sha256: 'first', bundle: 'branch', qa: 'pass' }, m);
  expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(expected, null, 1) + '\n');
});

it('keeps an identical addition once and drops a redundant bundle', () => {
  const result = merge({}, entry('one', f), entry('one', { ...f, bundle: 'one' }));
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(entry('one', f), null, 1) + '\n');
});

it('honours a removal when the other side left the voice alone', () => {
  const result = merge(entry('one', f, m), entry('one', m), entry('one', f, m));
  expect(result.status, result.stderr).toBe(0);
  expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(entry('one', m), null, 1) + '\n');
});

it('reports competing edits and leaves the conflict untouched', () => {
  const result = merge({}, entry('one', f), entry('one', { ...f, sha256: 'other' }));
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('clashes: 1');
  expect(result.stderr).toContain(`${id} test voice f`);
  expect(readFileSync(path, 'utf8')).toBe('unresolved');
});
