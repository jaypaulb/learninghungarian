# Hungarian AI benchmark

Measures how well a language model corrects, explains and scores learner Hungarian, how long it takes and what it costs. Results are in [docs/ai-bench/](../../docs/ai-bench/).

## Where the cases come from

**The cases are constructed. They are not taken from real learners, and no native speaker has reviewed them.** They were written by one language model (Claude Opus 5.6) and checked by a second from another family: OpenAI's, through the Codex CLI, in two passes. The author judged every finding. The first pass led to 9 sentences being replaced because they could be defended in some reading. Many accepted answers were added, and facts that a right answer does not need were removed.

**The planned second check by Google's model (Gemini CLI) has not been done:** the account was rate-limited on 2026-12-28. `reviewedBy` on each case names who has checked it, so today it says only `codex`. After the first model runs, valid corrections that the models gave and the lists lacked were added too (word-order variants such as `Mikor indul a vonat?` (When does the train leave?)). Those additions have not been through Codex.

So a score says how a model does on clean, short, typical mistakes. Real learners make several mistakes at once and write less predictably. Treat small differences between models as noise: with 60 to 70 cases, one model must lead by about 15 points before the lead means much.

| File in `cases/` | What is asked | What counts |
|---|---|---|
| `correction.yaml` | Is this sentence correct? If not, correct it. One error in each | Right if the reply contains an accepted sentence |
| `leave-alone.yaml` | The same question, about a correct sentence | Right if the sentence comes back unchanged |
| `explain.yaml` | A learner's grammar question | Share of the required facts that the reply contains |
| `essay.yaml` | Correct and score a short text, twice | Difference between the two scores; also the share of planted errors corrected |

The ten error tags in `correction.yaml` are: indefinite used for definite, definite used for indefinite, wrong case, missing accusative, vowel harmony, word order with a focused element, possessive ending, verbal prefix position, plural after a number, and `van` (is) wrongly kept or dropped.

## Running it

Needs Node 22.18 or newer, and `npm ci` done once in `app/`. Nothing else is installed.

```bash
cp tools/ai-bench/providers.example.json tools/ai-bench/providers.json
node tools/ai-bench/run.mjs --provider gemma4-26b              # all cases, writes docs/ai-bench/runs/<date>-<provider>.json
node tools/ai-bench/run.mjs --provider gemma4-26b --limit 2    # a trial, written as ...-partial.json
node tools/ai-bench/run.mjs --table                            # every run as a Markdown table
node tools/ai-bench/run.mjs --rescore                          # scores the saved replies again after a change to the rules or accepted answers
node --test tools/ai-bench/score.test.mjs                      # tests of the scoring rules
```

`--category correction` (repeatable) runs one category. `--providers <file>` reads another provider file.

**Local models** need [Ollama](https://ollama.com). Install it with its script, or unpack the release archive into a folder of your own, which needs no root. Then:

```bash
OLLAMA_CONTEXT_LENGTH=8192 OLLAMA_MAX_LOADED_MODELS=1 ollama serve
ollama pull gemma4:26b
```

For the processor-only test, start a second server that cannot see the graphics card, and use a provider whose `baseUrl` has its port:

```bash
CUDA_VISIBLE_DEVICES=-1 OLLAMA_VULKAN=false OLLAMA_HOST=127.0.0.1:11435 OLLAMA_CONTEXT_LENGTH=8192 ollama serve
```

**Hosted models cost money.** Use one only with a key approved for this purpose, passed in the environment variable that `apiKeyEnv` names. The runner prints a running total and stops before a call that could pass `--max-usd` (default 5) for that run. The limit is per run, so add up several runs yourself. No hosted model has been run yet.

### providers.json

| Field | Meaning |
|---|---|
| `baseUrl`, `model` | An OpenAI-compatible address (the runner adds `/chat/completions`) and the model's name there |
| `priceInPerMillion`, `priceOutPerMillion` | US dollars per million tokens |
| `pricingPage`, `priceReadOn` | Where and when the price was read. Read it again before a run |
| `apiKeyEnv` | Name of the environment variable that holds the key. Never the key itself |
| `maxTokens` | Reply limit. Default 700, as in the app. A model that always thinks needs more |
| `extraBody` | Extra request fields. `{"reasoning_effort": "none"}` turns thinking off in Ollama |
| `sendSeed`, `warmUp` | For local models: a fixed seed, and one unrecorded call first so that loading is not counted |
| `timeoutMs` | Default 300,000, which is also the most: Node's `fetch` gives up after five minutes. If a model takes longer than that to load, load it first with `ollama run <model> Szia` |

`providers.json` is not committed.

## How it works

- The system prompt is read from `app/src/lib/server/ai/tutor.ts` at run time, so the benchmark tests the prompt learners really get. The learner's level comes from the case.
- The correction question ends by asking for a `FINAL:` line, and the essay question for a `SCORE:` line. The production prompt does not have these. They make the reply readable by a program.
- Wrong and right sentences are asked about in the same words, so the question gives nothing away.
- "Right" for a correction follows the headline rule above, after removing quotes and Markdown and applying the app's own `normalize()`. The learner's own wrong sentence is taken out first, because an accepted sentence can be part of it. The stricter "fixed" looks only at the `FINAL:` line, so a reply that offers several versions gets no credit for a wrong last word.
- No temperature is sent, as in the app, so each model uses its own default. Local runs send a seed.
- A failed call counts as a wrong answer. Three failures in a row stop the run.

## Known limits

- Facts in `explain.yaml` are found with regular expressions. A reply can state every fact and also say something false, and this is not noticed. Read the replies in the run file before trusting a high score.
- `accepted` lists the likely corrections. A valid but unusual one is counted as wrong.
- Two essay scores that agree can both be poor. Look at the share of planted errors as well.
