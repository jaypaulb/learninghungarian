=== W01
## Goal
A small service that takes Hungarian text and returns, for each word, its dictionary form and grammatical tags, and that can check spelling. It runs locally for authoring and in production for learner-supplied text.

## Why
Stories must be graded against word lists, learner writing must be linked to dictionary words, and all content must be spell-checked. HuSpaCy is the most accurate open tool for Hungarian (reported lemma accuracy about 97.6%) and it is a Python library, so it runs beside the Node app as its own service.

## Read first
- `deploy/hal/whisper.yml` and `deploy/hal/nyolc.yml` (patterns for a service definition)
- `app/src/lib/server/speech/stt.ts` (the pattern for a client with a test mock)
- `docker-compose.yml`
- HuSpaCy model card: https://huggingface.co/huspacy/hu_core_news_lg

## Extra setup
```bash
curl -LsSf https://astral.sh/uv/install.sh | sh        # if uv is missing
sudo apt-get install -y hunspell hunspell-hu
```

## Steps
1. Create `services/nlp/` as a `uv` project on Python 3.12: `pyproject.toml`, `uv.lock`, `app.py`, `Dockerfile`, `tests/`. Dependencies: `fastapi`, `uvicorn`, `spacy` at the 3.8 line, and the HuSpaCy model `hu_core_news_lg` installed from the wheel address given on its model card. Pin exact versions in the lock file and record the model version.
2. The interface, exactly:
   - `GET /health` returns `{"status":"ok","model":"hu_core_news_lg","modelVersion":"..."}`.
   - `POST /analyze` with body `{"text": "..."}` (at most 20,000 characters, otherwise status 413) returns `{"sentences":[{"text","start","end","tokens":[{"text","lemma","pos","feats":{...},"start","end","alpha":true}]}]}`. `pos` is the Universal Dependencies tag. `feats` is the morphology as a flat object, for example `{"Case":"Ine","Number":"Plur"}`. `start` and `end` are character offsets into the input.
   - `POST /spell` with body `{"words":["..."]}` (at most 5,000) returns `{"unknown":["..."]}`. Implement it by running `hunspell -d hu_HU -l` once per request with the words on standard input.
3. Load the model once at start-up. Disable pipeline parts not needed for lemma, tags and morphology (the named-entity recogniser and the parser) and record which.
4. `Dockerfile`: `python:3.12-slim`, install `hunspell` and `hunspell-hu`, copy the project, run under a non-root user, listen on port 8001.
5. Add a service `nlp` to the root `docker-compose.yml` under a profile `nlp`, with `mem_limit: 3g` and no published port except in a local override. Add `deploy/hal/nyolc-nlp.yml` following `whisper.yml`: no host port, the internal network only, `mem_limit: 3g`.
6. In the app add `app/src/lib/server/nlp/client.ts` exporting `analyze(text)` and `spell(words)`. They read `NLP_BASE_URL`, use a 20-second timeout, and throw an error carrying the status and the first 200 characters of the body on failure. When `NLP_BASE_URL` is unset: outside production return a deterministic mock (split on spaces, lemma equal to the lowercased word); in production throw.
7. Add to `scripts/dev-setup.sh` an option `--with-nlp` that builds and starts the service on a per-worktree port and exports `NLP_BASE_URL` from `scripts/dev-env.sh` when it is running.
8. Tests: `pytest` with at least ten gold sentences checking lemmas, including `házakban` (in houses) to `ház` (house), `olvasom` (I read it) to `olvas` (read), and `gyerekeknek` (for children) to `gyerek` (child); a test that a text over the limit gets 413; vitest for the client's mock and error paths.
9. Record measured memory after start-up and the time to analyse a 1,000-word text in the pull request.

## Done when
- `docker compose --profile nlp up -d nlp` starts the service and `/health` answers.
- `uv run pytest` passes in `services/nlp/`.
- Memory after start-up is under 3 GB (show `docker stats --no-stream`).
- A row for HuSpaCy (CC BY-SA 4.0) and hunspell-hu is on `/credits`.

## Not in this package
Using the service from any feature. Deploying it.

=== W02
## Goal
The database holds the Hungarian words from Wiktionary: each word with its part of speech, English meanings, pronunciation and recording links, and every inflected form pointing back to its word with tags from one documented vocabulary.

## Why
This is the base of the dictionary, the tap-any-word popover, the tables, the drills and story grading. The extract at kaikki.org has about 73,000 Hungarian words with forms. It is far too large to load when the container starts, so it is seeded by a separate command.

## Read first
- `app/src/lib/server/db/schema.ts`, `app/scripts/migrate.js`, `app/docker-entrypoint.sh`
- https://kaikki.org/dictionary/Hungarian/ : read the page to find the download it currently recommends. An older "postprocessed" file is marked deprecated; use the raw extract the page points to.
- `docs/licences.md`
- Master plan sections 7.5 and 7.6, item 7

