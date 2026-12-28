#!/usr/bin/env node
// Hungarian AI benchmark. How to use it and what it measures: README.md beside this file.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { errorsFound, essayScore, scoreCorrection, scoreExplain, scoreLeaveAlone, summarise } from './score.mjs';

const here = import.meta.dirname;
const root = join(here, '../..');
const outDir = join(root, 'docs/ai-bench/runs');
// The app already has a YAML parser; this folder has no packages of its own.
const { parse } = createRequire(join(root, 'app/package.json'))('yaml');

const { values: args } = parseArgs({
  options: {
    provider: { type: 'string' },
    providers: { type: 'string', default: join(here, 'providers.json') },
    category: { type: 'string', multiple: true },
    limit: { type: 'string' },
    'max-usd': { type: 'string', default: '5' },
    table: { type: 'boolean', default: false },
    rescore: { type: 'boolean', default: false }
  }
});
const fail = (msg) => {
  console.error(`run.mjs: ${msg}`);
  process.exit(1);
};

const pct = (x) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const num = (x, d = 1) => (x === null ? '-' : x.toFixed(d));

const cases = (name) => parse(readFileSync(join(here, 'cases', `${name}.yaml`), 'utf8'));
// The same words for wrong and right sentences, so that the question gives nothing away.
const check = (c) =>
  `I wrote this sentence. Is it correct Hungarian? If it is not, correct it.\n\n${c.sentence}\n\n` +
  'End your reply with one line that starts with "FINAL:" and then gives only the correct Hungarian sentence ' +
  '(my sentence unchanged if it was already correct).';
const essay = (c) =>
  `My writing task was: ${c.task}\nHere is my text. Correct every mistake you find, and score the text from 0 to 100 ` +
  `for what is expected at level ${c.level} (task, vocabulary and grammar together).\n\n${c.text}\n\n` +
  'End your reply with one line that starts with "SCORE:" and then gives only the number.';

const categories = {
  correction: { ask: check, score: scoreCorrection },
  'leave-alone': { ask: check, score: scoreLeaveAlone },
  explain: { ask: (c) => c.question, score: scoreExplain },
  essay: { ask: essay, score: (c, text) => ({ score: essayScore(text), errorsFound: errorsFound(c, text) }), repeats: 2 }
};
if (args.rescore) {
  // Scores the recorded replies again, after a change to score.mjs or to the accepted answers.
  for (const f of readdirSync(outDir).filter((f) => f.endsWith('.json'))) {
    const run = JSON.parse(readFileSync(join(outDir, f), 'utf8'));
    for (const [category, { score }] of Object.entries(categories)) {
      const byId = new Map(cases(category).map((c) => [c.id, c]));
      for (const r of run.replies)
        if (r.category === category && !r.error && byId.has(r.id)) Object.assign(r, score(byId.get(r.id), r.text));
    }
    run.summary = summarise(run.replies);
    writeFileSync(join(outDir, f), JSON.stringify(run, null, 1) + '\n');
  }
  process.exit(0);
}

if (args.table) {
  console.log('| Run | Correction | Fixed (strict) | Changed wrongly | Error missed | No FINAL line | Leave alone | Explain | Essay errors found | Essay score gap, mean / max | Median s | 90th percentile s | Tokens in / out | USD per 1,000 calls |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const f of readdirSync(outDir).filter((f) => f.endsWith('.json')).sort()) {
    const run = JSON.parse(readFileSync(join(outDir, f), 'utf8'));
    const s = run.summary;
    const { priceInPerMillion: pi, priceOutPerMillion: po } = run.provider;
    const cost = (s.meanInputTokens * pi + s.meanOutputTokens * po) / 1000;
    console.log(`| ${f.replace('.json', '')} | ${pct(s.correction)} | ${pct(s.correctionFixed)} | ${s.correctionWrong} | ${s.correctionMissed} | ${s.noFinal} | ${pct(s.leaveAlone)} | ${pct(s.explain)} | ${pct(s.essayErrorsFound)} | ${num(s.essayMeanGap)} / ${s.essayMaxGap ?? '-'} | ${num(s.medianSeconds)} | ${num(s.p90Seconds)} | ${num(s.meanInputTokens, 0)} / ${num(s.meanOutputTokens, 0)} | ${cost.toFixed(2)} |`);
  }
  process.exit(0);
}

