=== E01
## Goal
One checked, dated set of documents says exactly what each exam involves and what the law requires, so that every page, paper and prompt built later rests on the same facts.

## Why
The site has been telling learners something inaccurate about the residency requirement. Exam formats also change: Origó moves to a new format in June 2027. Everything in phase 5, the exam-topic stories and the writing lab's marking criteria depend on these facts being right.

## Read first
- Master plan section 8.5 (what was found on 2026-12-27, to be confirmed, not assumed)
- The official pages listed under Steps

## Steps
1. Create `docs/exams/` with these files. Every statement in them carries a source address and the date you read it. If a page cannot be fetched directly, use its most recent copy at web.archive.org and say so.
2. **`cultural-knowledge-exam.md`.** From https://oif.gov.hu/factsheets/hungarian-cultural-knowledge-exam and the documents it links: who must take it (name the exact residence cards) and who is exempt; the format (number of questions, time, language, points, pass mark); the kinds of question, with the wording of the instructions; the six topics; the fee; where and how to register; what happens after a failure. Then a mapping of the official study guide: for each of the six topics, a list in your own words of the facts it covers. Do not copy its sentences or slides.
3. **`ecl.md`.** From the ECL handbook and https://eclexam.eu: for each of A2, B1 and B2, each module's tasks, timings, text lengths, item types and number of items, the scoring, the pass rule, and for writing and speaking the marking criteria with their official names and what each band means in your own words. The exam dates for 2027 by level and module, with registration deadlines. The speaking exam's stages and that it is taken in pairs. The address of the official sample papers. State plainly that the papers are copyrighted and must not be copied.
4. **`origo.md`.** The current format and the new MONO format from June 2027, by level, and where its samples are.
5. **`citizenship.md`.** The constitutional basics exam: who takes it, the format, the exemptions, the fee, the official source. Note that its textbook is a commercial book.
6. **`claims.md`.** A short list of plain-English statements the site may make to learners, each with its source: for example "Since 1 January 2025, applicants for [these cards] must pass a cultural knowledge exam, written in Hungarian." Add a second list, "Do not say", with statements that are not supported, starting with "B2 is required for residence".
7. **`sources.md`.** Every address, the date read, and an archive link.
8. Have Codex and Gemini each check every factual statement against its source: give them the files and ask them to open each address and report any statement the source does not support. Judge each finding. Record the result in the pull request.
9. Put a `Last checked: <date>` line at the top of each file.

## Done when
- The six files exist. Every statement has a source and a date.
- Both model checks are recorded with your decision on each finding.
- `claims.md` exists and contradicts nothing in the other files.
- The pull request lists anything you could not confirm.

## Not in this package
Writing any exam content or page. Legal advice: these files report what official pages say.

=== E02
## Goal
The site can run a timed mock exam made of sections, score it by the real exam's rules and show a result with every answer explained.

## Why
Practising under the real conditions, with the real timing and pass rule, is what exam preparation is. The engine is written once and used for both the cultural knowledge exam and the ECL-format papers.

## Read first
- `docs/exams/cultural-knowledge-exam.md`, `docs/exams/ecl.md`
- `app/src/routes/assess/[assessmentId]/+page.svelte` and `+page.server.ts` (the existing checkpoint runner)
- `app/scripts/content-types.mjs`, `app/scripts/content-schema.mjs`
- `app/src/lib/engine/ExerciseHost.svelte`, `Listening.svelte`

## Steps
1. **Content type `exams`.** Files at `app/content/exams/<exam>/<slug>.yaml`: `id`, `exam` (`cultural` or `ecl`), `level`, `title`, `version`, `status`, `passRule`, and `sections`. Each section has `id`, `kind` (`quiz`, `reading`, `listening`, `writing` or `speaking`), `minutes`, `points` and its content:
   - `quiz`, `reading`, `listening`: `parts`, each with an optional `text` (reading), or `audioText` and `plays` (listening, default 2), and `items`.
   - `writing`: `tasks`, each with a prompt, the points to cover and a word range.
   - `speaking`: `stages`, each with a kind (`introduction`, `conversation` or `picture`), the examiner's prompts, and for pictures the image files.
   Define all five kinds in the schema now, so that papers can be written before the writing and speaking modules exist.