## Steps
1. Download the Hungarian extract (JSON Lines, several hundred megabytes) into a scratch folder outside the repository. Look at 20 entries, including `ház` (house) and `olvas` (read), and write down the fields you see. The shape described here is from memory and may have changed.
2. **Tag vocabulary.** Create `docs/word-engine/tags.md` and `app/src/lib/engine/morph/tags.ts`. Define the canonical tags the project uses: number (`sg`, `pl`); the 18 noun cases by their usual English names (`nominative`, `accusative`, `dative`, `instrumental`, `inessive`, and so on); possessor (`poss-1sg` to `poss-3pl`); for verbs person and number (`1sg` to `3pl`), `definite` or `indefinite`, tense and mood (`present`, `past`, `conditional`, `subjunctive`), `infinitive`, and the participles. Write a function that maps the tag strings found in the extract to canonical tags. Any tag that cannot be mapped is kept in a separate `raw_tags` column and counted in a report, never dropped silently.
3. **Schema.**
   - `dict_entries`: `id` serial, `lemma` text, `lemma_plain` text (lowercased, accents stripped with the existing `stripDiacritics`), `pos` text, `glosses` jsonb (array of strings, in source order), `glosses_text` text, `ipa` text nullable, `audio` jsonb nullable (source addresses only, no files), `source_url` text, `freq_rank` integer nullable, `level` text nullable. Unique on (`lemma`, `pos`). Index `lemma_plain` with `text_pattern_ops`. A full-text index on `glosses_text` using the built-in English configuration. Do not use any Postgres extension: the production database role may not be allowed to create one.
   - `dict_forms`: `form` text, `form_plain` text, `entry_id` (references `dict_entries`, cascade), `tags` text[], `raw_tags` text[]. Index on `form_plain`.
   - `dict_meta`: `source` text primary key, `revision` text, `imported_at` timestamptz, `entries` integer, `forms` integer.
4. **Importer.** `app/scripts/dict/import-kaikki.mjs`, with npm script `dict:import`. It takes `--file <path>` or `--url <address>` and reads the file as a stream. Wiktionary has several entries for one word and part of speech (different origins): merge them into one row, joining the meanings. Insert in batches of 1,000 inside one transaction that first empties the two tables, so a failed import leaves the old data in place. Record the revision in `dict_meta`. If the same revision is already imported, exit without doing anything unless `--force` is given.
5. **Not at start-up.** Do not call the importer from `docker-entrypoint.sh`. Add a section to the deploy runbook: the release package runs `docker exec nyolc node scripts/dict/import-kaikki.mjs --url <address>` once after deploy.
6. **Reproducible data.** Compress the exact file you imported and upload it as a release asset on the private assets repository created in G10, named `data-wiktionary-hu-<date>`. Put its name in `docs/word-engine/README.md`. CC BY-SA allows this copy as long as credit is given.
7. **Sample for tests and local work.** Commit `app/scripts/dict/sample-hu.jsonl`: the extract entries for about 2,000 common words, including every word that appears as a `vocab:` item in the course content (collect them from `app/content`). `scripts/dev-setup.sh` imports this sample by default. `--with-dictionary` downloads and imports the full file.
8. Tests (integration, on the sample): `ház` has at least 30 forms; its meanings include "house"; the form `házakban` points to `ház` with tags containing `pl` and `inessive`; `olvasom` points to `olvas` with `1sg`, `definite` and `present`. A unit test for the tag mapper covering every canonical tag.
9. Report in the pull request: entries, forms, and the share of forms with at least one unmapped tag (aim for under 5%; list the ten most common unmapped tags).

## Done when
- `npm run dict:import -- --file <full file>` completes on the full extract. Give the time taken and the row counts.
- The tests pass on the sample.
- Wiktionary and kaikki.org are credited on `/credits` with the licence and a link, and `docs/licences.md` notes that data derived from them stays CC BY-SA.

## Not in this package
Frequency and levels (W03). Any page or API (W04, W08). Downloading recordings (W12).

=== W03
## Goal
Each dictionary word has a frequency rank, and there is one committed word list per level (A1, A2, B1, B2) that the rest of the project uses to grade content.

## Why
Stories are accepted at a level only if their words are on that level's list, and the dictionary shows a level badge. No open graded word list for Hungarian exists, so the project builds its own and labels it as an estimate. A list built only from film subtitles would exclude everyday beginner words such as `hold` (moon) or `cica` (kitty), so three sources are blended.

## Read first
- `app/content/` (how `srsItems` with `vocab:` ids appear in lessons), `app/scripts/content-types.mjs`
- `app/src/lib/server/nlp/client.ts`, `app/scripts/dict/import-kaikki.mjs`
- https://github.com/hermitdave/FrequencyWords (the file `content/2018/hu/hu_50k.txt`; content licence CC BY-SA 4.0)

## Extra setup
The language service running (`scripts/dev-setup.sh --with-nlp`) and the full dictionary imported (`--with-dictionary`).

