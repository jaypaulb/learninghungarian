// Bundles of audio as release assets on a PRIVATE companion repository.
//   npm run audio:pack -- <bundle>   tar the bundle's files into dist-audio/
//   npm run audio:push -- <bundle>   pack, then upload to release audio-<bundle>
//   npm run audio:pull               download every bundle that is not on disk
// Use a new bundle name for each batch: a push replaces that release's archive.
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, bundleOf, clipName, loadManifest, sha256File } from './audio-manifest.mjs';

export const ASSETS_REPO = 'jaypaulb/learninghungarian-assets';
const DIST = 'dist-audio';

const clipsOf = (/** @type {import('./audio-manifest.mjs').Manifest} */ manifest, /** @type {string} */ bundle) =>
  Object.entries(manifest).flatMap(([id, entry]) =>
    entry.files.filter((c) => bundleOf(entry, c) === bundle).map((c) => ({ name: clipName(c.voice, id), sha256: c.sha256 }))
  );
/** A regular file with the manifest's checksum: a link, hard or soft, does not count. */
function isClip(/** @type {string} */ dir, /** @type {{ name: string, sha256: string }} */ c) {
  const stat = lstatSync(join(dir, c.name), { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && stat.nlink === 1 && sha256File(join(dir, c.name)) === c.sha256);
}
const gh = (/** @type {string[]} */ ...args) => execFileSync('gh', [...args, '--repo', ASSETS_REPO], { stdio: 'inherit' });

/** Only the listed names go in or come out of an archive. */
function tar(/** @type {string[]} */ args, /** @type {string} */ dir, /** @type {string[]} */ names) {
  mkdirSync(DIST, { recursive: true });
  const list = join(DIST, 'files.txt');
  writeFileSync(list, `${names.join('\n')}\n`);
  execFileSync('tar', [...args, '-C', dir, '-T', resolve(list)], { stdio: 'inherit' });
}

/**
 * Unpack `clips` from `archive` into `dir`. They are extracted into an empty folder and
 * moved into place only when every one is a regular file with its checksum, so a bad or
 * cut-off archive changes nothing.
 * @param {string} archive
 * @param {{ name: string, sha256: string }[]} clips
 * @param {string} dir
 */
export function unpack(archive, clips, dir) {
  mkdirSync(dir, { recursive: true });
  const staging = mkdtempSync(join(dir, '.unpack-'));
  try {
    tar(['-xf', resolve(archive)], staging, clips.map((c) => c.name));
    const bad = clips.filter((c) => !lstatSync(join(staging, dirname(c.name)), { throwIfNoEntry: false })?.isDirectory() || !isClip(staging, c));
    if (bad.length) throw new Error(`${archive} does not match the manifest, nothing changed: ${bad.map((c) => c.name).join(', ')}`);
    for (const c of clips) {
      mkdirSync(join(dir, dirname(c.name)), { recursive: true });
      renameSync(join(staging, c.name), join(dir, c.name));
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function pack(/** @type {string | undefined} */ bundle) {
  if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) {
    throw new Error(`give a bundle name (a-z, 0-9, -), not "${GIT_BUNDLE}": npm run audio:pack -- <bundle>`);
  }
  const clips = clipsOf(loadManifest(), bundle);
  if (!clips.length) throw new Error(`no clip in the manifest belongs to bundle "${bundle}"`);
  const bad = clips.filter((c) => !isClip(AUDIO_DIR, c));
  if (bad.length) throw new Error(`cannot pack "${bundle}", missing or changed: ${bad.map((c) => c.name).join(', ')}`);
  const file = join(DIST, `audio-${bundle}.tar`);
  tar(['-cf', resolve(file)], AUDIO_DIR, clips.map((c) => c.name));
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
  const manifest = loadManifest();
  const bundles = new Set(Object.values(manifest).flatMap((e) => e.files.map((c) => bundleOf(e, c))));
  bundles.delete(GIT_BUNDLE);
  let pulled = 0;
  for (const bundle of [...bundles].sort()) {
    const wanted = clipsOf(manifest, bundle).filter((c) => !isClip(AUDIO_DIR, c));
    if (!wanted.length) continue;
    mkdirSync(DIST, { recursive: true });
    const archive = `audio-${bundle}.tar`;
    gh('release', 'download', `audio-${bundle}`, '--pattern', archive, '--dir', DIST, '--clobber');
    unpack(join(DIST, archive), wanted, AUDIO_DIR);
    pulled += wanted.length;
  }
  console.log(`Audio pull OK: ${pulled} clips from ${bundles.size} bundle(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, bundle] = process.argv.slice(2);
  if (command === 'pack') pack(bundle);
  else if (command === 'push') push(bundle);
  else if (command === 'pull') pull();
  else throw new Error('usage: audio-bundles.mjs pack|push <bundle> | pull');
}
