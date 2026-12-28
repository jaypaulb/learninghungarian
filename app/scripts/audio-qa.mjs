// Check each clip by speech round trip: transcribe it and compare with its text.
//   npm run audio:qa                       every clip without a verdict
//   ... --no-regen                         judge only, never spend
//   ... --sample 10                        also copy 10 passing and every `listen` clip to dist-audio/listen/
//   ... --report <path>                    default audio-qa-report.md
// Needs ffmpeg and a whisper-asr-webservice (STT_BASE_URL, default http://localhost:9000).
// A failing clip of a new bundle is bought again up to 3 times (ELEVENLABS_API_KEY, quota
// guard); committed clips and recordings are never replaced, only marked `listen`.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
// @ts-ignore: Node strips the types itself; the type check does not allow a .ts path
import { normalize } from '../src/lib/engine/validate.ts';
import { quotaCheck, VOICES } from './audio-lib.mjs';
import { AUDIO_DIR, GIT_BUNDLE, bundleOf, clipName, loadManifest, saveManifest, sha256File } from './audio-manifest.mjs';
import { KEY, api, synth, postProcess } from './audio-synth.mjs';

const UNITS = ['', 'egy', 'kettő', 'három', 'négy', 'öt', 'hat', 'hét', 'nyolc', 'kilenc'];
const TENS = ['', 'tíz', 'húsz', 'harminc', 'negyven', 'ötven', 'hatvan', 'hetven', 'nyolcvan', 'kilencven'];

/** Hungarian cardinal for a whole number from 0 to 9999. */
export function numberToWords(/** @type {number} */ n) {
  if (!Number.isInteger(n) || n < 0 || n > 9999) throw new RangeError(`numberToWords: ${n} is not 0 to 9999`);
  if (n === 0) return 'nulla';
  // 2 is "két" before száz and ezer; 1 is left out
  const times = (/** @type {number} */ d, /** @type {string} */ unit) => (d ? `${d === 1 ? '' : d === 2 ? 'két' : UNITS[d]}${unit}` : '');
  const tens = Math.floor(n / 10) % 10;
  const units = n % 10;
  const ten = units && tens === 1 ? 'tizen' : units && tens === 2 ? 'huszon' : TENS[tens];
  return times(Math.floor(n / 1000), 'ezer') + times(Math.floor(n / 100) % 10, 'száz') + ten + UNITS[units];
}

/** The words of a text in the form both sides of the comparison share. */
export function words(/** @type {string} */ text) {
  return normalize(text.normalize('NFC'))
    .replace(/\d+/g, (d) => (d.length <= 4 ? numberToWords(Number(d)) : d))
    .replace(/(?<=\p{L})[-‐'’](?=\p{L})/gu, '') // "öt-kor" and "ötkor" are one word
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean)
    .map((w) => (w === 'két' ? 'kettő' : w));
}

/** Word edits from `text` to `heard`, over the number of words in `text`. */
export function wordErrorRate(/** @type {string} */ text, /** @type {string} */ heard) {
  const ref = words(text);
  const hyp = words(heard);
  if (!ref.length) return hyp.length ? 1 : 0;
  // Whisper splits compounds its own way ("kisfiunk", "kis fiunk"): same letters, same words
  if (ref.join('') === hyp.join('')) return 0;
  let row = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i++) {
    const next = [i];
    for (let j = 1; j <= hyp.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
    row = next;
  }
  return row[hyp.length] / ref.length;
}

/**
 * The duration and silences in ffmpeg's `silencedetect` log.
 * @param {string} log
 */
export function parseSilence(log) {
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!d) throw new Error('ffmpeg did not report a duration');
  const duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const silences = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m, i) => ({ start: Number(m[1]), end: ends[i] ?? duration }));
  return { duration, silences };
}

/** generate-audio pads every clip with 0.3 s before and 0.2 s after. */
const PADDING = 0.5;

/**
 * What is wrong with the sound of a one- or two-word clip.
 * @param {{ duration: number, silences: { start: number, end: number }[] }} audio
 * @returns {string[]}
 */
