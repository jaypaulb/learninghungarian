// The record that a content file passed a check the server cannot run at start (stories, grammar
// pages): x.pass beside x.yaml, one line holding a hash of what was checked.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

export const passFile = (/** @type {string} */ file) => file.replace(/\.yaml$/, '.pass');

/** Why the record beside `file` does not cover `hash`, or false if it does. */
export function passProblem(/** @type {string} */ file, /** @type {string} */ hash, /** @type {string} */ changed) {
  const path = passFile(file);
  if (!existsSync(path)) return 'it has no recorded pass';
  return readFileSync(path, 'utf8').trim() !== hash && `${changed} since it passed`;
}

/** Writes the record, or with no hash (the check failed) removes it. */
export function recordPass(/** @type {string} */ file, /** @type {string | null} */ hash) {
  if (hash) writeFileSync(passFile(file), `${hash}\n`);
  else rmSync(passFile(file), { force: true });
}