2. **Items.** Reuse `mcq`, `dropdown` and `fill_blank`. Extend `fill_blank` for exams with an optional `accept` list of other correct answers. Add one new type, `match` (a list of left items, a list of right items, and the correct pairs), with a component and validation. Each item has `points` and an `explanation` shown only in the results.
3. **Pass rules,** as named functions in `app/src/lib/engine/exam-rules.ts`: `cultural` is 16 of 30 points; `ecl` is at least 60% in every section. Take the exact rules from `docs/exams/`. Unit tests for both, including the boundary values.
4. Schema: `exams`, `exam_sections`, and `exam_attempts` (`id` uuid, `user_id` cascade, `exam_id`, `started_at`, `finished_at`, `state` jsonb, `answers` jsonb, `scores` jsonb). Register it as exported.
5. **Running an exam,** signed-in only, at `/exams/[examId]/run`:
   - A start page states the sections, the time for each and the rules.
   - Each section has a countdown. The start time is stored on the server, so reloading or closing the page does not reset the clock. At zero the section is submitted as it stands.
   - No feedback is shown during the exam. Answers are saved as they are given.
   - Listening audio can be played only the stated number of times. Enforce this on the server by counting plays, and do not show the text.
   - A section can be finished early. A finished section cannot be reopened.
   - Sections of kind `writing` and `speaking` show "This part is not available yet" and are left out of the score until packages E07 and E08 add them.
6. **Results.** Points per section, pass or fail by the rule, and a review of every item: the learner's answer, the right answer and the explanation. Past attempts are listed on the exam's page.
7. `/exams`: a hub listing exams by kind and level. Public, with `Meta` and a sitemap source. Individual run pages are `noindex`.
8. Each answer is also stored as an event with source `exam`.
9. Switch the feature on (`exams`).
10. Write one short sample exam to prove the engine: a quiz section and a listening section of three items each. Follow the content process.
11. Tests: the pass rules; the clock survives a reload and submits at zero (use a two-second section in a fixture); the play limit; `match` validation and scoring; `accept` alternatives; a browser test from start to results; `expectNoA11yViolations`.

## Done when
- The tests pass and the sample exam runs end to end.
- Screenshots of the start page, a section in progress and the results, at both widths, are in `docs/screens/E02/`.

## Not in this package
Real papers (E03 to E06). Scoring writing or speaking (E07, E08).

=== E03
## Goal
Complete preparation for the cultural knowledge exam: a study track through the six topics, a bank of practice questions, and five timed mocks scored like the real paper.

## Why
Since 1 January 2025 certain permanent-residence applicants must pass this exam, written in Hungarian. Nobody offers free interactive preparation for it. For many learners this is the most valuable thing the site can give.

## Read first
- `docs/exams/cultural-knowledge-exam.md` and `claims.md` in full
- The eighteen `hungary` readers from R14 in `app/content/stories/B1/`
- `docs/content-authoring.md`, the sample exam from E02

## Extra setup
The language service and the full dictionary.

## Steps
1. **Track page** `/exams/cultural-knowledge`: what the exam is and who takes it, taken only from `claims.md`, with the official links, the "last checked" date and the sentence "This page is a study aid, not legal advice. Check the official page before you apply." Then the six topics. Each topic shows its three readers, its word list and its practice quiz.
2. **Word lists.** For each topic, the 30 to 50 Hungarian words a candidate must know to read the questions and write short answers (institutions, holidays, historical terms), with translations, taken from the readers and from the topic mapping. Each list has an "Add all to my review" button. Follow the content process for the lists.
3. **Question bank.** 120 questions, 20 per topic, in the kinds the real exam uses, as recorded in `docs/exams/`. Each has the right answer, accepted alternatives, the points, an explanation, and a `source` for the fact. Questions are in plain Hungarian. **Write your own questions.** Do not copy or closely paraphrase official sample questions.
4. **Study mode and exam mode.** In the topic quizzes (study mode) an English translation of each question can be shown with a tap, and feedback is immediate. In the timed mocks (exam mode) everything is in Hungarian only and there is no feedback until the end, as in the real exam.
5. **Five mocks,** each in the real format (the number of questions, minutes, points and pass mark from `docs/exams/`), with the same number of questions from each topic. No question appears in two mocks.
6. **Fact checking.** Every question's fact is checked against its source by both model reviews, with the instruction to open the source. A question whose fact cannot be confirmed is dropped.
7. Add a Today card for learners who have chosen this exam in the planner.
8. Three pull requests: the track page with the word lists; the question bank with the topic quizzes; the five mocks.

