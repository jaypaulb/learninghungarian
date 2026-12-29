import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadTimings, withTimes } from './timings';

const ID = 'a'.repeat(20);
const dir = mkdtempSync(join(tmpdir(), 'timings-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, 't'));
writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ [ID]: { files: [{ voice: 'f', sha256: '1' }, { voice: 'm', sha256: '2' }] } }));
writeFileSync(join(dir, 't', 'one.json'), JSON.stringify({ [`f/${ID}`]: { sha256: '1', ms: [0, 100, 200, 300] }, [`m/${ID}`]: { sha256: 'an older clip', ms: [0, 100, 200, 300] } }));
const timings = loadTimings(join(dir, 't'), join(dir, 'manifest.json'));
const sentence = { audioUrl: `/audio/f/${ID}.mp3`, tokens: [{ t: 'a', g: '' }, { t: 'b', g: '' }] };

describe('withTimes', () => {
  it('gives a sentence the times of the clips they were made from, and of no other', () => {
    expect(withTimes([sentence], timings)[0].times).toEqual({ f: [0, 100, 200, 300] });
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
