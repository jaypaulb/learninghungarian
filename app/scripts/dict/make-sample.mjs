// Rebuilds sample-hu.jsonl, the small dictionary for tests and local work:
//   node scripts/dict/make-sample.mjs <full extract .jsonl.gz> <FrequencyWords hu_50k.txt>
// It holds every word of the course's `vocab:` items, filled up to 2,000 words with the most
// frequent ones, and only the fields the importer reads (Wiktionary via kaikki.org, CC BY-SA).
import { createReadStream, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { parse } from 'yaml';

const WORDS = 2000;
const [extract, frequency] = process.argv.slice(2);
if (!frequency) throw new Error('Usage: make-sample.mjs <extract.jsonl.gz> <frequency.txt>');

/** @type {Set<string>} */
const vocab = new Set();
const collect = (/** @type {any} */ node) => {
  if (!node || typeof node !== 'object') return;
  if (typeof node.id === 'string' && node.id.startsWith('vocab:') && node.payload?.front) {
    for (const w of node.payload.front.match(/[\p{L}-]+/gu) ?? []) vocab.add(w);
  }
  Object.values(node).forEach(collect);
};
for (const file of readdirSync('content', { recursive: true, encoding: 'utf8' })) {
  if (file.endsWith('.yaml')) collect(parse(readFileSync(join('content', file), 'utf8')));
}

/** @type {any[]} */
const entries = [];
for await (const line of createInterface({ input: createReadStream(extract).pipe(createGunzip()) })) {
  const d = JSON.parse(line);
  if (!d.word || !d.pos) continue;
  entries.push({
    word: d.word,
    pos: d.pos,
    lang_code: d.lang_code,
    senses: (d.senses ?? []).map((/** @type {any} */ s) => ({ glosses: s.glosses })),
    sounds: (d.sounds ?? []).flatMap((/** @type {any} */ s) =>
      s.ipa || s.mp3_url || s.ogg_url ? [{ ipa: s.ipa, mp3_url: s.mp3_url, ogg_url: s.mp3_url ? undefined : s.ogg_url }] : []
    ),
    forms: (d.forms ?? []).map((/** @type {any} */ f) => ({ form: f.form, tags: f.tags, source: f.source }))
  });
}

const lemmas = new Set(entries.map((e) => e.word));
/** @type {Map<string, Set<string>>} inflected form -> its words */
const formOf = new Map();
for (const e of entries) {
  for (const f of e.forms) formOf.set(f.form, (formOf.get(f.form) ?? new Set()).add(e.word));
}

const wanted = new Set();
/** A word of running text: itself if the dictionary has it, else the words it is a form of. */
const want = (/** @type {string} */ token) => {
  for (const t of [token, token.toLowerCase()]) {
    if (lemmas.has(t)) return wanted.add(t);
    const found = formOf.get(t);
    if (found) return found.forEach((w) => wanted.add(w));
  }
};
for (const w of ['ház', 'olvas', ...vocab]) want(w);
for (const line of readFileSync(frequency, 'utf8').split('\n')) {
  if (wanted.size >= WORDS) break;
  const token = line.split(' ')[0];
  // Only dictionary words here: a frequent form such as "volt" would pull in all its homographs.
  if (lemmas.has(token)) wanted.add(token);
}

const sample = entries.filter((e) => wanted.has(e.word));
writeFileSync('scripts/dict/sample-hu.jsonl', sample.map((e) => JSON.stringify(e)).join('\n') + '\n');
console.log(`${vocab.size} vocab words; ${wanted.size} words, ${sample.length} entries.`);
