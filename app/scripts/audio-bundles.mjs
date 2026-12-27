// Bundles of audio as release assets on a PRIVATE companion repository.
//   npm run audio:pack -- <bundle>   tar the bundle's files into dist-audio/
//   npm run audio:push -- <bundle>   pack, then upload to release audio-<bundle>
//   npm run audio:pull               download every bundle that is not on disk
// Use a new bundle name for each batch: a push replaces that release's archive.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, bundleOf, clipName, loadManifest, sha256File } from './audio-manifest.mjs';

export const ASSETS_REPO = 'jaypaulb/learninghungarian-assets';
const DIST = 'dist-audio';

const manifest = loadManifest();
const clipsOf = (/** @type {string} */ bundle) =>
  Object.entries(manifest).flatMap(([id, entry]) =>
    entry.files.filter((c) => bundleOf(entry, c) === bundle).map((c) => ({ name: clipName(c.voice, id), sha256: c.sha256 }))
  );
const isOnDisk = (/** @type {{ name: string, sha256: string }} */ c) =>
  existsSync(join(AUDIO_DIR, c.name)) && sha256File(join(AUDIO_DIR, c.name)) === c.sha256;
const gh = (/** @type {string[]} */ ...args) => execFileSync('gh', [...args, '--repo', ASSETS_REPO], { stdio: 'inherit' });

/** Only the listed names go in or come out of an archive. */
function tar(/** @type {string[]} */ args, /** @type {string[]} */ names) {
  const list = join(DIST, 'files.txt');
  writeFileSync(list, `${names.join('\n')}\n`);
  execFileSync('tar', [...args, '-C', AUDIO_DIR, '-T', list], { stdio: 'inherit' });
}

function pack(/** @type {string | undefined} */ bundle) {
  if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) {
    throw new Error(`give a bundle name (a-z, 0-9, -), not "${GIT_BUNDLE}": npm run audio:pack -- <bundle>`);
  }
  const clips = clipsOf(bundle);
  if (!clips.length) throw new Error(`no clip in the manifest belongs to bundle "${bundle}"`);
  const bad = clips.filter((c) => !isOnDisk(c));
  if (bad.length) throw new Error(`cannot pack "${bundle}", missing or changed: ${bad.map((c) => c.name).join(', ')}`);
  mkdirSync(DIST, { recursive: true });
  const file = join(DIST, `audio-${bundle}.tar`);
  tar(['-cf', file], clips.map((c) => c.name));
  console.log(`Packed ${clips.length} clips into ${file}`);
  return file;
}

function push(/** @type {string | undefined} */ bundle) {
  const file = pack(bundle);
  const visibility = execFileSync('gh', ['repo', 'view', ASSETS_REPO, '--json', 'visibility', '--jq', '.visibility'], { encoding: 'utf8' }).trim();
  if (visibility !== 'PRIVATE') throw new Error(`${ASSETS_REPO} is ${visibility}: audio bundles must not be public`);
  const tag = `audio-${bundle}`;
  if (spawnSync('gh', ['release', 'view', tag, '--repo', ASSETS_REPO], { stdio: 'ignore' }).status === 0) {
    gh('release', 'upload', tag, file, '--clobber');
  } else {
    gh('release', 'create', tag, file, '--title', tag, '--notes', `Audio bundle ${bundle}. Private: do not publish.`);
  }
  console.log(`Pushed ${file} to ${ASSETS_REPO} release ${tag}`);
}

function pull() {
  const bundles = new Set(Object.values(manifest).flatMap((e) => e.files.map((c) => bundleOf(e, c))));
  bundles.delete(GIT_BUNDLE);
  let pulled = 0;
  for (const bundle of [...bundles].sort()) {
    const wanted = clipsOf(bundle).filter((c) => !isOnDisk(c));
    if (!wanted.length) continue;
    mkdirSync(DIST, { recursive: true });
    const archive = `audio-${bundle}.tar`;
    gh('release', 'download', archive.slice(0, -4), '--pattern', archive, '--dir', DIST, '--clobber');
    tar(['-xf', join(DIST, archive)], wanted.map((c) => c.name));
    const bad = wanted.filter((c) => !isOnDisk(c));
    if (bad.length) throw new Error(`release ${archive} does not match the manifest: ${bad.map((c) => c.name).join(', ')}`);
    pulled += wanted.length;
  }
  console.log(`Audio pull OK: ${pulled} clips from ${bundles.size} bundle(s).`);
}

const [command, bundle] = process.argv.slice(2);
if (command === 'pack') pack(bundle);
else if (command === 'push') push(bundle);
else if (command === 'pull') pull();
else throw new Error('usage: audio-bundles.mjs pack|push <bundle> | pull');
