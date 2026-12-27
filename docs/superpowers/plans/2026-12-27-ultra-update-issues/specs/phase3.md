=== P01
## Goal
Reviews are scheduled by FSRS in place of SM-2. Existing learners keep their due dates. Every review is stored as history. Lessons and the review page use one shared scheduling function, and each card's modality is recorded truthfully.

## Why
FSRS is the current open scheduler and predicts forgetting better than SM-2 on a public benchmark of about 10,000 collections. The present code has three weaknesses the change must fix along the way: no review history is kept; `recordAttempt` always writes modality `text` and guesses direction from the exercise type; and the review endpoint schedules separately from lessons.

## Read first
- `app/src/lib/engine/sm2.ts`, `sm2.test.ts`
- `app/src/lib/server/progress/record-attempt.ts` and its integration test
- `app/src/routes/api/review/+server.ts`, `app/src/routes/review/+page.server.ts`, `+page.svelte`
- `app/src/lib/server/db/schema.ts` (`user_srs_state`, `attempt_log`)
- ts-fsrs: https://github.com/open-spaced-repetition/ts-fsrs (read its README for the current API and its `engines` requirement)

## Steps
1. `cd app && npm install ts-fsrs`. Check that its `engines` field accepts the project's Node version. Pin the exact version.
2. Schema. `user_srs_state` gains `stability` real, `difficulty` real, `fsrs_state` smallint, `last_review_at` timestamptz and `scheduler` text default `sm2`. Keep `ease`, `interval_days`, `reps` and `lapses`. New table `review_log`: `id` bigserial, `user_id` (cascade), `srs_item_id`, `skill`, `modality`, `direction`, `rating` smallint (1 to 4), `event_id` uuid, `reviewed_at`, `elapsed_days` real, `scheduled_days` real, unique on (`user_id`, `event_id`). Add it to the account export.
3. `app/src/lib/engine/scheduler.ts`, pure and tested:
   - `ratingFor(result, selfGraded)`: `wrong` is 1 (again); `accent` is 2 (hard); `correct` is 3 (good); a self-graded "easy" is 4. Self-graded cards offer the four buttons.
   - `convertFromSm2(row)`, used the first time an old row is touched: stability is `max(interval_days, 0.5)`; difficulty is mapped linearly from ease so that ease 1.3 gives 9 and ease 2.5 gives 5, clamped to 1 to 10; state is "review" if `reps` is above 0, else "new"; `last_review_at` is `due_at` minus `interval_days`. A row with `interval_days` 0 and `reps` 0 is treated as a new card. **The existing `due_at` is kept untouched by conversion.**
   - `schedule(state, rating, now)` wraps ts-fsrs with default parameters and a target retention of 0.9, and returns the new state and due date.
4. `app/src/lib/server/progress/schedule-review.ts`: one function `scheduleReview(tx, userId, srsItemId, key, rating, eventId, occurredAt)` that loads the row, converts it if `scheduler` is `sm2`, schedules, writes the row with `scheduler` set to `fsrs`, and inserts into `review_log`. A repeated `eventId` does nothing.
5. Replace the scheduling code in `recordAttempt` and in the review endpoint with calls to `scheduleReview`. No other code may compute a due date.
6. **Modality and direction, from now on:** exercise types `listening` and `speaking` use modality `audio`; all others use `text`. `card_flip` and `mcq` are `recognition`; the rest are `production`. Put the mapping in one exported table. Existing rows keep whatever they have, which is `text` for everything: they are legacy rows that mix text and audio practice and cannot be separated after the fact. Write this in a comment and in `docs/`. Pass modality through the review loader, the review page and the endpoint, so that the card type shown matches the row.
7. Do not run a bulk migration of rows. Conversion happens the first time each row is touched. This keeps the deploy instant and reversible.
8. Keep `sm2.ts` and its tests in place for now, unused by the app. Add a note in the pull request that a later clean-up removes it once no `sm2` rows remain.
9. Tests. Unit: the rating map, the conversion (including zero-interval rows and the clamp), and that a "good" on a converted row gives an interval at least as long as its old interval. Integration: an old row is converted on first review and its earlier due date was not moved by conversion; lesson answers and review-page answers both go through `scheduleReview` (spy on it); a repeated event writes no second log row; a listening exercise writes modality `audio`.

## Done when
- All tests pass, including the existing review browser test.
- `git grep -n "nextDue\|sm2(" app/src` shows no use outside `sm2.ts` and its test.
- The pull request shows, for five sample rows, the due date before and after conversion (identical), and the next interval after a "good".

## Not in this package
Optimising FSRS parameters from history. New card types (P09).

=== P02
## Goal
Every exercise says which grammar point it trains, and the site keeps a score per learner per grammar point that every answer updates.

## Why
Drills, the Today page and the tutor should aim at what each learner finds hard. That needs to know what each exercise is about and how the learner is doing on it.

## Read first
- `app/scripts/content-schema.mjs`, `app/scripts/content-types.mjs`
- `app/src/lib/server/progress/record-attempt.ts`
- `app/src/lib/engine/morph/tags.ts`
- A sample of lessons across all four levels in `app/content/`