export function shortClipProblems({ duration, silences }) {
  const head = silences.find((s) => s.start <= 0.05);
  const tail = silences.find((s) => s.end >= duration - 0.1);
  const length = duration - PADDING;
  const problems = [];
  if (length < 0.4 || length > 3.5) problems.push(`${length.toFixed(2)} s long`);
  // the length alone cannot tell a padded clip with nothing in it
  if ((tail?.start ?? duration) - (head?.end ?? 0) < 0.1) problems.push('no sound');
  const gap = Math.max(0, ...silences.filter((s) => s !== head && s !== tail).map((s) => s.end - s.start));
  if (gap > 0.6) problems.push(`${gap.toFixed(2)} s of silence in the middle`);
  return problems;
}

/**
 * Transcripts of one and two words are not reliable ("nyolc" was once heard as "Dolz"),
 * so those are judged by their sound. `score` ranks takes of one text: lower is better.
 * @param {string} text
 * @param {string} heard
 * @param {Parameters<typeof shortClipProblems>[0]} audio
 */
export function judge(text, heard, audio) {
  if (words(text).length >= 3) {
    const wer = wordErrorRate(text, heard);
    return { ok: wer <= 0.15, score: wer, why: `word error rate ${wer.toFixed(2)}` };
  }
  const problems = shortClipProblems(audio);
  // among equally broken takes, the one that was heard right wins
  return { ok: !problems.length, score: problems.length + Math.min(wordErrorRate(text, heard), 1) / 10, why: problems.join(', ') };
}

async function transcribe(/** @type {string} */ file) {
  const form = new FormData();
  form.append('audio_file', new Blob([readFileSync(file)]), 'speech.mp3');
  const base = process.env.STT_BASE_URL ?? 'http://localhost:9000';
  const res = await fetch(`${base}/asr?output=json&language=hu&task=transcribe`, { method: 'POST', signal: AbortSignal.timeout(60_000), body: form });
  if (!res.ok) throw new Error(`whisper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return String((await res.json()).text ?? '').trim();
}

async function check(/** @type {string} */ file, /** @type {string} */ text) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'silencedetect=n=-35dB:d=0.05', '-f', 'null', '-'], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${run.stderr?.trim().split('\n').at(-1)}`);
  const audio = parseSilence(run.stderr);
  const heard = await transcribe(file);
  return { heard, ...judge(text, heard, audio) };
}

/** @typedef {import('./audio-manifest.mjs').Manifest} Manifest */

function report(/** @type {Manifest} */ manifest) {
  const count = { pass: 0, listen: 0, flagged: 0, unchecked: 0 };
  const rows = [];
  const cell = (/** @type {string} */ s) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  for (const [id, entry] of Object.entries(manifest))
    for (const clip of entry.files) {
      count[clip.qa ?? 'unchecked']++;
      if (clip.qa && clip.qa !== 'pass') rows.push(`| ${clip.qa} | ${cell(entry.text)} | ${cell(clip.heard ?? '')} | ${clip.why ?? ''} | \`${join(AUDIO_DIR, clipName(clip.voice, id))}\` |`);
    }
  return `# Audio check by speech round trip

Made by \`npm run audio:qa\`. Three words or more pass at a word error rate of 0.15 or less;
one or two words are judged by their length (without the 0.5 s padding) and pauses, not by
the transcript.

| Verdict | Clips |
|---|---|
${Object.entries(count).map(([k, n]) => `| ${k} | ${n} |`).join('\n')}

## To hear

| Verdict | Text | Transcript | Why | File |
|---|---|---|---|---|
${rows.sort().join('\n')}
`;
}

