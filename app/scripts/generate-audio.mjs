// Pre-generate Hungarian TTS for all content strings (authoring-time tool).
//   ELEVENLABS_API_KEY=... npm run audio:generate
// Requires: ffmpeg on PATH. Two voices (see audio-lib.mjs) -> static/audio/f|m/<id>.mp3.
// Idempotent: existing files are skipped; manifest.json maps text -> file name.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectAudio, audioId, VOICES, MODEL } from './audio-lib.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const OUT_DIR = 'static/audio';
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error('ELEVENLABS_API_KEY is not set');

async function synth(voiceId, text) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
      // stability 1.0 = "Robust": most consistent pronunciation for teaching material
      body: JSON.stringify({ text, model_id: MODEL, language_code: 'hu', voice_settings: { stability: 1.0 } })
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${res.status} for "${text}": ${(await res.text()).slice(0, 200)}`);
  }
}

// eleven_v3 sometimes appends a long silence then a stray breath/sound after short words.
// Cut at the first silence >= 1s (real pauses inside a phrase are shorter), keep 0.35s of tail.
function trimTail(file) {
  const log = spawnSync('ffmpeg', ['-i', file, '-af', 'silencedetect=n=-35dB:d=1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 0.4);
  if (!starts.length) return false;
  const tmp = `${file}.trim.mp3`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-t', String(starts[0] + 0.35), '-codec:a', 'libmp3lame', '-qscale:a', '5', tmp]);
  renameSync(tmp, file);
  return true;
}

if (process.argv.includes('--trim')) {
  let n = 0;
  for (const dir of Object.keys(VOICES))
    for (const f of readdirSync(join(OUT_DIR, dir))) if (f.endsWith('.mp3') && trimTail(join(OUT_DIR, dir, f))) n++;
  console.log(`Trimmed ${n} files.`);
  process.exit(0);
}

const strings = collectAudio(CONTENT_DIR);
const manifest = {};
let generated = 0;
const jobs = [];
for (const [dir, voice] of Object.entries(VOICES)) {
  mkdirSync(join(OUT_DIR, dir), { recursive: true });
  for (const { text, voices } of strings) {
    if (voices === 'single' && dir !== 'f') continue;
    const id = audioId(text);
    manifest[text] = `${id}.mp3`;
    if (!existsSync(join(OUT_DIR, dir, `${id}.mp3`))) jobs.push({ dir, voice, text, id });
  }
}

async function run({ dir, voice, text, id }) {
  const raw = join(tmpdir(), `${dir}-${id}.mp3`);
  writeFileSync(raw, await synth(voice.id, text));
  // 300ms leading + 200ms trailing silence: Bluetooth/HDMI sinks swallow the
  // start of very short clips while waking up (field finding, 2026-07-05).
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', raw, '-ac', '1',
    '-af', 'adelay=300:all=1,apad=pad_dur=0.2',
    '-codec:a', 'libmp3lame', '-qscale:a', '5', join(OUT_DIR, dir, `${id}.mp3`)
  ]);
  rmSync(raw);
  trimTail(join(OUT_DIR, dir, `${id}.mp3`));
  generated++;
  console.log(`  + ${dir}/${id}.mp3  "${text}"`);
}

// 4 at a time stays well inside ElevenLabs' concurrency limit.
const queue = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => { for (let j; (j = queue.shift()); ) await run(j); }));

writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Audio OK: ${strings.length} strings, ${Object.keys(VOICES).length} voices, ${generated} newly generated.`);
