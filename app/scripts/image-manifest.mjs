// The image manifest (app/image-manifest.json) says which pictures exist, so the files
// can live outside git, like audio. tools/illustrate/make.py writes it.
// Keys are paths under static/img/, for example "stories/cat.webp".
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUNDLE_NAME, sha256File } from './audio-manifest.mjs';
import { illustrationSchema } from './content-schema.mjs';

/** @typedef {{ bundle: string, sha256: string, prompt: string, seed: number, model: string }} Picture */
/** @typedef {Record<string, Picture>} ImageManifest */

export const MANIFEST_PATH = process.env.IMAGE_MANIFEST ?? 'image-manifest.json';
export const IMAGE_DIR = process.env.IMAGE_DIR ?? 'static/img';
const NAME = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*\.webp$/;

/** Names and bundles become file paths and release tags, so both are checked here. */
export function loadImageManifest(path = MANIFEST_PATH) {
  const manifest = /** @type {ImageManifest} */ (JSON.parse(readFileSync(path, 'utf8')));
  for (const [name, picture] of Object.entries(manifest)) {
    if (!NAME.test(name)) throw new Error(`${path}: bad file name ${JSON.stringify(name)}`);
    if (typeof picture.bundle !== 'string' || !BUNDLE_NAME.test(picture.bundle)) throw new Error(`${path}: bad bundle name in ${name}`);
  }
  return manifest;
}

/**
 * A story's `illustration`, checked against the manifest only: the file need not be on
 * this machine. The counterpart of requireAudio.
 * @param {ImageManifest} manifest
 * @param {unknown} illustration
 * @param {string} context
 */
export function requireIllustration(manifest, illustration, context) {
  const parsed = illustrationSchema.safeParse(illustration);
  if (!parsed.success) {
    throw new Error(`${context}: bad illustration: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  if (!Object.hasOwn(manifest, parsed.data.file)) {
    throw new Error(`${context}: missing image "${parsed.data.file}" in ${MANIFEST_PATH} — run uv run tools/illustrate/make.py <prompt file>`);
  }
  return parsed.data;
}

export const imageFiles = (/** @type {ImageManifest} */ manifest) =>
  Object.entries(manifest).map(([name, { sha256, bundle }]) => ({ name, sha256, bundle }));

/** Every problem between the manifest and the files in `dir`; empty when they agree. */
export function verifyImages(/** @type {ImageManifest} */ manifest, dir = IMAGE_DIR) {
  /** @type {string[]} */
  const problems = [];
  for (const [name, { sha256 }] of Object.entries(manifest)) {
    if (!existsSync(join(dir, name))) problems.push(`${name}: file missing`);
    else if (sha256File(join(dir, name)) !== sha256) problems.push(`${name}: checksum differs`);
  }
  const found = existsSync(dir) ? /** @type {string[]} */ (readdirSync(dir, { recursive: true })) : [];
  for (const file of found) {
    if (file.endsWith('.webp') && !manifest[file]) problems.push(`${file}: no manifest entry`);
  }
  return problems;
}
