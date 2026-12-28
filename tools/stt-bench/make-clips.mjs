// Picks the clip set and writes clips.json. Run once; clips.json is committed so
// that every run measures the same audio.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { words } from './compare.mjs';

const manifest = JSON.parse(readFileSync(new URL('../../app/audio-manifest.json', import.meta.url)));
const hash = (s) => createHash('sha1').update(s).digest('hex');

// Only clips committed to git, so a fresh checkout has them.
const lesson = Object.entries(manifest)
  .filter(([, e]) => e.bundle === 'in-git' && words(e.text).length >= 3)
  .sort(([, a], [, b]) => hash(a.text).localeCompare(hash(b.text)))
  .slice(0, 40)
  .map(([id, e], i) => ({ set: 'lesson', id: `${i % 2 ? 'm' : 'f'}/${id}.mp3`, text: e.text }));

// Real speakers: Common Voice 17.0 Hungarian, test split, read row by row so
// that only these 40 clips are downloaded. One clip per speaker.
const rows = 'https://datasets-server.huggingface.co/rows?dataset=fixie-ai/common_voice_17_0&config=hu&split=test';
const speakers = new Set();
const real = [];
for (let offset = 0; real.length < 40; offset += 100) {
  const res = await fetch(`${rows}&offset=${offset * 10}&length=100`);
  if (!res.ok) throw new Error(`rows HTTP ${res.status}: ${await res.text()}`);
  let taken = 0;
  for (const { row_idx, row } of (await res.json()).rows) {
    if (taken === 5 || real.length === 40) break; // spread over the split
    if (speakers.has(row.client_id) || words(row.sentence).length < 3) continue;
    speakers.add(row.client_id);
    real.push({ set: 'common-voice', id: basename(row.path), row: row_idx, text: row.sentence });
    taken++;
  }
}
writeFileSync(new URL('clips.json', import.meta.url), JSON.stringify([...lesson, ...real], null, 1) + '\n');
console.log(`${lesson.length} lesson clips, ${real.length} Common Voice clips`);