## Steps
1. Define the skill tags in `app/content/skills.yaml`: an id, a plain-English name, the level it belongs to and the lesson that teaches it. About 40 to 60 tags, for example `vowel-harmony`, `accusative`, `definite-vs-indefinite`, `inessive-superessive`, `possessive-endings`, `past-tense`, `conditional`, `verbal-prefix-position`, `word-order-focus`, `numbers`, `plural-after-numbers`. Build the list by reading the lessons' titles and objectives. Have it checked by the second-model step for gaps and overlaps.
2. Exercises gain an optional `skills: [tag, ...]` in YAML. The schema rejects unknown tags. Stored in a new table `exercise_tags` (`exercise_id`, `tag`).
3. **Tag the existing 588 exercises.** For each lesson, set a default at the top of the file (`defaultSkills: [...]`) that applies to every exercise in it, and override on exercises that train something else, such as a vocabulary card in a grammar lesson. Tagging does not change what the learner sees, so it does not need a `version` bump. Confirm this by checking that the drift guard hashes only blocks, exercises and SRS items. If tags are inside the hashed data, exclude the `skills` key from the hash and add a test.
4. Table `user_skill_state`: `user_id` (cascade), `tag`, `attempts` integer, `correct` integer, `score` real (an exponentially weighted average of recent results where correct is 1, accent-only is 0.7 and wrong is 0, with weight 0.2 on the newest), `updated_at`. Primary key (`user_id`, `tag`). Add to the export and the privacy text.
5. In `recordAttempt`, after the event is stored, update `user_skill_state` for each tag of the exercise. Skip events that were ignored as repeats.
6. `app/src/lib/server/progress/skills.ts`: `weakest(userId, n)` returns the n lowest-scoring tags among those with at least five attempts; `levelEstimate(userId)` returns the highest level at which the learner has completed at least half the lessons.
7. Tests: the schema rejects an unknown tag; the score arithmetic; `weakest`; a repeated event does not update the score twice; an integration test that answering a tagged exercise creates the row.

## Done when
- Every published exercise resolves to at least one tag. Show a query counting exercises with none: it must be 0.
- `npm run content:import` passes without any version bump.
- Tests pass.

## Not in this package
Showing skills to learners (X02). Using them (P03, P16, S02).

=== P03
## Goal
A framework for drills made of checked sentence frames with slots, and a Practice hub page where learners pick a drill and work through short rounds aimed at their weak points.

## Why
The course has about ten exercises per lesson, by design. Learners who want more practice on one point have nowhere to go. Generating a bare form from a table is safe, but choosing which form to use depends on meaning, so drills are built from real sentences with a slot and a reviewed list of words that fit it.

## Read first
- `app/scripts/content-types.mjs`, `app/scripts/content-schema.mjs`, `docs/content-authoring.md`
- `app/src/lib/engine/ExerciseHost.svelte` and the components
- `app/src/lib/server/dict/lookup.ts`, `app/src/lib/engine/morph/tags.ts`
- `app/src/lib/server/progress/skills.ts`
- Master plan section 8.3

## Steps
1. **Content type `drills`.** Files at `app/content/drills/<kind>.yaml`:
   ```yaml
   id: drill-inessive
   title: "In or on?"
   skill: inessive-superessive
   level: A2
   version: 1
   status: draft
   frames:
     - id: f1
       hu: "A ___ vagyok."          # exactly one slot
       en: "I am in the ___."
       ask: form                    # form | choice
       tags: [inessive, sg]         # the form the slot needs
       fillers: [bolt, iskola, konyha, park]   # dictionary words that make sense here
   ```
   For `ask: form`, the learner types the filler in the required form and the answer is read from `dict_forms`. For `ask: choice`, the frame lists `options` and `answer` explicitly, and the fillers are complete phrases.
2. Validation at import: one slot per frame; every filler is a dictionary word; for `ask: form`, every filler has a form with exactly the frame's tags. If a filler has none or has two different forms, that is an error naming it, so no drill can show an invented or ambiguous answer. If the dictionary tables are empty, skip the form check with a printed warning.
3. Schema: `drills`, `drill_frames`. No per-learner table: results go to `attempt_log` with source `drill` and `ref` set to `drill:<drill id>:<frame id>:<filler>`, and to `user_skill_state` through the drill's `skill`.
4. `app/src/lib/server/drills/round.ts`: `buildRound(drillId, userId, size = 10)` picks frame and filler pairs at random, never repeating a pair within a round, and preferring pairs the learner got wrong in the last 30 days (read from `attempt_log`).
5. Pages. `/practice` is the hub: drills grouped by level, each showing the learner's score for its skill, with "Suggested for you" at the top (drills for `weakest(userId, 3)`). `/practice/[drillId]` runs a round one item at a time, with the existing graded feedback (correct, check your accents, not quite) and the right answer with the word popover after each. At the end: the score, the items missed, and "Another round".
6. Visitors can use drills. Their results are not stored.
7. Register a sitemap source and `Meta` for the hub and the drill pages. Add a Today card "Practise: <drill title>" for the learner's weakest skill.
8. Switch the feature on (`practice`).
9. Write one small real drill to prove the framework, with eight frames and six fillers each, for the inessive (`-ban`, `-ben`). Follow the content process for it.
10. Document the format in `docs/content-authoring.md`.
11. Tests: validation errors for a filler with no matching form; round building never repeats a pair; a wrong answer is preferred in the next round; a browser test of a full round; `expectNoA11yViolations` and `expectWithinBudget`.

