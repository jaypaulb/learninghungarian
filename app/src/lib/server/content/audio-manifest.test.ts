import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { audioId, audioUrlFor, quotaCheck } from '../../../../scripts/audio-lib.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { addClip, loadManifest, requireAudio, saveManifest, sha256File, verifyManifest } from '../../../../scripts/audio-manifest.mjs';

const dir = mkdtempSync(join(tmpdir(), 'audio-manifest-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const clip = (voice: string, text: string) => {
  mkdirSync(join(dir, voice), { recursive: true });
  const file = join(dir, voice, `${audioId(text)}.mp3`);
  writeFileSync(file, `${voice} ${text}`);
  return { text, voice, sha256: sha256File(file) };
};

describe('audio manifest', () => {
  it('records a voice added later under its own bundle, and survives save and load', () => {
    const manifest = {};
    addClip(manifest, { ...clip('f', 'szia'), bundle: 'one' });
    addClip(manifest, { ...clip('n', 'szia'), bundle: 'two' });
    saveManifest(manifest, join(dir, 'manifest.json'));
    const entry = loadManifest(join(dir, 'manifest.json'))[audioId('szia')];
    expect(entry).toMatchObject({ text: 'szia', chars: 4, bundle: 'one' });
    expect(entry.files.map((f: { voice: string; bundle?: string }) => [f.voice, f.bundle])).toEqual([['f', undefined], ['n', 'two']]);
    expect(verifyManifest(manifest, dir)).toEqual([]);
    expect(() => addClip(manifest, { ...clip('x', 'szia'), bundle: 'one' })).toThrow('unknown voice');
    rmSync(join(dir, 'x'), { recursive: true });
  });

  it('reports a missing file, a changed file and an unlisted file', () => {
    const manifest = {};
    addClip(manifest, { ...clip('f', 'egy'), bundle: 'one' });
    addClip(manifest, { ...clip('m', 'egy'), bundle: 'one' });
    rmSync(join(dir, 'f', `${audioId('egy')}.mp3`));
    writeFileSync(join(dir, 'm', `${audioId('egy')}.mp3`), 'changed');
    const problems = verifyManifest(manifest, dir).join('\n');
    expect(problems).toContain(`f/${audioId('egy')}.mp3: file missing`);
    expect(problems).toContain(`m/${audioId('egy')}.mp3: checksum differs`);
    expect(problems).toContain(`f/${audioId('szia')}.mp3: no manifest entry`);
  });

  it('asks for the voices a use needs, and names what is missing', () => {
    const manifest = {};
    addClip(manifest, { ...clip('f', 'nem'), bundle: 'one' });
    expect(() => requireAudio(manifest, 'nem', 'paired', 'here')).toThrow(`here: missing m audio for "nem" (id ${audioId('nem')})`);
    expect(() => requireAudio(manifest, 'nem', 'single', 'here')).toThrow('missing n audio');
    addClip(manifest, { ...clip('m', 'nem'), bundle: 'one' });
    // a single use of a paired text takes the pair: generation does not make a third clip
    const paired = () => requireAudio(manifest, 'nem', 'single', 'here');
    const before = paired();
    expect(before).toBe(`${audioUrlFor('nem', 'f')}?v=${clip('f', 'nem').sha256.slice(0, 12)}-${clip('m', 'nem').sha256.slice(0, 12)}`);
    addClip(manifest, { text: 'nem', voice: 'm', sha256: 'a'.repeat(64), bundle: 'one' });
    expect(paired()).not.toBe(before);
    addClip(manifest, { ...clip('n', 'nem'), bundle: 'one' });
    expect(requireAudio(manifest, 'nem', 'single', 'here')).toBe(`/audio/n/${audioId('nem')}.mp3?v=${clip('n', 'nem').sha256.slice(0, 12)}`);
    // a dialogue read by one voice is not a dialogue
    expect(() => requireAudio(manifest, 'nem', 'dialogue', 'here')).toThrow('missing d audio');
    addClip(manifest, { ...clip('d', 'nem'), bundle: 'one' });
    expect(requireAudio(manifest, 'nem', 'dialogue', 'here')).toBe(`/audio/d/${audioId('nem')}.mp3?v=${clip('d', 'nem').sha256.slice(0, 12)}`);
  });
});

describe('quota guard', () => {
  const subscription = { character_count: 700, character_limit: 1000 };
  it('allows a run up to the share of the allowance and no further', () => {
    expect(quotaCheck(subscription, 100, 0.8).ok).toBe(true);
    expect(quotaCheck(subscription, 101, 0.8).ok).toBe(false);
  });
  it('refuses to guess', () => {
    expect(() => quotaCheck({}, 1, 0.8)).toThrow('allowance');
    expect(() => quotaCheck(subscription, 1, Number('80%'))).toThrow('AUDIO_QUOTA_SHARE');
  });
});
