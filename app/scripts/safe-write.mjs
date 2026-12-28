// Writing audio and picture files: never through a symbolic link, never half a file.
import { constants, copyFileSync, lstatSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

/**
 * Throws if `dir/name`, or any folder on the way to it, is a symbolic link. Checked from
 * the working directory down; for a `dir` outside it, from `dir` down.
 */
export function refuseLinks(/** @type {string} */ dir, name = '') {
  const target = resolve(dir, name);
  const inside = relative(process.cwd(), target).split(sep)[0] !== '..';
  let path = inside ? process.cwd() : dirname(resolve(dir));
  for (const part of relative(path, target).split(sep)) {
    path = join(path, part);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`refusing to write through a symbolic link: ${path}`);
  }
}

/** Copy `source` to `dir/name` through a new temporary file, moved into place in one step. */
export function installFile(/** @type {string} */ source, /** @type {string} */ dir, /** @type {string} */ name) {
  refuseLinks(dir, name);
  const file = join(dir, name);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.part`;
  rmSync(tmp, { force: true });
  copyFileSync(source, tmp, constants.COPYFILE_EXCL);
  renameSync(tmp, file);
}