## Done when
- The tests pass and the sample drill runs end to end in the test stack.
- Screenshots of the hub and a drill item at both widths are in `docs/screens/P03/`.

## Not in this package
The drill banks themselves (P04 to P08).

=== P04
## Goal
Drill banks for the noun cases and for vowel harmony.

## Why
Cases are the first wall English speakers hit. Each case needs many real sentences before it becomes automatic.

## Read first
- `docs/content-authoring.md` (the drills section) and the sample drill from P03
- The course lessons on cases: `app/content/A1/everyday/accusative.yaml`, `app/content/A2/core-grammar/location-cases.yaml`, and the B1 lessons on the dative, instrumental and other cases
- `app/content/skills.yaml`

## Extra setup
The language service and the full dictionary.

## Steps
1. Write one drill file for each of: accusative; inessive and superessive ("in" and "on"); illative and sublative ("into" and "onto"); elative and delative ("out of" and "off"); allative, adessive and ablative ("to", "at" and "from" a person or place); dative; instrumental (including the consonant doubling, as in `autóval` (by car) and `vonattal` (by train)); and a mixed drill at B1 that interleaves the place cases.
2. Each drill has 15 to 20 frames with `ask: form`, and 6 to 10 fillers per frame that genuinely make sense in that sentence. A place frame takes places. A "with" frame takes tools or people.
3. Add `ask: choice` frames (8 to 10 per drill) where the learner picks between two cases for a given meaning, for example "on the table" against "in the table".
4. **Vowel harmony drill,** A1: given a word and an ending family, choose the right variant (`-ban` or `-ben`; `-hoz`, `-hez` or `-höz`; `-nak` or `-nek`). 40 words, chosen to include back-vowel, front-vowel, rounded and mixed words. These are `ask: choice` frames.
5. Run `content:qa` and the import validation: every filler must have the required form in the dictionary.
6. Send every file through Codex and Gemini with a prompt asking: is each sentence natural, does each filler make sense in its frame, and is the required form the only correct one. Judge each finding.
7. Three pull requests: accusative and vowel harmony; the six place cases; dative, instrumental and the mixed drill.

## Done when
- All drills import with no validation errors and pass `content:qa`.
- Each pull request lists the review findings and decisions.
- A screenshot of one item from each drill is in `docs/screens/P04/`.

## Not in this package
Possessive endings combined with cases (leave for a later drill). Audio for drills.

=== P05
## Goal
Drill banks for verb conjugation and for the choice between indefinite and definite conjugation.

## Why
Using the indefinite where the definite is needed is the best-documented error English speakers make. Choosing between them depends on the object, so it can only be drilled with real sentences.

## Read first
- `docs/content-authoring.md` (drills), the sample drill from P03
- `app/content/A1/everyday/present-tense.yaml`, `app/content/A2/core-grammar/definite-conjugation.yaml`, the two A2 past-tense lessons, the B1 conditional and imperative lessons
- The rule box written in W09

## Extra setup
The language service and the full dictionary.

## Steps
1. **Form drills** (`ask: form`), one per tense or mood: present indefinite; present definite; past indefinite; past definite; conditional; imperative. Each frame fixes the subject and, where needed, the object, so that exactly one form is right: `Én ___ egy könyvet.` (I ___ a book.) with tags `1sg`, `indefinite`, `present` and fillers that are verbs taking a direct object. 15 frames each, 8 fillers per frame.
2. **The choice drill** (`ask: choice`), the core of this package. 60 frames in which the same verb appears with objects of each kind, and the learner picks indefinite or definite:
   - no object; an object with `egy` (a, an); a bare plural object; a number with an object: indefinite;
   - an object with `a` or `az` (the); `ezt` or `azt` (this, that); a name; a possessed object (`a könyvemet` (my book)); a `hogy` (that) clause as object: definite;
   - the special ending for "I ... you", `-lak` or `-lek`: its own 10 frames.
   Each frame carries a one-line reason shown after the answer, for example "`a könyvet` (the book) is specific, so definite".
3. Verify every answer two ways: the form check at import, and both model reviews asked specifically whether any frame could be correct with the other conjugation.
4. A mixed B1 drill interleaving tenses.
5. Three pull requests: present drills and the choice drill; past drills; conditional, imperative and the mixed drill.

## Done when
- All drills import and pass `content:qa`.
- The choice drill's 60 frames each have a reason line, and both reviews are recorded with decisions.
- Screenshots are in `docs/screens/P05/`.

