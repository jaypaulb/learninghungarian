// The image kind of the asset commands, and the illustration object of story YAML.
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { illustrationSchema } from '../../../../scripts/content-schema.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { sha256File } from '../../../../scripts/audio-manifest.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { loadImageManifest, requireIllustration, verifyImages } from '../../../../scripts/image-manifest.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { unpack } from '../../../../scripts/asset-bundles.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { installFile } from '../../../../scripts/safe-write.mjs';

const root = mkdtempSync(join(tmpdir(), 'image-assets-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('image manifest', () => {
  const load = (name: string, bundle: string) => {
    const file = join(root, 'm.json');
    writeFileSync(file, JSON.stringify({ [name]: { bundle, sha256: 'x' } }));
    return () => loadImageManifest(file);
  };

  it('rejects names that could leave the folder', () => {
    expect(load('stories/a.webp', 'one')).not.toThrow();
    expect(load('../a.webp', 'one')).toThrow('bad file name');
    expect(load('stories/../../a.webp', 'one')).toThrow('bad file name');
    expect(load('stories/a.webp', '../x')).toThrow('bad bundle name');
  });

  it('reports missing, changed and unlisted pictures', () => {
    mkdirSync(join(root, 'img', 'stories'), { recursive: true });
    writeFileSync(join(root, 'img', 'stories', 'ok.webp'), 'ok');
    writeFileSync(join(root, 'img', 'stories', 'changed.webp'), 'new');
    writeFileSync(join(root, 'img', 'stories', 'extra.webp'), 'x');
    const sha256 = sha256File(join(root, 'img', 'stories', 'ok.webp'));
    const entry = { bundle: 'one', sha256, prompt: 'p', seed: 1, model: 'm' };
    const manifest = { 'stories/ok.webp': entry, 'stories/changed.webp': entry, 'stories/gone.webp': entry };
    expect(verifyImages(manifest, join(root, 'img'))).toEqual([
      'stories/changed.webp: checksum differs',
      'stories/gone.webp: file missing',
      'stories/extra.webp: no manifest entry'
    ]);
  });
});

describe('story illustration', () => {
  const good = { file: 'stories/cat.webp', alt: 'A cat on a roof', prompt: 'a cat on a roof', seed: 7 };

  it('needs a file, alt text, a prompt and a seed', () => {
    expect(illustrationSchema.safeParse(good).success).toBe(true);
    for (const key of Object.keys(good)) expect(illustrationSchema.safeParse({ ...good, [key]: undefined }).success).toBe(false);
    expect(illustrationSchema.safeParse({ ...good, alt: '  ' }).success).toBe(false);
    expect(illustrationSchema.safeParse({ ...good, file: '../cat.webp' }).success).toBe(false);
  });
});

it('a story illustration must be listed in the image manifest', () => {
  const picture = { file: 'stories/cat.webp', alt: 'A cat', prompt: 'a cat', seed: 7 };
  expect(requireIllustration({ 'stories/cat.webp': { bundle: 'one', sha256: 'x', prompt: 'p', seed: 1, model: 'm' } }, picture, 'story s1')).toEqual(picture);
  expect(() => requireIllustration({}, picture, 'story s1')).toThrow('story s1: missing image "stories/cat.webp"');
  expect(() => requireIllustration({}, { ...picture, alt: '' }, 'story s1')).toThrow('bad illustration: alt');
});

// audio and pictures share these two writers
describe('nothing is written through a symbolic link', () => {
  const at = (...parts: string[]) => join(root, 'links', ...parts);
  const outside = at('outside');
  const source = at('source');
  const name = 'stories/a.webp';
  let archive = '';
  let sha256 = '';

  beforeAll(() => {
    for (const d of ['outside', 'pack/stories', 'linked-folder', 'linked-file/stories', 'plain']) mkdirSync(at(d), { recursive: true });
    writeFileSync(source, 'new');
    writeFileSync(at('outside', 'a.webp'), 'keep');
    writeFileSync(at('pack', name), 'new');
    archive = at('a.tar');
    execFileSync('tar', ['-cf', archive, '-C', at('pack'), name]);
    sha256 = sha256File(source);
    symlinkSync(outside, at('linked-folder', 'stories'));
    symlinkSync(at('outside', 'a.webp'), at('linked-file', name));
    symlinkSync(at('plain'), at('linked-root'));
  });

  it.each(['linked-folder', 'linked-file', 'linked-root'])('refuses %s, for an unpacked and a generated file', (dir) => {
    expect(() => unpack(archive, [{ name, sha256 }], at(dir))).toThrow('symbolic link');
    expect(() => installFile(source, at(dir), name)).toThrow('symbolic link');
    expect(readFileSync(at('outside', 'a.webp'), 'utf8')).toBe('keep');
    expect(readdirSync(outside)).toEqual(['a.webp']);
    expect(readdirSync(at('plain'))).toEqual([]);
  });

  it('replaces a plain file', () => {
    installFile(source, at('plain'), name);
    installFile(source, at('plain'), name);
    expect(readdirSync(at('plain', 'stories'))).toEqual(['a.webp']);
    expect(lstatSync(at('plain', name)).isFile()).toBe(true);
  });
});
