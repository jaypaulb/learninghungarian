// The paid ElevenLabs calls and the ffmpeg work on a new clip, shared by
// generate-audio.mjs, audio-qa.mjs and dict/build-audio.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { audioId, dialogueLines, MODEL, textParts, VOICES } from './audio-lib.mjs';
import { AUDIO_DIR, addClip, clipName, saveManifest, sha256File } from './audio-manifest.mjs';
import { installFile } from './safe-write.mjs';

export const KEY = process.env.ELEVENLABS_API_KEY;
// Checked before it goes near a header: Node's error for a bad header value prints the value.
if (KEY && !/^[\x21-\x7e]+$/.test(KEY)) throw new Error('ELEVENLABS_API_KEY: the key is not a single line without spaces');

// Never the response body: it is not ours and may repeat what we sent.
const REASONS = /** @type {Record<number, string>} */ ({ 401: 'the key was refused', 402: 'payment required', 403: 'not allowed', 422: 'the request was rejected', 429: 'too many requests' });

/**
 * A 429 was turned away unbilled, so it is retried. A synthesis that fails any other way
 * may have been charged, so it is not sent again: the guard counted it once.
 */
export async function api(/** @type {string} */ path, /** @type {RequestInit} */ init = {}) {
  const paid = init.method === 'POST';
  const unknown = paid ? '. It may have been charged, so it was not retried: check the ElevenLabs history before running again' : '';
  for (let attempt = 1; ; attempt++) {
    let res, body;
    try {
      res = await fetch(`https://api.elevenlabs.io/v1/${path}`, { ...init, headers: { 'xi-api-key': KEY ?? '', 'Content-Type': 'application/json' } });
      if (res.ok) body = Buffer.from(await res.arrayBuffer());
    } catch {
      throw new Error(`ElevenLabs: no complete answer for ${path}${unknown}`);
    }
    if (body) return body;
    if (attempt < 4 && (res.status === 429 || (!paid && res.status >= 500))) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    const reason = REASONS[res.status] ?? (res.status >= 500 ? 'server error' : 'request failed');
    throw new Error(`ElevenLabs ${res.status} (${reason}) for ${path}${res.status >= 500 ? unknown : ''}`);
  }
}

/** The month's allowance. Node's error for bad JSON prints part of the answer, so it is not passed on. */
export async function subscription() {
  const body = String(await api('user/subscription'));
  try {
    return JSON.parse(body);
  } catch {
    throw new Error('ElevenLabs: the answer for user/subscription is not JSON');
  }
}