## Not in this package
Verbal prefixes (P07).

=== P06
## Goal
A listening trainer for numbers, prices, times and dates: the learner hears one and types or picks what they heard.

## Why
Numbers are needed from the first day in a shop and are hard to catch at speed. This is one kind of drill that can be generated safely, because a number has exactly one spoken form.

## Read first
- `app/src/lib/engine/components/Listening.svelte`
- `app/scripts/audio-qa.mjs` (it contains a Hungarian number-to-words helper) and the audio commands from G10
- `app/content/A1/foundation/numbers.yaml`, `app/content/A2/core-grammar/time-expressions.yaml`, `app/content/A2/everyday-life/shopping-money.yaml`
- `app/src/routes/practice/[drillId]/+page.svelte`

## Extra setup
ffmpeg and the ElevenLabs key.

## Steps
1. Move the number-to-words helper to `app/src/lib/engine/numbers-hu.ts`, extend it to 0 to 999,999, and add: prices in forints (`ezerkétszáz forint` (one thousand two hundred forints)); clock times in the everyday forms taught in the time lesson; and dates (month and day). Cover it with unit tests, including the spelling rule that numbers above two thousand are hyphenated in groups. Check the rule against the lesson and against both model reviews.
2. A fixed item bank, generated once by a script and committed as `app/content/drills/numbers-bank.yaml`: 120 numbers (weighted toward 1 to 100, then round hundreds and thousands, then arbitrary), 60 prices, 60 times and 40 dates. Each item has the digits and the Hungarian words.
3. Generate single-voice audio for every item's words, alternating the two voices, through the quota guard. Run `audio:qa` on them.
4. The drill page: play, then type the digits (for numbers, prices and times) or pick from four options (dates). A second mode shows the digits and asks for the Hungarian words, checked with the accent-aware validator.
5. Four entries on the Practice hub: numbers, prices, times, dates. Results go to `attempt_log` with source `drill`, and to the `numbers` skill.
6. Tests: the helper; a browser test of one round with test audio; `expectNoA11yViolations`.

## Done when
- The tests pass.
- All bank items have audio that passes `audio:qa` or is listed for listening.
- Screenshots are in `docs/screens/P06/`.

## Not in this package
Ordinal numbers beyond dates. Phone numbers.

=== P07
## Goal
Hand-written drill banks for verbal prefixes and for word order.

## Why
Neither can be generated. Where a prefix sits, and which word goes before the verb, depend on what the sentence emphasises. These are B1 and B2 difficulties that textbooks explain and rarely drill.

## Read first
- `app/content/B2/verbs-and-voice/verbal-prefixes.yaml`, `app/content/B2/complex-and-register/complex-sentences.yaml`, and the negation lesson at A2
- `docs/content-authoring.md` (drills)
- `app/src/lib/engine/components/SentenceBuild.svelte`

## Extra setup
The language service and the full dictionary.

## Steps
1. **Prefix meaning,** B1, `ask: choice`: 40 frames in which the learner picks the prefix that gives the stated meaning, for example `megy` (goes) with `be-` (in), `ki-` (out), `fel-` (up), `le-` (down), `el-` (away), `vissza-` (back). Each has a reason line.
2. **Prefix position,** B1 to B2: 50 items in which the learner arranges words into a sentence. Use a new frame kind `ask: order`, with `words` and `answer`, shown with the existing word-tile component. Cover: neutral sentences (prefix attached); negation (prefix after the verb); a focused element before the verb (prefix after the verb); with an auxiliary such as `akar` (wants) or `kell` (must) (prefix before the auxiliary); and questions with a question word. Each has a reason line naming which of these applies.
3. **Focus,** B2: 40 `ask: order` items. Each gives an English sentence with one part in capitals to show the emphasis, and the learner builds the Hungarian with that part directly before the verb.
4. Each `ask: order` item must have exactly one accepted order for the stated meaning. Ask both model reviews specifically: "Is any other order also correct for this exact meaning and emphasis?" Drop or rewrite any item where the answer is yes.
5. Add `ask: order` to the framework's schema, validation (the tiles joined equal the answer) and round page.
6. Two pull requests: prefixes; focus.

## Done when
- All items import and pass `content:qa`.
- Every item has a reason line, and both reviews with decisions are in the pull requests.
- Screenshots are in `docs/screens/P07/`.

## Not in this package
Aspect in general. Explaining focus (that is the grammar guide, P11 to P14).

=== P08
## Goal
A listening trainer for Hungarian sound contrasts, with each word recorded in several voices. No clip is shown to learners until a native listener has confirmed it.

## Why
English speakers do not hear vowel length or the difference between sounds like `gy` and `dzs`. Training with many different voices produces medium-to-large gains in telling sounds apart. But a clip that gets the contrast wrong teaches the wrong thing, and synthetic voices may not produce Hungarian vowel length reliably. So every clip is confirmed by ear first.

**This package can be finished and merged with no clips published. Publishing needs a native listener, whom Jaypaul must find.**

