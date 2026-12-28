import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipFor, plan, rawName, wordVoice } from '../../../../scripts/dict/build-audio.mjs';
import { CommonsStop, commonsTitle, politeFetch, usable } from '../../../../scripts/dict/commons.mjs';
import { addClip } from '../../../../scripts/audio-manifest.mjs';
import { buyTake } from '../../../../scripts/audio-synth.mjs';
import { audioId } from '../../../../scripts/audio-lib.mjs';

const info = (License: string, Artist: string, LicenseShortName = 'CC BY-SA 4.0') => ({
  url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Hu-x.ogg',
  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Hu-x.ogg',
  extmetadata: { License: { value: License }, Artist: { value: Artist }, LicenseShortName: { value: LicenseShortName } }
});

describe('Commons recordings', () => {
  it('finds the file behind a dictionary address', () => {
    expect(commonsTitle('https://upload.wikimedia.org/wikipedia/commons/transcoded/6/6a/Hu-abba.ogg/Hu-abba.ogg.mp3')).toBe('File:Hu-abba.ogg');
    expect(commonsTitle('https://upload.wikimedia.org/wikipedia/commons/6/6a/Hu-%C3%A9n_is.ogg')).toBe('File:Hu-én is.ogg');
    expect(commonsTitle('https://example.com/x.mp3')).toBeNull();
  });

  it('takes only CC0, CC BY and CC BY-SA with a plainly stated author', () => {
    expect(usable(info('cc-by-sa-4.0', '<a href="//x">Jane &amp; Co</a>'))).toMatchObject({ author: 'Jane & Co', licence: 'CC BY-SA 4.0' });
    expect(usable(info('cc0', 'Jane', 'CC0'))).toMatchObject({ licence: 'CC0' });
    for (const refused of ['pd', 'gfdl', 'cc-by-nc-4.0', 'cc-by-nd-3.0', '']) expect(usable(info(refused, 'Jane'))).toBeNull();
    for (const author of ['', '<span></span>', 'Unknown author']) expect(usable(info('cc-by-4.0', author))).toBeNull();
    expect(usable(undefined)).toBeNull();
  });
});

describe('what audio is missing', () => {
  const recording = { url: 'u', author: 'a', licence: 'CC0', sourceUrl: 's' };
  const address = (name: string) => `https://upload.wikimedia.org/wikipedia/commons/6/6a/${name}.ogg`;

  it('takes a recording first, reuses a listed clip, and makes a shared text once', () => {
    const manifest = {};
    addClip(manifest, { text: 'alma', voice: 'f', bundle: 'in-git', sha256: '' });
    const { jobs } = plan(
      manifest,
      [
        { lemma: 'vár', audio: null },
        { lemma: 'vár', audio: [address('Hu-var')] },
        { lemma: 'alma', audio: null },
        { lemma: 'ház', audio: [address('refused')] }
      ],
      ['Vár a ház.', 'Vár a ház.', 'ház'],
      { 'File:Hu-var.ogg': recording, 'File:refused.ogg': null }
    );
    expect(jobs.map((j) => [j.voice, j.text])).toEqual([['commons', 'vár'], [wordVoice('ház'), 'ház'], ['n', 'Vár a ház.']]);
  });

  it('never sends a lone consonant to be spoken', () => {
    const words = ['l', 'a', 'ő'].map((lemma) => ({ lemma, audio: null }));
    expect(plan({}, words, [], {}).jobs.map((j) => j.text)).toEqual(['a', 'ő']);
  });

  it('keeps no download for an empty answer, so that the clip is bought again', async () => {
    const raw = join(mkdtempSync(join(tmpdir(), 'w12-')), 'alma.mp3');
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array()));
    await expect(buyTake('n', 'alma', raw)).rejects.toThrow(/empty audio/);
    expect(existsSync(raw)).toBe(false);
  });

  it('plays a recording for the word, never for a sentence of the same text', () => {
    const manifest = {};
    addClip(manifest, { text: 'igen', voice: 'commons', bundle: 'd', sha256: '', source: 'commons', author: 'a', licence: 'CC0', sourceUrl: 's' });
    expect(clipFor(manifest, 'igen')).toMatchObject({ audio: `commons/${audioId('igen')}`, source: 'commons', author: 'a' });
    expect(clipFor(manifest, 'igen', { recordings: false })).toBeNull();
  });

  it('gives the two voices to different words', () => {
    expect(new Set(['alma', 'körte', 'szilva', 'barack', 'meggy', 'dinnye'].map(wordVoice))).toEqual(new Set(['n', 'm']));
  });
});

describe('a resumed build', () => {
  const job = (file: string, author: string) => ({
    voice: 'commons',
    text: 'vár',
    recording: { url: `https://upload.wikimedia.org/wikipedia/commons/6/6a/${file}`, author, licence: 'CC0', sourceUrl: file }
  });

  it('never takes the download of one recording for another', () => {
    expect(rawName(job('A.ogg', 'Ann'))).toBe(rawName(job('A.ogg', 'Ann')));
    expect(rawName(job('B.ogg', 'Ann'))).not.toBe(rawName(job('A.ogg', 'Ann')));
    expect(rawName(job('A.ogg', 'Ben'))).not.toBe(rawName(job('A.ogg', 'Ann')));
  });
});

describe('when Commons refuses', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('holds every request for as long as it asks, and stops when that is too long', async () => {
    vi.useFakeTimers();
    const at: number[] = [];
    const answers = [429, 200, 429];
    const waits = ['300', null, '3600'];
    vi.stubGlobal('fetch', async () => {
      at.push(Date.now());
      const i = at.length - 1;
      return new Response('', { status: answers[i], headers: waits[i] ? { 'retry-after': waits[i] } : {} });
    });
    const first = politeFetch('https://example.org/a', 0);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(at).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await first).status).toBe(200);
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(300_000);
    const second = expect(politeFetch('https://example.org/b', 0)).rejects.toThrow(CommonsStop);
    await vi.advanceTimersByTimeAsync(10);
    await second;
    // The next recording is not asked for at all.
    await expect(politeFetch('https://example.org/c', 0)).rejects.toThrow(CommonsStop);
    expect(at).toHaveLength(3);
  });
});
