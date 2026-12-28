import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// plain-JS modules shared with the scripts
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { judge, numberToWords, parseSilence, shortClipProblems, wordErrorRate, words } from '../../../../scripts/audio-qa.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { addClip, loadManifest, saveManifest, sha256File } from '../../../../scripts/audio-manifest.mjs';

describe('numberToWords', () => {
  it.each([
    [0, 'nulla'],
    [2, 'kettő'],
    [10, 'tíz'],
    [11, 'tizenegy'],
    [20, 'húsz'],
    [22, 'huszonkettő'],
    [30, 'harminc'],
    [101, 'százegy'],
    [200, 'kétszáz'],
    [1000, 'ezer'],
    [1990, 'ezerkilencszázkilencven'],
    [2026, 'kétezerhuszonhat'],
    [9999, 'kilencezerkilencszázkilencvenkilenc']
  ])('%i is %s', (n, word) => expect(numberToWords(n)).toBe(word));

  it('refuses what it cannot say', () => {
    for (const n of [-1, 10000, 1.5]) expect(() => numberToWords(n)).toThrow();
  });
});

describe('comparing text and transcript', () => {
  it('ignores case, punctuation and how numbers are written', () => {
    expect(words('Két alma, 5-kor!')).toEqual(['kettő', 'alma', 'ötkor']);
    expect(wordErrorRate('Huszonöt éves vagyok.', '25 éves vagyok')).toBe(0);
    expect(wordErrorRate('– Szia! – Szia!', 'Szia, szia.')).toBe(0);
    expect(wordErrorRate('Van egy kisfiunk.', 'Van egy kis fiunk')).toBe(0);
  });
  it('counts missing, added and changed words', () => {
    expect(wordErrorRate('Ma nem megyek haza.', 'Ma nem megyek')).toBe(0.25);
    expect(wordErrorRate('Ma nem megyek haza.', 'Ma nem megyek haza most')).toBe(0.25);
    expect(wordErrorRate('Ma nem megyek haza.', '')).toBe(1);
  });
});

/** A padded clip: 0.3 s of silence, `speech`, 0.2 s of silence. */
const audio = (speech: number, gap = 0) => ({
  duration: speech + 0.5,
  silences: [{ start: 0, end: 0.3 }, ...(gap ? [{ start: 0.5, end: 0.5 + gap }] : []), { start: 0.3 + speech, end: speech + 0.5 }]
});

describe('rules', () => {
  it('judges one and two words by their sound, not the transcript', () => {
    expect(judge('nyolc', 'Dolz', audio(0.8)).ok).toBe(true);
    expect(judge('Jó napot!', '', audio(1.2)).ok).toBe(true);
    expect(shortClipProblems(audio(0.3))).toEqual(['0.30 s long']);
    expect(shortClipProblems(audio(4))).toEqual(['4.00 s long']);
    expect(shortClipProblems(audio(2, 0.7))).toEqual(['0.70 s of silence in the middle']);
    expect(shortClipProblems(audio(2, 0.5))).toEqual([]);
    expect(shortClipProblems({ duration: 1, silences: [{ start: 0, end: 1 }] })).toEqual(['no sound']);
  });
  it('passes three words or more at a word error rate of 0.15 or less', () => {
    const seven = 'egy két három négy öt hat hét';
    expect(judge(seven, 'egy két három négy öt hat', audio(2)).ok).toBe(true); // 1 of 7
    expect(judge('Ez egy alma.', 'Ez egy', audio(2)).ok).toBe(false);
  });
  it('reads ffmpeg silences, also one that runs to the end', () => {
    const log = 'Duration: 00:00:01.50, x\nsilence_start: 0\nsilence_end: 0.3 |\nsilence_start: 1.2\n';
    expect(parseSilence(log)).toEqual({ duration: 1.5, silences: [{ start: 0, end: 0.3 }, { start: 1.2, end: 1.5 }] });
  });
});

describe('audio:qa', () => {
  const root = mkdtempSync(join(tmpdir(), 'audio-qa-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const text = 'Ez egy alma.';

  it('replaces a failing new clip, never a committed one', () => {
    const tone = join(root, 'tone.mp3');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', tone]);
    const good = join(root, 'good.mp3');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1.5', good]);
    const path = join(root, 'manifest.json');
    const manifest = {};
    for (const [voice, bundle] of [['f', 'new'], ['m', 'in-git']]) {
      mkdirSync(join(root, 'audio', voice), { recursive: true });
      addClip(manifest, { text, voice, bundle, sha256: sha256File(tone) });
    }
    const [id] = Object.keys(manifest);
    for (const voice of ['f', 'm']) copyFileSync(tone, join(root, 'audio', voice, `${id}.mp3`));
    saveManifest(manifest, path);
    // the first two transcripts are wrong, so the second take of the new clip is the first good one
    const mock = join(root, 'mock.mjs');
    writeFileSync(
      mock,
      `import { readFileSync } from 'node:fs';
      let heard = 0;
      globalThis.fetch = async (url) => {
        if (url.includes('/asr')) return Response.json({ text: ++heard < 3 ? 'valami más' : 'Ez egy alma' });
        if (url.includes('subscription')) return Response.json({ character_count: 0, character_limit: 100000 });
        return new Response(readFileSync(${JSON.stringify(good)}));
      };`
    );
    const run = spawnSync(process.execPath, ['--import', mock, 'scripts/audio-qa.mjs', '--report', join(root, 'report.md')], {
      env: { PATH: process.env.PATH, AUDIO_DIR: join(root, 'audio'), AUDIO_MANIFEST: path, AUDIO_RAW_DIR: join(root, 'raw'), ELEVENLABS_API_KEY: 'dummy' } as unknown as NodeJS.ProcessEnv,
      encoding: 'utf8'
    });
    expect(run.stderr).not.toContain('Error');
    expect(run.status).toBe(0);
    const [f, m] = loadManifest(path)[id].files;
    expect(f).toMatchObject({ qa: 'pass', tries: 2 });
    expect(f.sha256).toBe(sha256File(join(root, 'audio', 'f', `${id}.mp3`)));
    expect(f.sha256).not.toBe(sha256File(tone));
    expect(m).toMatchObject({ qa: 'pass' });
    expect(m.tries).toBeUndefined();
    expect(readFileSync(join(root, 'report.md'), 'utf8')).toContain('| pass | 2 |');
  }, 60_000);
});