## Read first
- `app/src/routes/practice/[drillId]/+page.svelte`, `app/src/lib/server/drills/round.ts`
- `app/src/lib/server/reviews/status.ts` and the review queue from R05
- `app/scripts/audio-manifest.mjs`, `docs/licences.md`
- `app/content/A1/foundation/alphabet.yaml`

## Extra setup
ffmpeg, the ElevenLabs key, and Piper with the three Hungarian voices (`anna`, `berta`, `imre`): install Piper as its release notes say and record the exact version.

## Steps
1. **Pairs.** `app/content/drills/minimal-pairs.yaml`: 80 pairs of real words that differ in one sound, each with its meanings. Cover long against short for every vowel (`kor` (age) and `kór` (illness); `tör` (breaks) and `tőr` (dagger)), consonant length, and the consonants `gy`, `ty`, `ny`, `cs`, `zs`, `sz` against `s`. Both words of a pair must be in the dictionary. Have the list checked by both model reviews.
2. **Voices.** The audio layout from G10 has a folder per voice (`/audio/<voice>/<id>.mp3`). Register the extra voice keys you add. Record every word in at least six voices: the two existing ElevenLabs voices, two more ElevenLabs voices that support Hungarian (choose them from the voice library and record their ids), and the three Piper voices. Where the dictionary links a human recording on Wikimedia Commons with a usable licence, add it as a further voice with its author and licence stored.
3. **Confirmation.** Add every clip to the review queue as an item of kind `audio`, with the word and its meaning shown, and the question `Jól hallható a különbség?` (can the difference be heard clearly?). The item's hash is the hash of the audio file, so a regenerated clip needs confirming again.
4. **The trainer.** Two tasks. "Which did you hear?": play one word of a pair in a random voice and offer both spellings. "Same or different?": play two clips and ask. Rounds of 20. Only clips whose latest review is `ok` are ever used. A pair needs at least three confirmed voices for each word to be offered.
5. **The disabled state.** With no confirmed pairs, the Practice hub shows the trainer as "Being checked by native speakers", and the trainer page says the same. Test this state.
6. Results go to `attempt_log`, and to one skill per contrast (`vowel-length`, `gy-ty-ny`, and so on: add them to `skills.yaml`).
7. Tests: an unconfirmed clip is never served (fixture with mixed states); the disabled state; a round with confirmed fixtures.

## Done when
- All clips are generated and are in the review queue. The pull request gives the count.
- With nothing confirmed, the trainer shows the disabled state. Screenshot in `docs/screens/P08/`.
- With fixtures confirmed in a test, a round runs.
- The pull request says clearly that publication waits for a native listener.

## Not in this package
Scoring the learner's own pronunciation (stretch).

=== P09
## Goal
The review page gains sentence cards with a gap and audio cards, a daily cap, and handling for cards that keep failing.

## Why
Reviewing a word inside a sentence is more effective than the bare word, and hearing it trains a different skill from reading it. A daily cap stops reviews piling up into something that puts learners off.

## Read first
- `app/src/routes/review/+page.server.ts`, `+page.svelte`, `app/src/routes/api/review/+server.ts`
- `app/src/lib/server/progress/schedule-review.ts`, `app/src/lib/engine/scheduler.ts`
- `app/src/lib/server/dict/examples.ts`, `app/src/lib/server/db/schema.ts` (`sentences`, `srs_items`)

## Steps
1. **Sentence card.** For a due vocabulary item that has a linked dictionary word with an example sentence: show the sentence with the word replaced by a gap, the English translation beneath, and a text box. The answer is the form that was removed, checked with the accent-aware validator. If the word has no example, fall back to the existing card. Show the sentence's author credit beneath the card, as `docs/licences.md` requires.
2. **Audio card.** For an item with audio: play the word or sentence without showing it, and ask for the meaning (four options drawn from other due items) or to type what was heard. This writes modality `audio` through `scheduleReview`.
3. **Choice of card.** For each due item choose the card type by the row's modality and direction, so that text and audio are scheduled separately. A new audio row for an item is created only once its text row has an interval of seven days or more.
4. **Daily cap.** A setting `reviewCap` (default 30) kept with `setSetting` from G06, editable on the account page. When more than the cap is due, serve the most overdue first and show "30 today, 12 more waiting", not a large red number.
5. **Leeches.** An item with eight or more lapses is set aside: it stops appearing in normal review and is listed on the review page under "Words that keep slipping", with its example sentence, its dictionary link and a "Try again" button that returns it to review. Store this as a nullable `suspended_at` on `user_srs_state`.
6. Tests: a sentence card removes exactly the word's form; an item without an example falls back; the cap; a leech is set aside and can be brought back; the audio card writes modality `audio`; the credit line is present.

## Done when
- The tests pass, including the existing review browser test.
- Screenshots of both card types, the cap message and the leech list are in `docs/screens/P09/`.

## Not in this package
Importing decks. Changing the scheduler.

=== P10
## Goal
Grammar guide pages exist as a content type: a page per topic with explanation, tables, examples with audio and an embedded drill, linked both ways to lessons and dictionary pages.

