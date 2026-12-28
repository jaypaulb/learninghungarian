// Bundles of files kept outside git, as release assets on a PRIVATE companion repository.
// <kind> is `audio` or `img`; npm run audio:pack|push|pull are the `audio` kind.
//   npm run assets:pack -- <kind> <bundle>   tar the bundle's files into dist-audio/
//   npm run assets:push -- <kind> <bundle>   pack, then upload to release <kind>-<bundle>
//   npm run assets:pull -- <kind>            download every bundle that is not on disk
//   npm run assets:verify -- <kind>          every listed file is on disk with its checksum
// Use a new bundle name for each batch: a push replaces that release's archive.
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, bundleOf, clipName, loadManifest, sha256File, verifyManifest } from './audio-manifest.mjs';
import { IMAGE_DIR, imageFiles, loadImageManifest, verifyImages } from './image-manifest.mjs';
import { refuseLinks } from './safe-write.mjs';

export const ASSETS_REPO = 'jaypaulb/learninghungarian-assets';
const DIST = 'dist-audio';

/** What the commands need to know about a kind: where its files are and what its manifest lists. */
const KINDS = {
  audio: {
    dir: AUDIO_DIR,
    files: () =>
      Object.entries(loadManifest()).flatMap(([id, entry]) =>
        entry.files.map((c) => ({ name: clipName(c.voice, id), sha256: c.sha256, bundle: bundleOf(entry, c) }))
      ),
    verify: () => verifyManifest(loadManifest())
  },
  img: { dir: IMAGE_DIR, files: () => imageFiles(loadImageManifest()), verify: () => verifyImages(loadImageManifest()) }
};
/** A regular file with the manifest's checksum: a link, hard or soft, does not count. */
function isClip(/** @type {string} */ dir, /** @type {{ name: string, sha256: string }} */ c) {
  const stat = lstatSync(join(dir, c.name), { throwIfNoEntry: false });
  return Boolean(stat?.isFile() && stat.nlink === 1 && sha256File(join(dir, c.name)) === c.sha256);
}
const gh = (/** @type {string[]} */ ...args) => execFileSync('gh', [...args, '--repo', ASSETS_REPO], { stdio: 'inherit' });

/** Only the listed names go in or come out of an archive. */
function tar(/** @type {string[]} */ args, /** @type {string} */ dir, /** @type {string[]} */ names) {
  refuseLinks(DIST, 'files.txt');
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
  // all of them before anything changes: a link would put a verified file outside `dir`
  for (const c of clips) refuseLinks(dir, c.name);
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

function pack(/** @type {keyof typeof KINDS} */ kind, /** @type {string | undefined} */ bundle) {
  if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) {
    throw new Error(`give a bundle name (a-z, 0-9, -), not "${GIT_BUNDLE}": npm run assets:pack -- ${kind} <bundle>`);
  }
  const { dir, files } = KINDS[kind];
  const clips = files().filter((c) => c.bundle === bundle);
  if (!clips.length) throw new Error(`no file in the ${kind} manifest belongs to bundle "${bundle}"`);
  const bad = clips.filter((c) => !isClip(dir, c));
  if (bad.length) throw new Error(`cannot pack "${bundle}", missing or changed: ${bad.map((c) => c.name).join(', ')}`);
  const file = join(DIST, `${kind}-${bundle}.tar`);
  refuseLinks(DIST, `${kind}-${bundle}.tar`);
  tar(['-cf', resolve(file)], dir, clips.map((c) => c.name));
  console.log(`Packed ${clips.length} files into ${file}`);
  return file;
}

function push(/** @type {keyof typeof KINDS} */ kind, /** @type {string | undefined} */ bundle) {
  const file = pack(kind, bundle);
  const visibility = execFileSync('gh', ['repo', 'view', ASSETS_REPO, '--json', 'visibility', '--jq', '.visibility'], { encoding: 'utf8' }).trim();
  if (visibility !== 'PRIVATE') throw new Error(`${ASSETS_REPO} is ${visibility}: asset bundles must not be public`);
  const tag = `${kind}-${bundle}`;
  if (spawnSync('gh', ['release', 'view', tag, '--repo', ASSETS_REPO], { stdio: 'ignore' }).status === 0) {
    gh('release', 'upload', tag, file, '--clobber');
  } else {
    gh('release', 'create', tag, file, '--title', tag, '--notes', `Bundle ${tag}. Private: do not publish.`);
  }
  console.log(`Pushed ${file} to ${ASSETS_REPO} release ${tag}`);
}

function pull(/** @type {keyof typeof KINDS} */ kind) {
  const { dir, files } = KINDS[kind];
  const all = files().filter((c) => c.bundle !== GIT_BUNDLE);
  const bundles = [...new Set(all.map((c) => c.bundle))].sort();
  let pulled = 0;
  for (const bundle of bundles) {
    const wanted = all.filter((c) => c.bundle === bundle && !isClip(dir, c));
    if (!wanted.length) continue;
    mkdirSync(DIST, { recursive: true });
    const archive = `${kind}-${bundle}.tar`;
    refuseLinks(DIST, archive);
    gh('release', 'download', `${kind}-${bundle}`, '--pattern', archive, '--dir', DIST, '--clobber');
    unpack(join(DIST, archive), wanted, dir);
    pulled += wanted.length;
  }
  console.log(`Pull OK (${kind}): ${pulled} files from ${bundles.length} bundle(s).`);
}

function verify(/** @type {keyof typeof KINDS} */ kind) {
  const problems = KINDS[kind].verify();
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`Verify FAILED (${kind}): ${problems.length} problem(s). Missing files: npm run assets:pull -- ${kind}`);
    process.exit(1);
  }
  console.log(`Verify OK (${kind}): ${KINDS[kind].files().length} files.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, kind, bundle] = process.argv.slice(2);
  const usage = 'usage: asset-bundles.mjs pack|push <audio|img> <bundle> | pull|verify <audio|img>';
  if (kind !== 'audio' && kind !== 'img') throw new Error(usage);
  if (command === 'pack') pack(kind, bundle);
  else if (command === 'push') push(kind, bundle);
  else if (command === 'pull') pull(kind);
  else if (command === 'verify') verify(kind);
  else throw new Error(usage);
}