## Done when
- The track page, six word lists, 120 questions and five mocks are merged, passing the content checks.
- Every question has a source, and the pull requests record the fact checks.
- A browser test runs one mock from start to result and applies the pass mark correctly.
- Screenshots are in `docs/screens/E03/`.

## Not in this package
The citizenship exam (stretch). Anything that copies the official study guide.

=== E04
## Goal
Three complete mock exams in the ECL format at A2: reading, listening, writing tasks and speaking tasks.

## Why
A learner aiming at a state-recognised certificate needs to practise the exam's own task types at the right length and difficulty. ECL's own papers are copyrighted, so these are original papers written to the published format.

## Read first
- `docs/exams/ecl.md` (the A2 format: text lengths, number of items, item types, timings, criteria)
- The official A2 sample paper, for difficulty and style only. Do not copy or adapt any of its texts or items.
- `docs/content-authoring.md`, the sample exam from E02, `docs/story-authoring.md` (the level word and grammar lists)

## Extra setup
The language service, the full dictionary, ffmpeg, the ElevenLabs key, the local speech service, and the illustration tool.

## Steps
1. For each of three papers, write:
   - **Reading:** two original texts at the lengths in `docs/exams/ecl.md`, each with ten items of the item types the real exam uses at this level.
   - **Listening:** two original texts written to be heard (a dialogue and a monologue), each with ten items. Generate the audio: dialogues with two voices, as in R13.
   - **Writing:** two tasks in the exam's style, each with the points to cover and a model answer.
   - **Speaking:** topics and prompts for the guided conversation, and two pictures for the description task, made with the illustration tool, each with a list of things a candidate could say about it.
2. Check each text with `stories:check`-style level checks: run the vocabulary and grammar checks against the A2 lists and keep the off-list share under 5%.
3. Every item has exactly one right answer, or a complete `accept` list, and an explanation that points to the place in the text.
4. `content:qa`, then both model reviews with the instruction to try to answer every item from the text alone and to report any item with no right answer, more than one, or an answer that can be found without reading.
5. Generate the audio through the quota guard and run `audio:qa`.
6. One pull request per paper.

## Done when
- Three A2 papers are merged, passing all checks, with audio and pictures.
- Each pull request records the reviewers' attempt to answer every item.
- One paper has been run end to end in a browser test, with its reading and listening sections scored.

## Not in this package
Scoring writing and speaking (E07, E08). Other levels.

=== E05
## Goal
Three complete mock exams in the ECL format at B1.

## Why
B1 is the first level accepted for many purposes and the natural checkpoint on the way to B2.

## Read first
- As E04, for the B1 format, and the three A2 papers as the pattern

## Extra setup
As E04.

## Steps
1. Three papers, each with all four modules, to the B1 lengths, timings, item counts and item types in `docs/exams/ecl.md`.
2. Topics must differ from the A2 papers and from each other. Post the list of topics on this issue before writing.
3. The same checks as E04, against the B1 word and grammar lists.
4. One pull request per paper.

## Done when
- Three B1 papers are merged, passing all checks, with audio and pictures.
- Review records are in each pull request.

## Not in this package
Other levels.

=== E06
## Goal
Three complete mock exams in the ECL format at B2.

## Why
B2 is the course's target level.

