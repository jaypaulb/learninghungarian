// Check each clip by speech round trip: transcribe it and compare with its text.
// Usage is in HELP below (npm run audio:qa -- --help).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
// @ts-ignore: Node strips the types itself; the type check does not allow a .ts path
import { normalize } from '../src/lib/engine/validate.ts';
// @ts-ignore: as above
import { numberToWords, ordinal } from '../src/lib/engine/numbers-hu.ts';
import { quotaCheck, textParts } from './audio-lib.mjs';
import { VOICES } from './voices.mjs';
import { AUDIO_DIR, GIT_BUNDLE, bundleOf, clipName, loadManifest, saveManifest, sha256File } from './audio-manifest.mjs';
import { KEY, buyTake, dropTake, lockDownloads, subscription, unpaid, postProcess } from './audio-synth.mjs';
import { installFile } from './safe-write.mjs';

const HELP = `npm run audio:qa                 judge every clip without a verdict: transcribing is billed, no new take is bought
  -- --regen           buy failing clips of new bundles again: at most 3 takes per clip, so at most
                       3 x the characters of the failing texts, within AUDIO_QUOTA_SHARE of the allowance
  -- --no-regen        buy no new takes (the default); wins over --regen
  -- --dry-run         show how much audio would be sent and what --regen would buy for flagged clips;
                       sends no audio, buys nothing, writes no verdicts and no files. With a key it reads
                       the allowance once, at no charge, to say whether the new takes would fit
  -- --sample <n>      also copy n passing and every listen clip to dist-audio/listen/
  -- --report <path>   default audio-qa-report.md
Needs ffmpeg and ELEVENLABS_API_KEY: every clip judged is transcribed by ElevenLabs speech-to-text,
which is billed by the length of the audio. Committed clips (bundle in-git) and recordings are never replaced.`;

/** "20-án" is "huszadikán", "1-jén" is "elsején". Endings like "-en" or "-kor" stay cardinals. */
const DATE = /(?<!\d)(\d{1,2})\.?-(j?(?:án|én|áig|éig|ától|étől|ára|ére|áról|éről|ai|ei|a|e))(?!\p{L})/gu;

