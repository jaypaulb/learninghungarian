// Both runners call this once before workers start and run the returned cleanup after they stop.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default function testTemp() {
  const previous = process.env.TMPDIR;
  const root = mkdtempSync(join(tmpdir(), 'lh-tests-'));
  process.env.TMPDIR = root;
  return () => {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
    rmSync(root, { recursive: true, force: true });
  };
}
