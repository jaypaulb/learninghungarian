// Pre-generate Hungarian TTS for all content strings (authoring-time tool).
//   ELEVENLABS_API_KEY=... npm run audio:generate -- --bundle <name>
//   npm run audio:generate -- --dry-run      what it would cost, and the allowance
//   TTS_BASE_URL=...                         the speech service, for the Piper voices (they cost nothing)
//   ... --limit <chars>                      send at most this many characters
// Requires: ffmpeg on PATH. Voices: see audio-lib.mjs -> static/audio/<voice>/<id>.mp3.
// Clips already in audio-manifest.json are skipped, whether or not the file is here.
import { existsSync, mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { collectAudio, audioId, quotaCheck, PAIR_VOICES, PIPER_VOICES } from './audio-lib.mjs';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, addClip, clipName, hasVoice, loadManifest, saveManifest, sha256File } from './audio-manifest.mjs';
import { KEY, api, synth, trimTail, postProcess } from './audio-synth.mjs';
import { installFile, refuseLinks } from './safe-write.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
/** Paid downloads wait here until their clip is in the manifest. */
const RAW_DIR = process.env.AUDIO_RAW_DIR ?? 'dist-audio/raw';
const { values: args } = parseArgs({
  options: { 'dry-run': { type: 'boolean' }, trim: { type: 'boolean' }, limit: { type: 'string' }, bundle: { type: 'string' } }
});

const manifest = loadManifest();

if (args.trim) {
  let n = 0;
  for (const [id, entry] of Object.entries(manifest))
    for (const clip of entry.files) {
      const file = join(AUDIO_DIR, clipName(clip.voice, id));
      if (clip.source || clip.sourceUrl || !existsSync(file)) continue;
      refuseLinks(AUDIO_DIR, clipName(clip.voice, id));
      if (!trimTail(file, entry.text)) continue;
      clip.sha256 = sha256File(file);
      delete clip.qa; // the file changed: check it again
      delete clip.heard;
      delete clip.why;
      delete clip.tries;
      saveManifest(manifest);
      n++;
    }
  console.log(`Trimmed ${n} files.`);
  process.exit(0);
}

const limit = args.limit === undefined ? Infinity : Number(args.limit);
if (!(limit >= 0)) throw new Error(`--limit must be a number of characters, not "${args.limit}"`);

// What the manifest lacks. A file or a download already on disk (an interrupted run) costs nothing.
const jobs = [];
let chars = 0;
let held = 0;
for (const { text, voices } of collectAudio(CONTENT_DIR)) {
  for (const voice of { paired: ['f', 'm'], single: ['n'], male: ['m'], dialogue: ['d'], every: PAIR_VOICES }[voices]) {
    const id = audioId(text);
    if (hasVoice(manifest, id, voice)) continue;
    const file = join(AUDIO_DIR, clipName(voice, id));
    const raw = join(RAW_DIR, `${voice}-${id}.mp3`);
    const have = existsSync(file) || existsSync(raw);
    const cost = have || PIPER_VOICES.includes(voice) ? 0 : text.length;
    if (chars + cost > limit) held++;
    else {
      chars += cost;
      jobs.push({ voice, text, file, raw, have });
    }
  }
}
console.log(`${jobs.length} clips to add, ${chars} characters to send to ElevenLabs${held ? ` (${held} clips left out by --limit)` : ''}.`);

if (args['dry-run'] || chars > 0) {
  if (!KEY && args['dry-run']) console.log('Allowance not checked: ELEVENLABS_API_KEY is not set.');
  else {
    if (!KEY) throw new Error('ELEVENLABS_API_KEY is not set');
    const quota = quotaCheck(JSON.parse(await api('user/subscription')), chars, Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
    console.log(quota.summary);
    if (!quota.ok && !args['dry-run']) throw new Error('Refusing to start: this run would pass AUDIO_QUOTA_SHARE of the allowance.');
  }
}
if (args['dry-run'] || !jobs.length) process.exit(0);

const bundle = args.bundle;
if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) {
  throw new Error(`name the bundle for the new clips: -- --bundle <name> (a-z, 0-9, -; not "${GIT_BUNDLE}")`);
}

async function run({ voice, text, file, raw, have }) {
  if (!have) {
    const audio = await synth(voice, text);
    mkdirSync(RAW_DIR, { recursive: true });
    writeFileSync(`${raw}.part`, audio);
    renameSync(`${raw}.part`, raw);
  }
  if (existsSync(raw)) {
    const done = `${raw}.done.mp3`;
    try {
      if (PIPER_VOICES.includes(voice)) renameSync(raw, done); // the speech service has padded it already
      else postProcess(raw, done, text);
    } catch (e) {
      throw new Error(`${e.message}\nThe paid download is kept in ${raw}: the next run uses it. Delete it to buy the clip again.`);
    }
    installFile(done, AUDIO_DIR, clipName(voice, audioId(text)));
    rmSync(done);
  }
  addClip(manifest, { text, voice, bundle, sha256: sha256File(file) });
  saveManifest(manifest); // after every clip: a failed run keeps what it paid for
  rmSync(raw, { force: true });
  console.log(`  + ${file}  "${text}"`);
}

// 4 at a time stays well inside ElevenLabs' concurrency limit. After a failure no new clip starts.
const queue = [...jobs];
let failure;
await Promise.all(Array.from({ length: 4 }, async () => { for (let j; !failure && (j = queue.shift()); ) await run(j).catch((e) => (failure ??= e)); }));
if (failure) throw failure;
console.log(`Audio OK: ${jobs.length} clips added to bundle "${bundle}". Next: npm run audio:qa, then npm run audio:push -- ${bundle}`);
