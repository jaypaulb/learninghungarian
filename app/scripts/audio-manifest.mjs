// The audio manifest (app/audio-manifest.json) says which clips exist, so the
// files themselves can live outside git. Load, add to, save and verify it here.
//   npm run audio:verify   every entry is on disk with its checksum, and no clip lacks an entry
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validTimes } from './audio-timings-lib.mjs';
import { clipUrl } from './clip-url.mjs';
import { audioId, PAIR_VOICES, VOICE_KEYS } from './audio-lib.mjs';

/**
 * @typedef {{ voice: string, sha256: string, bundle?: string, source?: string, author?: string,
 *             licence?: string, licenceUrl?: string, sourceUrl?: string, qa?: 'pass' | 'flagged' | 'listen',
 *             heard?: string, why?: string, tries?: number }} Clip
 *   `bundle` is only set when it differs from the entry's (a voice added later);
 *   `source` to `sourceUrl` are for recordings that are not generated; the last four
 *   are written by audio-qa.mjs (`heard` and `why` describe a clip that failed).
 * @typedef {{ text: string, chars: number, bundle: string, files: Clip[] }} Entry
 * @typedef {Record<string, Entry>} Manifest
 */

export const MANIFEST_PATH = process.env.AUDIO_MANIFEST ?? 'audio-manifest.json';
export const AUDIO_DIR = process.env.AUDIO_DIR ?? 'static/audio';
/** The bundle of the clips committed to this repository: never packed or pulled. */
export const GIT_BUNDLE = 'in-git';
/** Bundle names become file names and release tags. */
export const BUNDLE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Ids, voices and bundle names become file paths and release tags, so every one is
 * checked here, before anything touches the file system.
 * @returns {Manifest}
 */
export function loadManifest(path = MANIFEST_PATH) {
  return parseManifest(readFileSync(path, 'utf8'), path);
}

export function parseManifest(/** @type {string} */ json, /** @type {string} */ path) {
  const manifest = /** @type {Manifest} */ (JSON.parse(json));
  for (const [id, entry] of Object.entries(manifest)) {
    const bad = (/** @type {string} */ what) => new Error(`${path}: ${what} in entry ${JSON.stringify(id)}`);
    if (!/^[0-9a-f]{20}$/.test(id)) throw bad('bad id');
    for (const clip of entry.files) {
      if (!VOICE_KEYS.includes(clip.voice)) throw bad(`unknown voice ${JSON.stringify(clip.voice)}`);
      const bundle = bundleOf(entry, clip);
      if (typeof bundle !== 'string' || !BUNDLE_NAME.test(bundle)) throw bad(`bad bundle name ${JSON.stringify(bundle)}`);
    }
  }
  return manifest;
}

/** Sorted, so that two branches adding clips merge cleanly. */
export function saveManifest(/** @type {Manifest} */ manifest, path = MANIFEST_PATH) {
  const sorted = Object.fromEntries(
    Object.keys(manifest).sort().map((id) => [id, { ...manifest[id], files: [...manifest[id].files].sort((a, b) => a.voice.localeCompare(b.voice)) }])
  );
  writeFileSync(`${path}.tmp`, `${JSON.stringify(sorted, null, 1)}\n`);
  renameSync(`${path}.tmp`, path);
}

