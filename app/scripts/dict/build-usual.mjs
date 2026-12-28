// Rebuilds the `frequency` rows of content/wordlists/usual-forms.tsv (run it from app/):
//   node scripts/dict/build-usual.mjs <full extract .jsonl.gz> <FrequencyWords 2018 hu_full.txt>
// The `review` rows, for words with a level, were judged one by one (docs/word-engine/README.md) and are kept.
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { createGunzip } from 'node:zlib';
import { readLevelsFile } from './levels.mjs';
import { CASES, PERSONS, entryForms, formPageOf, pageOf } from './tags.mjs';
import { USUAL_FILE, parseUsual } from './usual.mjs';

const TENSES = ['present', 'past', 'conditional,present', 'present,subjunctive'];

/** The part of the word page's tables a cell is in (src/lib/server/dict/tables.ts); undefined for a cell that is not shown. */
function partOf(/** @type {string} */ pos, /** @type {string[]} */ tags) {
  if (pos === 'verb') {
    if (tags.length === 1 && (tags[0] === 'infinitive' || /^(present|past|future|adverbial)-participle$/.test(tags[0]))) return tags[0];
    const rest = tags.filter((t) => !PERSONS.includes(t) && t !== 'definite' && t !== 'indefinite');
    return tags.length === rest.length + 2 && TENSES.includes(rest.join()) ? rest.join() : undefined;
  }
  const number = tags.find((t) => t === 'sg' || t === 'pl');
  const other = tags.find((t) => t !== number);
  if (tags.length !== 2 || !number || !other) return;
  return CASES.includes(other) ? `case ${number}` : other.startsWith('poss-') ? `owner ${number}` : undefined;
}

/**
 * The cells with several forms, of the first word of each entry. `counts` are the forms' numbers in the
 * frequency list; `shared` says that a form also has a reading that its rivals do not have, so its number
 * says nothing (legyen is mostly "let it be", hardly ever "on a fly").
 */
export async function contestedCells(/** @type {string} */ extract, /** @type {string} */ frequency) {
  /** @type {Map<string, string[]>} */
  const readings = new Map();
  const lemmas = new Set();
  const seen = new Set();
  /** @type {{ lemma: string, pos: string, tags: string, part: string, forms: string[], counts: number[], shared: boolean[], meaning: string }[]} */
  const cells = [];
  let line = 0;
  for await (const text of createInterface({ input: createReadStream(extract).pipe(createGunzip()), crlfDelay: Infinity })) {
    const d = JSON.parse(text);
    if (d.lang_code !== 'hu' || !d.word || !d.pos || formPageOf(d) || pageOf(d)?.length) continue;
    line++;
    lemmas.add(d.word);
    const forms = entryForms(d).filter((f) => !f.uncertain);
    for (const f of forms) {
      const all = readings.get(f.form);
      if (all) all.push(`${line} ${f.tags}`);
      else readings.set(f.form, [`${line} ${f.tags}`]);
    }
    const word = `${d.word}\t${d.pos}`;
    if (seen.has(word) || !forms.some((f) => !f.tags.includes('alternative'))) continue;
    seen.add(word);
    for (const [tags, cell] of Map.groupBy(forms, (f) => f.tags.join())) {
      const part = partOf(d.pos, cell[0].tags);
      if (cell.length < 2 || !part) continue;
      cells.push({ lemma: d.word, pos: d.pos, tags, part, forms: cell.map((f) => f.form), counts: [], shared: [], meaning: d.senses?.[0]?.glosses?.at(-1) ?? '' });
    }
  }
  const wanted = new Map(cells.flatMap((c) => c.forms.map((f) => [f.toLowerCase(), 0])));
  for (const l of readFileSync(frequency, 'utf8').split('\n')) {
    const [form, n] = l.split(' ');
    if (wanted.has(form)) wanted.set(form, Number(n));
  }
  for (const c of cells) {
    const all = c.forms.map((f) => new Set(readings.get(f)));
    c.counts = c.forms.map((f) => wanted.get(f.toLowerCase()) ?? 0);
    c.shared = c.forms.map((f, i) => (f !== c.lemma && lemmas.has(f)) || [...all[i]].some((r) => !all.every((other) => other.has(r))));
  }
  return cells;
}

/** The place of the form that is at least three times as frequent as the source's first one; -1 for no such form or too few numbers. */
export function clearlyUsual(/** @type {number[]} */ counts, /** @type {boolean[]} */ shared) {
  const top = counts.indexOf(Math.max(...counts));
  return counts[top] >= 10 && !shared[top] && (top === 0 || counts[top] >= 3 * counts[0]) ? top : -1;
}

/** Patterns where the source's order is the standard one, whatever people write: dolgozom before dolgozok, várva before várván. */
export const keepsSource = (/** @type {{ lemma: string, pos: string, tags: string, part: string }} */ c) =>
  c.pos === 'verb' && (c.part === 'adverbial-participle' || (c.lemma.endsWith('ik') && /[13]sg/.test(c.tags) && c.tags.includes('indefinite')));

export const rowOf = (/** @type {{ lemma: string, pos: string, tags: string }} */ c, /** @type {string[]} */ forms, /** @type {string[]} */ rare, /** @type {string} */ source) =>
  [c.lemma, c.pos, c.tags, forms.join(' '), rare.join(' '), source].join('\t');

async function main() {
  const [extract, frequency] = process.argv.slice(2);
  if (!frequency) throw new Error('Usage: build-usual.mjs <extract.jsonl.gz> <hu_full.txt>');
  const text = readFileSync(USUAL_FILE, 'utf8');
  const head = text.split('\n').filter((l, i, all) => l.startsWith('#') || (i && all[i - 1].startsWith('#') && !all[i].startsWith('#')));
  const kept = parseUsual(text).filter((r) => r.source === 'review');
  const reviewed = new Set(kept.map((r) => `${r.lemma}\t${r.pos}`));
  const levels = new Set(readLevelsFile().flatMap((r) => (r.level ? `${r.lemma}\t${r.pos}` : [])));
  const cells = (await contestedCells(extract, frequency)).filter(
    (c) => !levels.has(`${c.lemma}\t${c.pos}`) && !reviewed.has(`${c.lemma}\t${c.pos}`) && !keepsSource(c)
  );
  const rows = kept.map((r) => rowOf(r, r.forms, r.rare, r.source));
  // One table of the source gives the same place in every cell of a part, so cells without numbers follow the others.
  for (const part of Map.groupBy(cells, (c) => `${c.lemma}\t${c.pos}\t${c.part}\t${c.forms.length}`).values()) {
    const sums = part[0].forms.map((_, i) => part.reduce((n, c) => n + (c.shared.includes(true) ? 0 : c.counts[i]), 0));
    const together = clearlyUsual(sums, sums.map(() => false));
    for (const c of part) {
      const own = clearlyUsual(c.counts, c.shared);
      const usual = own >= 0 ? own : together;
      if (usual > 0) rows.push(rowOf(c, [c.forms[usual], ...c.forms.toSpliced(usual, 1)], [], 'frequency'));
    }
  }
  const body = rows.sort((a, b) => (a < b ? -1 : 1)).join('\n');
  parseUsual(`${head.join('\n')}\n${body}\n`);
  writeFileSync(USUAL_FILE, `${head.join('\n')}\n${body}\n`);
  console.log(`${kept.length} review rows kept, ${rows.length - kept.length} frequency rows.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
