// The paid ElevenLabs calls and the ffmpeg work on a new clip, shared by
// generate-audio.mjs, audio-qa.mjs and dict/build-audio.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { audioId, dialogueLines, MODEL, PIPER_VOICES, VOICES } from './audio-lib.mjs';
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

/** From services/tts (`scripts/dev-setup.sh --with-tts`), on this machine and without charge. */
async function piper(/** @type {string} */ voice, /** @type {string} */ text) {
  if (!process.env.TTS_BASE_URL) throw new Error('TTS_BASE_URL is not set: the Piper voices need scripts/dev-setup.sh --with-tts');
  const res = await fetch(`${process.env.TTS_BASE_URL}/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice: voice.replace('piper-', '') })
  });
  if (!res.ok) throw new Error(`The speech service answered ${res.status} for "${text}" (${voice})`);
  return Buffer.from(await res.arrayBuffer());
}

/** A new take of `text` for a voice key: `d` is a dialogue, `piper-…` the speech service, the others one of VOICES. */
export const synth = (/** @type {string} */ voice, /** @type {string} */ text) =>
  voice === 'd' ? dialogue(text) : PIPER_VOICES.includes(voice) ? piper(voice, text) : speech(/** @type {Record<string, { id: string }>} */ (VOICES)[voice].id, text);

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
 * One new clip: fetch it (unless a paid or earlier download waits in `raw`), process it, list it.
 * The manifest is saved after every clip, so a failed run keeps what it paid for.
 * @param {import('./audio-manifest.mjs').Manifest} manifest
 * @param {{ voice: string, text: string, file: string, raw: string, bundle: string, fetch?: () => Promise<Buffer> | null,
 *           credit?: { source: string, author: string, licence: string, sourceUrl: string } }} job
 *   without `fetch` the file is already on disk and is only listed
 */
export async function makeClip(manifest, { voice, text, file, raw, bundle, fetch, credit }) {
  // shortcut: a crash between the paid request and the rename buys the clips in flight again, at most
  // 4 clips; upgrade when a run's clips cost more than a few cents each
  if (fetch && !existsSync(raw)) {
    const audio = await fetch();
    // An empty file would be taken for a paid download and never bought again.
    if (audio && !audio.length) throw new Error(`empty audio for "${text}"`);
    if (audio) {
      mkdirSync(dirname(raw), { recursive: true });
      writeFileSync(`${raw}.part`, audio);
      renameSync(`${raw}.part`, raw);
    }
  }
  if (existsSync(raw)) {
    const done = `${raw}.done.mp3`;
    try {
      if (PIPER_VOICES.includes(voice)) renameSync(raw, done); // the speech service has padded it already
      else postProcess(raw, done, text);
    } catch (e) {
      throw new Error(`${/** @type {Error} */ (e).message}\nThe download is kept in ${raw}: the next run uses it. Delete it to fetch the clip again.`);
    }
    installFile(done, AUDIO_DIR, clipName(voice, audioId(text)));
    rmSync(done);
  }
  addClip(manifest, { text, voice, bundle, sha256: sha256File(file), ...credit });
  saveManifest(manifest);
  rmSync(raw, { force: true });
  console.log(`  + ${file}  "${text}"`);
}
