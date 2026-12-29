/**
 * A learner's recording, checked and shortened before the speech service sees it: ffmpeg decodes it,
 * so what goes on is real audio of a bounded length. It works on files, because the MP4 that Safari records has to be
 * read from both ends. They are removed at once, and in production their folder is in memory (SPEECH_TMPDIR).
 */
import { execFile } from 'node:child_process';
import { lstat, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

export const MAX_SECONDS = 21; // the page stops at 20

const folder = () => process.env.SPEECH_TMPDIR || tmpdir();
const OURS = 'lh-rec-';

/** Removes what a server that was killed left behind. Only our own folders: the default one is shared with everything else. */
export async function sweepRecordings() {
  for (const name of await readdir(folder())) {
    if (!name.startsWith(OURS)) continue;
    const path = join(folder(), name);
    const made = await lstat(path).catch(() => null); // another server may just have removed it
    if (made && made.mtimeMs < Date.now() - 5 * 60_000) await rm(path, { recursive: true, force: true });
  }
}

// Only for the WAV produced below, never the uploaded file.
export const recordingSeconds = (wav: Blob) => Math.ceil((wav.size - 44) / 32_000);

// What browsers record. The demuxer is named, so ffmpeg never guesses one that opens other files.
const format = (b: Buffer) =>
  b.readUInt32BE(0) === 0x1a45dfa3 ? 'matroska' : b.toString('latin1', 0, 4) === 'OggS' ? 'ogg' : b.toString('latin1', 4, 8) === 'ftyp' ? 'mp4' : null;

/** 16 kHz mono WAV of at most MAX_SECONDS, or null when it is not a recording. */
export async function toWav(audio: Blob): Promise<Blob | null> {
  const bytes = Buffer.from(await audio.arrayBuffer());
  const from = bytes.length >= 8 && format(bytes);
  if (!from) return null;
  const dir = await mkdtemp(join(folder(), OURS));
  try {
    const [input, output] = [join(dir, 'in'), join(dir, 'out.wav')];
    await writeFile(input, bytes);
    const args = ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-f', from, '-i', input,
      '-map', '0:a:0', '-t', String(MAX_SECONDS), '-ac', '1', '-ar', '16000', '-map_metadata', '-1', '-fflags', '+bitexact', '-f', 'wav', output];
    try {
      await promisify(execFile)('ffmpeg', args, { timeout: 15_000 });
    } catch (e) {
      // A missing ffmpeg is the server's fault, not the recording's.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw e;
      return null;
    }
    const wav = await readFile(output);
    // No metadata or encoder tag: exactly 44 header bytes followed by mono 16-bit PCM.
    if (wav.length < 44 || wav.toString('ascii', 36, 40) !== 'data' || wav.readUInt32LE(40) !== wav.length - 44) return null;
    return wav.length > 100 ? new Blob([wav], { type: 'audio/wav' }) : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