/** The words of a text in the form both sides of the comparison share. */
export function words(/** @type {string} */ text) {
  const dated = text
    .normalize('NFC')
    // how the transcriber writes what was said: "08:00-kor" is "nyolckor", "50 000" "ötvenezer", "18°C" "tizennyolc fok"
    .replace(/(?<!\d)0?(\d{1,2}):00(?!\d)/g, '$1')
    .replace(/(?<=\d)\s(?=000(?!\d))/g, '')
    .replace(/\s?°C?(?!\p{L})/gu, ' fok')
    .replace(DATE, (all, d, end) => (d >= 1 && d <= 31 ? (Number(d) === 1 ? `else${end}` : `${ordinal(Number(d))}${end}`) : all))
    .replace(/(?<!\d)(\d{1,2})\.(?=\s+\p{Ll})/gu, (all, d) => (d >= 1 && d <= 31 ? ordinal(Number(d)) : all)); // "3. emeleten"
  return normalize(dated)
    // the transcriber writes "22 perc" for "huszonkét perc": before óra and perc the form is "két"
    .replace(/\d+(?= (?:óra|perc)(?!\p{L}))/gu, (d) => (d.length <= 2 ? numberToWords(Number(d)).replace(/kettő$/, 'két') : d))
    .replace(/\d+/g, (d) => (d.length <= 6 ? numberToWords(Number(d)) : d))
    .replace(/(?<=\p{L})[-‐'’](?=\p{L})/gu, '') // "öt-kor" and "ötkor" are one word
    .split(/[\s\p{P}\p{S}]+/u)
    .filter(Boolean)
    .map((w) => (w === 'két' ? 'kettő' : w));
}

/** Row i, column j: the word edits from the first i words of `ref` to the first j of `hyp`. */
function wordEdits(/** @type {string[]} */ ref, /** @type {string[]} */ hyp) {
  const d = [Array.from({ length: hyp.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= ref.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= hyp.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
      // a transcriber splits and joins compounds its own way ("kisfiunk", "kis fiunk"): no error
      if (j > 1 && ref[i - 1] === hyp[j - 2] + hyp[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 1][j - 2]);
      if (i > 1 && hyp[j - 1] === ref[i - 2] + ref[i - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 1]);
    }
  }
  return d;
}

/** Word edits from `text` to `heard`, over the number of words in `text`. */
export function wordErrorRate(/** @type {string} */ text, /** @type {string} */ heard) {
  const ref = words(text);
  const hyp = words(heard);
  if (!ref.length) return hyp.length ? 1 : 0;
  return wordEdits(ref, hyp)[ref.length][hyp.length] / ref.length;
}

/** The parts of a long text (textParts), but for the last, whose last word is not heard where the part ends. */
export function cutParts(/** @type {string} */ text, /** @type {string} */ heard) {
  const ends = [];
  const ref = /** @type {string[]} */ ([]);
  for (const part of textParts(text)) ends.push(ref.push(...words(part)));
  const hyp = words(heard);
  const edits = wordEdits(ref, hyp);
  return ends.slice(0, -1).flatMap((end, n) => {
    const at = edits[end].indexOf(Math.min(...edits[end])); // how much of `heard` fits the text up to here best
    return hyp.slice(0, at).join('').endsWith(ref[end - 1]) ? [] : [n + 1];
  });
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

/** generate-audio pads every clip it makes with 0.3 s before and 0.2 s after. */
const PADDING = 0.5;

/** Seconds from the first sound to the last. */
function soundSpan(/** @type {{ duration: number, silences: { start: number, end: number }[] }} */ { duration, silences }) {
  const head = silences.find((s) => s.start <= 0.05);
  const tail = silences.find((s) => s.end >= duration - 0.1);
  return (tail?.start ?? duration) - (head?.end ?? 0);
}

/**
 * What is wrong with the sound of a one- or two-word clip.
 * @param {{ duration: number, silences: { start: number, end: number }[] }} audio
 * @param {number} padding silence added at generation: 0 for a recording
 * @returns {string[]}
 */
export function shortClipProblems(audio, padding = PADDING) {
  const { duration, silences } = audio;
  const length = duration - padding;
  const problems = [];
  if (length < 0.4 || length > 3.5) problems.push(`${length.toFixed(2)} s long`);
  // the length alone cannot tell a padded clip with nothing in it
  if (soundSpan(audio) < 0.1) problems.push('no sound');
  const inside = silences.filter((s) => s.start > 0.05 && s.end < duration - 0.1);
  const gap = Math.max(0, ...inside.map((s) => s.end - s.start));
  if (gap > 0.6) problems.push(`${gap.toFixed(2)} s of silence in the middle`);
  return problems;
}

/**
 * The word error rate a text may have. In a long one 0.15 would hide dozens of slurred words: clean talks of more
 * than 250 words score at most 0.008, talks with slurred words 0.019 and more. Shorter texts keep the wide
 * limit: there, one time of day written differently ("13:00" for "egy óra") weighs as much as a slurred word.
 */
const maxErrors = (/** @type {string} */ text) => (words(text).length > 250 ? 0.01 : 0.15);

/** Three words or more are judged by their transcript. */
const byTranscript = (/** @type {string} */ text) => words(text).length >= 3;

/**
 * Transcripts of one and two words are not reliable ("nyolc" was once heard as "Dolz"),
 * so those are judged by their sound. `score` ranks takes of one text: lower is better.
 * @param {string} text
 * @param {string} heard
 * @param {Parameters<typeof shortClipProblems>[0]} audio
 * @param {number} [padding]
 */
export function judge(text, heard, audio, padding) {
  if (byTranscript(text)) {
    const wer = wordErrorRate(text, heard);
    // a clipped ending is what a bad cut does, and one word of seven is under the threshold
    const ended = words(heard).join('').endsWith(words(text).at(-1) ?? '');
    const cut = cutParts(text, heard);
    const why = [...(wer > maxErrors(text) ? [`word error rate ${wer.toFixed(3)}`] : []), ...cut.map((n) => `end of part ${n} not heard`), ...(ended ? [] : ['last word not heard'])];
    return { ok: !why.length, score: wer + cut.length + (ended ? 0 : 1), why: why.join(', ') };
  }
  const problems = shortClipProblems(audio, padding);
  // among equally broken takes, the one that was heard right wins
  return { ok: !problems.length, score: problems.length + Math.min(wordErrorRate(text, heard), 1) / 10, why: problems.join(', ') };
}

/** An answer without words is a fault of the check, never a verdict on the clip: it stops the run. */
async function transcribe(/** @type {string} */ file) {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(file)]), 'speech.mp3');
  form.append('model_id', 'scribe_v1');
  form.append('language_code', 'hu');
  form.append('tag_audio_events', 'false');
  // no redirects: fetch would take the key along to another host
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': KEY ?? '' }, redirect: 'error', signal: AbortSignal.timeout(60_000), body: form });
  // never the response body: it is not ours and may repeat what we sent
  if (!res.ok) throw new Error(`ElevenLabs speech-to-text answered HTTP ${res.status} for ${file}. Nothing was judged or bought for it.`);
  const text = (await res.json().catch(() => null))?.text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error(`ElevenLabs speech-to-text gave no transcript for ${file}. Nothing was judged or bought for it: run again.`);
  }
  return text.trim();
}

