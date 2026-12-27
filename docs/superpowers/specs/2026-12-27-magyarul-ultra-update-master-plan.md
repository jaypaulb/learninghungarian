# Magyarul ultra update: master plan

Date: 2026-12-27. Status: final after two review rounds. Owner: Jaypaul.

Tracked on GitHub as the epic [#86](https://github.com/jaypaulb/learninghungarian/issues/86), with one sub-issue per phase and one per package. `issue-map.json` beside `packages.tsv` maps each package id to its issue number.

Hungarian words in this document are written as `magyar szó` (english meaning).

## 1. Summary

Today magyarul.nyolc.cc is a good free course: 58 lessons from zero to B2, 588 exercises, audio on every Hungarian line, speaking checks and spaced review. That is one part of what a learner needs. For everything else they leave: to Wiktionary for a word, to a grammar site for a rule, to a paid podcast for stories, to a conjugator for a verb form, to exam sites for sample papers, to a tutor for conversation.

The plan is to bring all of that into one free site, built on two shared engines:

1. a **word engine** that understands Hungarian word forms, so any word anywhere on the site can be tapped for its meaning and its grammar;
2. a **learner model** that knows which words and grammar each learner has met and which they have shown they know, so stories, drills, reviews and the tutor all pitch themselves to that learner.

On top of those sit seven things no single Hungarian resource offers together, and none offers free: a graded story library with audio, a learner dictionary with full tables for every word, a grammar guide where every table can be drilled, large banks of targeted practice, speaking and writing with AI feedback, complete preparation for the two exams residents actually face, and an installable app that reads offline.

The work is 103 packages: 92 in seven phases, each phase ending in a release, and 11 stretch packages for afterwards. Each package is sized for one build agent and has its own GitHub issue with setup, steps and checks.

## 2. Where the project stands (checked 2026-12-27)

| Area | State |
|---|---|
| Course | 58 live lessons in 12 modules (A1 12, A2 14, B1 17, B2 15) plus one draft test fixture in A1; four level checkpoints; 588 exercises of nine types (535 in lessons, 53 in checkpoints) |
| Lesson length | 32 of the 58 lessons are marked longer than 25 minutes; nine have no speaking exercise |
| Audio | 998 MP3 files (499 strings in two ElevenLabs voices, one female and one male), 19 MB, committed in `app/static/audio/` |
| Review | SM-2 scheduling. State is kept per item, skill, modality and direction, but the code always writes modality "text" and no review history is stored |
| Speaking | Browser recording checked by Whisper speech recognition on the production host (CPU) |
| Tutor | Chat page with a provider adapter (Anthropic, any OpenAI-compatible server, or a test mock) |
| Accounts | Email and password, admin-handled password reset, export and delete |
| Feedback | "Suggest a correction" form, private rows, admin triage |
| Quality gate | Every lesson drafted by one AI model and cross-checked by a second. No native speaker has reviewed any of it |
| Stack | SvelteKit 2, Svelte 5, Tailwind 3, Postgres 16 with Drizzle, Node 22, Docker; vitest and Playwright; no CI by policy |
| Hosting | One home server behind Traefik; image built locally and copied over |
| Access | Lessons are readable without an account; progress needs one |
| Tracker | No open issues; the last two pull requests (curriculum gaps, practice for new material) are merged and live |

**Defects found while planning**

1. **The live tutor has no AI behind it.** The production container has no AI provider configured, and in that case the adapter silently falls back to the test mock, so `/tutor` answers with canned text. Speech recognition already refuses to run this way in production; the tutor should too. Fixed by G03. Evidence: environment of the live container (names only) and `app/src/lib/server/ai/provider.ts`. I did not sign in and send a message.
2. **The site tells learners B2 is what the residency exam asks for.** The home page says the course runs "to the level the Hungarian residency exam asks for", and the tutor prompt and `PRODUCT.md` say "B2 residency exam". The official pages read on 2026-12-27 name no language level for residence; the exam a permanent-residence applicant must pass is the cultural knowledge exam (section 8.5). Fixed by G04, wording to be confirmed by Jaypaul.
3. **The documented way to run the browser tests cannot work.** `README.md` says to run them against `docker compose up --build`. That container runs in production mode, where the test sign-in header is ignored and the draft fixture lesson is not imported, and 14 of the 16 test files need one or both. Fixed by G01.
4. **The tutor's level estimate is hard-coded to A1** for every learner (`app/src/lib/server/ai/tutor.ts`). Fixed by S02.
5. **Audio in git will not scale.** 19 MB today; the library in this plan adds several gigabytes. Fixed by G10.
6. **The importer treats every folder under `app/content/` as a level** and requires a `_module.yaml` in each subfolder, so adding a `stories/` folder would stop the container from starting. Fixed by G05.
7. **`LICENSE` reads "Copyright (c) GitHub, Inc."**, left over from a template. Fixed by G16, wording to be confirmed by Jaypaul.
8. **A spoken answer is counted twice.** The speech endpoint records the attempt and the Speaking component then reports it again through the lesson page. Fixed by G06.
9. **The account export leaves out AI usage records.** Fixed by G06.

## 3. The landscape and the gap

Sources: a web survey on 2026-12-27 plus general knowledge of these products. Items marked (recalled) were not re-read on the day.

| Resource | What it does well | Where it stops |
|---|---|---|
| Duolingo Hungarian (recalled) | Free, habit-forming | Short volunteer-built course, no stories, little grammar explanation, odd sentences |
| HungarianPod101 | Large audio library | Paywall, loose structure |
| MagyarOK textbooks | The best structured course, free audio and word lists online | Paid books, written for classrooms with a teacher |
| hungarianreference.com (recalled) | Free, thorough grammar text | Text only, no practice, no audio |
| Wiktionary | Free dictionary with full tables | Not written for learners, no levels, no practice |
| Cooljugator, Verbix | Verb and noun tables | No explanation of when to use which form |
| Plain Hungarian podcast | Real A1 and A2 stories with audio | Transcripts and most episodes are paid |
| LingQ | Tap-to-translate reader, import any text | Paid, thin beginner Hungarian library |
| Clozemaster, Drops, Memrise, Anki decks | Vocabulary volume | No course, no grammar, no speaking |
| FSI Hungarian course and reader | Free, complete | Written in the 1960s |
| Read & Learn Hungarian (University of Florida, 2023) | Free online beginner textbook | Beginner only, all rights reserved |
| Pimsleur, Glossika, Mondly | Audio drilling | Paid, shallow or unstructured |
| Easy Hungarian, other YouTube teachers | Natural speech | No structure, no practice |
| ECL and Origó exam sites | Official sample papers | No teaching, no feedback, copyrighted |
| Azure pronunciation scoring | Phoneme feedback for 33 languages | Hungarian is not supported |

**The gap.** A search for free, systematically graded Hungarian stories found none. No conjugation tool explains definite against indefinite conjugation, which is the best-documented error English speakers make. No free product gives feedback on Hungarian writing. Nobody offers interactive preparation for the Hungarian cultural knowledge exam that permanent-residence applicants have had to pass since 1 January 2025. And nothing joins these to a course.

## 4. What winning looks like

"The place to learn Hungarian for free" is reached when all of these are true.

| Area | Target | Owner |
|---|---|---|
| Course | Zero to B2 (exists), each lesson linked to a story, a grammar page, practice and a speaking task; lessons resumable in short sittings | X06, P16 |
| Reading and listening | About 180 graded stories and 30 real-life dialogues, every one with sentence audio and word-by-word help, produced in waves with a quality checkpoint after the first ten | R08 to R16 |
| Dictionary | About 70,000 searchable words from Wiktionary; the 5,000 most useful with an example, audio and a level, measured by a coverage report | W02, W12 |
| Grammar | 80 topic pages, each with a drill, produced as a pilot of 8 then three batches | P11 to P14 |
| Practice | Drill banks for cases, conjugation, the definite-or-indefinite choice, vowel harmony, numbers, prefixes, word order and sound contrasts | P04 to P08 |
| Speaking and writing | 30 conversation scenarios; writing feedback scored on the same five criteria the ECL exam uses | S04, S05 |
| Exams | Full preparation for the cultural knowledge exam; three ECL-format mock exams at each of A2, B1 and B2; a study planner | E03 to E09 |
| Trust | Every Hungarian string passes automated checks and two independent model reviews; native-speaker confirmation is tracked per sentence and reported. The share confirmed depends on reviewers Jaypaul finds: the aim is 80% of lesson and story sentences | W11, R05; Jaypaul for reviewers |
| Product | Installable, reads offline, phone-first, WCAG 2.1 AA, Lighthouse 95 or better on lesson, story and dictionary pages, checked at every release | X01, every release package |
| Reach | Measured: visits from analytics; sign-ups, 30-day return rate and session length from the site's own activity records | G09, X02 |

## 5. Principles, non-goals and anti-goals

The five principles in `PRODUCT.md` stand: momentum is the product, errors are teaching moments, honest labelling, sound is first-class, the Hungarian voice.

**Non-goals**

- No mascots, hearts, lives, experience points or leaderboards. Progress numbers must count real learning: words known, stories read, minutes listened.
- No paywall, adverts or data sales.
- No public forum or user-published content. Corrections stay private-first, as now.
- No native iOS or Android codebases. One web app, installable; store wrappers are a stretch package.
- No Google sign-in and no account flow that depends on sending email. Both are standing decisions. Passkeys and recovery codes remove most password resets instead.
- No GitHub Actions.
- The original Jekyll site stays untouched.
- No dark theme in this update. `DESIGN.md` calls it a future nicety, and supporting two themes would tax every one of the packages that follow. Colours move to variables so it can be added later (stretch package Z09).

**Anti-goals (these would make the update a failure even if it shipped)**

- Wrong Hungarian presented as right. Volume must never outrun checking: content ships in waves, and nothing is labelled verified until a native speaker has confirmed it.
- Copying copyrighted exam papers, textbooks or library files. Exam material is original and written in the official format; official samples are linked.
- A site that needs AI to be useful. Every AI feature is an extra that switches off cleanly, with a hard monthly budget cap that defaults to zero.
- Features that make the lesson page slower or busier for a tired learner on a phone.

## 6. Approaches considered

| Approach | What it means | Trade-off |
|---|---|---|
| A. More course | Keep the platform, write many more lessons and exercises | Cheapest. More of what already exists elsewhere; quality ceiling without native review; does not answer the reading, reference, speaking or exam gaps |
| B. Tools first | Build the reader and dictionary and lean on imported real-world texts | Strong for intermediate learners, useless for beginners, no path |
| **C. Integrated hub (chosen)** | Keep the course as the spine. Attach input, reference, practice, output and exam goals to it, all sharing one word engine and one learner model | Most to build, but each part reuses the same data, and the joined-up experience is the thing no competitor has |

Jaypaul asked for the most ambitious version, which is C. This choice is mine under the 80% rule and can be overridden.

## 7. Architecture

### 7.1 Rule: GPU at authoring time, CPU at run time

The production host's graphics cards are in use by other work. The workstation has a 24 GB card. So anything that needs a GPU (image generation, model evaluation, bulk language analysis) runs on the workstation when content is built, and its output ships as plain files. The live site runs on CPU or calls a hosted API.

This has a consequence for AI. A language model good enough to correct Hungarian will not run usefully on the production host's CPU next to everything else. So with the default budget of zero and no model approved to use that host's graphics cards, the AI features are switched off and say so. They come on when Jaypaul sets a budget for a hosted model, or allows a local model to share those cards, and G13 has shown that the chosen model is good enough.

### 7.2 Services

| Service | New? | Role | Runs on |
|---|---|---|---|
| `nyolc` app | existing | SvelteKit site, Node 24 after G02 | production host |
| Postgres | existing | All data | production host |
| `whisper` | existing | Speech recognition for speaking checks | production host, CPU |
| `nyolc-nlp` | new (W01) | Python service on port 8001, memory capped at 3 GB. `POST /analyze` takes `{text}` and returns sentences of tokens, each with text, lemma, part of speech, grammatical features and character offsets; `POST /spell` takes `{words}` and returns the unknown ones; `GET /health` | production host CPU; also local for authoring |
| `nyolc-static` | new (G10) | Plain file server for `/audio/` and `/img/`, so large files stay out of the app image | production host |
| `nyolc-tts` | new (S01) | Piper speech for AI replies (free, CC0 voices) | production host, CPU |
| AI provider | fix (G03, G14) | Hosted API or an approved local server, routed per task under a budget | hosted, or production host if approved |
| `umami` | new (G09) | Privacy-respecting visit analytics | production host |

### 7.3 Data model additions (all additive migrations)

| Table | Purpose |
|---|---|
| `dict_entries`, `dict_forms` | Dictionary words and every inflected form pointing back to its word |
| `sentences`, `sentence_lemmas` | Example sentences with translation, source id, author and licence, indexed by word |
| `stories`, `story_sentences` | Graded texts with per-word glosses |
| `grammar_topics` | Grammar guide pages |
| `attempt_log`, `review_log` | Every answer as an event with a client-made id (today only totals are kept) |
| `user_settings` | Small per-learner preferences as one JSON value (G06), so later packages add no tables for settings |
| `ai_reservations` | Open AI budget reservations, released after five minutes if abandoned |
| `review_items` | Each Hungarian sentence or audio clip that can be confirmed, with a hash of its exact content |
| `exercise_tags`, `user_skill_state` | Which grammar point an exercise trains; how well each learner does on it |
| `user_lemma_state` | Per learner, word and meaning: how often it was met, and separately whether knowledge was shown |
| `user_story_progress`, `user_daily` | Reading progress, daily activity |
| `writing_submissions`, `conversation_sessions`, `exam_attempts` | Output and exam history |
| `content_reviews` | Native-speaker confirmations. Kept, without the reviewer's identity, if the reviewer deletes their account |
| `ai_budget` | Money reserved and spent on AI per month |
| `users.role`, passkey tables | Reviewer role (R05); passkeys (X04) |
| `user_srs_state` (changed) | Gains FSRS fields: stability, difficulty, state, last review |
| `srs_items` (changed) | Gains an optional link to a dictionary word |

### 7.4 New content types

New types live in their own top-level folders beside the level folders, and the importer finds them through a registry (G05), not by walking every folder:

- `app/content/stories/<level>/<slug>.yaml`: sentences with a translation and tokens. Each token has its text, its gloss, an optional split into stem and endings, and its dictionary word. The format includes comprehension questions and useful phrases from the start, so no story is rewritten later.
- `app/content/grammar/<slug>.yaml`: blocks as in lessons, plus the drill to embed.
- `app/content/drills/<kind>.yaml`: sentence frames with slots, and the word lists allowed in each slot.
- `app/content/scenarios/<slug>.yaml`: a role-play brief, goals, key phrases and level.
- `app/content/exams/<exam>/<slug>.yaml`: sections, timing, items and scoring rules.

All follow the existing rules: stable ids, a version bumped on every change, audio generated before import, model review before `status: reviewed`.

### 7.5 Word analysis

| Option | Verdict |
|---|---|
| Full e-magyar toolchain (emMorph) | Rejected. Its word database is licensed non-commercial share-alike, and it needs Java and HFST |
| Look-up tables plus HuSpaCy plus our own ending explainer | **Chosen for any text** (pasted text, learner writing). Wiktionary gives about 73,000 words with their forms; HuSpaCy picks the right reading in context (reported lemma accuracy about 97.6%) |
| Glosses written with the content | **Chosen for our own stories.** A gloss in context beats an automatic one, and the validator checks every token against the tables |

UniMorph was considered as a second source of forms and dropped: it is derived from Wiktionary and covers fewer words.

What the look-up gives is a word and a set of grammatical tags, not the places where a word divides. The ending explainer (W05) therefore always shows the tags in plain English, for example `házakban` (in houses): house, plural, "in". It adds the visible split `ház` + `-ak` + `-ban` only when the endings peel off cleanly, and shows no split when the stem changes shape or the match is uncertain. Its accuracy is unknown until W05 measures it on a hand-checked set of 300 forms; the bar is 90% right and no confident wrong splits.

### 7.6 Contracts every package relies on

These were under-specified in the first draft and are what the reviewers flagged most.

1. **Isolated test stack (G01).** Each worktree gets its own database inside one shared Postgres container and its own port, both derived from the worktree path, so agents working in parallel never collide. The test stack runs the built app in test mode with draft fixtures imported, sign-in throttling off, and every outside service mocked: AI and speech recognition now, and the language service and reply speech when their packages arrive, each with a mock that is used whenever its address is unset. Audio and images are served by the app itself from `static/`, with small committed fixture clips for tests. It waits for `/health`. The verify command fails if the database tests were skipped.
2. **One migration at a time.** Drizzle keeps a numbered journal, so two branches that each add a migration conflict. Packages marked `schema` are merged one at a time. Before merge, `main` is merged into the branch (never a rebase, because history is not rewritten). If `app/drizzle/` conflicts, the agent takes `main`'s copy of that folder, deletes its own generated files, generates again, and then recreates its worktree database, because the discarded migration may already have been applied there.
3. **Events are idempotent (G06).** Every answer carries an id made on the device and the time it happened. The server ignores an id it has already stored for that user. Visitor progress (G08) and offline use (X01) send the same events later. A visitor's stored answers merge only into the account created or signed into on that device, after a prompt if the account already has progress, and are cleared on sign-out.
4. **User data is registered (G06).** One list names every table that refers to a user and says, for each, which columns are exported, or why it is excluded (sign-in secrets such as sessions and passkeys are never exported), or why its rows are kept with the user reference removed (audit records such as native confirmations). One test reads the schema and fails if a table is missing from the list or its delete rule does not match. Every package that stores user data also updates the privacy text.
5. **Audio manifest (G10).** A committed manifest lists every audio id and, for each file, its voice, its checksum and, for recordings that are not generated, its source, author and licence. A clip's address is `/audio/<voice>/<id>.mp3`: `f` and `m` are the paired default voices, `n` is single-voice audio that is never swapped, and further voices (for minimal pairs) have their own keys, so the same word in six voices never collides. The importer checks the manifest, not the disk, so an agent without the files can still work; a release check proves every file exists. Bundles are stored as release assets on a private companion repository and pulled on demand, and G10 records what the ElevenLabs terms say about publishing generated audio before anything new is made public. Existing committed audio stays where it is.
6. **Sentence audio, not aligned audio.** Stories are synthesised one sentence per file. Highlighting the sentence that is playing then needs no timing data, and dictation and shadowing need single sentences anyway. The existing tail-trim, written for single words, is not applied to sentences.
7. **Dictionary data is seeded by command,** not at container start: about a million rows cannot be imported on every boot. Tests and local work use a small committed sample.
8. **"Verified" is derived.** A page counts as native-confirmed when `content_reviews` holds confirmations for its current version. The importer keeps writing `status` from YAML and never needs to know.
9. **Public pages register themselves (G15).** Every new public page type adds itself to the sitemap and sets a title and description.
10. **AI spend is reserved before the call (G14).** The worst-case cost is reserved in one atomic update, then settled to the real figure, so parallel requests cannot pass the cap. A reservation is released on error or timeout, and any reservation older than five minutes is released automatically, so a crashed request cannot hold budget for ever.
11. **Machine checks apply to learner-facing content.** Every content package depends on the content checks (W11) and, where it makes audio, on the audio check (G11). Two things are exempt and use model review only: the handful of Hungarian labels in the interface, and the test cases of the AI benchmark, which learners never see.

## 8. The workstreams

### 8.1 Word engine (phase 1)

- **Dictionary.** Import the Wiktionary extract from kaikki.org: meanings, forms, pronunciation, recordings. Tags are mapped to one documented vocabulary.
- **Levels.** Each level's word list blends three things: the words the course itself teaches by that level, a frequency rank, and short theme lists (family, food, animals) so that everyday beginner words are not excluded by a film-subtitle frequency list. Names and sound words are exempt. Bands are our estimate and labelled as such: no open graded Hungarian word list exists.
- **Tap any word.** One popover used in lessons, stories, examples and tutor replies: the word, its meaning, its grammar, audio.
- **Word pages.** `/dictionary/<word>` with the full table, examples with their source and author, audio, the lessons that teach it and its level. Public and indexable.
- **Tables.** Verb pages show indefinite and definite side by side with a one-line rule for choosing, which no conjugator does.
- **Known words.** Two separate facts per learner and word, counted per meaning. Exposure counts how often it was met. Knowledge is only set by evidence: a review card for it that has stayed correct for three weeks, or the learner saying "I know this".
- **Examples.** Tatoeba sentences with English translations. Each keeps its source id, author and licence, because Tatoeba's licence requires credit to the author.
- **Content checks.** `npm run content:qa`: spelling with hunspell, every word recognised, and answer keys that would reject a correct answer.

### 8.2 Reading and listening (phase 2)

This is the largest gap in the market and the feature Jaypaul has already prototyped twice.

- **Reader, two modes.** At A1 and A2 the page is interlinear, as in the prototypes: English under each word, endings coloured. At B1 and B2 the page is clean Hungarian and help appears on tap, because a line of English under every word gets in the way of fluent reading.
- **Fading help.** In interlinear mode the English under a word hides after the learner has met it a set number of times, and a tap brings it back: guess, then check. This is the prototypes' mechanic and it is recall practice, not a claim that the word is learned. Three refinements: tapping to reveal counts as "did not know" and restarts the count for that word; the count is kept per meaning, so a new sense shows its English again; and the learner can choose never, after 3 or after 8. The default stays at 3, as prototyped. Both reviewers argued for a higher default; it is one setting if Jaypaul prefers 8.
- **Sentence audio.** Each sentence highlights while it plays; slow and normal speed; listen-first mode.
- **Library.** Browse by level, series and length. Each story shows the share of its words the learner has shown they know.
- **Graded for real.** R01 writes the list of which grammatical forms each level may use, taken from where the course first teaches each. A story is accepted at a level only if it passes two checks by script. Vocabulary: at least 95% of its running words are on that level's list or declared as the story's new words. Grammar: it uses only forms taught by that level (for example no conditional below B1), unless declared. Research gives 95 to 98% as the comfort range for vocabulary and recent work finds the exact figure matters less than once thought, so the figure is a guide.
- **Series.** (1) Bedtime stories for reading to a child, starting with the two prototypes. (2) A family settling in Budapest, as a serial. (3) Real-life dialogues: doctor, landlord, school, bank, immigration office. (4) Hungary explained: history, holidays, symbols and institutions, written after the exam research so they double as reading for the cultural knowledge exam. (5) Classic tales retold at each level. These are new texts written from the plots of works by authors out of copyright (Benedek Elek, died 1929; Móra Ferenc, died 1934; Hungarian term is life plus 70 years), so no library file is copied.
- **Waves.** A pilot of ten stories first, with a report on how long each took and how many errors each gate caught. Batches follow only after the pilot. The native review queue (R05) is built before the pilot so confirmation can start with the first story.
- **Modes.** Dictation (type what you hear), shadowing (listen, record, compare), comprehension questions, and new words sent to review.
- **Your own text.** Paste any Hungarian text and read it with the same help. This is the core paid feature of LingQ.
- **Illustrations.** Generated on the workstation with an Apache-licensed image model, in one consistent style, for the bedtime series and picture tasks.

### 8.3 Practice (phase 3)

- **FSRS replaces SM-2.** FSRS is the current open scheduler, tested on a public benchmark of about 10,000 learners' collections. Existing state is converted, not reset, and due dates are kept. There is no review history to learn from, so the conversion is an approximation: stability starts at the current interval and difficulty is mapped from ease. Existing rows all say modality "text" although some came from listening or speaking exercises (78 review keys are shared by both kinds); they cannot be separated after the fact and are kept as they are. Wrong maps to "again", right-but-accents to "hard", correct to "good", and a self-graded "easy" to "easy". Lessons and the review page call one shared scheduling function, and modality is recorded truthfully (text or audio).
- **Learner skill model.** Exercises are tagged with the grammar point they train. Every answer updates a per-learner score per point.
- **Drills from frames.** A drill is a checked sentence frame with a slot, plus the list of words that make sense in that slot: `A ___ vagyok.` (I am in the ___.) with place nouns. The form comes from the dictionary's table; the sentence and the word list are written and reviewed like any other content. Generating a bare form from a table is safe. Choosing a case or a conjugation is not safe to generate without a sentence, because it depends on meaning, so those drills use frames. This keeps the authoring guide's rule that real sentences beat abstract rows.
- **Hand-written banks** for verbal prefixes and word order.
- **Sound contrasts.** Minimal-pair listening: long against short vowels, `gy`, `ty`, `ny`, `s` against `sz`. Training with many voices has medium-to-large measured gains. Human recordings from Wikimedia Commons are used where they exist; synthesised clips come from at least six voices (three or more ElevenLabs voices and three Piper voices). A synthesised clip that gets the contrast wrong would teach the wrong thing, so no clip goes live until a native listener has confirmed that exact recording in the review queue. The trainer can be built and released with no clips published; it then shows that its recordings are being checked.
- **Grammar guide.** 80 pages, each with a drill embedded and linked both ways to lessons and dictionary. No table without practice.
- **Review upgrade.** Sentence cards with a gap, audio cards, a daily cap, and handling for cards that keep failing.
- **Placement and can-do list.** A short adaptive test so non-beginners start in the right place.
- **Today page.** One button that assembles a 15 to 25 minute session: due reviews, the next part of the current lesson, a story, one speaking moment. Because 32 lessons are longer than 25 minutes, the session resumes a lesson at the first unanswered exercise and counts exercises, not whole lessons.
- **Mixing.** Confusable grammar is interleaved (evidence supports it); new vocabulary is not (evidence is against it).

### 8.4 Speaking and writing (phase 4)

- **Model choice by test.** No public benchmark covers Hungarian grammar correction, and no open corpus of learner errors was confirmed as reusable. G13 therefore builds its own small sets, one per job: constructed sentences with one known error each, correct sentences that must be left alone, explanation questions, and essays for scoring consistency. Cases are labelled as constructed and are reviewed by two other models. It also measures speed on the hardware each model would really run on.
- **Per-task routing with a budget.** Each AI job (chat, explain a mistake, writing feedback, conversation, exam scoring) is routed by configuration. A monthly cap in dollars is enforced in code. At the cap, or with no provider, the feature says plainly that it is unavailable.
- **Explain this.** A button on any exercise or mistake that opens the tutor with the exercise, the learner's answer and their real level filled in.
- **Conversation scenarios.** Thirty role-plays tied to lessons and real life, by voice or by text. Replies are spoken with Piper so speech costs nothing per use.
- **Writing lab.** Prompts at every level. Feedback is explicit (what you wrote, the corrected version, one reason), because explicit correction outperforms silent recasting in the short term. Errors are tagged and feed the skill model.
- **Pronunciation scoring** is a stretch package. Hungarian vowel length is a matter of duration, which standard scoring handles poorly, and nothing ships unless it is validated on real recordings.

### 8.5 Exams and residency (phase 5)

Facts from official pages read on 2026-12-27. E01 re-reads them all and records the date.

- **Cultural knowledge exam** (`kulturális ismereti vizsga`). Required since 1 January 2025 for certain permanent-residence cards for non-EU nationals, with exemptions. Written, in Hungarian, 12 questions in 60 minutes across six topics, 30 points, 16 to pass, a fee per sitting, refused after three failures. An official 52-slide study guide exists.
- **No route to residence or citizenship in the sources read names a CEFR level or asks for a language certificate.** Citizenship requires a constitutional basics exam in Hungarian, written and oral. B2 remains a sound language target, but it is not the legal gate, and the site should stop saying it is (G04).
- **ECL** at B2: reading 45 minutes on two texts, listening 30 to 35 minutes on two recordings played twice, writing 75 minutes on two tasks of about 200 words, speaking about 20 minutes in pairs with an unscored introduction, a guided conversation and a picture description. Four modules of 25 points; 60% needed in each. Written sittings in 2027: 11 June and 19 November for A2, B1 and C1; 12 June and 20 November for B2. Speaking has its own windows. ECL papers are copyrighted.
- **Origó** changes to a new format, "Origó MONO", from June 2027.

What gets built:

- **Cultural exam track.** Six topics taught in graded Hungarian with English support, the vocabulary each needs, a question bank in the exam's format and timed mocks scored like the real paper. The official guide is linked and mapped, not copied.
- **ECL-format mocks.** Three original papers at each of A2, B1 and B2, with the real timings and the 60% rule. Writing is scored on ECL's five criteria. For speaking, the AI plays both the examiner and the second candidate, since the real exam is taken in pairs.
- **Planner.** Choose an exam and a date; get a weekly plan and see whether you are on pace.
- **Plain-English exam pages** with official links, a "last checked" date and a clear "not legal advice" note.

### 8.6 Reach, trust and scale (phase 6, with some parts earlier)

- **Search (G15, in phase 0).** Sitemap, page metadata, structured data, share images, a performance budget. Dictionary, grammar and story pages become entry points as they ship.
- **Native confirmation (R05, in phase 2).** A phone-friendly queue where a trusted native speaker approves or corrects one sentence at a time, with a report of how much is confirmed and how much work remains.
- **Offline app.** Installable. Downloaded lessons and stories can be read and heard without a connection, and answers given offline are sent later through the same idempotent events. Reviews need a connection; offline reviews are a stretch package.
- **Habit, honestly.** A daily goal, a streak that forgives missed days, statistics that count real things, a weekly summary and opt-in reminders. The 30-day return rate is computed from the site's own activity records, because the analytics tool keeps no identities.
- **Open exports.** Anki decks per level, printable lesson sheets, data downloads, each keeping per-item credits. Exports are text only until the ElevenLabs terms have been checked for redistributing generated audio.
- **Passkeys and recovery codes,** plus sign-up protection that does not use Google.
- **Operations.** Nightly off-site backups, uptime checks, rate limits, caching in front of the home connection, and a load test, done after the phase 5 release so that every service and page exists to be tested. The launch kit depends on this.
- **Lesson deepening.** Each lesson gains links to its story, grammar page, drills and scenario, and the nine lessons with no speaking exercise get one.
- **Accessibility.** Automated checks run in every package's browser tests and at every release; a manual audit follows phase 5.

## 9. Phases, order and work packages

Sizes: S is under a day of agent work, M one to two days, L several days or a content batch. "Model" is the minimum that should attempt it. Notes: `schema` packages change the database and merge one at a time; `content` packages write Hungarian; `needs Jaypaul` means a decision, a listen or an approval is required before merge or release.

```mermaid
flowchart LR
  P0[Phase 0 Groundwork] --> P1[Phase 1 Word engine]
  P1 --> P2[Phase 2 Reading and listening]
  P1 --> P3[Phase 3 Practice]
  P2 --> P3
  P0 --> P4[Phase 4 Speaking and writing]
  P1 --> P4
  P3 --> P4
  P2 --> P5[Phase 5 Exams]
  P3 --> P5
  P4 --> P5
  P1 --> P6[Phase 6 Reach, trust, scale]
  P2 --> P6
  P3 --> P6
  P4 --> P6
  P5 --> P6
  P5 -. E01 research only .-> P2
  P5 -. E01 research only .-> P4
  P1 --> P5
```

<!-- PACKAGE-TABLES:START -->
### Phase 0: groundwork

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| G01 | Build-agent handbook, setup script and isolated test stack | none | M | Sonnet |  |
| G02 | Move the runtime to Node 24 | G01 | S | Sonnet |  |
| G03 | Tutor says "unavailable" in production when no AI is configured | G01 | S | Sonnet |  |
| G04 | Correct the residency-exam claim in site copy and the tutor prompt | G01 | S | Sonnet | needs Jaypaul |
| G05 | Content-type registry for the importer and audio discovery | G01 | M | Sonnet |  |
| G06 | Answer event log with idempotent events, and the user-data registry test | G01 | M | Sonnet | schema |
| G07 | App shell: navigation, Today page frame, design tokens, feature switches | G01 | L | Opus |  |
| G08 | Progress for visitors without an account, merged at sign-up | G06 | M | Sonnet |  |
| G09 | Visit analytics and event names | G01 | S | Sonnet |  |
| G10 | Audio store outside git: manifest, single-voice folder, quota guard, static file service | G05, G12 | L | Sonnet |  |
| G11 | Audio quality check by speech round trip | G10 | M | Sonnet |  |
| G12 | Credits page and per-item attribution rules | G01 | S | Sonnet |  |
| G13 | Hungarian AI benchmark and model comparison | G01 | M | Opus |  |
| G14 | AI routing per task with an atomic monthly budget | G03, G13 | M | Sonnet | schema |
| G15 | Search foundation: sitemap registry, page metadata, performance budget | G07 | M | Sonnet |  |
| G16 | Fix the copyright line in LICENSE and choose the content licence | G12 | S | Sonnet | needs Jaypaul |
| L0 | Release phase 0 | G01, G02, G03, G05, G06, G07, G08, G09, G10, G11, G12, G13, G14, G15 | S | Sonnet | release, needs Jaypaul |

### Phase 1: word engine

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| W01 | Language service (HuSpaCy and hunspell) | G01 | M | Sonnet |  |
| W02 | Dictionary import from Wiktionary with canonical tags | G05, G12 | L | Sonnet | schema |
| W03 | Frequency ranks and level word lists | W01, W02 | M | Sonnet |  |
| W04 | Word look-up API with ambiguity handling | W01, W02 | M | Sonnet |  |
| W05 | Ending explainer with a measured gold set | W04 | L | Opus |  |
| W06 | Tap-any-word popover | W04, W05, G07 | M | Sonnet |  |
| W07 | Example sentence corpus with per-sentence attribution | W01, W02, W03, G12 | M | Sonnet | schema |
| W08 | Dictionary pages and search | W03, W06, W07, G15 | M | Sonnet |  |
| W09 | Table component and conjugation pages | W08 | M | Sonnet |  |
| W10 | Known-words record and personal review deck | W06, G06 | M | Sonnet | schema |
| W11 | Content checks (content:qa) | W01, W04, G05 | M | Sonnet |  |
| W12 | Dictionary audio for headwords and examples, with a coverage report | W03, W07, G10, G11 | M | Sonnet | schema |
| L1 | Release phase 1 | L0, W01, W02, W03, W04, W05, W06, W07, W08, W09, W10, W11, W12 | S | Sonnet | release, needs Jaypaul |

### Phase 2: reading and listening

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| R01 | Story content type, validator and level gate | G05, W03, W04 | L | Opus | schema |
| R02 | Story reader: interlinear and tap-to-gloss modes | R01, W06, W10, G15 | L | Sonnet | schema |
| R03 | Sentence-by-sentence audio with highlighting | R02, G10 | M | Sonnet | schema |
| R04 | Library page | R02 | M | Sonnet |  |
| R05 | Native review queue, reviewer role and coverage report | R01, G07, G06 | M | Sonnet | schema |
| R06 | Story authoring tool and guide | R01, W11, G10, G11 | M | Sonnet |  |
| R07 | Illustration pipeline | G10 | M | Sonnet |  |
| R08 | Story pilot: 10 stories and a throughput report | R06, R03, R05 | M | Opus | content |
| R09 | A1 stories: 32 | R08 | L | Opus | content |
| R10 | Bedtime series: 10 illustrated stories | R08, R07 | M | Opus | content |
| R11 | A2 stories, batch 1: 25 | R08 | L | Opus | content |
| R12 | A2 stories, batch 2: 25 | R11 | L | Opus | content |
| R13 | Real-life dialogues: 30 | R08 | L | Opus | content |
| R14 | B1 stories, batch 1: 25 including 18 exam-topic readers | R08, E01 | L | Opus | content, schema |
| R15 | B1 stories, batch 2: 25 | R14 | L | Opus | content |
| R16 | B2 stories: 30 including retold classics | R08 | L | Opus | content |
| R17 | Dictation and shadowing | R03 | M | Sonnet |  |
| R18 | Paste your own text | R02, W01 | M | Sonnet |  |
| R19 | Comprehension questions and story words to review | R02, W10 | M | Sonnet |  |
| L2 | Release phase 2 | L1, R01, R02, R03, R04, R05, R06, R07, R08, R09, R17, R18, R19 | S | Sonnet | release, needs Jaypaul |

### Phase 3: practice

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| P01 | FSRS scheduler with state conversion | G02, G06 | M | Opus | schema |
| P02 | Exercise tags and learner skill model | G06 | M | Sonnet | schema |
| P03 | Drill framework (sentence frames and fillers) and Practice hub | G05, G07, W04, P02, G15 | L | Sonnet | schema |
| P04 | Case and vowel-harmony drills | P03, W11 | M | Opus | content |
| P05 | Conjugation and definite-or-indefinite drills | P03, W11 | M | Opus | content |
| P06 | Numbers, times, dates and prices by ear | P03, G10, G11 | M | Sonnet |  |
| P07 | Verbal prefix and word-order drill banks | P03, W11 | M | Opus | content |
| P08 | Minimal-pair listening | P03, G10, R05, G11 | M | Sonnet | needs Jaypaul |
| P09 | Review upgrade: sentence gaps, audio cards, daily cap | P01, W07, W12 | M | Sonnet | schema |
| P10 | Grammar guide page type | G05, G07, G15, P03 | M | Sonnet | schema |
| P11 | Grammar guide pilot: 8 topics | P10, W11, G10, G11 | M | Opus | content |
| P12 | Grammar guide batch 1: 24 topics | P11 | L | Opus | content |
| P13 | Grammar guide batch 2: 24 topics | P12 | L | Opus | content |
| P14 | Grammar guide batch 3: 24 topics | P13 | L | Opus | content |
| P15 | Placement test and can-do list | P02 | M | Sonnet |  |
| P16 | Today session composer with resumable lessons | P01, P02, R04, G07 | M | Sonnet | schema |
| L3 | Release phase 3 | L2, P01, P02, P03, P04, P05, P06, P07, P08, P09, P10, P11, P12, P15, P16 | S | Sonnet | release, needs Jaypaul |

### Phase 4: speaking and writing

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| S01 | Speech services: Piper for replies and a Whisper model test | G01 | M | Sonnet |  |
| S02 | Explain-this tutor and level from progress | G14, P02 | M | Sonnet |  |
| S03 | Conversation scenario engine | G05, G14, S01, G06 | L | Sonnet | schema |
| S04 | 30 conversation scenarios | S03, W11 | L | Opus | content |
| S05 | Writing lab with exam-criteria feedback | G14, P02, W01, E01, G06 | L | Sonnet | schema |
| L4 | Release phase 4 | L3, S01, S02, S03, S04, S05 | S | Sonnet | release, needs Jaypaul |

### Phase 5: exams

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| E01 | Exam research pack | G01 | M | Opus |  |
| E02 | Timed exam engine | E01, G05, G06, G07 | L | Sonnet | schema |
| E03 | Cultural knowledge exam track | E02, R14 | L | Opus | content |
| E04 | ECL-format papers at A2 | E02, G10, W11, R07, G11 | L | Opus | content |
| E05 | ECL-format papers at B1 | E04 | L | Opus | content |
| E06 | ECL-format papers at B2 | E05 | L | Opus | content |
| E07 | Writing module for mock exams | E02, S05 | M | Sonnet |  |
| E08 | Speaking module for mock exams | E02, S03, R07 | M | Sonnet |  |
| E09 | Study planner and exam pages | E01, P16, G15 | M | Sonnet |  |
| L5 | Release phase 5 | L4, E01, E02, E03, E04, E05, E06, E07, E08, E09 | S | Sonnet | release, needs Jaypaul |

### Phase 6: reach, trust and scale

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| X01 | Installable app with offline reading and queued answers | G08, G10, R03 | L | Opus |  |
| X02 | Habit, progress statistics and retention report | G06, P16 | M | Sonnet | schema |
| X03 | Anki, print and data exports | W02, W07, P09, G12 | M | Sonnet |  |
| X04 | Passkeys, recovery codes and sign-up protection | G01, G06 | M | Opus | schema |
| X05 | Operations: backups, monitoring, rate limits, caching, load test | G09, G10, L5 | M | Sonnet |  |
| X06 | Lesson deepening: links, practise-more and missing speaking tasks | P04, P05, P06, P07, P14, R09, R12, R13, R15, R16, S04 | M | Opus | content |
| X07 | Accessibility audit by hand | L5 | M | Sonnet |  |
| X08 | Launch kit, public changelog and reviewer recruitment drafts | X05, G15 | S | Sonnet |  |
| L6 | Release phase 6 | L5, X01, X02, X03, X04, X05, X06, X07, X08, R10, R11, R12, R13, R15, R16, P13, P14 | S | Sonnet | release, needs Jaypaul |

### Stretch: after the last release

| ID | Package | Depends on | Size | Model | Notes |
|---|---|---|---|---|---|
| Z01 | Podcast feed of story audio | R03, L6 | S | Sonnet | stretch |
| Z02 | Pronunciation research spike | S01, L6 | L | Opus | stretch |
| Z03 | Pronunciation feedback in speaking exercises | Z02, L6 | M | Sonnet | stretch |
| Z04 | Class mode for teachers | X02, L6 | L | Sonnet | stretch |
| Z05 | Instruction in German, Ukrainian and Russian | P14, L6 | L | Opus | stretch |
| Z06 | Store wrappers | X01, L6 | M | Sonnet | stretch, needs Jaypaul |
| Z07 | C1 track | P14, L6 | L | Opus | stretch, content |
| Z08 | Citizenship exam track | E03, L6 | L | Opus | stretch, content |
| Z09 | Dark theme | G07, L6 | M | Sonnet | stretch |
| Z10 | Word-by-word read-along highlighting | R03, L6 | M | Sonnet | stretch |
| Z11 | Offline reviews | X01, P01, L6 | L | Opus | stretch |
<!-- PACKAGE-TABLES:END -->

**Order of work.** G01 first, alone. Then the rest of phase 0 in parallel, with E01, S01 and W01, which need only G01. E01, the exam research, sits in phase 5 by subject but runs in the first wave, because the exam-topic stories (R14), the writing lab (S05) and the exam engine all need it: that is the one arrow from phase 5 back to earlier phases, shown dotted in the diagram. G04 and G16 wait for Jaypaul's wording decisions and nothing depends on them. Phase 1 next, since reading and practice both need it. Phases 2 and 3 run side by side. Each phase ends in a release package. A release does not wait for content batches still in progress: content ships with whichever release comes next, and L6 collects the rest. The `packages.tsv` file beside this plan is the source for the tables above and for the issues; `packages_tool.py check` prints the waves that can run in parallel.

## 10. What build agents must install

Package G01 turns this section into `docs/build-agent-handbook.md`, `scripts/dev-setup.sh`, `scripts/test-stack.sh` and `scripts/verify.sh`. Until G01 is merged, this is the reference, and every issue repeats the manual steps.

| Need | Tool | Install |
|---|---|---|
| App | Node 22 until G02, then Node 24; npm | `nvm install 24`, or the distro package |
| Database | Docker; one shared Postgres 16 container | `docker run -d --name pg-dev -e POSTGRES_USER=hungarian -e POSTGRES_PASSWORD=hungarian -e POSTGRES_DB=hungarian -p 5433:5432 postgres:16`, then one database per worktree |
| App dependencies | npm packages | `cd app && npm ci` |
| Database tests | `DATABASE_URL` set, schema migrated, content imported with drafts | `npm run db:migrate && npm run content:import` |
| Browser tests | Playwright browsers; the app built and run in test mode on the worktree's own port | `npx playwright install chromium firefox`; `npm run build`; run with `NODE_ENV=test IMPORT_DRAFTS=1 AI_PROVIDER=mock STT_PROVIDER=mock AUTH_RATE_LIMIT=off` |
| Audio | ffmpeg; the ElevenLabs key from the password store | `sudo apt-get install -y ffmpeg` |
| Language service | Python 3.12 through `uv`; spaCy 3.8; HuSpaCy model; hunspell | `curl -LsSf https://astral.sh/uv/install.sh \| sh`; `sudo apt-get install -y hunspell hunspell-hu`; the model comes from the service's lock file |
| Speech, locally | The same Whisper container image as production; Piper with the three Hungarian voices | `docker run -d -p 9000:9000 -e ASR_MODEL=small -e ASR_ENGINE=faster_whisper onerahmet/openai-whisper-asr-webservice:v1.10.0`; Piper per its release notes |
| Reviews of Hungarian | Codex CLI and Gemini CLI, already on the workstation | none |
| GitHub | `gh`, signed in with rights to read the repository's Actions setting | none |
| Images (R07 only) | Python, `uv`, a 24 GB graphics card | set up by R07 |
| Load test (X05 only) | k6 from Grafana's apt repository | per Grafana's install page |

**Process every package follows**

1. One issue, one git worktree, one branch named `type/short-description`, one pull request whose title is a Conventional Commit and whose body says `Closes #<issue>`.
2. Before any push: `gh api repos/jaypaulb/learninghungarian/actions/permissions --jq .enabled` must print `false`. If it prints `true`, or fails for lack of rights, stop and report.
3. Stage files by name. Never `git add .`, never `--no-verify`, never rewrite history.
4. `scripts/verify.sh` must pass: type check, unit tests, database tests (not skipped), browser tests against the worktree's own test stack, and the accessibility check.
5. Anything visible gets a Playwright screenshot at phone and desktop width, committed under `docs/screens/<package-id>/` and shown in the pull request.
6. New logic gets a test. Content follows `docs/content-authoring.md`.
7. `schema` packages follow the one-migration-at-a-time rule in section 7.6.
8. Build agents do not deploy. Each phase ends with a release package that needs Jaypaul's go-ahead.
9. No secrets, email addresses or host details in issues, commits or logs. The repository is public.
10. If a step fails, the agent reports the raw error, its likely cause and a proposal on the issue. It does not retry silently or widen the task.

## 11. Content pipeline and quality

Every piece of Hungarian passes five gates, in order:

1. **Drafted against sources.** Grammar claims cite a reference. Stories are written against the level's word list and grammar list.
2. **Machine checks.** `content:qa` for text; the speech round trip (G11) for audio.
3. **Two other model families check it.** Codex and Gemini each review; findings are judged one by one, never accepted blindly. This extends the current single cross-check.
4. **Status `reviewed`,** shown to learners as AI-drafted and provisional.
5. **A native speaker confirms,** sentence by sentence, in the review queue. Only then does a page show as verified.

Human-written sources are preferred wherever they exist: Wiktionary entries, Tatoeba sentences, human recordings.

Content is produced in waves. Each content type starts with a pilot (ten stories, eight grammar pages) that reports time per item and errors caught at each gate. If a pilot shows the gates are missing errors, the batches wait until the process is fixed.

## 12. Budgets

**Audio.** Estimated new characters to synthesise:

| Content | Characters |
|---|---|
| About 180 stories, two voices | 772,000 |
| 30 dialogues | 36,000 |
| Grammar examples, two voices | 77,000 |
| 5,000 dictionary headwords, one voice | 35,000 |
| 5,000 example sentences, one voice | 225,000 |
| Cultural exam readers, two voices | 144,000 |
| Exam listening papers | 54,000 |
| Minimal pairs | 7,000 |
| **Total** | **about 1,350,000** |

This fits in about two billing cycles of the current ElevenLabs plan with no upgrade, assuming one credit per character, which G10 confirms first. G10 adds a guard that stops generation at a set share of the monthly allowance. Piper voices (CC0) cover AI replies and extra minimal-pair voices at no cost.

**AI.** The monthly cap defaults to zero, which means AI features are off (section 7.1). G13 reports quality, speed and measured cost per feature so a cap can be set with real numbers. G13's own test calls to hosted models are limited to 5 US dollars and need a key that Jaypaul has approved for the purpose.

**Storage and bandwidth.** Audio and images grow to an estimated 3 to 6 GB, kept as release bundles outside git and served by a plain file server behind a cache.

**Hardware.** No purchases needed.

## 13. Risks

| Risk | Response |
|---|---|
| Wrong Hungarian at scale | The five gates in section 11; pilots before batches; honest labels; the correction form; human-written sources first |
| No native reviewer available | The review queue works on a phone in spare minutes. Until confirmed, content stays labelled provisional, as every lesson is today. Minimal-pair audio does not go live at all without a native listener |
| AI features have no free path | Stated plainly in section 7.1. The site is complete without AI; AI features wait for a budget or for approval to use the production host's graphics cards |
| Parallel agents collide | Per-worktree databases and ports; one schema package merged at a time |
| Home hosting cannot carry a launch | X05 load test and caching before X08 |
| Share-alike licences (Wiktionary, HuSpaCy, frequency list) | Credits page; derived dictionary data published under the same licence |
| Generated audio published where the ElevenLabs terms do not allow it | G10 reads and records the terms first and keeps audio bundles in a private repository; exports are text only (X03); the podcast feed is a stretch package with the same check. If the terms restrict public repositories, the 998 clips already committed publicly become a decision for Jaypaul |
| Exam rules change | Exam pages carry a "last checked" date and official links; E01 is rerun before each release |
| Scope | 103 packages. Each phase is useful on its own and ends in a release, so stopping after any phase leaves a better site |

**Accepted risks (recorded, not blockers)**

- The accuracy of automatic word breakdowns is unknown until W05 measures it. Accepted; they are labelled automatic, show no split when unsure, and our own stories use written glosses.
- Level bands for words are our own estimate. Accepted and labelled.
- AI feedback on writing can be wrong. Accepted; shown as AI feedback with the correction form one tap away.
- Up to about 180 stories and 80 grammar pages will be published as provisional before a native speaker has confirmed them. Accepted, because this is the standing of every lesson on the site today, the label is honest, and the pilots give an early stop. A reviewer proposed cutting the first wave to 40 to 60 stories and 25 to 30 grammar pages; the target is kept and staged instead.
- Help under a word hides after three meetings by default. Accepted as the owner's prototyped design, made adjustable.
- Learner recordings are sent to the speech service on the production host and not kept. Unchanged from today.

## 14. Licences

| Source | Licence | Use |
|---|---|---|
| Wiktionary via kaikki.org | CC BY-SA and GFDL | Dictionary; credit required; derived data share-alike |
| HuSpaCy model | CC BY-SA 4.0 | Language service |
| hunspell-hu | GPL/LGPL/MPL | Spelling checks |
| FrequencyWords (OpenSubtitles) | CC BY-SA 4.0 | Frequency ranks |
| Tatoeba | Text CC BY 2.0 FR, credit to each author; audio per contributor | Examples with source id and author stored per sentence; audio only where allowed |
| Wikimedia Commons recordings | Per file | Headword and minimal-pair audio where allowed, with author and licence stored per file |
| Piper voices (anna, berta, imre) | CC0 | Runtime speech, extra minimal-pair voices |
| ts-fsrs | MIT | Scheduler |
| Plots of works by Benedek Elek and Móra Ferenc | Public domain | Retold in new words; no file copied |
| ElevenLabs output | Plan terms | Served on the site; not placed in open-licence bundles until the terms are checked |
| Hungarian Electronic Library (MEK) files | Own use only | **Not used** |
| ECL and Origó papers, exam textbooks | Copyright | **Not copied; linked** |
| emMorph database, ARASAAC symbols, XTTS, F5, MMS speech | Non-commercial | **Not used** |
| UniMorph Hungarian | CC BY-SA 3.0 | Not used (duplicates Wiktionary) |

## 15. Decisions

**Calls made under the 80% rule (override any of them)**

1. Approach C, the integrated hub.
2. English route names (`/read`, `/dictionary`, `/grammar`, `/practice`, `/exams`) with Hungarian labels beside them.
3. Look-up tables plus HuSpaCy for analysis; written glosses for our own stories.
4. FSRS replaces SM-2.
5. Node 24.
6. Two voices for lessons and stories; one voice for dictionary words and examples.
7. One audio file per sentence; no word-level timing.
8. Audio bundles as release assets on a private companion repository, served by a plain file server on the production host.
9. Piper for AI speech.
10. Passkeys and recovery codes instead of email-based reset.
11. AI spending cap defaults to zero, which means AI features are off until Jaypaul chooses.
12. Agents never deploy; one gated release per phase.
13. Both exam tracks are built, cultural exam first.
14. No dark theme in this update.
15. The native review queue is built in phase 2, before any story batch.

**Needs Jaypaul (none of these blocks another package; each has a default)**

| Item | Why it is his | Default until decided |
|---|---|---|
| AI for the live site: a monthly budget for a hosted model, or permission for a local model to use the production host's graphics cards | Spending and hardware he uses for other things | Tutor shows "unavailable" instead of canned text (G03); AI features stay off |
| Up to 5 US dollars of hosted-model calls for the benchmark, and which key to use | Spending | G13 runs local models only |
| Wording of the corrected residency-exam claim | It changes how the site describes its purpose | G04 opens the pull request and waits |
| The copyright line in `LICENSE`, and the licence for the course's own content (CC BY-SA 4.0 recommended) | Public and hard to reverse | G16 opens the pull request and waits; only derived dictionary data is marked share-alike |
| A private repository `learninghungarian-assets` for audio and data bundles | Creates something on his account | G10 stops and asks for it |
| What to do about the 998 generated clips already public in this repository, if G10 finds the ElevenLabs terms restrict that | Legal and his account | Nothing changes until he decides |
| Who the native reviewers are | People | Queue is built; content stays provisional; minimal-pair audio stays unpublished |
| Default for hiding help under a word: after 3 meetings (as prototyped) or 8 | Taste, and both reviewers preferred 8 | 3, adjustable by each learner |
| A shorter dedicated domain | Cost and branding | Stay on magyarul.nyolc.cc |
| What to do with the old Jekyll site, which duplicates early lessons in search results | Standing rule says leave it | Left alone |
| Each phase release | Changes the live site | Not deployed until approved |
| App store developer accounts (Z06) | Cost | Not started |
| Listening checks on generated voices and taste checks on illustrations | Taste | Agents attach samples to the pull request |

## 16. Review log

Two reviewers read the first draft on 2026-12-27: Codex (GPT-6.3 Astra) and Gemini (Gemini 4 Neon, through Antigravity). Both returned "not ready". Each finding was checked against the repository before it was accepted.

### Round 1

| # | Finding | From | Decision | What changed |
|---|---|---|---|---|
| 1 | The documented browser-test command cannot work: the container runs in production mode, which ignores the test sign-in header and skips the draft fixture | Both | Accepted (confirmed in `resolve-user.ts`, the Dockerfile and the test files) | Section 2 defect 3; contract 7.6.1; G01 rewritten |
| 2 | Database tests skip silently without `DATABASE_URL`; fixed names and ports collide across parallel worktrees | Both | Accepted | Contract 7.6.1; section 10 |
| 3 | The importer treats every content folder as a level, so new folders break start-up | Codex | Accepted (confirmed in `import-content.js`) | New package G05; section 7.4 |
| 4 | The importer demands both voice files on disk and the client swaps voice folders, so storage outside git and single-voice audio break both | Both | Accepted | Contract 7.6.5; G10 rewritten |
| 5 | Baseline counts wrong: 58 live lessons not 59, 588 exercises, 998 MP3s, level counts 12/14/17/15, draft is in A1 | Both | Accepted (recounted) | Sections 1 and 2 |
| 6 | ECL B2 written dates are 12 June and 20 November 2027; the plan gave the dates for other levels | Codex | Accepted | Section 8.5 |
| 7 | The home page, tutor prompt and `PRODUCT.md` still claim a B2 residency requirement | Both | Accepted, with the wording left to Jaypaul | Section 2 defect 2; new package G04 |
| 8 | UniMorph derives from Wiktionary and adds little; no package owned it; lemma accuracy says nothing about breakdown accuracy, and the "one in twenty" error figure was unsupported | Both | Accepted | UniMorph dropped; section 7.5 rewritten; W05 measures accuracy; the figure removed |
| 9 | The ending explainer assumed word-division points that the data does not contain | Gemini | Accepted | W05 shows tags always and a split only when safe |
| 10 | Missing dependency edges (story gate needs level lists, content checks need the look-up, dictionary audio needs examples and levels, exam-topic stories need exam research, and others) | Both | Accepted, except two: the popover does not wait for the personal deck (the deck adds its button later), and minimal pairs need Piper installed locally, not the runtime speech service | `packages.tsv`; the diagram |
| 11 | Audio timings: the pipeline adds 300 ms of silence and trims at long pauses, which shifts timestamps and can cut stories; an aligner is unnecessary for sentence highlighting | Both | Accepted | Contract 7.6.6: one file per sentence, no alignment, no tail-trim on sentences; the timing package was removed |
| 12 | FSRS conversion unspecified: no history, modality forced to text, direction guessed, no mapping to four ratings | Both | Accepted | Section 8.3; P01 |
| 13 | Visitor progress and offline replay can duplicate reviews or merge the wrong person's progress | Codex | Accepted | Contract 7.6.3; G06 before G08 |
| 14 | A hard AI budget cannot be enforced by checking before and recording after | Codex | Accepted | Contract 7.6.10; G14 |
| 15 | The cited learner-error paper does not give a reusable dataset; chat, essays and conversation need separate tests; local speed should be tested early | Codex | Accepted | Section 8.4; G13 |
| 16 | Tatoeba and Commons need credit per item, which a credits page cannot supply after the fact | Both | Accepted | Sections 7.3, 8.1 and 14; W07, W12, X03 |
| 17 | 32 lessons exceed 25 minutes and nine lack speaking; lesson deepening depended on frameworks without their content | Codex | Accepted (recounted) | P16 resumes lessons; X06 moved after the content it links to |
| 18 | Frequency coverage ignores grammar; three meetings do not show recall; hiding help can remove it too soon | Both | Partly accepted | Grammar gate added to R01; exposure and knowledge separated; tap-to-reveal restarts the count; B1 and B2 default to tap-for-help. The default of three is kept as the owner's prototype and made a setting |
| 19 | The exam engine needs the research first; ECL speaking is taken in pairs with an unscored introduction | Codex | Accepted | E02 depends on E01; E08 plays examiner and partner |
| 20 | The importer overwrites status from YAML, so native confirmations would vanish; nobody owned the 80% target | Both | Accepted | Contract 7.6.8; R05 reports coverage; section 4 names owners |
| 21 | New user tables would be missing from the account export | Both | Accepted | Contract 7.6.4 |
| 22 | Accessibility checked only early; launch kit did not wait for operations; a conditional package could block a release | Both | Accepted | Checks at every release; X07 after phase 5; X08 depends on X05; pronunciation moved to stretch |
| 23 | Content batches too large for one agent under five gates | Both | Accepted | Pilots, then batches of 24 to 32 |
| 24 | Zero-dollar AI with no free graphics card is a contradiction | Gemini | Accepted | Sections 5, 7.1, 12 and 15 now say AI is off by default |
| 25 | Parallel schema branches collide on Drizzle's journal; bulk dictionary import cannot run at boot; nobody owned `users.role` | Gemini | Accepted | Contracts 7.6.2 and 7.6.7; R05 owns the role |
| 26 | Cookieless analytics cannot give a 30-day return rate; nothing enforced Lighthouse; exam writing and speaking packages mixed engine work with authoring nine papers; offline was a rewrite in disguise | Gemini | Accepted | X02 computes return rate; release gates; E04 to E06 hold the papers; X01 narrowed |
| 27 | `LICENSE` names GitHub; generated audio in open bundles may breach ElevenLabs terms; few standalone Móra texts on Project Gutenberg | Gemini | Accepted | G12; exports text-only until checked; retellings need no file |
| 28 | Case and conjugation choice drills cannot be generated safely from tables | Gemini | Accepted | Section 8.3: frames and fillers |
| 29 | Only five voices exist for a six-voice claim, and synthesised vowel length may be wrong | Gemini | Accepted | More ElevenLabs voices; human recordings first; native confirmation before any clip goes live |
| 30 | A film-subtitle frequency list would reject beginner stories | Gemini | Accepted | Section 8.1: blended lists, names and sound words exempt |
| 31 | Cut the first wave to 40 to 60 stories and 25 to 30 grammar pages | Gemini | Not accepted as a cut; staged instead | Pilots and waves; recorded under accepted risks |
| 32 | Move pronunciation and the stretch packages out of the backlog | Gemini | Partly accepted | They stay as issues, labelled stretch and grouped apart |
| 33 | Dark mode conflicts with `DESIGN.md` | Gemini | Accepted | Dropped; stretch package Z09 |
| 34 | Node 24 needlessly blocks the scheduler | Gemini | Not accepted | The upgrade is small and already in phase 0; keeping the order avoids a conditional instruction |
| 35 | Section 10 lacked local speech setup, the language service's interface, memory limits and the rights needed for the Actions check | Gemini | Accepted | Section 10; W01 |

### Round 2

Codex returned "not ready" with 16 findings. Gemini's first run was stopped by its provider's content filter and was rerun with a narrower brief; it returned "ready with fixes" with 10 findings. Both said the declined round-1 decisions (rows 10, 18, 31, 32 and 34) hold. This was the last round.

| # | Finding | From | Decision | What changed |
|---|---|---|---|---|
| 1 | Content packages S04, E04 and the drill banks did not depend on the content checks; the benchmark's test cases cannot wait for them | Codex | Accepted | Dependencies added; contract 7.6.11 states the two exemptions |
| 2 | "Rebase before merge" contradicts "never rewrite history", and a regenerated migration can clash with one already applied in the worktree database | Codex | Accepted | Contract 7.6.2: merge `main` in, regenerate, recreate the database; G01 adds `--reset-db` |
| 3 | A spoken answer is already recorded twice, and separate event ids would preserve that | Codex | Accepted (confirmed in the speech endpoint and the Speaking component) | Section 2 defect 8; G06 |
| 4 | The user-data test would fail at once on `sessions` and `ai_usage`, and a blanket export could leak password or session material | Both | Accepted | Contract 7.6.4: an explicit list with exported columns, exclusions and kept audit rows |
| 5 | FSRS conversion had no policy for existing rows that mix text and audio practice | Codex | Accepted | Section 8.3; P01 |
| 6 | Three audio folders cannot hold six voices, and an id made from the text alone collides across voices; per-file credit was missing | Both | Accepted | Contract 7.6.5: a folder per voice, per-file source and licence |
| 7 | A speech round trip cannot judge 5,000 single words | Codex | Accepted | G11 judges short clips by duration and silence and sends samples for listening |
| 8 | Public release bundles would republish generated audio before the terms were checked | Codex | Accepted | G10 reads the terms first and uses a private repository |
| 9 | The story pilot did not depend on the review queue | Codex | Accepted | R08 depends on R05 |
| 10 | Lesson deepening could run before the content it links to exists | Codex | Accepted | X06 depends on every story batch, all grammar batches, the drill banks and the scenarios |
| 11 | Nobody owned the level-by-grammar list; fading per meaning needs a key for the meaning | Codex | Accepted | R01 writes the list and moves to the stronger model; `user_lemma_state` is keyed by word and gloss |
| 12 | Pages could ship without the sitemap helper existing | Codex | Accepted | R02, P03 and E09 depend on G15 |
| 13 | Writing feedback and exam papers could precede the exam research and the picture pipeline | Codex | Accepted | S05 depends on E01; E04 depends on R07; E02 defines the schema for all four modules |
| 14 | The phase 3 release required the minimal-pair trainer although publishing it needs a native listener who may not exist | Codex | Accepted | P08 can finish with nothing published and a tested "being checked" state |
| 15 | The language service's interface, a memory limit and a pinned Piper install were still missing | Both | Accepted | Section 7.2; W01; S01 |
| 16 | Stretch packages were scheduled from wave 3 | Codex | Accepted | Every stretch package depends on L6 |
| 17 | The plan's tables were out of step with `packages.tsv` | Gemini | Accepted | Tables regenerated; the diagram shows the E01 exception |
| 18 | Packages that add tables lacked the `schema` flag; settings were needed in phases 2 and 3 but created in phase 6 | Gemini | Accepted | Flags added; `user_settings` moves to G06 |
| 19 | The licence package waited for Jaypaul yet blocked the dictionary, and so phases 1 to 3 | Gemini | Accepted | G12 no longer waits; the `LICENSE` change is the separate package G16 |
| 20 | Operations and the launch kit could run before the services and pages existed | Gemini | Accepted | X05 depends on L5 |
| 21 | The test stack had no mock for the language service or reply speech | Gemini | Accepted | Contract 7.6.1 |
| 22 | Grammar and exam audio did not depend on the audio check | Gemini | Accepted | P11, E04, P06 and P08 depend on G11 |
| 23 | An abandoned AI reservation would hold budget for ever | Gemini | Accepted | Contract 7.6.10; G14 |
| 24 | Stories could be written without question fields and need rewriting later | Gemini | Accepted | R01's format includes questions and phrases from the start |

## 17. Sources

- ECL handbook: https://eclexam.eu/wp-content/uploads/sites/3/2026/05/EN_Handbook-for-Candidates-and-Teachers.pdf
- ECL dates: https://eclexam.eu/exam-dates/
- Cultural knowledge exam: https://oif.gov.hu/factsheets/hungarian-cultural-knowledge-exam
- Origó: https://www.onyc.hu/magyar-mint-idegen-nyelv-vizsga/
- Wiktionary extract: https://kaikki.org/dictionary/Hungarian/
- HuSpaCy: https://huggingface.co/huspacy/hu_core_news_lg
- FrequencyWords: https://github.com/hermitdave/FrequencyWords
- Tatoeba, and its rules for reuse: https://tatoeba.org , https://en.wiki.tatoeba.org/articles/show/using-the-tatoeba-corpus
- Piper voices: https://huggingface.co/rhasspy/piper-voices
- ts-fsrs: https://github.com/open-spaced-repetition/ts-fsrs
- FSRS benchmark: https://github.com/open-spaced-repetition/srs-benchmark
- Azure speech language support: https://learn.microsoft.com/azure/ai-services/speech-service/language-support
- Hungarian copyright act: https://www.sztnh.gov.hu/en/jogforras/Szjt_2011.pdf
- Learner error corpus (HunLearner): https://aclanthology.org/L14-1301/
- Vocabulary coverage (Nation 2006): https://www.wgtn.ac.nz/__data/assets/pdf_file/0018/1626120/2006-How-large-a-vocab.pdf
- Interleaving meta-analysis: https://pubmed.ncbi.nlm.nih.gov/31556629/
- Corrective feedback meta-analysis (Li 2010): https://www.academia.edu/2911659/
- Landscape lists: https://www.mezzoguild.com/online-hungarian-courses , https://www.alllanguageresources.com/hungarian-learning-resources/
- Graded reading: https://www.fsi-language-courses.org/fsi-hungarian-graded-reader , https://ufl.pb.unizin.org/beginninghungarianreader
- Conjugation tools: https://cooljugator.com/hu , https://verbix.com/languages/hungarian