## Steps
1. Write `app/scripts/dict/build-levels.mjs`, with npm script `dict:levels`. Its inputs are the frequency file, the course content and the theme lists from step 3.
2. **Frequency rank per dictionary word.** For each surface form in the frequency file, find its dictionary word: if `dict_forms` gives exactly one word, use it; if several, ask the language service for the lemma of the bare form and use the candidate that matches; if none, skip it. Add the counts per word, sort, and number them. Report how much of the total count was assigned.
3. **Theme lists.** Create `app/content/wordlists/themes/` with one plain text file per theme, one Hungarian word per line with its English meaning after a tab: family, food and drink, animals, body, home, colours, numbers, days and months, weather, clothes, school, town, and common sound words such as `miau` (meow) and `vau` (woof). About 30 to 60 words each, all everyday words a child's story might use. Have every file checked by the second-model step in `docs/content-authoring.md`.
4. **Level of a word** is the lowest of:
   - the level of the first course lesson that teaches it as a `vocab:` item;
   - A1 if it is in a theme list;
   - by rank: 1 to 600 is A1, 601 to 1,500 is A2, 1,501 to 3,000 is B1, 3,001 to 5,000 is B2.
   Words beyond that have no level.
5. **Outputs.** Commit `app/content/wordlists/levels.tsv` with columns `lemma`, `pos`, `rank`, `level`, `source` (`course`, `theme` or `frequency`). Update `dict_entries.freq_rank` and `level` from it. Make the dictionary importer apply this file after every import, so a fresh import keeps the levels.
6. Export `app/src/lib/server/dict/levels.ts` with `allowedLemmas(level)`, returning every word at that level or below. Package R01 uses it.
7. On `/credits` add the frequency list, and add a line to `docs/word-engine/README.md` that levels are this project's own estimate.
8. Tests: every `vocab:` word in A1 lessons that exists in the dictionary has level A1; `hold` and `cica` are A1; no word has a level above B2.

## Done when
- `levels.tsv` is committed with about 5,000 rows or more. The pull request shows the count per level and per source.
- The share of the frequency file's total count that was assigned to a dictionary word is reported.
- Tests pass.

## Not in this package
The grammar level list (R01). Showing levels anywhere (W08).

=== W04
## Goal
Given a Hungarian word as it appears in a sentence, the app returns which dictionary word it is, its grammatical tags and its meaning, choosing the right reading when the form is ambiguous.

## Why
This look-up is behind the popover, the reader, the content checks and the drills. Many Hungarian forms are ambiguous: `vár` is both "castle" and "waits". Picking by form alone is often wrong, so the sentence is used when it is given.

## Read first
- `app/src/lib/server/db/schema.ts` (the `dict_*` tables), `app/src/lib/engine/morph/tags.ts`
- `app/src/lib/server/nlp/client.ts`
- `app/src/lib/server/auth/rate-limit.ts` (the pattern for limiting requests)
- `app/src/lib/engine/validate.ts` (`stripDiacritics`)

## Steps
1. `app/src/lib/server/dict/lookup.ts`:
   - `candidates(form)`: exact match on `dict_forms.form`; if none, the same with the first letter lowercased (sentence-initial capitals); if still none, match on `form_plain` and mark the result `accentInsensitive: true`. Each candidate carries the word, its part of speech, its tags, its meanings and its level. A word's own dictionary form is always a candidate even if it is absent from `dict_forms`.
   - `resolve(form, context?)`: with no context, order the candidates by frequency rank and return them all with `certain` true only if there is exactly one. With a context sentence, call the language service on the sentence, find the token at the form's position, and choose the candidate whose word and part of speech match; mark it `certain`. If no candidate matches, return the language service's own lemma and tags with `source: 'auto'` and no meaning.
   - An unknown form returns `{ found: false }`.
2. A map from Universal Dependencies features to canonical tags in `app/src/lib/engine/morph/ud-tags.ts` (for example `Case=Ine` to `inessive`, `Definite=Def` to `definite`), with a unit test covering every tag in `tags.ts`.
3. The address `GET /api/word?form=...&context=...&offset=...`, public. The context is at most 500 characters. Limit to 120 requests per minute per address, using the existing rate-limit helper. Cache results in memory (5,000 entries, keyed by form and context). The reply is `{ found, certain, source, form, lemma, pos, tags, glosses (first three), level, entryPath }`.
4. Do not call the language service when no context is given.
5. Tests on the sample dictionary: `házakban` resolves to `ház`. An ambiguous form present in the sample returns several candidates without context and one with context: choose a real ambiguous form you find in the sample, and mock the language service in the test. An unknown form returns `found: false`. A request over the limit gets status 429.

## Done when
- The tests pass.
- With the language service running and the full dictionary imported, the pull request shows the reply for five forms in context, including one ambiguous form resolved both ways by two different sentences.
- Median response time for a cached and an uncached look-up is reported.

## Not in this package
Splitting a word into parts (W05). Any interface (W06).