/** Duration and silences of a clip file. */
function analyse(/** @type {string} */ file) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'silencedetect=n=-35dB:d=0.05', '-f', 'null', '-'], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${run.stderr?.trim().split('\n').at(-1)}`);
  return parseSilence(run.stderr);
}

/** A silent file has no transcript to give: that is the clip's fault, so it is not sent. */
const silent = (/** @type {ReturnType<typeof analyse>} */ audio) => soundSpan(audio) < 0.1;

async function check(/** @type {string} */ file, /** @type {string} */ text, /** @type {number} */ padding, audio = analyse(file)) {
  if (silent(audio)) return { heard: '', ok: false, score: 9, why: 'no sound' };
  const heard = await transcribe(file);
  return { heard, ...judge(text, heard, audio, padding) };
}

/** @typedef {import('./audio-manifest.mjs').Manifest} Manifest */

const GROUPS = ['May be cut short', 'Long pauses, length or silence', 'Dates and English prompts', 'Only the last word differs', 'Other transcription differences'];
const DATE_OR_ENGLISH = /(január|február|március|április|május|június|július|augusztus|szeptember|október|november|december|\bwhy\b)/i;

/** Which of GROUPS a failed clip belongs to: the order to listen in. */
export function group(/** @type {string} */ text, /** @type {string} */ heard, /** @type {string} */ why) {
  if (byTranscript(text) && why.includes('last word') && words(text).length - words(heard).length >= 2) return GROUPS[0];
  if (!byTranscript(text) || why === 'no sound') return GROUPS[1];
  if (DATE_OR_ENGLISH.test(text)) return GROUPS[2];
  return why === 'last word not heard' ? GROUPS[3] : GROUPS[4];
}

function report(/** @type {Manifest} */ manifest) {
  const count = { pass: 0, listen: 0, flagged: 0, unchecked: 0 };
  const rows = /** @type {Record<string, string[]>} */ ({});
  const cell = (/** @type {string} */ s) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  for (const [id, entry] of Object.entries(manifest))
    for (const clip of entry.files) {
      count[clip.qa ?? 'unchecked']++;
      if (!clip.qa || clip.qa === 'pass') continue;
      (rows[group(entry.text, clip.heard ?? '', clip.why ?? '')] ??= []).push(
        `| ${clip.qa} | ${cell(entry.text)} | ${cell(clip.heard ?? '')} | ${clip.why ?? ''} | \`${join(AUDIO_DIR, clipName(clip.voice, id))}\` |`
      );
    }
  const sections = GROUPS.filter((g) => rows[g]).map(
    (g) => `### ${g} (${rows[g].length})\n\n| Verdict | Text | Transcript | Why | File |\n|---|---|---|---|---|\n${rows[g].sort().join('\n')}\n`
  );
  return `# Audio check by speech round trip

Made by \`npm run audio:qa\`. Three words or more pass at a word error rate of 0.15 or less (0.01 over 250 words), and
only if the last word is heard (and the last word of each part of a long text). One or two words are judged by length and pauses, not by the
transcript. The length is taken without the 0.5 s padding of generated clips and headword
recordings (voice \`commons\`); other recordings have none deducted.

| Verdict | Clips |
|---|---|
${Object.entries(count).map(([k, n]) => `| ${k} | ${n} |`).join('\n')}

## To hear, most suspect first

${sections.join('\n')}`;
}