## Why
Learners look grammar up constantly and today leave the site to do it. `PRODUCT.md` warns against a dry reference, so the rule here is that no page ships without practice on it.

## Read first
- `PRODUCT.md` (anti-references), `DESIGN.md`
- `app/scripts/content-types.mjs`, `app/scripts/content-schema.mjs`
- `app/src/routes/learn/[lessonId]/+page.svelte` (how blocks render)
- `app/src/routes/practice/[drillId]/+page.svelte`, `app/src/lib/server/drills/round.ts`
- `app/content/skills.yaml`

## Steps
1. **Content type `grammar`.** Files at `app/content/grammar/<slug>.yaml` with: `id`, `title`, `summary` (one sentence, used as the page description), `level`, `skill` (a tag from `skills.yaml`), `version`, `status`, `sources`, `provenance`, `lessons` (ids of the lessons that teach it), `related` (other grammar ids), `blocks` (the same four block types as lessons) and `drill` (the id of a drill, **required**). Validation fails if the drill does not exist.
2. Schema: `grammar_topics`, with blocks stored as JSON. Use the shared version guard. `audioStrings` returns the `example` blocks and audio table columns as paired audio, as lessons do.
3. Extract the block rendering from the lesson page into a shared component `app/src/lib/content/Blocks.svelte`, and use it in both places. The lesson page must look and behave exactly as before. The existing browser tests prove it.
4. `/grammar`: topics grouped by level, with a search box that filters by title as you type.
5. `/grammar/[slug]`: the title, summary, level and status badge; the blocks; then "Practise this", which embeds a five-item round of the topic's drill inline (reuse the round component); then "Taught in" (lessons) and "Related" (other topics). Hungarian in examples uses `HuText`.
6. On each lesson page add a small "Grammar" link to the topics that list that lesson.
7. `Meta`, a sitemap source `grammar`, and the correction form.
8. Switch the feature on (`grammar`).
9. Write one real topic to prove the type: the inessive, linked to the sample drill from P03. Follow the content process.
10. Document the format in `docs/content-authoring.md`, including a house style: at most 250 words of explanation; lead with what it means in English; one table; three to six examples; one callout for the single trap.
11. Tests: validation rejects a topic without a drill; the page renders and the embedded round works; the lesson page is unchanged; `expectNoA11yViolations` and `expectWithinBudget`.

## Done when
- The tests pass and the sample topic works end to end.
- Screenshots of the index and a topic at both widths are in `docs/screens/P10/`.

## Not in this package
Writing the 80 topics (P11 to P14).

=== P11
## Goal
Eight grammar topics are written and live in the test stack, with a report on time taken and errors caught, as the pilot for the remaining 72.

## Why
The same reasoning as the story pilot: prove the procedure and measure the review load before producing in quantity.

## Read first
- `docs/content-authoring.md` (grammar house style), the sample topic from P10
- The lessons that teach each topic below
- A reference grammar to cite. The existing lessons cite Rounds, *Hungarian: An Essential Grammar*.

## Extra setup
The language service, the full dictionary, ffmpeg and the ElevenLabs key.

## Steps
1. Write these eight topics, each tied to an existing drill from P04 or P05, or to a new small drill you write with it (at least eight frames): vowel harmony; the accusative; "in" and "on" (inessive and superessive); present tense indefinite; present tense definite; definite or indefinite, how to choose; the past tense; possessive endings.
2. Every grammar statement cites a section of the reference in `sources`.
3. For each: `content:qa`; both model reviews, with a prompt asking them to check every rule as stated, every example, every table cell, and whether any rule is stated too broadly (past reviews found over-broad rules to be the commonest fault); fix; generate audio; `audio:qa`; set `reviewed`.
4. Keep the same log as the story pilot: minutes per topic and findings per gate.
5. Write `docs/grammar-pilot-report.md` with the table and a recommendation.

## Done when
- Eight topics import, pass all checks and render.
- The pilot report is committed.
- The pull request lists all review findings and decisions.

## Not in this package
More than eight topics.

=== P12
## Goal
Twenty-four more grammar topics, covering A1 and A2.

## Why
With these, every grammar point taught in the first two levels has a page with practice.

## Read first
- `docs/content-authoring.md`, `docs/grammar-pilot-report.md` (apply its recommendation), the eight pilot topics
- `app/content/skills.yaml` and the A1 and A2 lessons

## Extra setup
As P11.

## Steps
1. Post the list of 24 topics on this issue before writing. Cover every A1 and A2 skill tag not already covered, including: the alphabet and sounds; `van` (is) and when it is dropped; plurals; articles; adjectives and agreement; personal pronouns; question words; negation (`nem`, `nincs`, `sincs`); numbers and counting; telling the time; "into" and "onto"; "out of" and "off"; "to", "at" and "from"; `tud`, `akar` and `kell` (can, want, must); past tense definite; "to have" (`nekem van`); postpositions; `-ni` infinitives; comparison basics; demonstratives; word order in simple sentences; `is` (also); conjunctions; and polite forms.
2. Each needs a drill. Reuse an existing one where it fits. Otherwise write a small one (at least eight frames) in the same pull request.
3. Full process for each. Four pull requests of six.