## Read first
- As E04, for the B2 format (reading: two texts totalling 800 to 1,000 words in 45 minutes; listening: two texts played twice in 30 to 35 minutes; writing: two tasks of about 200 words in 75 minutes; confirm all of these in `docs/exams/ecl.md`), and the B1 papers as the pattern

## Extra setup
As E04. These are the longest listening texts: check the audio allowance first.

## Steps
1. Three papers, each with all four modules, to the B2 specification.
2. Reading texts are in the style of articles and opinion pieces. One writing task per paper is the practical task and one is the opinion piece.
3. Post the list of topics on this issue before writing. No topic is reused from A2 or B1.
4. The same checks as E04, against the B2 lists.
5. One pull request per paper.

## Done when
- Three B2 papers are merged, passing all checks.
- `select count(*) from exams where exam = 'ecl' and status = 'reviewed'` returns 9.

## Not in this package
C1 papers.

=== E07
## Goal
The writing section of a mock exam works: a timed editor, and scoring on the exam's five criteria when AI is available.

## Why
Writing is a quarter of the ECL exam. Without this section a mock exam is incomplete.

## Read first
- `app/src/routes/exams/[examId]/run/` (the engine from E02)
- `app/src/lib/server/ai/writing.ts` and the writing lab pages from S05
- `docs/exams/ecl.md` (the writing criteria and how the points are converted)

## Steps
1. In the exam runner, render sections of kind `writing`: each task with its points to cover, a text area with a word count, the accented-letter row, browser spell-check off, and the section clock. The text is saved as it is typed.
2. On finishing the exam, each task's text is scored by `review()` with the job `exam_scoring`, using the five criteria and the conversion to the section's points from `docs/exams/ecl.md`.
3. The results page shows, for each task, the five scores with their justifications, the corrections, and the model answer from the paper.
4. Label it: "Scored by an AI model against the exam's published criteria. A human examiner may score differently."
5. **When AI is unavailable,** the section can still be written under the clock. The result shows the model answer and a self-check list of the five criteria for the learner to tick, and the section is marked "not scored". The pass rule is then applied to the scored sections only, and the result page says so in one clear sentence.
6. Tests with the mock provider: a full exam with a writing section scores and applies the pass rule; the unavailable path marks it not scored and still produces a result; text survives a reload.

## Done when
- The tests pass.
- Screenshots of the writing section and both result states are in `docs/screens/E07/`.

## Not in this package
Changing how the writing lab works.

=== E08
## Goal
The speaking section of a mock exam works: the AI plays both the examiner and the second candidate through the exam's three stages, and gives feedback at the end.

## Why
The ECL speaking exam is taken in pairs, with an unscored introduction, a guided conversation and a picture description. A learner who has never done this is at a disadvantage on the day.

## Read first
- `app/src/lib/server/ai/conversation.ts` and the conversation pages from S03
- `app/src/routes/exams/[examId]/run/`
- `docs/exams/ecl.md` (the speaking stages, timings and criteria)

## Steps
1. Render sections of kind `speaking` in the exam runner as three stages, each with its own clock taken from the paper: introduction, guided conversation, picture description.
2. **Two AI voices.** The examiner asks the questions. The partner is another candidate who answers briefly, sometimes disagrees, and asks the learner what they think, as the paired format requires. Give them different Piper voices and different labels in the transcript. One model call produces each next line, with a system prompt that names both roles and decides who speaks next.
3. Picture stage: show the paper's picture and the examiner's prompt. The learner describes it, and the partner then adds a remark and a question.
4. The learner answers by voice, with the transcript shown for correction before sending, or by typing.
5. At the end, feedback on the criteria that can be judged from a transcript: grammar, vocabulary, style and task completion. **Pronunciation and fluency cannot be judged from text.** Show that criterion as "not assessed", say why, and scale the section's points to the criteria that were assessed. State this on the results page.
6. When AI is unavailable, show the stage prompts and the picture with a self-practice timer, and mark the section "not scored", as in E07.
7. Tests with the mock provider: the three stages run in order; both AI roles appear; the unassessed criterion is shown and the scaling is right; the unavailable path.