async function main() {
  const { values: args } = parseArgs({ options: { 'no-regen': { type: 'boolean' }, sample: { type: 'string' }, report: { type: 'string' } } });
  const sample = args.sample === undefined ? undefined : Number(args.sample);
  if (sample !== undefined && !(Number.isInteger(sample) && sample >= 0)) throw new Error(`--sample must be a whole number, not "${args.sample}"`);
  const regen = !args['no-regen'];
  const manifest = loadManifest();
  const todo = Object.entries(manifest).flatMap(([id, entry]) =>
    entry.files.filter((c) => !c.qa || (c.qa === 'flagged' && regen)).map((clip) => ({ id, entry, clip }))
  );

  /** @type {any} */
  let subscription;
  let spent = 0;
  let absent = 0;
  let replaced = 0;
  const rawDir = process.env.AUDIO_RAW_DIR ?? 'dist-audio/raw';

  for (const [n, { id, entry, clip }] of todo.entries()) {
    const file = join(AUDIO_DIR, clipName(clip.voice, id));
    if (!existsSync(file)) {
      absent++;
      continue;
    }
    let best = await check(file, entry.text);
    const voice = /** @type {Record<string, { id: string }>} */ (VOICES)[clip.voice];
    const mayBuy = voice && !clip.source && !clip.sourceUrl && bundleOf(entry, clip) !== GIT_BUNDLE;
    let waiting = !best.ok && mayBuy && !regen;
    while (!best.ok && mayBuy && regen && (clip.tries ?? 0) < 3) {
      if (!KEY) {
        waiting = true;
        break;
      }
      subscription ??= JSON.parse(String(await api('user/subscription')));
      const quota = quotaCheck(subscription, spent + entry.text.length, Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
      if (!quota.ok) {
        console.log(`Not regenerating "${entry.text}": ${quota.summary}`);
        waiting = true;
        break;
      }
      // counted before the request: a take that may have been charged is never free
      spent += entry.text.length;
      clip.tries = (clip.tries ?? 0) + 1;
      clip.qa = 'flagged';
      saveManifest(manifest);
      mkdirSync(rawDir, { recursive: true });
      const raw = join(rawDir, `qa-${clip.voice}-${id}.mp3`);
      const done = `${raw}.done.mp3`;
      writeFileSync(raw, await synth(voice.id, entry.text));
      postProcess(raw, done, entry.text);
      const take = await check(done, entry.text);
      if (take.ok || take.score < best.score) {
        copyFileSync(done, `${file}.part`);
        renameSync(`${file}.part`, file);
        clip.sha256 = sha256File(file);
        saveManifest(manifest);
        best = take;
        replaced++;
      }
      rmSync(done);
      rmSync(raw);
    }
    clip.qa = best.ok ? 'pass' : waiting ? 'flagged' : 'listen';
    if (best.ok) {
      delete clip.heard;
      delete clip.why;
    } else {
      clip.heard = best.heard;
      clip.why = best.why;
    }
    saveManifest(manifest);
    if ((n + 1) % 50 === 0 || n + 1 === todo.length) console.log(`  ${n + 1}/${todo.length} checked`);
  }

  const path = args.report ?? 'audio-qa-report.md';
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, report(manifest));
  console.log(`Report: ${path}. ${spent} characters sent to ElevenLabs.`);
  if (absent) console.log(`${absent} clips are not on this machine and were not checked: npm run audio:pull`);
  if (replaced) console.log(`${replaced} takes replaced a clip: push its bundle again (npm run audio:push -- <name>).`);

  if (sample !== undefined) {
    const clips = Object.entries(manifest).flatMap(([id, entry]) => entry.files.map((clip) => ({ id, entry, clip })));
    const passing = clips.filter((c) => c.clip.qa === 'pass');
    const picked = clips.filter((c) => c.clip.qa === 'listen');
    for (let i = 0; i < sample && passing.length; i++) picked.push(...passing.splice(Math.floor(Math.random() * passing.length), 1));
    const out = 'dist-audio/listen';
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const index = [];
    for (const { id, entry, clip } of picked) {
      const file = join(AUDIO_DIR, clipName(clip.voice, id));
      if (!existsSync(file)) continue;
      const name = `${clip.qa}-${clip.voice}-${id}.mp3`;
      copyFileSync(file, join(out, name));
      index.push(`- \`${name}\`: ${entry.text}`);
    }
    writeFileSync(join(out, 'index.md'), `${index.join('\n')}\n`);
    console.log(`${index.length} clips copied to ${out}/`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