export function sha256File(/** @type {string} */ path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export const clipName = (/** @type {string} */ voice, /** @type {string} */ id) => `${voice}/${id}.mp3`;

export const bundleOf = (/** @type {Entry} */ entry, /** @type {Clip} */ clip) => clip.bundle ?? entry.bundle;

export function hasVoice(/** @type {Manifest} */ manifest, /** @type {string} */ id, /** @type {string} */ voice) {
  return Boolean(manifest[id]?.files.some((f) => f.voice === voice));
}

/**
 * Add or replace one clip.
 * @param {Manifest} manifest
 * @param {{ text: string, bundle: string } & Clip} clip
 */
export function addClip(manifest, { text, bundle, ...clip }) {
  if (!VOICE_KEYS.includes(clip.voice)) throw new Error(`unknown voice "${clip.voice}" (see audio-lib.mjs)`);
  if (!BUNDLE_NAME.test(bundle)) throw new Error(`bad bundle name "${bundle}": use a-z, 0-9 and -`);
  const spoken = text.trim();
  const entry = (manifest[audioId(spoken)] ??= { text: spoken, chars: spoken.length, bundle, files: [] });
  entry.files = [...entry.files.filter((f) => f.voice !== clip.voice), { ...clip, ...(bundle !== entry.bundle && { bundle }) }];
}

/**
 * The address of the clip for `text`, or an error that names it. Only the manifest is
 * read: the file need not be on this machine.
 * @param {Manifest} manifest
 * @param {string} text
 * @param {import('./audio-lib.mjs').VoiceKind} kind single takes the `n` clip, male the `m` clip (whose address is
 *   never swapped); both take the pair if another type made one. dialogue takes the `d` clip and nothing else;
 *   every needs all of PAIR_VOICES, and gives the `f` clip
 * @param {string} context
 */
export function requireAudio(manifest, text, kind, context) {
  const id = audioId(text);
  if (kind === 'single' && hasVoice(manifest, id, 'n')) return clipUrl(manifest, id, 'n');
  if (kind === 'male' && hasVoice(manifest, id, 'm')) return clipUrl(manifest, id, 'm');
  if (kind === 'dialogue' && hasVoice(manifest, id, 'd')) return clipUrl(manifest, id, 'd');
  const missing = (kind === 'every' ? PAIR_VOICES : ['f', 'm']).filter((voice) => !hasVoice(manifest, id, voice));
  if (!missing.length && kind !== 'dialogue') return clipUrl(manifest, id, 'f');
  const voices = kind === 'dialogue' ? 'd' : kind === 'single' ? 'n' : kind === 'male' ? 'm' : missing.join(' and ');
  throw new Error(`${context}: missing ${voices} audio for "${text}" (id ${id}) in ${MANIFEST_PATH} — run npm run audio:generate`);
}

/** Every problem between the manifest and the files in `dir`; empty when they agree. */
export function verifyManifest(/** @type {Manifest} */ manifest, dir = AUDIO_DIR) {
  /** @type {string[]} */
  const problems = [];
  const listed = new Set();
  for (const [id, entry] of Object.entries(manifest)) {
    if (audioId(entry.text) !== id) problems.push(`${id}: not the id of "${entry.text}"`);
    if (entry.chars !== entry.text.length) problems.push(`${id}: chars is ${entry.chars}, the text has ${entry.text.length}`);
    for (const clip of entry.files) {
      const name = clipName(clip.voice, id);
      listed.add(name);
      if (!VOICE_KEYS.includes(clip.voice)) problems.push(`${name}: unknown voice`);
      if (!BUNDLE_NAME.test(bundleOf(entry, clip))) problems.push(`${name}: bad bundle name`);
      if ((clip.source || clip.sourceUrl) && !(clip.author && clip.licence)) problems.push(`${name}: a recording needs author and licence`);
      if (!existsSync(join(dir, name))) problems.push(`${name}: file missing ("${entry.text}")`);
      else if (sha256File(join(dir, name)) !== clip.sha256) problems.push(`${name}: checksum differs ("${entry.text}")`);
    }
  }
  for (const found of /** @type {string[]} */ (readdirSync(dir, { recursive: true }))) {
    if (found.endsWith('.mp3') && !listed.has(found)) problems.push(`${found}: no manifest entry`);
  }
  return problems;
}

/** The clips in audio-timings/ whose times are not used: of another take than the manifest lists, or making no sense. */
export function unusedTimings(/** @type {Manifest} */ manifest, dir = 'audio-timings') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .flatMap((name) => {
      try {
        return Object.entries(/** @type {Record<string, { sha256?: string, ms?: unknown } | null>} */ (Object(JSON.parse(readFileSync(join(dir, name), 'utf8')))));
      } catch {
        console.log(`${join(dir, name)} does not parse: its clips get no word highlighting. Restore it from git.`);
        return [];
      }
    })
    .filter(([key, entry]) => {
      const [voice, id] = key.split('/');
      return !(Object.hasOwn(manifest, id) && manifest[id].files.some((f) => f.voice === voice && f.sha256 === entry?.sha256) && validTimes(entry?.ms));
    })
    .map(([key]) => key);
}

/** Says which word times are not used. Not a failure: those clips play with their sentence highlighted. */
export function reportTimings(/** @type {Manifest} */ manifest, dir = 'audio-timings') {
  const unused = unusedTimings(manifest, dir);
  if (unused.length) console.log(`${unused.length} word timings are not used, of an older clip or times that make no sense (npm run audio:timings): ${unused.slice(0, 5).join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'verify') throw new Error('usage: audio-manifest.mjs verify');
  const manifest = loadManifest();
  const problems = verifyManifest(manifest);
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error(`Audio verify FAILED: ${problems.length} problem(s). Missing files: npm run audio:pull`);
    process.exit(1);
  }
  const clips = Object.values(manifest).reduce((n, e) => n + e.files.length, 0);
  // Not a problem: the reader highlights the sentence alone for a clip that was bought again.
  reportTimings(manifest);
  console.log(`Audio verify OK: ${Object.keys(manifest).length} texts, ${clips} clips.`);
}
