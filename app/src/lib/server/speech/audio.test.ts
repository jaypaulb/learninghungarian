import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SECONDS, recordingSeconds, sweepRecordings, toWav } from './audio';

/** A silent Ogg recording of this many seconds. */
const silence = (seconds: number) =>
  new Blob([
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(seconds), '-c:a', 'libopus', '-f', 'ogg', 'pipe:1'])
  ]);

describe('toWav', () => {
  it('decodes a recording, and cuts a long one', async () => {
    const short = (await toWav(silence(1)))!;
    expect(recordingSeconds(short)).toBe(1);
    expect(recordingSeconds((await toWav(silence(1.1)))!)).toBe(2);
    expect(short.type).toBe('audio/wav');
    expect(short.size).toBeLessThan(40_000);
    // 16 kHz, 16 bit, mono: 32,000 bytes a second.
    expect((await toWav(silence(60)))!.size).toBeLessThan((MAX_SECONDS + 1) * 32_000);
    expect((await toWav(new Blob([readFileSync('e2e/fixtures/recording/silence.webm')])))!.size).toBeGreaterThan(100);
  });

  it('refuses what is not a recording', async () => {
    for (const bytes of ['', 'abc', '#EXTM3U\nfile:///etc/passwd\n', 'OggS but nothing else', '\x1aE\xdf\xa3 junk']) {
      expect(await toWav(new Blob([Buffer.from(bytes, 'latin1')]))).toBeNull();
    }
  });
});

describe('the folder of the recordings', () => {
  const ours = () => {
    const folder = mkdtempSync(join(tmpdir(), 'speech-folder-'));
    vi.stubEnv('SPEECH_TMPDIR', folder);
    return folder;
  };
  afterEach(() => void vi.unstubAllEnvs());

  it('is the one of SPEECH_TMPDIR, and is left empty', async () => {
    const folder = ours();
    let most = 0;
    const watch = setInterval(() => (most = Math.max(most, readdirSync(folder).length)), 1);
    expect(await toWav(silence(5))).not.toBeNull();
    clearInterval(watch);
    expect(most).toBe(1);
    expect(readdirSync(folder)).toEqual([]);
    vi.stubEnv('SPEECH_TMPDIR', join(folder, 'missing')); // it does not fall back to a folder on the disk
    await expect(toWav(silence(1))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('is cleared of what a killed server left more than five minutes ago, and of nothing else', async () => {
    const folder = ours();
    for (const [name, minutes] of [['lh-rec-old', 6], ['lh-rec-new', 4], ['someone-elses', 60]] as const) {
      mkdirSync(join(folder, name));
      writeFileSync(join(folder, name, 'in'), 'x');
      const then = new Date(Date.now() - minutes * 60_000);
      utimesSync(join(folder, name), then, then);
    }
    await sweepRecordings();
    expect(readdirSync(folder).sort()).toEqual(['lh-rec-new', 'someone-elses']);
  });
});