## Done when
- 24 topics are merged, each with a working drill, passing all checks.
- A query shows every A1 and A2 skill tag has at least one grammar topic.

## Not in this package
B1 and B2 topics.

=== P13
## Goal
Twenty-four more grammar topics, covering B1.

## Why
B1 is where the remaining cases, moods and clause types arrive, and where learners most need a clear page to return to.

## Read first
- As P12, and the B1 lessons

## Extra setup
As P11.

## Steps
1. Post the list of 24 on this issue. Include: the dative; the instrumental; the remaining cases, one topic each where useful (causal-final, translative, terminative, essive-formal, temporal); the future with `fog`; the conditional, present and past; the imperative, including its sound changes; comparatives and superlatives; relative clauses (`aki`, `ami`, `amely`); possession combined with cases; verbal prefixes, an overview; `-hat`, `-het` (may, can); the causative; reflexive and reciprocal pronouns; indefinite and negative pronouns; time expressions with cases; reported speech basics; `hogy` clauses; and conjunctions of reason and purpose.
2. Each needs a drill, as in P12.
3. Full process. Four pull requests of six.

## Done when
- 24 topics are merged with working drills, passing all checks.
- Every B1 skill tag has a topic.

## Not in this package
B2 topics.

=== P14
## Goal
The last twenty-four grammar topics, covering B2 and the cross-cutting themes, bringing the guide to 80.

## Why
B2 topics are where existing free references are thinnest: prefixes in depth, focus and word order, and register.

## Read first
- As P12, and the B2 lessons, and the drill banks from P07

## Extra setup
As P11.

## Steps
1. Post the list of 24 on this issue. Include: verbal prefixes and aspect; prefix position (linked to the drill from P07); focus and word order (linked to the P07 drill); topic and comment; the subjunctive in subordinate clauses; passive-like constructions and impersonal forms; participles (present, past, future, adverbial); complex sentences and subordination; formal and informal address in depth (`ön`, `maga`, `tetszik`); nominalisation; conditional sentences of all types; concessive clauses; emphasis particles; common idiomatic structures; numbers in depth (fractions, ordinals, dates); and five overview pages that link the others: "The 18 cases at a glance", "Every verb ending at a glance", "Vowel harmony in every ending", "Which conjugation?", "Where does the prefix go?".
2. The five overview pages each embed a mixed drill.
3. Full process. Four pull requests of six.

## Done when
- 24 topics are merged. `select count(*) from grammar_topics where status = 'reviewed'` returns 80.
- Every skill tag in `skills.yaml` has a topic.

## Not in this package
C1 topics.

=== P15
## Goal
A newcomer who already knows some Hungarian can take a short test that places them at a level, and every learner can see a can-do checklist for each level.

## Why
Today everyone starts at lesson one. Learners with some Hungarian give up on the easy lessons, or cannot find where to begin.

## Read first
- `app/src/routes/assess/[assessmentId]/+page.svelte` and `+page.server.ts`, the four `_assessment.yaml` files
- `app/content/skills.yaml`, `app/src/lib/server/progress/skills.ts`
- The CEFR self-assessment grid: https://www.coe.int/en/web/common-european-framework-reference-languages

## Steps
1. **Placement items.** `app/content/placement.yaml`: 48 items, 12 per level, each tagged with a level and a skill, using the types `mcq`, `dropdown` and `fill_blank`. They test recognition and short production of the main point of each level. Write new items. Do not reuse checkpoint items. Follow the content process, with the stricter standard used for assessments: each item has exactly one right answer.
2. **The test.** `/placement`: explain that it takes about ten minutes and can be stopped at any time. Start with three A2 items. After each block of three: two or three right moves up a level, none or one right moves down. Stop when the learner has failed a block at one level and passed the block below it, or after 24 items. The result is the highest level with a passed block, minus nothing: "Start at B1" means the B1 lessons.
3. **The result page.** "You can start at <level>", with a link to that level's first lesson and to the level below, in case it feels too hard. For signed-in learners, store the result with `setSetting(userId, 'placement', ...)` with the date, and mark nothing as completed: no lesson is ticked off by a test.
4. Visitors can take the test. Their result is kept in `localStorage`.
5. **Can-do list.** `app/content/can-do.yaml`: eight to ten statements per level for A1 to B2, in plain English ("I can order food and ask for the bill"), each linked to the lessons, stories and scenarios that practise it. Write them in the project's own words from the level descriptions. Page `/can-do` shows them by level. Signed-in learners can tick each one; ticks are stored with `setSetting(userId, 'canDo', ...)`.
6. Link the placement test from the home page for signed-out visitors and from `/learn`.
7. `Meta` and sitemap for `/placement` and `/can-do`.
8. Tests: the stepping rule with scripted answers (all right reaches B2; all wrong ends at A1; a mixed pattern ends at the expected level); a result does not complete any lesson; a browser test of a short run.

