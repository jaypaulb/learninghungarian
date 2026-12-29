import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { loadTimings, withTimes } from './timings';
import { clipUrl } from '../../../../scripts/clip-url.mjs';
import { unusedTimings } from '../../../../scripts/audio-manifest.mjs';

const ID = 'a'.repeat(20);
const dir = mkdtempSync(join(tmpdir(), 'timings-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, 't'));
writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ [ID]: { files: [{ voice: 'f', sha256: '1' }, { voice: 'm', sha256: '2' }] } }));
const good = { sha256: '1', ms: [0, 100, 200, 300] };
writeFileSync(join(dir, 't', 'one.json'), JSON.stringify({ [`f/${ID}`]: good, [`m/${ID}`]: { ...good, sha256: 'an older clip' } }));
const timings = loadTimings(join(dir, 't'), join(dir, 'manifest.json'));
const sentence = { audioUrl: `/audio/f/${ID}.mp3`, tokens: [{ t: 'a', g: '' }, { t: 'b', g: '' }] };

describe('withTimes', () => {
  it('gives a sentence the times of the clips they were made from, and of no other', () => {
    expect(withTimes([sentence], timings)[0].times).toEqual({ f: [0, 100, 200, 300] });
  });

  it('gives no times for a clip made again since it was timed, so its sentence alone is marked', () => {
    // the fixture's times for `m` name an older clip than the manifest does
    expect(withTimes([sentence], timings)[0].times).not.toHaveProperty('m');
  });

  it('finds the clip in an address that also names its bytes', () => {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    const versioned = { ...sentence, audioUrl: clipUrl(manifest, ID, 'f') };
    expect(versioned.audioUrl).toContain('?v=');
    expect(withTimes([versioned], timings)[0].times).toEqual({ f: good.ms });
  });

  it('leaves a sentence alone when its words are not those that were timed, or it has no clip', () => {
    const fewer = { ...sentence, tokens: [sentence.tokens[0]] };
    const silent = { ...sentence, audioUrl: null };
    expect(withTimes([fewer, silent], timings)).toEqual([fewer, silent]);
  });

  it('works without the folder', () => {
    expect(withTimes([sentence], loadTimings(join(dir, 'none'), join(dir, 'manifest.json')))).toEqual([sentence]);
  });
});

describe('times that make no sense', () => {
  /** What the sentence gets from a folder with these files in it. */
  const read = (files: Record<string, string>) => {
    const folder = mkdtempSync(join(dir, 'bad-'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
    return withTimes([sentence], loadTimings(folder, join(dir, 'manifest.json')))[0].times;
  };
  const clipWith = (entry: unknown) => JSON.stringify({ [`f/${ID}`]: entry });

  it.each([
    ['a clip that is null', 'null'],
    ['a clip without times', '{"sha256":"1"}'],
    ['no list', '{"sha256":"1","ms":"0,100"}'],
    ['a time that is not a number', '{"sha256":"1","ms":[400,600,null,1200]}'],
    ['a time that is not finite', '{"sha256":"1","ms":[0,100,200,1e999]}'],
    ['a negative time', '{"sha256":"1","ms":[-5,100,200,300]}'],
    ['an end before its start', '{"sha256":"1","ms":[100,0,200,300]}'],
    ['a word before the one before it', '{"sha256":"1","ms":[200,300,0,100]}'],
    ['a start without an end', '{"sha256":"1","ms":[0,100,200]}'],
    ['two words with one start', '{"sha256":"1","ms":[400,800,400,500]}'],
    ['too few words', '{"sha256":"1","ms":[0,100]}'],
    ['too many words', '{"sha256":"1","ms":[0,1,2,3,4,5]}']
  ])('leaves the sentence alone for %s', (_, entry) => {
    expect(read({ 'one.json': `{"f/${ID}":${entry}}` })).toBeUndefined();
  });

  it('passes over a key that names what every object has, and reads the other clips', () => {
    const file = JSON.stringify({ 'f/constructor': {}, 'f/__proto__': {}, constructor: {}, [`f/${ID}`]: good });
    expect(read({ 'one.json': file })).toEqual({ f: good.ms });
    const folder = mkdtempSync(join(dir, 'keys-'));
    writeFileSync(join(folder, 'one.json'), file);
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(unusedTimings(manifest, folder)).toEqual(['f/constructor', 'f/__proto__', 'constructor']);
  });

  it.each([['cut short', '{"f/'], ['null', 'null'], ['empty', '']])('passes over a file that is %s, and reads the others', (_, text) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(read({ 'a.json': text, 'b.json': clipWith(good), 'c.json': text })).toEqual({ f: good.ms });
    error.mockRestore();
  });
});
