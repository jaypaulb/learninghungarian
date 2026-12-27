// Pre-generate Hungarian TTS for all content strings (authoring-time tool).
//   ELEVENLABS_API_KEY=... npm run audio:generate -- --bundle <name>
//   npm run audio:generate -- --dry-run      what it would cost, and the allowance
//   ... --limit <chars>                      send at most this many characters
// Requires: ffmpeg on PATH. Voices: see audio-lib.mjs -> static/audio/<voice>/<id>.mp3.
// Clips already in audio-manifest.json are skipped, whether or not the file is here.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { collectAudio, audioId, quotaCheck, VOICES, MODEL } from './audio-lib.mjs';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, addClip, clipName, hasVoice, loadManifest, saveManifest, sha256File } from './audio-manifest.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const KEY = process.env.ELEVENLABS_API_KEY;
const { values: args } = parseArgs({
  options: { 'dry-run': { type: 'boolean' }, trim: { type: 'boolean' }, limit: { type: 'string' }, bundle: { type: 'string' } }
});

async function api(path, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.elevenlabs.io/v1/${path}`, { ...init, headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' } });
    if (res.ok) return res;
    if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${res.status} for ${path}: ${(await res.text()).slice(0, 200)}`);
  }
}

// stability 1.0 = "Robust": most consistent pronunciation for teaching material
async function synth(voiceId, text) {
  const res = await api(`text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: 'POST',
    body: JSON.stringify({ text, model_id: MODEL, language_code: 'hu', voice_settings: { stability: 1.0 } })
  });
  return Buffer.from(await res.arrayBuffer());
}

// eleven_v3 sometimes appends a long silence then a stray breath/sound after short words.
// Cut at the first silence >= 1s, keep 0.35s of tail. Single words only: a sentence
// may pause that long on purpose.
function trimTail(file, text) {
  if (/\s/.test(text.trim())) return false;
  const log = spawnSync('ffmpeg', ['-i', file, '-af', 'silencedetect=n=-35dB:d=1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.4);
  if (!starts.length) return false;
  const tmp = `${file}.trim.mp3`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-t', String(starts[0] + 0.35), '-codec:a', 'libmp3lame', '-qscale:a', '5', tmp]);
  renameSync(tmp, file);
  return true;
}

const manifest = loadManifest();

if (args.trim) {
  let n = 0;
  for (const [id, entry] of Object.entries(manifest))
    for (const clip of entry.files) {
      const file = join(AUDIO_DIR, clipName(clip.voice, id));
      if (clip.source || clip.sourceUrl || !existsSync(file) || !trimTail(file, entry.text)) continue;
      clip.sha256 = sha256File(file);
      saveManifest(manifest);
      n++;
    }
  console.log(`Trimmed ${n} files.`);
  process.exit(0);
}

const limit = args.limit === undefined ? Infinity : Number(args.limit);
if (!(limit >= 0)) throw new Error(`--limit must be a number of characters, not "${args.limit}"`);

// What the manifest lacks. A file already on disk (an interrupted run) costs nothing.
const jobs = [];
let chars = 0;
let held = 0;
for (const { text, voices } of collectAudio(CONTENT_DIR)) {
  for (const voice of voices === 'paired' ? ['f', 'm'] : ['n']) {
    const id = audioId(text);
    if (hasVoice(manifest, id, voice)) continue;
    const file = join(AUDIO_DIR, clipName(voice, id));
    const cost = existsSync(file) ? 0 : text.length;
    if (chars + cost > limit) held++;
    else {
      chars += cost;
      jobs.push({ voice, text, file, cost });
    }
  }
}
console.log(`${jobs.length} clips to add, ${chars} characters to send to ElevenLabs${held ? ` (${held} clips left out by --limit)` : ''}.`);

if (args['dry-run'] || chars > 0) {
  if (!KEY && args['dry-run']) console.log('Allowance not checked: ELEVENLABS_API_KEY is not set.');
  else {
    if (!KEY) throw new Error('ELEVENLABS_API_KEY is not set');
    const quota = quotaCheck(await (await api('user/subscription')).json(), chars, Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
    console.log(quota.summary);
    if (!quota.ok && !args['dry-run']) throw new Error('Refusing to start: this run would pass AUDIO_QUOTA_SHARE of the allowance.');
  }
}
if (args['dry-run'] || !jobs.length) process.exit(0);

const bundle = args.bundle;
if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) {
  throw new Error(`name the bundle for the new clips: -- --bundle <name> (a-z, 0-9, -; not "${GIT_BUNDLE}")`);
}

const work = mkdtempSync(join(tmpdir(), 'lh-audio-'));
async function run({ voice, text, file, cost }) {
  if (cost) {
    const raw = join(work, `raw-${voice}-${audioId(text)}.mp3`);
    const done = join(work, `${voice}-${audioId(text)}.mp3`);
    writeFileSync(raw, await synth(VOICES[voice].id, text));
    // 300ms leading + 200ms trailing silence: Bluetooth/HDMI sinks swallow the
    // start of very short clips while waking up (field finding, 2026-07-05).
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-ac', '1', '-af', 'adelay=300:all=1,apad=pad_dur=0.2', '-codec:a', 'libmp3lame', '-qscale:a', '5', done]);
    trimTail(done, text);
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(done, file);
  }
  addClip(manifest, { text, voice, bundle, sha256: sha256File(file) });
  saveManifest(manifest); // after every clip: a failed run keeps what it paid for
  console.log(`  + ${file}  "${text}"`);
}

// 4 at a time stays well inside ElevenLabs' concurrency limit. After a failure no new clip starts.
const queue = [...jobs];
let failure;
await Promise.all(Array.from({ length: 4 }, async () => { for (let j; !failure && (j = queue.shift()); ) await run(j).catch((e) => (failure ??= e)); }));
rmSync(work, { recursive: true, force: true });
if (failure) throw failure;
console.log(`Audio OK: ${jobs.length} clips added to bundle "${bundle}". Next: npm run audio:push -- ${bundle}`);
