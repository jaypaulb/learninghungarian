=== R01
## Goal
Stories exist as a content type: a YAML format with a translation and a gloss for every word, an importer, and a check that proves a story really is at its stated level in both vocabulary and grammar.

## Why
"Graded" has to mean something that can be measured. The check is what lets the site say a story is A1 and be right. It needs two lists: the level word lists from W03, and a list of which grammatical forms each level may use, which this package writes from the course itself.

## Read first
- The two prototypes in `docs/superpowers/plans/2026-12-27-ultra-update-issues/prototypes/` (open them in a browser, and read their source to see how tokens and endings are written)
- `app/scripts/content-types.mjs`, `app/scripts/content-schema.mjs`, `docs/content-authoring.md`
- `app/src/lib/server/dict/lookup.ts`, `levels.ts`; `app/src/lib/engine/morph/tags.ts`, `ud-tags.ts`
- Every lesson's `title` and `objectives` in `app/content/` (for the grammar list)
- Master plan sections 7.4 and 8.2

## Steps
1. **Format.** Files live at `app/content/stories/<level>/<slug>.yaml`:
   ```yaml
   id: story-az-alma          # stable, never renamed
   title: "Az alma"
   titleEn: "The apple"
   level: A1                  # must match the folder
   series: bedtime            # bedtime | budapest | real-life | hungary | classics | single
   version: 1
   status: draft
   minutes: 4
   newWords: [alma]           # dictionary forms this story introduces, at most 8
   newGrammar: []             # canonical tags used above the level, normally empty
   sources: []
   provenance: {}
   sentences:
     - id: s1
       hu: "Anna a konyhában van."
       en: "Anna is in the kitchen."
       speaker: null          # a | b in dialogues
       tokens:
         - { t: "Anna", g: "Anna", name: true }
         - { t: "a", g: "the", lemma: "a" }
         - { t: "konyhában", g: "in the kitchen", lemma: "konyha", parts: ["konyhá", "ban"] }
         - { t: "van", g: "is", lemma: "van" }
   ```
   Tokens are the words only. Punctuation stays in `hu`. `sound: true` marks sound words such as `miau` (meow).
   Two optional lists follow the sentences, and the format includes them from the start so that no story has to be rewritten later: `questions` (three to five exercises in the existing exercise format, types `mcq`, `dropdown` and `fill_blank` only) and `phrases` (for dialogues: three to five `{ hu, en }` lines worth keeping).
2. **Structural validation** (in the importer; needs no services). Add a `stories` content type to `content-types.mjs` with a zod schema. Check: ids unique; `level` matches the folder; walking through `hu`, each token's `t` is found in order and only whitespace or punctuation lies between tokens; `parts`, when present, join to exactly `t`; every token has `g`, and has `lemma` unless `name` or `sound` is set; `newWords` has at most 8 entries. Use the shared version guard from G05.
3. **Schema.** `stories` (`id`, `title`, `title_en`, `level`, `series`, `status`, `content_version`, `minutes`, `illustration`, `provenance`, `position`), `story_sentences` (`story_id`, `position`, `sid`, `hu`, `en`, `speaker`, `tokens` jsonb, primary key on `story_id` and `position`), and `story_lemmas` (`story_id`, `entry_id`, `occurrences`). Questions are stored as `exercises` rows through a new nullable column `story_id`: the rule "an exercise belongs to exactly one of a lesson or an assessment" becomes "exactly one of a lesson, an assessment or a story", and `recordAttempt` must not touch lesson progress for a story's exercise. Phrases are stored as JSON on the story. Fill `story_lemmas` at import by matching each token's `lemma` to the highest-ranked dictionary word with that spelling. If the dictionary tables are empty, skip this with a printed warning.
4. **Audio.** The type's `audioStrings` returns every sentence's `hu` as paired audio (two voices). The reader finds a sentence's audio from its text, as lessons do.
5. **Grammar list.** Create `app/content/wordlists/grammar-levels.yaml`: for every canonical tag in `tags.ts`, the lowest level at which stories may use it. Derive it from the course: go through the lessons in order and note where each form is first taught (for example the conditional first appears in a B1 lesson, so `conditional: B1`). Cite the lesson id beside each line. Have the file checked by Codex and by Gemini, and resolve differences by reading the lessons.
6. **Level check** (needs the language service and the full dictionary): `app/scripts/stories-check.mjs`, with npm script `stories:check [file...]`. For each story:
   - **Words.** Of the tokens that are not names or sound words, the share whose `lemma` is in `allowedLemmas(level)` or in `newWords` must be at least 0.95. List every other word.
   - **Lemmas are real.** Each token's `lemma` must be among the dictionary candidates for `t`. If it is not, that is an error naming the token.
   - **Grammar.** Run each sentence through the language service, map the features to canonical tags, and report as an error any tag whose level in `grammar-levels.yaml` is above the story's, unless it is in `newGrammar`.
   - **Sentence length.** Warn above 8 words at A1, 12 at A2, 18 at B1 and 25 at B2.
   - **Recycling.** Warn if a word in `newWords` appears fewer than three times.
   Print a table per story and exit with code 1 on any error.