// stability 1.0 = "Robust": most consistent pronunciation for teaching material
const speech = (/** @type {string} */ voiceId, /** @type {string} */ text) =>
  api(`text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    body: JSON.stringify({ text, model_id: MODEL, language_code: 'hu', voice_settings: { stability: 1.0 } })
  });

/** One clip with both speakers. ElevenLabs asks for at most 2,000 characters in a request. */
function dialogue(/** @type {string} */ text) {
  const inputs = dialogueLines(text).map((line) => ({ text: line.text, voice_id: VOICES[line.voice].id }));
  if (inputs.reduce((n, i) => n + i.text.length, 0) > 2000) throw new Error(`a dialogue may have 2,000 characters: "${text.slice(0, 60)}…"`);
  return api('text-to-dialogue?output_format=mp3_44100_128', {
    method: 'POST',
    body: JSON.stringify({ inputs, model_id: MODEL, language_code: 'hu', settings: { stability: 1.0 } })
  });
}

/** Speech for a voice key: `d` is a dialogue, the others are VOICES. */
const synth = (/** @type {string} */ voice, /** @type {string} */ text) =>
  voice === 'd' ? dialogue(text) : speech(/** @type {Record<string, { id: string }>} */ (VOICES)[voice].id, text);

/** One download from the parts, in ElevenLabs' own format, about 0.7 s apart whatever silence they came with. */
function joinParts(/** @type {string[]} */ files, /** @type {string} */ out) {
  const edge = 'silenceremove=start_periods=1:start_silence=0.05:start_threshold=-50dB';
  const chains = files.map((_, i) => `[${i}]aresample=44100,aformat=channel_layouts=mono,${edge},areverse,${edge},areverse${i < files.length - 1 ? ',apad=pad_dur=0.6' : ''}[p${i}];`);
  const graph = `${chains.join('')}${files.map((_, i) => `[p${i}]`).join('')}concat=n=${files.length}:v=0:a=1`;
  const run = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', graph, '-codec:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', out], { encoding: 'utf8' });
  // ffmpeg skips damaged sound, says so and still succeeds
  if (run.status !== 0 || run.stderr) throw new Error(`ffmpeg could not join the parts: ${run.stderr?.trim().split('\n').at(-1) ?? run.error?.message}`);
}

/** The files a take is bought in: `raw` itself, or for a long one-voice text its parts, in a folder beside it. */
function takeFiles(/** @type {string} */ voice, /** @type {string} */ text, /** @type {string} */ raw) {
  const parts = voice in VOICES ? textParts(text) : [text];
  return parts.length === 1 ? [{ part: parts[0], file: raw }] : parts.map((part) => ({ part, file: join(`${raw}.parts`, `${audioId(part)}.mp3`) }));
}

/**
 * Whether a paid download is here. Its checksum is written before it, so a file cut off by a kill or a full
 * disk is refused, never used and never silently bought again. One without a checksum was put here by hand.
 */
function kept(/** @type {string} */ file) {
  if (!existsSync(file)) return false;
  if (existsSync(`${file}.sha256`) && readFileSync(`${file}.sha256`, 'utf8') !== sha256File(file)) {
    throw new Error(`${file} is not the download that was paid for: it is cut off or changed. Delete it to buy it again.`);
  }
  return true;
}

/** The characters still to pay for to have the take `raw`: a kept download, or a kept part of one, costs nothing. */
export function unpaid(/** @type {string} */ voice, /** @type {string} */ text, /** @type {string} */ raw) {
  if (kept(raw)) return 0;
  const missing = new Map(takeFiles(voice, text, raw).filter(({ file }) => !kept(file)).map(({ part, file }) => [file, part.length]));
  return [...missing.values()].reduce((n, chars) => n + chars, 0); // parts with the same words share a file
}

/** Buy what is still missing of a take of `text`, one part after the other, and leave the whole take in `raw`. */
export async function buyTake(/** @type {string} */ voice, /** @type {string} */ text, /** @type {string} */ raw) {
  if (kept(raw)) return;
  const files = takeFiles(voice, text, raw);
  for (const { part, file } of files) {
    if (kept(file)) continue;
    mkdirSync(dirname(file), { recursive: true });
    const audio = await synth(voice, part);
    // An empty file would be taken for a paid download and never bought again.
    if (!audio.length) throw new Error(`empty audio for "${part}"`);
    writeFileSync(`${file}.sha256`, createHash('sha256').update(audio).digest('hex'));
    writeFileSync(file, audio);
  }
  if (files.length === 1) return;
  try {
    joinParts(files.map((f) => f.file), `${raw}.part`);
  } catch (e) {
    throw new Error(`${/** @type {Error} */ (e).message}\nThe paid parts are kept in ${raw}.parts: the next run uses them. Delete one to buy it again.`);
  }
  renameSync(`${raw}.part`, raw);
}

/** Forget a take that has been used. The parts go first: without `raw` they would pass for a take half bought. */
export function dropTake(/** @type {string} */ raw) {
  rmSync(`${raw}.parts`, { recursive: true, force: true });
  rmSync(raw, { force: true });
  rmSync(`${raw}.sha256`, { force: true });
}

/** One run at a time per folder of downloads: a second one could buy the same clip, or save over the manifest. */
export function lockDownloads(/** @type {string} */ dir) {
  const lock = join(dir, 'lock');
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' });
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EEXIST') throw e;
    throw new Error(`Another audio run (process ${readFileSync(lock, 'utf8')}) is using ${dir}. If it is no longer running, delete ${lock}.`);
  }
  process.on('exit', () => rmSync(lock, { force: true }));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
}

// eleven_v3 sometimes appends a long silence then a stray breath/sound after short words.
// Cut at the first silence >= 1s, keep 0.35s of tail. Single words only: a sentence
// may pause that long on purpose.
export function trimTail(/** @type {string} */ file, /** @type {string} */ text) {
  if (/\s/.test(text.trim())) return false;
  const log = spawnSync('ffmpeg', ['-i', file, '-af', 'silencedetect=n=-35dB:d=1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.4);
  if (!starts.length) return false;
  const tmp = `${file}.trim.mp3`;
  rmSync(tmp, { force: true }); // ffmpeg -y would write through a link left here
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-t', String(starts[0] + 0.35), '-codec:a', 'libmp3lame', '-qscale:a', '5', tmp]);
  renameSync(tmp, file);
  return true;
}

/** Pad and trim a raw download into the clip file that is served. */
export function postProcess(/** @type {string} */ raw, /** @type {string} */ done, /** @type {string} */ text) {
  // 300ms leading + 200ms trailing silence: Bluetooth/HDMI sinks swallow the
  // start of very short clips while waking up (field finding, 2026-07-05).
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-ac', '1', '-af', 'adelay=300:all=1,apad=pad_dur=0.2', '-codec:a', 'libmp3lame', '-qscale:a', '5', done]);
  trimTail(done, text);
}

/**
 * One new clip: fetch its download with `take` (left out when the clip file is already there), process it,
 * list it. The manifest is saved after every clip, so a failed run keeps what it paid for.
 * @param {import('./audio-manifest.mjs').Manifest} manifest
 * @param {{ voice: string, text: string, file: string, raw: string, bundle: string, take?: () => Promise<void>,
 *           credit?: { source: string, author: string, licence: string, sourceUrl: string } }} job
 */
export async function makeClip(manifest, { voice, text, file, raw, bundle, take, credit }) {
  await take?.();
  if (existsSync(raw)) {
    const done = `${raw}.done.mp3`;
    try {
      postProcess(raw, done, text);
    } catch (e) {
      // A recording costs nothing: a bad download is fetched again, not kept for every later run.
      if (credit) {
        dropTake(raw);
        rmSync(done, { force: true });
        throw e;
      }
      throw new Error(`${/** @type {Error} */ (e).message}\nThe download is kept in ${raw}: the next run uses it. Delete ${raw}* to fetch the clip again.`);
    }
    installFile(done, AUDIO_DIR, clipName(voice, audioId(text)));
    rmSync(done);
  }
  addClip(manifest, { text, voice, bundle, sha256: sha256File(file), ...credit });
  saveManifest(manifest);
  dropTake(raw);
  console.log(`  + ${file}  "${text}"`);
}