## Done when
- The tests pass.
- Screenshots of each stage and the results are in `docs/screens/E08/`.

## Not in this package
Scoring pronunciation (stretch). Two human candidates together.

=== E09
## Goal
Plain-English pages explain each exam and what the law requires, and a planner turns an exam date into a weekly plan and shows whether the learner is on pace.

## Why
Learners arrive unsure which exam they need and whether they have time. A date makes study concrete. The pages must say only what official sources support.

## Read first
- `docs/exams/claims.md` and the other files in `docs/exams/`
- `app/src/lib/server/today/compose.ts`, the Today page
- `app/src/lib/server/settings.ts`
- `app/src/lib/seo/Meta.svelte`

## Steps
1. **Exam pages,** public, under `/exams/about/`: one page each for the cultural knowledge exam, ECL, Origó and the citizenship exam, and a page "Which exam do I need?". Use only statements from `claims.md`. Every page has the official links, a "Last checked" date read from the file, and the sentence "This page is a study aid, not legal advice." Use `Meta`, and add the pages to the sitemap.
2. On "Which exam do I need?", describe the situations in `claims.md` and point to the official page for each. Do not build a quiz that tells someone what they personally must do.
3. **Planner,** at `/exams/plan`, signed-in: choose an exam and a level, then a date (ECL dates from `docs/exams/ecl.md`, or any date). Store it with `setSetting(userId, 'examPlan', ...)`.
4. **The plan.** Count what remains for that goal: unfinished lessons up to the level, stories at the level, the grammar topics, and the mock exams (leave the last two weeks for mocks). Spread it over the weeks left. Show it week by week, with the minutes per day it implies. If that is more than 60 minutes a day, say plainly that the date is tight and show what a later date would need.
5. **Pace.** Each week compare what was done with the plan. On the Today page show one neutral line: "On pace for 12 June" or "About two lessons behind for 12 June". No red, no warnings, no guilt.
6. The learner can change or remove the plan at any time.
7. Tests: the plan arithmetic with fixtures (a fixed amount left over ten weeks); the tight-date message; the pace line; the exam pages contain the "not legal advice" sentence and a last-checked date; `expectNoA11yViolations`.

## Done when
- The tests pass.
- Every statement on the exam pages can be traced to `claims.md`. List the mapping in the pull request.
- Screenshots of an exam page, the planner and the pace line are in `docs/screens/E09/`.

## Not in this package
Reminders. Booking an exam.

=== L5
## Goal
Phase 5 is live: the exam pages, the planner, the cultural knowledge exam track and nine ECL-format mock exams.

## Why
From this release the site prepares learners for the exams they actually face.

**This package changes the live site. It needs Jaypaul's go-ahead before step 6.**

## Read first
- `docs/runbooks/hal-deploy.md`, `docs/exams/`
- The release notes in every phase 5 pull request

## Steps
1. Confirm every blocking package is closed and merged.
2. **Re-check the facts.** Open every address in `docs/exams/sources.md`. If anything has changed since the "Last checked" date, stop and report it; do not release pages that are out of date.
3. On a clean checkout of `main`: full setup and `scripts/verify.sh`.
4. `scripts/lighthouse.sh` on `/exams`, an exam page, the cultural track page and the planner. All scores must be 95 or more.
5. Update `/help`: the exams hub, mock exams, the cultural track and the planner. Post the release summary (`exams` added to `PUBLIC_FEATURES`; audio and pictures to copy; the rollback).
6. After the go-ahead: back up, ship, copy the audio and images.
7. Check the live site with a headless browser: open an exam page, start and finish the short cultural mock, run one reading section of an ECL-format paper, and create a plan. Save screenshots under `docs/screens/L5/live/`.

## Done when
- Live checks pass, with screenshots.
- The fact re-check is recorded on this issue with the date.
- A comment records the image revision, the backup name and the time.

## Not in this package
Code changes other than the help page.