=== W05
## Goal
For any word form, the learner sees what its grammar means in plain English, and, where it can be done safely, how the word divides into stem and endings. The accuracy of the division is measured.

## Why
Hungarian packs into endings what English says with separate words: `házakban` is "in houses". Seeing "house, plural, in" beside the word is the single most useful piece of help for a beginner. The data gives the word and its tags, not the places where it divides, and stems often change shape (`ló` (horse) becomes `lovak` (horses)). A wrong division teaches something false, so the rule is: always show the meaning of the tags, and show a division only when it is certain.

## Read first
- `app/src/lib/engine/morph/tags.ts`, `docs/word-engine/tags.md`
- `app/src/lib/server/dict/lookup.ts`
- A reference grammar's tables of case endings and verb endings; cite the one you use in the code comments.

## Steps
1. `app/src/lib/engine/morph/labels.ts`: for every canonical tag, a short plain-English label and a slightly longer explanation. Examples: `inessive` is "in"; `accusative` is "object marker"; `pl` is "plural"; `poss-1sg` is "my"; `1sg` with `definite` is "I ... it". Labels are for learners: avoid grammar terms in the short label and put the term in the explanation.
2. `explainTags(pos, tags)` returns an ordered list of labels, in the order the endings appear in the word: for nouns stem, then plural or possessor, then case; for verbs stem, then tense or mood, then person. This always works and is the default display.
3. `app/src/lib/engine/morph/suffixes.ts`: the inventory of ending shapes for each tag, with their vowel-harmony variants, for example inessive `ban`, `ben`; plural `k`, `ok`, `ek`, `ök`, `ak`; accusative `t`, `ot`, `et`, `öt`, `at`. Verb person endings that fuse several meanings are one unit with one label.
4. `splitForm(form, lemma, pos, tags)`: peel endings from the right in reverse tag order, trying each shape. Accept a division only if what remains equals the dictionary form, or differs from it by one of a short list of regular changes: a final `a` or `e` lengthened to `á` or `é`, and a linking vowel. In every other case return no division. Never guess.
5. `explain(form, lemma, pos, tags)` returns `{ labels, parts? }`. `parts` is present only when `splitForm` succeeded.
6. **Gold set.** Create `app/src/lib/engine/morph/explain.gold.tsv` with 300 forms and their correct division, or `NONE` where no clean division exists. Include 180 nouns across all cases with plural and possessive combinations, 100 verb forms across tenses and both conjugations, and 20 adjectives and others. At least 60 must have changing stems where the right answer is `NONE` or needs care. Draft them, then have Codex and Gemini each check the file. Resolve disagreements against the reference grammar. Record in the file header that no native speaker has reviewed it.
7. A test runs the gold set and prints: correct divisions, correct refusals, wrong divisions and missed divisions. **The bar: no wrong divisions at all, and at least 90% of the forms that have a clean division are found.** If a wrong division appears, tighten the rules until there are none, even at the cost of missing more.
8. Add `parts` and `labels` to the reply of `/api/word`.

## Done when
- The gold test passes at the bar above. The four numbers are in the pull request and in `docs/word-engine/README.md`.
- `explainTags` has a unit test covering every canonical tag.
- The file header and the documentation state how the gold set was made and checked.

## Not in this package
Generating forms that are not in the dictionary. Any interface.

=== W06
## Goal
Any Hungarian word shown in teaching content can be tapped to show what it is: its dictionary form, meaning, grammar in plain English, level, and a link to its dictionary page.

## Why
This is how the word engine reaches the learner. It replaces opening a dictionary in another tab.

## Read first
- `PRODUCT.md`, `DESIGN.md`
- `app/src/routes/learn/[lessonId]/+page.svelte` (how blocks and exercises render), `app/src/lib/engine/components/` (all), `app/src/lib/engine/components/AudioButton.svelte`
- `app/src/routes/api/word/+server.ts`

## Steps
1. `app/src/lib/word/HuText.svelte`: takes a Hungarian string and renders it with every word as a button and punctuation left as plain text. Split on whitespace and on the punctuation characters `. , ! ? : ; „ ” " ( )` and dashes. The visible text must be identical to the input.
2. `app/src/lib/word/WordPopover.svelte`: opens next to the tapped word. On open it fetches `/api/word` with the whole string as context and the word's offset. It shows the dictionary form, up to three meanings, the labels from `explain` (and the parts when present, with endings in the accent colour), the level badge with the words "our estimate", a line "worked out automatically" when the source is `auto` or the result is not certain, and a link to `/dictionary/<lemma>` when the dictionary feature is on. It has states for loading, for an unknown word (`Ismeretlen szó` (unknown word), "We have no entry for this yet") and for failure.
3. Behaviour: one popover open at a time; Escape or a tap outside closes it and returns focus to the word; the word button has `aria-expanded` and the popover is announced to screen readers; it works with the keyboard alone. On a phone it stays within the screen.
4. Use `HuText` in: `example` blocks, the cells of table columns listed in `audioColumns`, dialogue lines, and the front of flip cards. **Never inside an exercise before it is answered**: a tap must not reveal an answer. After an answer is checked, the correct answer shown in feedback may use it.
5. Keep the existing audio buttons exactly as they are.
6. Browser tests: tap a word in a lesson example and the popover shows a meaning; Escape closes it; the keyboard path works; an unknown word shows the unknown state; inside an unanswered fill-in exercise no word is tappable. Call `expectNoA11yViolations` with a popover open and `expectWithinBudget` on the lesson page.

