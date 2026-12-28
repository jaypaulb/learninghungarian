// Sends the fixed clip set to a speech service and reports word error rate and
// seconds per clip.
//   node bench.mjs --url http://127.0.0.1:9000 --label small [--out result.json]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { errors } from './compare.mjs';

const { values } = parseArgs({ options: { url: { type: 'string' }, label: { type: 'string' }, out: { type: 'string' } } });
if (!values.url || !values.label) throw new Error('usage: node bench.mjs --url <address> --label <name> [--out <file>]');

const clips = JSON.parse(readFileSync(new URL('clips.json', import.meta.url)));
const cache = new URL('cache/', import.meta.url);
mkdirSync(cache, { recursive: true });

async function audio(clip) {
  if (clip.set === 'lesson') return readFileSync(new URL(`../../app/static/audio/${clip.id}`, import.meta.url));
  const file = new URL(clip.id, cache);
  if (!existsSync(file)) {
    const res = await fetch(`https://datasets-server.huggingface.co/rows?dataset=fixie-ai/common_voice_17_0&config=hu&split=test&offset=${clip.row}&length=1`);
    if (!res.ok) throw new Error(`rows HTTP ${res.status}`);
    const { row } = (await res.json()).rows[0];
    if (!row.path.endsWith(clip.id)) throw new Error(`row ${clip.row} is no longer ${clip.id}`);
    const mp3 = await fetch(row.audio[0].src);
    if (!mp3.ok) throw new Error(`clip HTTP ${mp3.status}`);
    writeFileSync(file, Buffer.from(await mp3.arrayBuffer()));
  }
  return readFileSync(file);
}

// The same request app/src/lib/server/speech/stt.ts makes.
async function transcribe(data) {
  const form = new FormData();
  form.append('audio_file', new Blob([data]), 'speech.mp3');
  const res = await fetch(`${values.url}/asr?output=json&language=hu&task=transcribe`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`whisper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).text.trim();
}

const data = [];
for (const clip of clips) data.push(await audio(clip));
await transcribe(data[0]); // warm-up, not timed

const results = [];
for (const [i, clip] of clips.entries()) {
  const start = performance.now();
  const heard = await transcribe(data[i]);
  const seconds = (performance.now() - start) / 1000;
  results.push({ ...clip, heard, seconds, ...errors(clip.text, heard) });
  console.error(`${i + 1}/${clips.length} ${seconds.toFixed(1)} s`);
}

const summary = ['lesson', 'common-voice', 'all'].map((set) => {
  const r = results.filter((x) => set === 'all' || x.set === set);
  const sum = (k) => r.reduce((n, x) => n + x[k], 0);
  const sorted = r.map((x) => x.seconds).sort((a, b) => a - b);
  return {
    label: values.label,
    set,
    clips: r.length,
    wer: +(sum('errors') / sum('words')).toFixed(3),
    passing: r.filter((x) => x.errors / x.words <= 0.15).length,
    meanSeconds: +(sum('seconds') / r.length).toFixed(2),
    p95Seconds: +sorted[Math.ceil(0.95 * r.length) - 1].toFixed(2)
  };
});
console.table(summary);
if (values.out) writeFileSync(values.out, JSON.stringify({ summary, results }, null, 1) + '\n');
