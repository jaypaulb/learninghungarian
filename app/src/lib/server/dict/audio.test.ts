import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipFor, plan, rawName, wordVoice } from '../../../../scripts/dict/build-audio.mjs';
import { CommonsStop, commonsTitle, download, politeFetch, usable } from '../../../../scripts/dict/commons.mjs';
import { addClip } from '../../../../scripts/audio-manifest.mjs';
import { buyTake, makeClip } from '../../../../scripts/audio-synth.mjs';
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

  it('never speaks the name of a part of a Wiktionary page', () => {
    const words = ['i/languages A to L', 'hogyan jutok el a/az …'].map((lemma) => ({ lemma, audio: null }));
    expect(plan({}, words, [], {}).jobs.map((j) => j.text)).toEqual(['hogyan jutok el a/az …']);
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

describe('a downloaded recording', () => {
  afterEach(() => vi.unstubAllGlobals());
  const good = 'https://upload.wikimedia.org/wikipedia/commons/6/6a/Hu-x.ogg';
  const answer = (body: Uint8Array<ArrayBuffer>, { status = 200, url = good, headers = {} } = {}) => {
    const res = new Response(body, { status, headers: { 'content-type': 'audio/mpeg', ...headers } });
    Object.defineProperty(res, 'url', { value: url });
    vi.stubGlobal('fetch', async () => res);
    return download(good, 0);
  };
  const bytes = new Uint8Array([1, 2, 3]);

  it('is taken when whole, audio and from upload.wikimedia.org', async () => {
    await expect(answer(bytes, { headers: { 'content-length': '3' } })).resolves.toEqual(Buffer.from(bytes));
    await expect(answer(bytes, { headers: { 'content-type': 'application/ogg' } })).resolves.toHaveLength(3);
  });

  it.each([
    ['another status', { status: 206 }, /HTTP 206/],
    ['another host', { url: 'https://example.com/x.mp3' }, /ended at/],
    ['another content type', { headers: { 'content-type': 'text/html' } }, /content type/],
    ['a size said to be too large', { headers: { 'content-length': '6000000' } }, /6000000 bytes/],
    ['a cut-off file', { headers: { 'content-length': '4' } }, /3 of 4 bytes/]
  ])('is refused for %s', async (_, how, why) => {
    await expect(answer(bytes, how)).rejects.toThrow(why);
  });

  it('is refused when more arrives than one word takes, or nothing', async () => {
    await expect(answer(new Uint8Array(5_000_001))).rejects.toThrow(/more than/);
    await expect(answer(new Uint8Array())).rejects.toThrow(/empty/);
  });

  it('is not kept when no clip can be made of it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'w12-'));
    const raw = join(dir, 'x.mp3');
    writeFileSync(raw, 'not audio');
    const credit = { source: 'commons', author: 'a', licence: 'CC0', sourceUrl: 's' };
    await expect(makeClip({}, { voice: 'commons', text: 'vár', file: join(dir, 'no.mp3'), raw, bundle: 'd', credit })).rejects.toThrow();
    expect(existsSync(raw)).toBe(false);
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