## Done when
- The tests pass and all 48 items pass `content:qa` and both model reviews.
- Screenshots of the test, the result and the can-do list are in `docs/screens/P15/`.

## Not in this package
A certificate or score. Listening or speaking in placement.

=== P16
## Goal
The Today page offers one button that starts a 15 to 25 minute session made of what matters most for this learner now: due reviews, the next part of the current lesson, a story, and one speaking moment.

## Why
The product's first principle is that every screen answers "what's next?". The job of a session is visible progress in 15 to 25 minutes. But 32 of the 58 lessons are marked longer than that, so a session cannot assume a whole lesson: it must be able to resume one part-way.

## Read first
- `PRODUCT.md`
- `app/src/routes/+page.server.ts`, `+page.svelte` (the Today frame from G07)
- `app/src/routes/learn/[lessonId]/+page.svelte` and `+page.server.ts`
- `app/src/lib/server/progress/record-attempt.ts`, `skills.ts`; `app/src/lib/server/words/state.ts`
- `app/src/routes/read/+page.server.ts` (the "start here" choice)

## Steps
1. **Resume a lesson.** On a lesson page, for a learner with some exercises answered, scroll to the first unanswered exercise and show a line "Continue from exercise 6 of 10", with a link to the top. Add an optional address parameter `?from=next` that does this.
2. `app/src/lib/server/today/compose.ts`: `composeSession(userId, minutes = 20)` returns an ordered list of steps with estimated minutes, filled in this order until the budget is used:
   1. reviews due, up to the daily cap, at 15 seconds each, never more than 40% of the budget;
   2. the current lesson's next unanswered exercises, at 90 seconds each, as many as fit in half of what remains, with a minimum of three; or the next lesson's teaching blocks and first exercises if the current one is done;
   3. one story at the learner's level that they have not finished, if it fits in the remaining time, chosen as on the library page;
   4. one speaking exercise from a completed lesson, as a closing step.
   If a step has nothing to offer, skip it and give its time to the next.
3. The Today page shows the plan as a short list ("12 reviews, about 3 min", "Lesson: Shopping, exercises 6 to 10, about 8 min", "Story: ..., 4 min") with one large button, "Start". Starting goes to the first step. Each step ends with a "Next" that leads to the following one, carried in the address as a session id kept in `sessionStorage`.
4. A session can be left and resumed at any step. Nothing is lost, because each part saves its own progress as it always has.
5. At the end, a summary of real things done: reviews, exercises, words met, minutes. No points. One line in the site's voice: `Szép munka!` (nice work!). Have it checked by the second-model step.
6. A choice of session length (10, 20 or 30 minutes) stored with `setSetting(userId, 'sessionMinutes', ...)`.
7. Record the session's start and finish in a new table `user_daily` (`user_id` cascade, `day` date, `minutes` integer, `reviews` integer, `exercises` integer, `stories` integer, primary key on both), adding to the day's row. Add it to the export and the privacy text. Package X02 builds on this table.
8. Tests: composition with fixtures (many reviews due are capped at 40%; a part-done lesson resumes at the right exercise; no story fits a 10-minute budget after the other steps); the lesson resume link; a browser test from Start to the summary.

## Done when
- The tests pass.
- Screenshots of the plan, a step with "Next" and the summary, at both widths, are in `docs/screens/P16/`.
- For a fixture learner, the composed session's estimated minutes are within the budget.

## Not in this package
Streaks and statistics (X02). Reminders.

=== L3
## Goal
Phase 3 is live: the new scheduler, the Practice hub with the drill banks, the grammar guide's first 32 topics, the upgraded review page, the placement test and the Today session.

## Why
From this release the site adapts to each learner.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6.**

## Read first
- `docs/runbooks/hal-deploy.md`
- The release notes in every phase 3 pull request, and `docs/grammar-pilot-report.md`

## Steps
1. Confirm every blocking package is closed and merged. P13 and P14 (later grammar batches) do not block this release.
2. On a clean checkout of `main`: `scripts/dev-setup.sh --with-nlp --with-dictionary && scripts/verify.sh`.
3. **Scheduler safety check.** Take a copy of the live database into a scratch database (the runbook's restore steps). Run the new code against it, review ten due cards as a test user, and confirm that no existing due date moved except for the reviewed cards. Record the result.
4. `scripts/lighthouse.sh` on `/practice`, one drill, `/grammar`, one topic and `/`. All scores must be 95 or more.
5. Update `/help`: practice, grammar, review cards, placement, the Today session. Post the release summary, including that the minimal-pair trainer ships in its "being checked" state unless clips have been confirmed.
6. After the go-ahead: back up, ship, copy new audio.
7. Check the live site with a headless browser: run a drill round, open a grammar topic and its embedded drill, do a review, take three placement items, start a Today session. Save screenshots under `docs/screens/L3/live/`.

## Done when
- Live checks pass, with screenshots.
- The scheduler safety check is recorded on this issue.
- A comment records the image revision, the backup name and the time.

## Not in this package
Code changes other than the help page.