## Done when
- The browser tests pass on the sample dictionary.
- Screenshots of the popover at both widths, in the normal, unknown and automatic states, are in `docs/screens/W06/`.
- The lesson page still meets the performance budget.

## Not in this package
"Add to my review" (W10 adds that button). Audio for dictionary words (W12).

=== W07
## Goal
The database holds real example sentences for the most useful words: Hungarian with an English translation, each with its source, author and licence.

## Why
A word page and a review card are far better with a real sentence. Tatoeba has about 447,000 Hungarian sentences written by people. Its licence (CC BY 2.0 FR) requires credit to each author, so author and source are stored with every sentence and shown wherever it appears.

## Read first
- `docs/licences.md` (the per-item credit rule)
- https://tatoeba.org/en/downloads and https://en.wiki.tatoeba.org/articles/show/using-the-tatoeba-corpus
- `app/src/lib/server/nlp/client.ts`, `app/src/lib/server/dict/levels.ts`

## Extra setup
The language service and the full dictionary, as in W03.

## Steps
1. From the downloads page get the per-language exports: Hungarian sentences with usernames, English sentences, and the links file. Record the export date.
2. Schema: `sentences` with `id` serial, `hu` text, `en` text, `source` text (`tatoeba`), `source_id` text, `author` text, `licence` text, `level` text nullable, unique on (`source`, `source_id`); and `sentence_lemmas` with `sentence_id` and `entry_id`, primary key on both.
3. `app/scripts/dict/build-sentences.mjs`, with npm script `dict:sentences`. Keep a Hungarian sentence only if all of these hold: it has a linked English translation; it is 3 to 12 words long; every word resolves to a dictionary word through the language service; hunspell knows every word; it has an author name; and it contains no word from a blocklist file you create at `app/content/wordlists/blocklist.txt` (profanity and slurs: draft it, have it checked by the second-model step, and keep it short).
4. The level of a sentence is the highest level among its words. A sentence containing a word with no level gets no level and is not used.
5. For each of the 5,000 highest-ranked words keep up to five sentences, preferring lower levels and shorter sentences, and never more than 15,000 sentences in total.
6. Write the result to a JSON Lines file and upload it as a release asset on the private assets repository, like the dictionary file. The deploy runbook gets a line for seeding it with `--url`. Commit a sample of 500 sentences for tests and local work, covering the sample dictionary's words.
7. Export `examplesFor(entryId, limit)` from `app/src/lib/server/dict/examples.ts`. Every item it returns includes `author`, `sourceUrl` (the sentence's page on tatoeba.org) and `licence`.
8. Add Tatoeba to `/credits`.
9. Tests: every row has an author and a source id; `examplesFor` returns the credit fields; a sentence with a blocklisted word is rejected.

## Done when
- The pull request reports how many of the top 5,000 words have at least one example. This number feeds the coverage report in W12.
- Tests pass on the committed sample.
- Twenty random sentences with their translations are pasted in the pull request for a spot check.

## Not in this package
Audio for sentences (W12). Showing them (W08).

=== W08
## Goal
A public dictionary: a search box that finds Hungarian words by any of their forms, with or without accents, and by English meaning; and a page for every word.

## Why
"What does this word mean and how does it change?" is the question learners ask most, and today they leave the site to answer it. Word pages are also how new learners find the site through search.

## Read first
- `app/src/lib/server/dict/lookup.ts`, `examples.ts`, `levels.ts`; `app/src/lib/engine/morph/labels.ts`
- `app/src/lib/seo/Meta.svelte`, `app/src/lib/server/seo/sitemap.ts`, `app/src/lib/features.ts`
- `PRODUCT.md`, `DESIGN.md`

## Steps
1. `app/src/lib/server/dict/search.ts` with `search(query, limit)`. In this order: exact dictionary form; exact inflected form (the result says "`házakban` is a form of `ház`"); prefix match on `lemma_plain`; full-text match on English meanings. Sort within each group by frequency rank. An empty query returns nothing.
2. `/dictionary`: a search box with results as you type (wait 200 ms after the last key), fully usable with the keyboard, and an on-screen row of the nine accented letters for people without a Hungarian keyboard. Below the box, when it is empty: "Words to start with", the 30 highest-ranked A1 words.
3. `/dictionary/[lemma]`, rendered on the server. If the word exists with several parts of speech, show one section for each. Each section has: the word, part of speech in plain English, pronunciation, the level badge with "our estimate", the meanings, a placeholder region for the table (W09 fills it), up to five examples each with the author's name linked to the sentence's source page, "Taught in" (links to lessons whose `vocab:` items match this word), and a credit line "Dictionary data from Wiktionary, CC BY-SA" linking to the word's Wiktionary page. An unknown word gets a 404 page with the search box.
4. Use `HuText` for example sentences so that their words can be tapped.
5. Use `Meta`: title "`<word>`: meaning, forms and examples", description from the first meaning. Register a sitemap source `dictionary` that lists only words that have a level. That is about 5,000 pages, not 70,000: thin pages should not be offered to search engines. Other word pages work but carry `noindex`.
6. Switch the feature on: add `dictionary` to `PUBLIC_FEATURES` in `scripts/dev-env.sh` and say so in the pull request's release notes.
7. Browser tests on the sample: searching `haz` finds `ház`; searching an inflected form finds its word; searching "house" finds `ház`; the word page shows meanings, an example with its author, and the credit line; an unknown word gives 404. Call `expectNoA11yViolations` and `expectWithinBudget`.

## Done when
- The tests pass.
- Screenshots of search and a word page at both widths are in `docs/screens/W08/`.
- `/sitemap.xml` in the test stack includes the dictionary source.
- `scripts/lighthouse.sh /dictionary/ház` scores are in the pull request.

## Not in this package
The tables themselves (W09). Audio (W12). The save button (W10).

=== W09
## Goal
Every noun, adjective and verb page shows its full table, labelled in plain English, and verb pages show the two conjugations side by side with the rule for choosing between them.

## Why
Existing conjugation sites list forms without saying when to use which. Using the indefinite conjugation where the definite is needed is the best-documented error English speakers make in Hungarian.

## Read first
- `app/src/routes/dictionary/[lemma]/+page.svelte` and `+page.server.ts`
- `app/src/lib/engine/morph/tags.ts`, `labels.ts`
- `docs/content-authoring.md`, and the lesson `app/content/A2/core-grammar/definite-conjugation.yaml` for how the course explains the choice

## Steps
1. `app/src/lib/word/InflectionTable.svelte`: takes a word's forms with canonical tags and its part of speech.
   - **Nouns and adjectives:** a table with a row per case and columns singular and plural. The row label is the plain meaning first and the grammar name second, for example "in · inessive". A second, collapsed table shows the possessive forms ("my", "your", and so on).
   - **Verbs:** for each of present, past, conditional and subjunctive (labelled "commands and wishes"), six person rows and two columns, indefinite and definite. Then the infinitive and participles.
   - A missing form is shown as a dash, never invented. If a word has no forms at all, show "No table for this word yet".
2. Above the verb tables, a short rule box:
   "Two sets of endings. Use **indefinite** when there is no object, or the object is not a specific thing: `Olvasok egy könyvet` (I am reading a book). Use **definite** when the object is specific: `Olvasom a könyvet` (I am reading the book)."
   Link it to the lesson `a2-definite-conjugation` (check the lesson's real id in its YAML). Have the two Hungarian sentences confirmed against that lesson and by the second-model step.
3. Tables must be readable on a phone: no sideways scrolling of the whole page; the table scrolls inside its own box if needed, with the row labels fixed.
4. Proper table markup with header cells and a caption, so screen readers can use it.
5. Add `/conjugate`: a page with the same search box, limited to verbs, that goes to the word page's table. Give it a `Meta` title "Hungarian verb conjugator: both conjugations, explained". Register it in the sitemap.
6. Tests on the sample: the table for `ház` shows the inessive plural `házakban`; the verb table for `olvas` shows `olvasok` and `olvasom` in the right columns; a word with no forms shows the message. Call `expectNoA11yViolations`.

## Done when
- The tests pass.
- Screenshots of a noun table and a verb table at both widths are in `docs/screens/W09/`.
- No table invents a form: a test with a deliberately incomplete entry shows dashes.

## Not in this package
Drills on the tables (P04, P05). Audio in cells.

=== W10
## Goal
The site records, for each learner, which words they have met and which they have shown they know, and lets them add any word to their own review.

## Why
Stories show how much of their vocabulary a learner knows, the reader hides help for familiar words, and the Today page picks stories at the right level. All of that needs this record. Meeting a word is not knowing it, so the two are kept apart.

## Read first
- `app/src/lib/server/db/schema.ts` (`srs_items`, `user_srs_state`), `app/src/lib/server/progress/record-attempt.ts`
- `app/src/routes/review/+page.server.ts` and `+page.svelte`, `app/src/routes/api/review/+server.ts`
- `app/src/lib/word/WordPopover.svelte`
- `app/scripts/content-types.mjs` (where `srs_items` are written)
- Master plan sections 8.1 and 8.2

## Steps
1. Schema.
   - `user_lemma_state`: `user_id` (cascade), `entry_id`, `sense_key` text default `''`, `exposures` integer default 0, `reveals` integer default 0, `marked_known_at` timestamptz nullable, `updated_at`. Primary key (`user_id`, `entry_id`, `sense_key`). `sense_key` is the normalised English gloss a story gives a word, so that a second meaning of the same word is counted separately.
   - `srs_items` gains `entry_id` (nullable, references `dict_entries`).
2. When course content is imported, fill `srs_items.entry_id` for `vocab:` items by looking up the item's front text. Leave it empty if the look-up is not certain.
3. `app/src/lib/server/words/state.ts`:
   - `recordExposure(userId, entryId, senseKey)` and `recordReveal(userId, entryId, senseKey)`. A reveal sets `exposures` back to 0 for that row: the learner showed they did not know it.
   - `markKnown(userId, entryId, known)`.
   - `knownEntryIds(userId)`: words marked known by the learner, together with words whose linked review item has an interval of 21 days or more. **Exposures alone never make a word known.**
4. Addresses, signed-in only: `POST /api/words/exposure`, `POST /api/words/reveal`, `POST /api/words/known`, and `POST /api/words/deck`.
5. `POST /api/words/deck { entryId }`: if no `srs_items` row with id `dict:<entryId>` exists, create one (kind `vocab`, payload front equal to the word and back equal to its first meaning, `entry_id` set). Then create the learner's `user_srs_state` row for it, due now, if they do not have one. Calling it twice changes nothing the second time.
6. In the popover add two buttons for signed-in learners: "Add to my review" and "I know this word". Each shows its state.
7. Make sure the review page shows a card that has no audio without an error. Read the review component and add a test.
8. Add both tables' data to the account export and one sentence to the privacy section.
9. Tests: the reveal reset; `knownEntryIds` with each of its two sources; exposure alone does not count; the deck address is idempotent; a browser test adding a word from a lesson and finding it on the review page.

## Done when
- The tests pass, and the user-data registry test from G06 passes with the new table.
- Screenshots of the popover with both buttons are in `docs/screens/W10/`.

## Not in this package
Counting exposures in the reader (R02 calls these functions).

=== W11
## Goal
One command checks every piece of Hungarian content for spelling, unknown words and answer keys that would mark a correct answer wrong, and the existing content passes it.

## Why
The plan multiplies the amount of Hungarian on the site. Checks by other models catch a great deal, but mechanical checks are cheap and find a different kind of mistake. Past reviews found answer keys that rejected valid answers; a rule-based check catches some of those before anyone reviews.

## Read first
- `docs/content-authoring.md` in full, especially "The hard-won rules"
- `app/scripts/content-types.mjs`, `app/scripts/content-schema.mjs`
- `app/src/lib/server/nlp/client.ts`, `app/src/lib/server/dict/lookup.ts`, `app/src/lib/engine/validate.ts`

## Extra setup
The language service running. The sample dictionary is enough.

## Steps
1. Extend each content type in `content-types.mjs` with `hungarianStrings(docs)`: every Hungarian string with its file, its place in the file and its kind (teaching text, answer, option).
2. `app/scripts/content-qa.mjs`, with npm script `content:qa`. Checks:
   - **Spelling.** Every word goes to the language service's `/spell`. Unknown words are errors unless they are listed in `app/content/qa-allowlist.txt` (one per line with a comment saying why: names, deliberate wrong options in multiple-choice questions, sound words).
   - **Recognition.** Every word resolves through the dictionary or the language service. A warning, not an error.
   - **Answer keys.** `sentence_build`: the tiles joined with spaces equal the answer exactly. `mcq`: `correctIndex` is in range and no two options are equal after `normalize()`. `dropdown`: `correct` is one of the options. `fill_blank`: the prompt contains `___` exactly once. `transform` and `fill_blank`: warn if the answer contains a comma (the validator strips only trailing punctuation). `listening` with mode `meaning`: the options are distinct.
   - **Consistency.** The same `srsItems` id with different payloads in two files is an error.
   - **Rules from the guide.** After a numeral the noun is singular: warn on a numeral followed by a word the dictionary tags as plural.
   - **Translations.** Warn where an `example` block has no English.
3. Output `content-qa-report.md` (git-ignored) grouped by file, and exit with code 1 if there is any error. `--strict` makes warnings errors.
4. Add it to `scripts/verify.sh` as a step that runs only when the language service is reachable, and prints "content checks skipped: language service not running" otherwise.
5. **Run it on the existing content.** For each error decide whether it is real. Real errors are fixed by following `docs/content-authoring.md` exactly: bump the lesson's `version`, regenerate audio if the spoken text changed, and run the second-model check on the changed strings. False alarms go in the allowlist with a reason. List every change in the pull request as a table: file, old text, new text, why. Write Hungarian as `text` (english meaning).
6. Add a section to `docs/content-authoring.md` describing the command and the allowlist.
7. Tests: one small fixture per check that must trigger it.

## Done when
- `npm run content:qa` exits 0 on the repository's content.
- The pull request lists every content fix and every allowlist entry with its reason.
- Each check has a test.

## Not in this package
Audio checks (G11). Level grading of stories (R01).

=== W12
## Goal
The 5,000 words that have a level each have a recording and, where a sentence exists, a spoken example; and a report shows exactly how complete the dictionary is.

## Why
Sound is one of the product's five principles: Hungarian is heard, not only read. The plan's target is 5,000 useful words with an example, audio and a level, and a target needs a measurement.

## Read first
- `app/scripts/generate-audio.mjs`, `app/scripts/audio-manifest.mjs`, `app/scripts/audio-qa.mjs`
- `docs/licences.md` (the per-item credit rule), `docs/content-authoring.md` (audio section)
- `app/src/lib/word/WordPopover.svelte`, `app/src/routes/dictionary/[lemma]/+page.svelte`

## Extra setup
ffmpeg and the ElevenLabs key, as in G10. The full dictionary and the example sentences imported.

## Steps
1. Schema: `dict_audio` with `entry_id` (primary key, references `dict_entries`), `audio_id` text, `source` (`commons` or `tts`), `author` text nullable, `licence` text nullable and `source_url` text nullable. Add `audio_id` (nullable) to `sentences`.
2. `app/scripts/dict/build-audio.mjs`, with npm script `dict:audio`, and options `--limit <n>`, `--dry-run` and `--words-only`.
3. **Headwords, human recording first.** If the word's `audio` field links a file on Wikimedia Commons, read that file's licence and author through the Commons API. If the licence is CC0, CC BY or CC BY-SA, download it, convert to mono MP3 with the same ffmpeg settings the pipeline uses, store it as single-voice audio, and fill `author`, `licence` and `source_url`. Otherwise skip to step 4.
4. **Headwords, generated.** For words with no usable recording, generate with ElevenLabs as single-voice audio, alternating the two existing voices by word. Everything goes through the quota guard.
5. **Example sentences.** For each of the 5,000 words, generate audio for its first example sentence only, single voice. A sentence shared by several words is generated once.
6. Run `audio:qa`. Single words are judged by its duration rule, not by transcript. Then copy 60 random headword clips and 30 sentence clips with `--sample` and attach them to the pull request as a zip file, for a human to hear.
7. Show a recording's credit wherever it plays: on the word page beside the audio button for Commons recordings ("Recording: author, licence"), and add Wikimedia Commons to `/credits`.
8. Add the audio button to the popover and to the word page for the headword and the first example.
9. **Coverage report.** `npm run dict:coverage` prints, and writes to `docs/word-engine/coverage.md`, for the words that have a level: how many have a meaning, a table, at least one example, headword audio and example audio, with the first 50 words missing each.
10. Pack and push the new audio as bundles of at most 1 GB.

## Done when
- The coverage report is committed. At least 95% of levelled words have headword audio and at least 85% have an example with audio. If either is lower, say why.
- Every Commons recording used has author and licence stored. Show a query proving none is empty.
- The zip of sample clips is attached to the pull request, and the pull request says a listening check is needed.
- `npm run audio:verify` passes.

## Not in this package
Audio for every form in a table. More than one example per word.

=== L1
## Goal
Phase 1 is live: the dictionary with tables and audio, the tap-any-word popover in lessons, saving words to review, and content checks.

## Why
From this release a learner no longer needs to leave the site to look up a word.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6.**

## Read first
- `docs/runbooks/hal-deploy.md`
- The release notes in every phase 1 pull request

## Steps
1. Confirm every blocking package is closed and merged.
2. On a clean checkout of `main`: `scripts/dev-setup.sh --with-nlp --with-dictionary && scripts/verify.sh`.
3. `npm run audio:pull && npm run audio:verify`, then `npm run dict:coverage`. Put the coverage figures in the summary.
4. `scripts/lighthouse.sh` on `/`, a lesson, `/dictionary` and `/dictionary/ház`. All scores must be 95 or more.
5. Update `/help` with sections for the dictionary, tapping a word and saving a word, with screenshots from the test stack. Post the release summary on this issue: what changes for learners, new services (`nyolc-nlp`), new variables (`NLP_BASE_URL`, and `dictionary` added to `PUBLIC_FEATURES`), the two seeding commands, and the rollback.
6. After the go-ahead: back up the database. Install the language service. Ship the image. Copy the new audio to the volume. Seed the dictionary, then the levels, the sentences and the audio table, each with the command and address named in its package's release notes.
7. Check the live site with a headless browser: search for a word, open its page, play its audio, tap a word in a lesson. Save screenshots under `docs/screens/L1/live/`.
8. Ask Jaypaul for the listening check on the sample clips from W12 if it has not been done, and record the answer here.

## Done when
- Live checks pass, with screenshots.
- The live row counts for `dict_entries`, `dict_forms` and `sentences` match the figures in the package pull requests.
- A comment records the image revision, the backup name and the time.

## Not in this package
Code changes other than the help page.