let providers;
try {
  providers = JSON.parse(readFileSync(args.providers, 'utf8'));
} catch (e) {
  fail(`cannot read ${args.providers} (${e.message}). Copy providers.example.json to providers.json.`);
}
const provider = providers[args.provider];
if (!provider) fail(`give --provider with one of: ${Object.keys(providers).join(', ')}`);
for (const k of ['baseUrl', 'model', 'priceInPerMillion', 'priceOutPerMillion', 'pricingPage', 'priceReadOn'])
  if (provider[k] === undefined) fail(`provider ${args.provider} has no "${k}"`);
const apiKey = provider.apiKeyEnv && process.env[provider.apiKeyEnv];
if (provider.apiKeyEnv && !apiKey) fail(`${provider.apiKeyEnv} is not set`);
const maxUsd = Number(args['max-usd']);
const limit = args.limit ? Number(args.limit) : Infinity;
if (!(maxUsd >= 0) || !(limit > 0)) fail('--max-usd and --limit must be numbers');

// The prompt learners really get, read from the app so that it cannot drift.
const tutor = readFileSync(join(root, 'app/src/lib/server/ai/tutor.ts'), 'utf8');
const systemPrompt = tutor.match(/const SYSTEM_PROMPT = `([^`$]+)`;/)?.[1];
if (!systemPrompt) fail('SYSTEM_PROMPT was not found in app/src/lib/server/ai/tutor.ts');

const chosen = args.category ?? Object.keys(categories);
for (const c of chosen) if (!categories[c]) fail(`unknown category ${c}. Known: ${Object.keys(categories).join(', ')}`);

// maxTokens and the missing temperature follow app/src/lib/server/ai/provider.ts.
const maxTokens = provider.maxTokens ?? 700;

async function ask(c, content, seed) {
  const body = {
    model: provider.model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: `${systemPrompt}\n\nLearner level: ${c.level}.` },
      { role: 'user', content }
    ],
    ...(provider.sendSeed && { seed }),
    ...provider.extraBody
  };
  const start = performance.now();
  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(provider.timeoutMs ?? 300_000),
    headers: { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    seconds: +((performance.now() - start) / 1000).toFixed(2),
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    truncated: data.choices?.[0]?.finish_reason === 'length'
  };
}

const { priceInPerMillion: pIn, priceOutPerMillion: pOut } = provider;
const usd = (i, o) => (i * pIn + o * pOut) / 1e6;
let spent = 0;
let stopped = null;
const replies = [];
const startedAt = new Date().toISOString();

// One call first, not recorded, so that loading a local model is not counted as latency.
if (provider.warmUp)
  await ask({ level: 'A1' }, 'Szia!', 1).catch((e) => fail(`the first call failed (${e.message}). Is the server up, and the model loaded?`));

run: for (const category of chosen) {
  const { ask: prompt, score, repeats = 1 } = categories[category];
  for (const c of cases(category).slice(0, limit)) {
    for (let n = 1; n <= repeats; n++) {
      const content = prompt(c);
      // The most the next call can cost: one token per character in, all allowed tokens out.
      const worst = usd(systemPrompt.length + content.length + 100, maxTokens);
      if (spent + worst > maxUsd) {
        stopped = `the next call could pass the limit of ${maxUsd} USD`;
        break run;
      }
      const entry = { category, id: c.id, level: c.level, ...(c.tag && { tag: c.tag }), ...(repeats > 1 && { repeat: n }) };
      try {
        const r = await ask(c, content, n);
        spent += usd(r.inputTokens, r.outputTokens);
        Object.assign(entry, score(c, r.text), r);
      } catch (e) {
        // The provider may still have charged for a call that failed.
        spent += worst;
        entry.error = String(e.message ?? e);
        if (replies.length >= 2 && replies.slice(-2).every((r) => r.error)) stopped = `three calls failed in a row: ${entry.error}`;
      }
      replies.push(entry);
      console.log(`${category} ${c.id}: ${entry.error ? `ERROR ${entry.error}` : (entry.outcome ?? (category === 'essay' ? `score ${entry.score}` : pct(entry.share)))}, ${entry.seconds ?? '-'} s, total ${spent.toFixed(4)} USD`);
      if (stopped) break run;
    }
  }
}

const summary = summarise(replies);
mkdirSync(outDir, { recursive: true });
const partial = args.limit || args.category || stopped ? '-partial' : '';
const file = join(outDir, `${startedAt.slice(0, 10)}-${args.provider}${partial}.json`);
writeFileSync(file, JSON.stringify({ provider: { name: args.provider, ...provider }, startedAt, spentUsd: spent, stopped, summary, replies }, null, 1) + '\n');
console.log(JSON.stringify(summary, null, 2));
console.log(`Spent ${spent.toFixed(4)} USD. Written to ${file}`);
if (stopped) fail(`stopped early: ${stopped}`);
