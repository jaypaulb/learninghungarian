// Word times for read-along highlighting in the story reader, by ElevenLabs forced alignment.
//   ELEVENLABS_API_KEY=... npm run audio:timings -- --story <id>[:<sid>] [--story ...]
//   npm run audio:timings -- --all --dry-run      clips, minutes and credits, nothing sent
// Clips already timed are skipped, unless the reader would refuse their times. One file per audio bundle in audio-timings/, committed to git.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { audioId, quotaCheck } from './audio-lib.mjs';
import { AUDIO_DIR, bundleOf, clipName, loadManifest, sha256File } from './audio-manifest.mjs';
import { KEY, subscription } from './audio-synth.mjs';
import { validTimes, wordTimes } from './audio-timings-lib.mjs';

const DIR = 'audio-timings';
const STORIES = 'content/stories';
/** What ElevenLabs' usage report showed for forced alignment on 2026-12-29. It is billed by the length of the audio. */
const CREDITS_PER_MINUTE = 21.7;

const { values: args } = parseArgs({ options: { story: { type: 'string', multiple: true }, all: { type: 'boolean' }, 'dry-run': { type: 'boolean' } } });
if (!args.all === !args.story) throw new Error('say what to time: --story <id>[:<sid>] (more than once is fine) or --all');

const manifest = loadManifest();
/** @type {Record<string, Record<string, { sha256: string, ms: number[] }>>} */
const files = {};
if (existsSync(DIR)) for (const name of readdirSync(DIR).filter((n) => n.endsWith('.json'))) files[name.slice(0, -5)] = JSON.parse(readFileSync(join(DIR, name), 'utf8'));

const wanted = new Map((args.story ?? []).map((s) => s.split(':')).map(([id, sid]) => [`${id}:${sid ?? ''}`, false]));
const jobs = new Map();
for (const path of /** @type {string[]} */ (readdirSync(STORIES, { recursive: true })).filter((p) => p.endsWith('.yaml')).sort()) {
  const story = parse(readFileSync(join(STORIES, path), 'utf8'));
  for (const sentence of story.sentences ?? []) {
    const asked = [`${story.id}:`, `${story.id}:${sentence.id}`].filter((key) => wanted.has(key));
    asked.forEach((key) => wanted.set(key, true));
    if (args.all ? story.status !== 'reviewed' : !asked.length) continue;
    const id = audioId(sentence.hu);
    for (const clip of manifest[id]?.files.filter((c) => ['f', 'm', 'n'].includes(c.voice)) ?? []) {
      const key = `${clip.voice}/${id}`;
      const bundle = bundleOf(manifest[id], clip);
      const old = files[bundle]?.[key];
      if (old?.sha256 === clip.sha256 && validTimes(old.ms, sentence.tokens.length)) continue;
      jobs.set(key, { key, bundle, sha256: clip.sha256, file: join(AUDIO_DIR, clipName(clip.voice, id)), hu: sentence.hu, words: sentence.tokens.map((/** @type {{ t: string }} */ t) => t.t) });
    }
  }
}
const unknown = [...wanted].filter(([, found]) => !found).map(([key]) => key.replace(/:$/, ''));
if (unknown.length) throw new Error(`no such story or sentence: ${unknown.join(', ')}`);

let minutes = 0;
for (const job of jobs.values()) {
  if (!existsSync(job.file) || sha256File(job.file) !== job.sha256) throw new Error(`${job.file} is missing or is not the clip in the manifest: npm run audio:pull`);
  minutes += Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', job.file], { encoding: 'utf8' })) / 60;
}
const credits = Math.ceil(minutes * CREDITS_PER_MINUTE);
console.log(`${jobs.size} clips to time, ${minutes.toFixed(1)} minutes of audio, about ${credits} credits.`);
if (args['dry-run'] || !jobs.size) process.exit(0);
if (!KEY) throw new Error('ELEVENLABS_API_KEY is not set');
const quota = quotaCheck(await subscription(), credits, Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
console.log(quota.summary);
if (!quota.ok) throw new Error('Refusing to start: this run would pass AUDIO_QUOTA_SHARE of the allowance.');

/** The time of every character of `text` in the clip. */
async function align(/** @type {string} */ file, /** @type {string} */ text) {
  for (let attempt = 1; ; attempt++) {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(file)]), 'speech.mp3');
    form.append('text', text);
    // no redirects: fetch would take the key along to another host
    const res = await fetch('https://api.elevenlabs.io/v1/forced-alignment', { method: 'POST', headers: { 'xi-api-key': KEY ?? '' }, redirect: 'error', signal: AbortSignal.timeout(60_000), body: form });
    if (res.status === 429 && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * attempt)); // turned away unbilled
      continue;
    }
    // never the response body: it is not ours and may repeat what we sent
    if (!res.ok) throw new Error(`ElevenLabs forced alignment answered HTTP ${res.status} for ${file}`);
    const characters = (await res.json().catch(() => null))?.characters;
    if (!Array.isArray(characters) || !characters.every((c) => typeof c?.text === 'string' && Number.isFinite(c.start) && Number.isFinite(c.end))) {
      throw new Error(`ElevenLabs forced alignment gave no times for ${file}`);
    }
    return characters;
  }
}

mkdirSync(DIR, { recursive: true });
let untimed = 0;
// shortcut: one clip at a time; run a few at once if the whole library is ever timed often
for (const { key, bundle, sha256, file, hu, words } of jobs.values()) {
  const ms = wordTimes(words, await align(file, hu));
  if (!ms) {
    untimed++;
    console.log(`  no trustworthy times, the sentence alone will be highlighted: ${file}  "${hu}"`);
    continue;
  }
  (files[bundle] ??= {})[key] = { sha256, ms };
  // one clip a line and sorted, so that two branches that time clips merge cleanly
  const lines = Object.keys(files[bundle]).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(files[bundle][k])}`);
  writeFileSync(join(DIR, `${bundle}.json.tmp`), `{\n${lines.join(',\n')}\n}\n`);
  renameSync(join(DIR, `${bundle}.json.tmp`), join(DIR, `${bundle}.json`));
}
console.log(`Timed ${jobs.size - untimed} clips into ${DIR}/${untimed ? `, ${untimed} left without` : ''}.`);
