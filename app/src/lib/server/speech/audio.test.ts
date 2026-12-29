import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_SECONDS, recordingSeconds, toWav } from './audio';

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
