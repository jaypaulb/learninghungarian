// The image kind of the asset commands, and the illustration object of story YAML.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { illustrationSchema } from '../../../../scripts/content-schema.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { sha256File } from '../../../../scripts/audio-manifest.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { loadImageManifest, verifyImages } from '../../../../scripts/image-manifest.mjs';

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