async function main() {
  const { values: args } = parseArgs({
    options: { help: { type: 'boolean' }, regen: { type: 'boolean' }, 'no-regen': { type: 'boolean' }, 'dry-run': { type: 'boolean' }, sample: { type: 'string' }, report: { type: 'string' } }
  });
  if (args.help) return console.log(HELP);
  const sample = args.sample === undefined ? undefined : Number(args.sample);
  if (sample !== undefined && !(Number.isInteger(sample) && sample >= 0)) throw new Error(`--sample must be a whole number, not "${args.sample}"`);
  const regen = Boolean(args.regen) && !args['no-regen'];
  const dry = Boolean(args['dry-run']);
  if (!dry && !KEY) throw new Error('ELEVENLABS_API_KEY is not set: it is needed to transcribe the clips. Nothing was judged.');
  const rawDir = process.env.AUDIO_RAW_DIR ?? 'dist-audio/raw';
  if (!dry) lockDownloads(rawDir);
  const manifest = loadManifest();
  const todo = Object.entries(manifest).flatMap(([id, entry]) =>
    entry.files.filter((c) => !c.qa || (c.qa === 'flagged' && (regen || dry))).map((clip) => ({ id, entry, clip }))
  );

  // said before the first clip is sent, because each one is billed
  const audios = new Map();
  for (const { id, clip } of todo) {
    const file = join(AUDIO_DIR, clipName(clip.voice, id));
    // a dry run lists flagged clips also without --regen, but such a run would not send them
    if ((regen || !clip.qa) && existsSync(file)) audios.set(file, analyse(file));
  }
  const sending = [...audios.values()].filter((a) => !silent(a));
  const minutes = sending.reduce((n, a) => n + a.duration, 0) / 60;
  console.log(`To transcribe: ${sending.length} clips, ${minutes.toFixed(1)} minutes of audio${regen ? ', plus each take that is bought' : ''}.`);

  /** @type {any} */
  let allowance;
  let spent = 0;
  let absent = 0;
  let replaced = 0;
  let wanted = 0;
  let about = ''; // said when a take is partly paid for: the next take of it costs the full text

  for (const [n, { id, entry, clip }] of todo.entries()) {
    const file = join(AUDIO_DIR, clipName(clip.voice, id));
    if (!existsSync(file)) {
      absent++;
      continue;
    }
    const generated = !clip.source && !clip.sourceUrl;
    // recordings from Commons are padded like generated clips (commons-audio.mjs, dict/build-audio.mjs)
    const padding = generated || clip.voice === 'commons' ? PADDING : 0;
    const mayBuy = generated && (clip.voice === 'd' || clip.voice in VOICES) && bundleOf(entry, clip) !== GIT_BUNDLE;
    const raw = join(rawDir, `qa-${clip.voice}-${id}.mp3`); // a paid take that is not judged yet

    if (dry) {
      // whether an unjudged clip fails is only known once it has been sent
      if (!mayBuy || clip.qa !== 'flagged') continue;
      const cost = unpaid(clip.voice, entry.text, raw);
      if (cost > 0 && cost < entry.text.length) about = 'about ';
      if (cost === 0) console.log(`  would use the paid download ${raw}`);
      else if ((clip.tries ?? 0) < 3) {
        wanted += entry.text.length;
        console.log(`  would buy ${clip.voice} "${entry.text}": ${entry.text.length} characters, up to ${3 - (clip.tries ?? 0)} takes`);
      }
      continue;
    }

    let best = await check(file, entry.text, padding, audios.get(file));
    let last = best.heard;
    let stuck = false;
    while (!best.ok && !stuck && mayBuy && regen) {
      // a download already paid for is judged before any limit is looked at
      const cost = unpaid(clip.voice, entry.text, raw);
      if (cost > 0) {
        if (!KEY || (clip.tries ?? 0) >= 3) break;
        allowance ??= await subscription();
        const quota = quotaCheck(allowance, spent + cost, Number(process.env.AUDIO_QUOTA_SHARE || 0.8));
        if (!quota.ok) {
          console.log(`Not regenerating "${entry.text}": ${quota.summary}`);
          break;
        }
        // counted before the request: a take that may have been charged is never free
        spent += cost;
        clip.tries = (clip.tries ?? 0) + 1;
        clip.qa = 'flagged';
        saveManifest(manifest);
      }
      await buyTake(clip.voice, entry.text, raw);
      const done = `${raw}.done.mp3`;
      let take;
      try {
        postProcess(raw, done, entry.text);
        take = await check(done, entry.text, padding);
      } catch (e) {
        throw new Error(`${/** @type {Error} */ (e).message}\nThe paid download is kept in ${raw}: the next --regen run uses it. Delete ${raw}* to buy the clip again.`);
      }
      // the same words from a new take: the transcriber is the problem, so stop paying
      stuck = !take.ok && byTranscript(entry.text) && words(take.heard).join(' ') === words(last).join(' ');
      last = take.heard;
      if (take.ok || take.score < best.score) {
        installFile(done, AUDIO_DIR, clipName(clip.voice, id));
        clip.sha256 = sha256File(file);
        saveManifest(manifest);
        best = take;
        replaced++;
      }
      rmSync(done);
      dropTake(raw);
    }
    // failing, buyable and not yet tried out: waits for --regen, a key or the allowance
    const waiting = !best.ok && !stuck && mayBuy && ((clip.tries ?? 0) < 3 || unpaid(clip.voice, entry.text, raw) === 0);
    clip.qa = best.ok ? 'pass' : waiting ? 'flagged' : 'listen';
    if (best.ok) {
      delete clip.heard;
      delete clip.why;
    } else {
      clip.heard = best.heard;
      clip.why = stuck ? `${best.why}, a new take was heard the same` : best.why;
    }
    saveManifest(manifest);
    if ((n + 1) % 50 === 0 || n + 1 === todo.length) console.log(`  ${n + 1}/${todo.length} checked`);
  }

  if (dry) {
    console.log(`Dry run: ${about}${wanted} characters for one take of each, at most ${wanted * 3} in all. Nothing was bought or written.`);
    if (KEY && wanted) console.log(quotaCheck(await subscription(), wanted, Number(process.env.AUDIO_QUOTA_SHARE || 0.8)).summary);
    return;
  }

  const path = args.report ?? 'audio-qa-report.md';
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, report(manifest));
  console.log(`Report: ${path}. ${spent} characters sent to ElevenLabs for new takes.`);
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
      installFile(file, out, name);
      index.push(`- \`${name}\`: ${entry.text}`);
    }
    writeFileSync(join(out, 'index.md'), `${index.join('\n')}\n`);
    console.log(`${index.length} clips copied to ${out}/`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
