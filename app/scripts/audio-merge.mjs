// Merge the three index stages while git merge origin/main is stopped.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual as same } from 'node:util';
import { bundleOf, parseManifest, saveManifest } from './audio-manifest.mjs';

const path = 'app/audio-manifest.json';

function stage(number) {
  const ref = `:${number}:${path}`;
  const json = execFileSync('git', ['show', ref], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
  return parseManifest(json, ref);
}

// Express all three versions relative to the output entry before comparing clips.
function clips(entry, defaultBundle) {
  const byVoice = new Map();
  for (const file of entry?.files ?? []) {
    const bundle = bundleOf(entry, file);
    const { bundle: _, ...clip } = file;
    if (bundle === defaultBundle) byVoice.set(file.voice, clip);
    else if (file.bundle) byVoice.set(file.voice, file);
    // A new override goes just after sha256, before QA or attribution fields.
    else byVoice.set(file.voice, { voice: file.voice, sha256: file.sha256, bundle, ...clip });
  }
  return byVoice;
}

function counts(manifest) {
  const entries = Object.values(manifest);
  return `${entries.length} texts / ${entries.reduce((n, entry) => n + entry.files.length, 0)} clips`;
}

function merge() {
  const [base, ours, theirs] = [1, 2, 3].map(stage);
  const merged = {};
  let clashes = 0;
  for (const id of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const { files: _, ...head } = theirs[id] ?? ours[id];
    const [before, branch, main] = [base, ours, theirs].map(m => clips(m[id], head.bundle));
    const files = [];
    for (const voice of new Set([...branch.keys(), ...main.keys()])) {
      const a = branch.get(voice);
      const b = main.get(voice);
      const original = before.get(voice);
      let pick;
      if (same(a, b) || same(b, original)) pick = a;
      else if (same(a, original)) pick = b;
      else {
        console.error(`Clash: ${id} ${head.text} voice ${voice}`);
        clashes++;
        continue;
      }
      if (pick) files.push(pick);
    }
    if (files.length) merged[id] = { ...head, files };
  }
  console.log(`base ${counts(base)}, branch ${counts(ours)}, main ${counts(theirs)}, uncontested ${counts(merged)}, clashes: ${clashes}`);
  if (clashes) throw new Error('Resolve the clashes before staging. Manifest unchanged.');
  saveManifest(merged, 'audio-manifest.json');
  console.log(`Wrote ${path}. Review it, then git add ${path} from the repository root.`);
}

try {
  merge();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