7. Tests: structural validation with one fixture per rule; an integration test importing a two-sentence fixture story; a unit test of the coverage arithmetic with the services mocked; a test that an unknown top-level folder still fails (from G05).
8. Port nothing yet. The two prototypes are ported in R08.

## Done when
- A fixture story imports, and `stories:check` passes on it with the services running.
- A fixture using a conditional form at A1 fails the grammar check, and one with too many off-list words fails the word check.
- `grammar-levels.yaml` covers every canonical tag, each with a lesson reference, and the pull request records both model reviews.

## Not in this package
Any page (R02). Writing stories (R08 onward).

=== R02
## Goal
A learner can open a story and read it with help under or behind every word: interlinear at A1 and A2, tap-for-help at B1 and B2, with help that fades for words they keep meeting.

## Why
This is the reading experience from the two prototypes, made real and connected to each learner's record. It is the largest gap among free Hungarian resources.

## Read first
- The two prototypes, in a browser, until you can describe exactly how they behave
- `PRODUCT.md`, `DESIGN.md`
- `app/src/lib/word/HuText.svelte`, `WordPopover.svelte`; `app/src/lib/server/words/state.ts`
- `app/src/lib/server/db/schema.ts` (`stories`, `story_sentences`)
- Master plan section 8.2

## Steps
1. Schema: `user_story_progress` with `user_id` (cascade), `story_id`, `status` (`started` or `finished`), `last_position` integer, `finished_at`, primary key on `user_id` and `story_id`. Add it to the account export.
2. Route `/read/[storyId]`, rendered on the server and public. Show the title in Hungarian and English, the level, the minutes, the status badge, and the "Suggest a correction" form used on lesson pages.
3. **Interlinear mode** (the default at A1 and A2). Each sentence is a row of word blocks: the Hungarian word on top, with the endings from `parts` in the accent colour, and the English gloss beneath it. The sentence's English translation is hidden behind a "Show sentence" toggle. Hungarian text must be at least 1.125rem so that `ő` and `ö` are easy to tell apart.
4. **Tap mode** (the default at B1 and B2). Clean Hungarian paragraphs. Tapping a word opens a small panel with the story's own gloss for that word first and then the dictionary popover content. A toggle switches between the two modes on any story.
5. **Fading help** (interlinear mode only). Keep a count per word and gloss. For signed-in learners it starts from `user_lemma_state.exposures`. For visitors it lives in `localStorage`. Each time a word block is shown as the learner moves through the story, the count rises. When the count is above the threshold, the gloss is hidden and the block shows a small "tap to check" mark. Tapping reveals the gloss, sends a reveal (which sets that word's count back to zero) and keeps it visible for the rest of the story. The threshold is a reading setting kept in `localStorage`: never hide, after 3 (the default) or after 8. Buttons "Show all English" and "Hide all English" work as in the prototypes.
6. Names and sound words never fade and are not counted.
7. On reaching the end, send the exposures in one request (signed-in only), mark the story finished, and show what comes next: the next story in the series, or a link back to the library.
8. `Meta` with the story title. Register a sitemap source `stories` for stories whose status is `reviewed`. Add a JSON-LD `LearningResource` block.
9. Switch the feature on in `scripts/dev-env.sh` (`read`). Until R04 exists, `/read` shows a plain list of stories.
10. Browser tests with a fixture story: interlinear mode renders glosses; a word met a fourth time is hidden; tapping reveals it and it stays revealed; the setting "never hide" keeps everything visible; tap mode opens the panel; finishing marks the story finished for a signed-in learner; a visitor's counts survive a reload. Call `expectNoA11yViolations` and `expectWithinBudget`.

## Done when
- The tests pass.
- Screenshots of both modes at both widths, including a hidden and a revealed word, are in `docs/screens/R02/`.
- The reader works with the keyboard alone, and a screen reader reads each word with its gloss (state how you checked).

## Not in this package
Audio (R03). The library page (R04). Questions (R19).

=== R03
## Goal
Every story can be listened to: each sentence has a play button, the whole story plays through with the current sentence highlighted, at normal or slow speed, in either voice.

## Why
Reading while listening ties the sound of Hungarian to its spelling. Stories are synthesised one sentence per file, so highlighting needs no timing data.

## Read first
- `app/src/lib/engine/components/AudioButton.svelte`, `app/src/lib/voice.ts`
- `app/src/routes/read/[storyId]/+page.svelte`
- `app/scripts/audio-lib.mjs` (`audioUrlFor`)

## Steps
1. At import, store each sentence's audio address in `story_sentences` (add the column `audio_url`), computed from its text, as lessons do. The manifest check from G10 applies.
2. `app/src/lib/read/StoryPlayer.svelte`: a bar fixed to the bottom of the reader with play or pause, previous and next sentence, a speed switch (1x and 0.75x, using the audio element's `playbackRate` with pitch preserved), and the voice switch already used elsewhere.
3. Playing: the current sentence gets a highlight and is scrolled into view; when a clip ends the next starts after a 300 ms pause; the next clip is preloaded. Playback only ever starts from a tap, and each following clip is started from the previous clip's `ended` event, which browsers allow.
4. Each sentence also has its own small play button.
5. **Listen-first mode:** a toggle that hides the text of each sentence until its audio has played once.
6. Respect `prefers-reduced-motion`: no smooth scrolling when it is set.
7. If a clip fails to load, show the existing error chip on that sentence, skip to the next, and do not stop the story.
8. Browser tests with a fixture story and two short committed test clips: play highlights sentence one, then sentence two; the speed switch sets `playbackRate`; listen-first hides and then shows the text; a missing clip is skipped. Run them in Chromium and Firefox.

## Done when
- The tests pass in both browsers.
- Screenshots of the player with a highlighted sentence, at both widths, are in `docs/screens/R03/`.
- The pull request states how to try it in Safari on a Mac and what you saw, or says that you could not test Safari.

## Not in this package
Word-by-word highlighting (stretch package Z10). Dictation and shadowing (R17).

=== R04
## Goal
A library page where a learner finds the right story: by level, series and length, with what they have read and how much of each story's vocabulary they already know.

## Why
A library is only useful if the next thing to read is obvious. Showing "you know 94% of these words" is how a learner picks a story that is neither too hard nor too easy.

## Read first
- `app/src/routes/learn/+page.svelte` and `+page.server.ts` (the pattern for a catalogue page)
- `app/src/lib/server/words/state.ts` (`knownEntryIds`), `app/src/lib/server/db/schema.ts` (`story_lemmas`, `user_story_progress`)
- `PRODUCT.md`, `DESIGN.md`

## Steps
1. `/read`: stories grouped by level, and within a level by series in series order. Each row shows the Hungarian title with the English beneath it, the minutes, the status badge, and a state for signed-in learners (not started, started, finished).
2. Filters as links that change the address (`?level=A1&series=bedtime&max=5`), so a filtered view can be shared and works without JavaScript.
3. **Known share.** For signed-in learners, for each story: the occurrences in `story_lemmas` whose word is in `knownEntryIds(userId)`, divided by all occurrences. Compute it in one query for the whole page. Show it as "You know 82% of the words". Do not show it to visitors. Below 60%, add the hint "A stretch for now".
4. A "Start here" card at the top: for a learner with no stories read, the first story of the lowest level; otherwise the next unread story in the series they last read.
5. Add a card to the Today page's list (from G07): "Read: <title>", using the same choice.
6. `Meta` and a `Course`-style JSON-LD list. The page is already in the sitemap as a static path: add it.
7. Tests: the known-share query with fixtures (a learner who knows half the words sees 50%); filters; the start-here choice; a visitor sees no percentages. Call `expectNoA11yViolations` and `expectWithinBudget`.

## Done when
- The tests pass.
- Screenshots at both widths, signed in and signed out, are in `docs/screens/R04/`.
- The page loads with one query for the percentages (show the query count or the SQL).

## Not in this package
Recommendations beyond "start here". Stories themselves.

=== R05
## Goal
A trusted native speaker can confirm or correct Hungarian one sentence at a time on a phone, and the site shows how much of its content has been confirmed. A page counts as verified only when every sentence in its current wording has been confirmed.

## Why
No native speaker has reviewed any content. The honest labels on the site already have a "verified" level that nothing can reach. Today the importer writes each lesson's status from YAML on every start, so a confirmation stored on the lesson would be wiped. Confirmations therefore live in their own table and the label is worked out from them.

## Read first
- `app/src/lib/server/db/schema.ts` (`users`, `feedback`, `lessonStatus`), `app/src/lib/server/feedback/admin.ts`
- `app/src/routes/admin/feedback/+page.server.ts` and `+page.svelte` (how admin pages are guarded and built)
- `app/scripts/content-types.mjs` (`hungarianStrings`), `app/scripts/import-content.js`
- `app/src/routes/learn/[lessonId]/+page.svelte` (where the status badge is shown)
- Master plan section 7.6, item 8, and section 11

## Steps
1. Schema.
   - `users.role`: text, default `learner`, allowed values `learner` and `reviewer`. Admins stay defined by the `ADMIN_EMAILS` variable.
   - `review_items`: `id` serial, `kind` (`lesson`, `story`, `grammar`, `audio`), `owner_id` text (the lesson or story id), `ref` text (where in the file), `hu` text, `en` text nullable, `audio_url` text nullable, `content_hash` text (sha256 of `hu`, or of the audio file for kind `audio`), unique on (`kind`, `owner_id`, `ref`, `content_hash`).
   - `content_reviews`: `id` serial, `item_id` (references `review_items`, cascade), `reviewer_id` (references `users`, **set null on delete**), `verdict` (`ok` or `fix`), `note` text nullable, `created_at`.
   Register `content_reviews` in the user-data registry as an explicit exception: on account deletion the confirmation is kept without the reviewer's identity. Say so in the privacy text.
2. At import, each content type's `hungarianStrings` fills `review_items`: insert rows that are missing and leave existing rows alone. A changed sentence has a new hash, so it becomes a new, unconfirmed item.
3. `/admin/reviewers` (admin only): grant or remove the reviewer role by email address.
4. `/review-queue` (reviewers and admins only). One item at a time, large type: the Hungarian sentence, the English beneath it, and the audio button if there is audio. Two large buttons: `Jó` (good) and `Javítás kell` (needs a correction). Choosing the second opens a text box for the corrected sentence and a note, then saves. After saving, the next item appears at once. Show a small count: "confirmed today: 34". The page is written in Hungarian with English beneath, because reviewers are native speakers. Have these labels checked by the second-model step.
5. Order of the queue: items with no review; within that, stories, then lessons, then the rest; within a kind, by level from A1 up.
6. `app/src/lib/server/reviews/status.ts`: `confirmedShare(kind, ownerId)` is the share of that owner's current items whose latest review is `ok`. `isVerified(kind, ownerId)` is true when the share is 1.
7. Where the lesson page (and, once it exists, the story page) shows the status badge, show "verified by a native speaker" when `isVerified` is true, whatever the stored status is. Do not write to `lessons.status`.
8. `/admin/reviews` (admin only): per kind and level, the totals of items, confirmed, flagged and remaining; an estimate of the time remaining at the measured items-per-minute of reviews so far; and the list of `fix` verdicts with the reviewer's correction, each with a link to the place in the content.
9. Tests: a changed sentence loses its confirmation; `isVerified` only at 100%; a learner cannot open the queue; deleting a reviewer keeps their confirmations without their id; a browser test of confirming two items.

## Done when
- The tests pass, and the user-data registry test passes with the documented exception.
- Screenshots of the queue on a phone and of the coverage page are in `docs/screens/R05/`.
- After importing the real content, the coverage page shows the true totals. Put them in the pull request.

## Not in this package
Finding reviewers (Jaypaul). Applying corrections automatically: a human or a later content package applies them through the normal content process.

=== R06
## Goal
Writing a story is a repeatable procedure with tools: a command that starts a story file, a command that drafts the word-by-word tokens, the level check, ready-made review prompts for the two other models, audio generation and audio checking. One guide explains it end to end.

## Why
About 180 stories will be written by agents. Without a fixed procedure each would do it differently and quality would drift.

## Read first
- `docs/content-authoring.md`
- `app/scripts/stories-check.mjs`, `app/scripts/content-qa.mjs`, `app/scripts/generate-audio.mjs`, `app/scripts/audio-qa.mjs`
- The two prototypes
- Master plan sections 8.2 and 11

## Steps
1. `npm run stories:new -- <slug> --level A1 --series bedtime --title "..." --title-en "..."` writes a skeleton file with `status: draft` and `version: 1`.
2. `npm run stories:tokens -- <file>`: for each sentence that has `hu` but no `tokens`, call the language service and the dictionary, and write a draft token list: `t`, `lemma`, a gloss taken from the dictionary's first meaning, and `parts` from the ending explainer when it gives a clean division. Mark every drafted gloss with a trailing ` ??` so the author must confirm each one in context. `stories:check` fails while any ` ??` remains.
3. `npm run stories:review-prompt -- <file>` prints a complete review prompt containing the story and its glosses, asking for: every Hungarian sentence checked for spelling, grammar and naturalness; every English sentence and every gloss checked; whether anything is too hard for the level; and whether a native speaker would find any sentence odd. Findings are requested as `sentence id | severity | problem | correction`. The guide tells the author to run it through Codex and through Gemini:
   ```
   npm run -s stories:review-prompt -- <file> | codex exec - -s read-only
   npm run -s stories:review-prompt -- <file> | gemini -p -
   ```
   Check the exact command-line form of each tool with its `--help` first, and correct the guide if it differs.
4. Write `docs/story-authoring.md`. Sections:
   - **What makes a good graded story:** concrete events, short sentences, dialogue, humour, each new word used at least three times, nothing that needs cultural knowledge the learner lacks.
   - **Length by level:** A1 60 to 150 words, A2 150 to 300, B1 300 to 500, B2 500 to 800.
   - **The series,** each with a short "bible" file under `app/content/stories/_series/<series>.md` giving the characters, facts that must stay consistent, and the tone. Write the bibles for `bedtime` (an adult reading aloud to a small child: repetition, animal sounds, a calm ending) and `budapest` (a family newly arrived in Budapest: everyday situations in order).
   - **The procedure,** as numbered steps: write the Hungarian and English; write three to five comprehension questions (in English at A1, in Hungarian from A2) and, for dialogues, the useful phrases; run `stories:tokens`; confirm every gloss; run `stories:check` and fix; run `content:qa`; run both model reviews and judge each finding, never accepting one blindly; fix and bump `version`; generate audio with the quota guard; run `audio:qa`; set `status: reviewed` and fill `provenance`; take screenshots; open the pull request with the check tables and the review findings and decisions.
   - **Rules:** never copy text from any source; a retelling is new sentences written from a plot; never set `community_verified`.
5. Make sure folders beginning with `_` under `app/content/stories/` are ignored by the importer, and add a test.
6. Try the whole procedure once on a three-sentence throwaway story and record in the pull request how long each step took. Do not commit that story.

## Done when
- The three commands work on a fixture. Show their output.
- `docs/story-authoring.md` exists and its procedure was followed once end to end, with timings recorded.
- The two series bibles are committed and have passed the second-model check.

## Not in this package
Writing real stories (R08 onward).

=== R07
## Goal
A repeatable way to make illustrations in one consistent style on the workstation, stored and served like audio.

## Why
Bedtime stories need pictures, and the speaking part of the mock exams includes describing a picture. Generating them locally costs nothing and avoids licence problems, provided the model's licence allows public use of its output.

## Read first
- `app/scripts/audio-manifest.mjs` and the bundle commands from G10
- `DESIGN.md` (colours)
- Master plan section 14

## Extra setup
A workstation with a 24 GB graphics card, `uv`, and about 30 GB of free disk space for model files. Check free space first with `df -h`.

## Steps
1. Choose a model. It must run in 24 GB, and its licence must be Apache 2.0 or similarly open and must allow public use of generated images. Read the current licence text on the model's page yourself and quote the relevant line in the pull request. Candidates at the time of writing: Z-Image-Turbo and the 4B variant of FLUX.2 klein. Do not use a variant marked non-commercial.
2. Create `tools/illustrate/` as a `uv` project with a script `make.py` that takes a prompt file and writes images. Fix the style in one place: a style paragraph prepended to every prompt (flat, warm, simple shapes, the site's teal and amber, no text, no real people, friendly for children), a fixed size and a recorded seed per image so that any image can be regenerated.
3. Output: 1024 px source, converted to WebP at 800 px wide and under 100 kB.
4. Storage: `app/static/img/stories/<id>.webp`, with an image manifest `app/image-manifest.json` and the same pack, push, pull and verify commands as audio, generalised to take a kind (`audio` or `img`). New images are ignored by git, as audio is.
5. In story YAML, `illustration` becomes an object: `{ file, alt, prompt, seed }`. `alt` is required and is checked by the structural validation.
6. Make ten sample images for ten different simple scenes (a cat on a roof at night, a family at a kitchen table, a tram, and so on) and attach them to the pull request for a taste check. Say clearly that the style needs Jaypaul's approval before R10 uses it.
7. Document the procedure in `docs/story-authoring.md`.

## Done when
- `uv run tools/illustrate/make.py <prompt file>` produces an image, and running it again with the same seed produces the same picture.
- The licence line is quoted in the pull request and the model is added to `/credits`.
- Ten samples are attached.
- `npm run assets:verify -- img` passes.

## Not in this package
Illustrating any real story (R10). Photographs. Images of real people.

=== R08
## Goal
Ten stories are live in the test stack with audio, and a report says how long each took and how many errors each quality gate caught.

## Why
Before about 170 more stories are written, the procedure must be shown to work and the review load must be known. If the gates miss errors, the batches wait.

## Read first
- `docs/story-authoring.md` and the series bibles
- The two prototypes: these are the first two stories

## Extra setup
The language service, the full dictionary, ffmpeg, the ElevenLabs key, and the local speech service from G11.

## Steps
1. Port the two prototypes into the story format: `Az alma` (the apple) and `Hol a hold?` (where is the moon?), both A1, series `bedtime`. Keep their sentences. Their glosses become tokens. Add three to five questions to each. In the copy of the second prototype the child in the story is called Péter. That name is a stand-in: the owner may ask for another, so keep the name in one place where it is easy to change.
2. Write eight more A1 stories, 60 to 150 words each: four in the `budapest` series (the first four episodes) and four in `single`. Before writing, post the eight titles with a one-line plot each as a comment on this issue.
3. Follow `docs/story-authoring.md` exactly for all ten. Keep a log per story: minutes spent writing, on tokens, on fixes after `stories:check`, and for each gate (`content:qa`, Codex, Gemini, `audio:qa`) the number of findings and how many were real.
4. If a native reviewer has confirmed any sentences in the review queue by the time you finish, add their findings to the log.
5. Write `docs/story-pilot-report.md`: a table per story, totals, the average minutes per story, findings per gate, the kinds of error each gate caught, and a recommendation: go ahead with batches as they are, or change the procedure first (and how).
6. Pack and push the audio bundle.

## Done when
- Ten stories import, pass `stories:check` and `content:qa`, and have audio that passes `audio:qa` or is listed for listening.
- The pilot report is committed.
- Screenshots of two stories in the reader are in `docs/screens/R08/`.
- The pull request lists every finding from both model reviews with your decision on each.

## Not in this package
More than ten stories. Changing the tools: if a tool is wrong, list it under "Needs a new issue".

=== R09
## Goal
Thirty-two more A1 stories.

## Why
A1 is where learners most need easy reading and where the least exists anywhere.

## Read first
- `docs/story-authoring.md`, `docs/story-pilot-report.md` (apply its recommendation), and the series bibles

## Extra setup
As R08.

## Steps
1. Plan first. Post on this issue a list of 32 titles with one-line plots: 16 continuing the `budapest` series in order, and 16 in `single` covering the A1 theme lists (family, food, animals, home, weather, colours, numbers, days, the town). Each story's new words should come from the course's A1 lessons in order, so that reading follows the course.
2. Write them in four pull requests of eight stories. Do not put more than eight in one pull request.
3. For each: the full procedure in `docs/story-authoring.md`. Record findings and decisions from both model reviews in the pull request.
4. After each pull request, check the ElevenLabs allowance with `npm run audio:generate -- --dry-run`. If the next eight would pass the guard, stop and report.

## Done when
- 32 stories are merged, each passing `stories:check`, `content:qa` and `audio:qa`.
- The `budapest` bible is updated with any new facts.

## Not in this package
Stories at other levels.

=== R10
## Goal
Ten more bedtime stories, each with illustrations, for reading aloud to a small child.

## Why
This is the use Jaypaul prototyped: an adult with little Hungarian reading to a child, with help under every word.

**The illustration style needs Jaypaul's approval (from R07) before this starts.**

## Read first
- `docs/story-authoring.md`, the `bedtime` bible, the two ported prototypes, and the illustration section

## Extra setup
As R08, plus the illustration tool from R07.

## Steps
1. Post ten titles with one-line plots on this issue: animals, night, weather, family, with a repeated line in each and a calm ending.
2. Write each at A1, 60 to 120 words, with strong repetition and at least one sound word.
3. Three to five illustrations per story, placed between sentences. The story format gains an optional `image` key on a sentence. Add that to the schema and the reader in this package: the picture appears above the sentence it belongs to, with its `alt` text.
4. Add a "reading aloud" switch on bedtime stories: larger type, one sentence per screen with next and back, and the picture filling the top half.
5. Full procedure for each story. Two pull requests of five.

## Done when
- Ten stories are merged, with audio and pictures, passing all checks.
- Screenshots of the reading-aloud view on a phone are in `docs/screens/R10/`.
- The pull request attaches every picture for a taste check.

## Not in this package
Printing. Animations.

=== R11
## Goal
Twenty-five A2 stories.

## Why
A2 is where learners can start reading for the story itself, not only for practice.

## Read first
- `docs/story-authoring.md`, `docs/story-pilot-report.md`, and the series bibles

## Extra setup
As R08.

## Steps
1. Post 25 titles with one-line plots: 13 continuing `budapest` (work, school, neighbours, a weekend trip, a visit to the doctor) and 12 in `single` (short humorous or surprising stories). Use the past tense freely: it is taught at A2. Check each planned form against `grammar-levels.yaml`.
2. Each is 150 to 300 words. A2 stories are interlinear by default.
3. Four pull requests of at most seven stories. Full procedure each time.
4. Check the audio allowance between pull requests.

## Done when
- 25 stories are merged, passing all checks.

## Not in this package
Other levels.

=== R12
## Goal
Twenty-five more A2 stories.

## Why
The second half of the A2 shelf.

## Read first
- As R11, plus the stories merged by R11 so that the series continues without contradictions

## Extra setup
As R08.

## Steps
1. Post 25 titles with one-line plots: 12 continuing `budapest` and 13 in `single`. Do not repeat a plot or a setting used in R11.
2. Same length, procedure and pull request size as R11.

## Done when
- 25 stories are merged, passing all checks.
- The series bible is up to date.

## Not in this package
Other levels.

=== R13
## Goal
Thirty short dialogues from real life in Hungary, each with two voices.

## Why
Secondary users of the site are people who need to cope with daily life quickly: the doctor, the landlord, the school, the bank, the immigration office. Dialogues are also the best preparation for the conversation scenarios in phase 4.

## Read first
- `docs/story-authoring.md`
- The existing dialogue exercises in `app/content/` for register (formal against informal). Rule 6 in `docs/content-authoring.md`: never mix registers in one exchange.

## Extra setup
As R08.

## Steps
1. Post the list of 30 situations on this issue, spread across A1 (10), A2 (12) and B1 (8). Include at least: registering an address, opening a bank account, a doctor's appointment, the pharmacy, renting a flat, a problem with a utility bill, enrolling a child at school, a parent-teacher talk, the post office, buying a monthly travel pass, a restaurant, the market, asking for directions, calling a tradesperson, and an appointment at the immigration office.
2. Format: a story with `series: real-life` in which every sentence has `speaker: a` or `b`. Add to the audio step: speaker `a` is always synthesised in the female voice and `b` in the male voice, as single-voice audio, so that each dialogue has two distinct speakers whatever voice the learner has chosen. Implement this in the stories content type's `audioStrings` and in the player.
3. Each dialogue is 8 to 16 lines, formal register unless the situation is clearly informal. State the register in the file.
4. Add a short "Useful phrases" list at the end of each (3 to 5 lines from the dialogue), which package R19 turns into review cards.
5. Full procedure. Five pull requests of six.

## Done when
- 30 dialogues are merged, passing all checks, each with two voices.
- Screenshots of a dialogue in the reader are in `docs/screens/R13/`.

## Not in this package
Interactive role-play (S03).

=== R14
## Goal
Twenty-five B1 stories, of which eighteen explain Hungary: three readers on each of the six topics of the cultural knowledge exam.

## Why
B1 readers can learn about the country in Hungarian. The eighteen exam-topic readers do double duty as the reading for the cultural exam track (E03).

## Read first
- `docs/story-authoring.md`, `docs/story-pilot-report.md`
- `docs/exams/` from package E01, especially the mapping of the official study guide's six topics. Do not copy any sentence from the official guide.

## Extra setup
As R08.

## Steps
1. Post the plan on this issue. Eighteen readers, three for each topic: national symbols and holidays; key moments of Hungarian history; major figures of literature and music; the institutions of the state; the rights and duties of citizens; Hungary and Europe in everyday life. Plus seven `budapest` episodes at B1.
2. Every factual statement in the eighteen readers needs a source listed in the file's `sources` (an official site or a reference work). Facts are checked by both model reviews with the instruction to verify each date and name.
3. Each is 300 to 500 words. B1 stories open in tap mode by default.
4. Use `series: hungary` for the eighteen, and tag each with its exam topic in a new optional field `examTopic` (add it to the schema).
5. Five pull requests of five. Full procedure.

## Done when
- 25 stories are merged, passing all checks. Every `hungary` reader has sources and an `examTopic`.
- The pull requests list each fact checked and its source.

## Not in this package
Exam questions (E03).

=== R15
## Goal
Twenty-five more B1 stories.

## Why
The second half of the B1 shelf, for reading in quantity.

## Read first
- As R14, and the stories it merged

## Extra setup
As R08.

## Steps
1. Post 25 titles with one-line plots: 10 `budapest` episodes, 10 `single` stories of 400 to 500 words (a mix of everyday drama, humour and mild mystery), and 5 `classics`: well-known Hungarian folk tales retold in new, simpler sentences. A retelling is written from the plot. Do not copy sentences from any edition. Name the tale and its collector in `sources`.
2. Five pull requests of five. Full procedure.

## Done when
- 25 stories are merged, passing all checks.

## Not in this package
Other levels.

=== R16
## Goal
Thirty B2 stories and articles, including retold classics.

## Why
At B2 the learner prepares to read real Hungarian. These texts are longer, less simplified, and include the opinion pieces and articles that exam reading tasks use.

## Read first
- `docs/story-authoring.md`, `docs/story-pilot-report.md`
- The ECL B2 reading format in `docs/exams/` (two texts totalling 800 to 1,000 words)

## Extra setup
As R08.

## Steps
1. Post the plan: 10 `budapest` episodes that close the series; 10 articles in the style of a magazine or news feature on everyday topics (housing, work, health, education, the environment, technology, travel, food, sport, culture), each presenting two points of view; 10 `classics` retold from folk tales and from the plots of stories by authors who died before 1956, written in new sentences. Name each source work and author in `sources` and confirm the author's year of death.
2. Each is 500 to 800 words, tap mode.
3. Six pull requests of five. Full procedure. Watch the audio allowance: these are the longest texts.

## Done when
- 30 texts are merged, passing all checks.

## Not in this package
C1 texts.

=== R17
## Goal
Two ways to practise with any story's audio: dictation (type what you hear, sentence by sentence) and shadowing (listen, say it, hear yourself against the model).

## Why
Dictation trains the ear and spelling together. Shadowing trains rhythm and intonation and has measured benefits for how understandable a learner sounds.

## Read first
- `app/src/lib/read/StoryPlayer.svelte`, `app/src/routes/read/[storyId]/+page.svelte`
- `app/src/lib/engine/components/Listening.svelte` and `Speaking.svelte` (answer checking, recording)
- `app/src/lib/engine/validate.ts`

## Steps
1. On each story page add two buttons: "Dictation" and "Shadowing". Each opens a mode at `/read/[storyId]/dictation` or `/read/[storyId]/shadow`.
2. **Dictation.** One sentence at a time: play (repeat as often as wanted, slow speed available), a text box with the accented-letter row, then Check. Compare word by word using the existing accent-aware check, and show the sentence with each word marked correct, accents only, or wrong. Show the right sentence and move on. At the end show totals. Record each sentence as an event with source `story` through `/api/attempts`: extend the address to accept `ref` (here `story:<story id>:<sentence id>`) in place of an exercise id. Such events are stored in `attempt_log` and change no lesson progress.
3. **Shadowing.** One sentence at a time: the model plays; the learner records (reuse the recording code from `Speaking.svelte`); then both can be played back one after the other. No scoring. The recording stays in the browser and is never uploaded. Say so on the page.
4. Both modes work at sentence level using the existing audio. Neither needs new audio.
5. Microphone permission: explain before asking, and handle refusal with a clear message.
6. Browser tests: dictation marks an accent-only mistake as such; totals are right; shadowing records and plays back with a fake microphone (see how `app/e2e/speaking.spec.ts` does it). Call `expectNoA11yViolations`.

## Done when
- The tests pass.
- Screenshots of both modes at both widths are in `docs/screens/R17/`.
- A check of the network log in the shadowing test shows no upload of the recording.

## Not in this package
Pronunciation scoring (stretch).

=== R18
## Goal
A learner can paste any Hungarian text and read it with the same tap-for-help as a story.

## Why
Learners want to read things they care about: a message from a landlord, a news article, a letter from school. Other products charge for this.

## Read first
- `app/src/lib/server/nlp/client.ts`, `app/src/lib/server/dict/lookup.ts`, `app/src/lib/word/WordPopover.svelte`
- `app/src/lib/server/auth/rate-limit.ts`
- `app/src/routes/read/[storyId]/+page.svelte` (tap mode)

## Steps
1. Route `/read/paste`, linked from the library. A text box (at most 5,000 characters) and a Read button. Signed-in only, to limit abuse; visitors see an invitation to create an account.
2. `POST /api/read/analyze` sends the text to the language service and returns sentences and tokens, each token with its dictionary word, tags, first meaning and level when the look-up finds them. Limit each learner to 30 requests per hour.
3. Show the text in tap mode. The popover shows "worked out automatically" on every word, because these glosses are not written by a person.
4. Show a summary above the text: the number of words, the share at each level, and the share the learner knows.
5. **Nothing is stored.** The pasted text is not saved in the database or written to logs. Say so on the page, and add a test that the request body does not appear in the server log.
6. If the language service is unavailable, show a plain message and keep the pasted text in the box.
7. Tests: a pasted paragraph renders with tappable words; the limit returns status 429; text over the limit is refused with a clear message; nothing is written to any table (compare row counts before and after).

## Done when
- The tests pass.
- Screenshots at both widths are in `docs/screens/R18/`.

## Not in this package
Saving texts. Importing from a web address. Audio for pasted text.

=== R19
## Goal
After a story the learner answers a few questions about it, and the story's new words and useful phrases go into their review.

## Why
Questions check that the story was understood, and turning its new words into review cards is what makes reading build lasting vocabulary.

## Read first
- `app/src/lib/engine/ExerciseHost.svelte` and the exercise components
- `app/scripts/content-schema.mjs` (exercise payloads), the `stories` content type
- `app/src/lib/server/words/state.ts` (the deck function)

## Steps
1. Stories already carry `questions` and `phrases` (the format and the `exercises.story_id` column come from R01). This package shows them.
2. After the last sentence, show "Check your understanding" with the questions, using `ExerciseHost`. Questions at A1 are asked in English about the Hungarian text. From A2 they are in Hungarian.
3. Under the questions show "Words from this story": the `newWords`, and for dialogues the "Useful phrases". Each has an "Add to my review" button, and there is one "Add all" button. Words go through the deck function from W10. Phrases become review items with id `phrase:<story id>:<n>`, with the Hungarian on the front, the English on the back, and the sentence's audio.
4. A story without questions keeps working and shows no empty section.
5. Tests: questions import and render; an answer is recorded with source `story`; "Add all" adds each word once, and pressing it again adds nothing; a story without questions shows no empty section.

## Done when
- The tests pass.
- Screenshots of the end-of-story section are in `docs/screens/R19/`.

## Not in this package
Open written answers (the writing lab, S05).

=== L2
## Goal
Phase 2 is live: the story library, the reader with audio, dictation and shadowing, paste-your-own-text, questions and words to review, the native review queue, and the first 42 stories.

## Why
From this release a learner can read and listen at their level on the site.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6.**

## Read first
- `docs/runbooks/hal-deploy.md`
- The release notes in every phase 2 pull request, and `docs/story-pilot-report.md`

## Steps
1. Confirm every blocking package is closed and merged. Story batches still in progress (R10 to R16) do not block this release. They ship with the next one.
2. On a clean checkout of `main`: `scripts/dev-setup.sh --with-nlp --with-dictionary && scripts/verify.sh`, then `npm run stories:check` on every story.
3. `npm run audio:pull && npm run audio:verify`, and the same for images.
4. `scripts/lighthouse.sh` on `/read`, one A1 story and one dictionary page. All scores must be 95 or more.
5. Update `/help` with sections for reading, listening, dictation, shadowing, pasting a text and the review queue, with screenshots. Post the release summary: what changes for learners, the new variable values (`read` added to `PUBLIC_FEATURES`), the audio and image volumes to copy, and the rollback.
6. After the go-ahead: back up, ship the image, copy the new audio and images.
7. Check the live site with a headless browser: open the library, read a story, play it, run a dictation sentence, paste a text. Save screenshots under `docs/screens/L2/live/`.
8. Report on this issue the review-queue coverage figures from `/admin/reviews`, and remind Jaypaul that native reviewers are needed for anything to show as verified.

## Done when
- Live checks pass, with screenshots.
- The number of live stories equals the number merged.
- A comment records the image revision, the backup name and the time.

## Not in this package
Code changes other than the help page.
