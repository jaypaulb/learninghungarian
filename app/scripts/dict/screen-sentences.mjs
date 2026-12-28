// Has a second model judge every pair of a corpus, with screen-instruction.txt, and records each
// verdict in content/wordlists/sentence-screening.tsv. The build keeps only pairs judged `ok`, so a
// rebuild needs no model. Needs the Codex CLI, signed in.
//   node scripts/dict/screen-sentences.mjs <corpus.jsonl.gz> [--minutes 9]
// Pairs already judged are skipped: run it again until it says nothing is left.
import { execFile } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

export const SCREENING_FILE = new URL('../../content/wordlists/sentence-screening.tsv', import.meta.url);
export const VERDICTS = ['ok', 'insult', 'violence', 'sexual', 'belief', 'person', 'data', 'translation', 'spelling'];
const HEADER = '# Every example pair a second model has judged (scripts/dict/screen-instruction.txt).\n# Tatoeba id (Hungarian)\tTatoeba id (English)\tverdict: ok, or why it is excluded\n';
const SIZE = 150;
const PARALLEL = 8;

/** `huId enId` → verdict, and the Hungarian ids that any verdict excludes. */
export function parseScreening(/** @type {string} */ text) {
  /** @type {Map<string, string>} */
  const verdicts = new Map();
  const excluded = new Map();
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [hu, en, verdict] = line.split('\t');
    if (!/^\d+$/.test(hu) || !/^\d+$/.test(en) || !VERDICTS.includes(verdict)) throw new Error(`sentence-screening.tsv: bad line "${line}"`);
    verdicts.set(`${hu} ${en}`, verdict);
    if (verdict !== 'ok') excluded.set(hu, verdict);
  }
  return { verdicts, excluded };
}

/** The numbered lines of an answer; anything else is left out, so that pair is asked again. */
export function parseAnswer(/** @type {string} */ text, /** @type {number} */ count) {
  /** @type {Map<number, string>} */
  const found = new Map();
  for (const line of text.split('\n')) {
    const m = /^(\d+) (\w+)$/.exec(line.trim());
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= count && VERDICTS.includes(m[2])) found.set(Number(m[1]), m[2]);
  }
  return found;
}

/** One batch through Codex, in an empty folder and read-only: the sentences are untrusted text. */
function ask(/** @type {string} */ instruction, /** @type {string} */ input) {
  const dir = mkdtempSync(join(tmpdir(), 'screen-'));
  const out = join(dir, 'answer.txt');
  return new Promise((resolve, reject) => {
    const child = execFile(
      'codex',
      ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '-C', dir, '-c', 'model_reasoning_effort="low"', '-o', out, instruction],
      { timeout: 400_000, maxBuffer: 20_000_000 },
      (error) => {
        try {
          if (error) reject(new Error(`codex: ${error.message.slice(-600)}`));
          else resolve(readFileSync(out, 'utf8'));
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    );
    child.stdin?.end(input);
  });
}

async function main() {
  const { values, positionals } = parseArgs({ options: { minutes: { type: 'string' } }, allowPositionals: true });
  if (!positionals[0]) throw new Error('Give the corpus file.');
  const instruction = readFileSync(new URL('./screen-instruction.txt', import.meta.url), 'utf8');
  const file = fileURLToPath(SCREENING_FILE);
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    appendFileSync(file, HEADER);
  }
  const { verdicts } = parseScreening(text);
  const todo = gunzipSync(readFileSync(positionals[0]))
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((r) => !verdicts.has(`${r.sourceId} ${r.enSourceId}`));
  console.log(`${todo.length} pairs to judge.`);
  const stop = Date.now() + Number(values.minutes ?? 1e6) * 60_000;
  let next = 0;
  let judged = 0;
  let failed = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() < stop && failed < 5) {
      const batch = todo.slice(next, (next += SIZE));
      const input = batch.map((r, i) => `${i + 1}\t${r.hu}\t${r.en}`).join('\n');
      try {
        const answer = parseAnswer(await ask(instruction, input), batch.length);
        appendFileSync(file, [...answer].map(([n, v]) => `${batch[n - 1].sourceId}\t${batch[n - 1].enSourceId}\t${v}\n`).join(''));
        judged += answer.size;
        console.log(`judged ${judged} of ${todo.length} (${[...answer.values()].filter((v) => v !== 'ok').length} of ${batch.length} excluded)`);
      } catch (e) {
        failed++;
        console.error(/** @type {Error} */ (e).message);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  console.log(`${judged} judged, ${todo.length - judged} left, ${failed} failed calls.`);
  if (failed >= 5) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
