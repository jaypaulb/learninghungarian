=== Z01
## Goal
The audio of the story library is available as a podcast feed.

## Why
A feed puts the stories into podcast apps, where learners already listen, at no cost in new content. It is a stretch package because it republishes generated audio outside the site, which must first be allowed by the ElevenLabs terms, and because the voices should have passed a listening check.

## Read first
- `docs/licences.md` (what the ElevenLabs terms say, recorded by G10)
- `app/src/lib/server/db/schema.ts` (`stories`, `story_sentences`), `app/audio-manifest.json`

## Steps
1. Stop unless `docs/licences.md` records that the terms allow distributing generated audio in a public feed. If they do not, comment on this issue and close it as not planned.
2. For each `reviewed` story, join its sentence clips into one MP3 per voice with ffmpeg, with a 400 ms pause between sentences, at build time. Store them through the audio manifest as their own kind.
3. `GET /podcast.xml`: an RSS 2.0 feed with the podcast tags, one episode per story (title in Hungarian and English, level, a link to the story's page for the text, duration), newest first, one feed per level if there are more than 100 episodes.
4. A page `/podcast` explaining how to subscribe.
5. Tests: the feed is valid XML with the required tags, and each enclosure address returns audio.

## Done when
- The feed validates and one podcast app has opened it (say which), or the issue is closed as not planned with the reason.

## Not in this package
Submitting the feed to any directory: that is the owner's decision.

=== Z02
## Goal
A written, tested answer to the question: can the site give trustworthy feedback on a learner's Hungarian pronunciation?

## Why
No service offers pronunciation scoring for Hungarian. It would be valuable, but Hungarian vowel length is a matter of duration, which standard scoring handles poorly, and feedback that is wrong would mislead. This is research, with a clear rule for stopping.

## Read first
- `docs/stt-bench/` (speech recognition accuracy on real voices)
- `app/src/lib/engine/components/Speaking.svelte`, `app/src/lib/server/speech/stt.ts`
- The research notes in the master plan's sources on forced alignment and goodness-of-pronunciation scoring

## Extra setup
A workstation with a graphics card, `uv`, and about 20 GB of disk space.

## Steps
1. Build a test set of at least 200 recordings with known quality: 100 clips of native speakers from Mozilla Common Voice Hungarian (correct by definition), and 100 deliberately wrong versions made by synthesising a different word of a minimal pair than the one expected (so the "wrong" is known exactly). Add any real learner recordings only if their owners have agreed in writing.
2. Try two approaches in `tools/pron-lab/`: (a) forced alignment with a Hungarian wav2vec2 model whose licence allows use (check and quote it), then per-sound confidence; (b) for vowel length, measure each vowel's duration from the alignment and compare long to short within the same recording, relative to speaking rate.
3. Measure, for each contrast (each long and short vowel pair, `gy`, `ty`, `ny`, `s` and `sz`): how often a wrong clip is flagged, and how often a correct native clip is wrongly flagged.
4. **The bar for going ahead:** correct native speech is wrongly flagged less than 5% of the time, and a wrong clip is caught at least 80% of the time, for a contrast to be offered at all. A contrast that misses the bar is not offered.
5. Write `docs/pron-lab/findings-<date>.md`: the method, the numbers per contrast, which contrasts pass, the processing time per clip on a CPU, and a recommendation.

## Done when
- The findings document is committed with numbers for every contrast and a clear yes or no for each.
- No change has been made under `app/`.

## Not in this package
Any learner-facing feature (Z03).

=== Z03
## Goal
Speaking exercises give feedback on the specific sounds that Z02 showed can be judged reliably.

## Why
Only worth building for the contrasts that passed the bar.

## Read first
- `docs/pron-lab/findings-*.md`
- `app/src/lib/engine/components/Speaking.svelte`, `app/src/routes/api/speech/+server.ts`

## Steps
1. Stop unless Z02 found at least one contrast that passes. If none passed, close this issue as not planned.
2. Package the approach from Z02 as a small service like the others, running on CPU, with a mock for tests.
3. After a speaking exercise is checked, if the expected text contains a passing contrast, show one line of feedback on it: "Your `á` in `ház` (house) sounded short. Hold it longer", with the model audio beside it. At most one remark per attempt. Never a score.
4. Label it "automatic feedback, may be wrong", with the report link.
5. Recordings are processed and not kept, as now.

## Done when
- Feedback appears only for contrasts that passed, and a test proves that no remark is given for others.
- The feature can be switched off with one variable.

## Not in this package
An overall pronunciation score.

=== Z04
## Goal
A teacher can create a class, invite learners with a code, set lessons and stories as work, and see who has done them.

## Why
Teachers recommending the site to their classes is the most durable way for it to spread. It is a stretch package because it adds a second kind of user and privacy questions of its own.

## Read first
- `app/src/lib/server/db/schema.ts` (`users`, `user_daily`, `lesson_progress`), `app/src/lib/server/db/user-data.ts`
- `app/src/routes/progress/`

## Steps
1. Schema: `classes` (owner, name, join code), `class_members` and `class_assignments`. Register them in the user-data list.
2. A learner joins with a code and sees, before agreeing, exactly what the teacher will see: completion and accuracy for assigned work, and nothing else.
3. The teacher's page: members, assignments with due dates, and a table of who has completed what. No access to a learner's writing, conversations or other activity.
4. A learner can leave a class at any time, which removes the teacher's view of them.
5. Update the privacy text.

## Done when
- Tests show a teacher cannot read anything outside assigned work, and that leaving removes access.

## Not in this package
Grading, messaging, or anything for under-16s without a separate review of what the law requires.

=== Z05
## Goal
Explanations and interface text are available in German, Ukrainian and Russian as well as English.

## Why
Many people learning Hungarian in Hungary do not have English as their first language. It is a stretch package because it multiplies the amount of text to keep correct, and the owner cannot check these languages himself.

## Read first
- `app/content/` (every English string in lessons, grammar and stories), `app/src/lib/features.ts`
- `docs/content-authoring.md`

## Steps
1. Design first, as a short document on this issue: how translated text is stored beside the English (a parallel `i18n/<lang>/` tree keyed by content id and field), how the importer loads it, and how a missing translation falls back to English.
2. Translate the interface and the A1 lessons into one language first, as a pilot, with two model reviews per language and a clear "machine-translated, not yet checked by a native speaker" label.
3. Report the size of the remaining work and the review load before going further.

## Done when
- The pilot language works end to end with the fallback, and the report is posted.

## Not in this package
Glosses in stories (they stay in English until the pilot is judged).

=== Z06
## Goal
The installable web app is also available from the app stores.

## Why
Some learners only look in a store. It needs developer accounts, which cost money and are the owner's to open.

**Needs Jaypaul: developer accounts.**

## Read first
- `app/static/manifest.webmanifest`, `app/src/service-worker.ts`

## Steps
1. Stop until the owner confirms the accounts exist.
2. Android: a Trusted Web Activity package made with Bubblewrap, with the asset links file served by the site.
3. iOS: assess whether a wrapper adds enough over "Add to Home Screen" to pass review, and report before building anything.

## Done when
- The Android package installs and opens the live site full-screen on a test device, and the iOS assessment is posted.

## Not in this package
Any feature that exists only in a store version.

=== Z07
## Goal
A C1 track: lessons, stories and a checkpoint.

## Why
For learners who pass B2 and want to continue. A stretch package because B2 is the course's stated target.

## Read first
- `devdocs/curriculum-plan.md`, the B2 lessons, `docs/content-authoring.md`, `docs/story-authoring.md`

## Steps
1. Post a C1 curriculum outline on this issue: 12 to 16 lessons and 20 texts, with sources.
2. After review of the outline, write it in batches of four lessons, with the full content process.

## Done when
- The outline is agreed and the first batch is merged.

## Not in this package
C2.

=== Z08
## Goal
Preparation for the citizenship exam on constitutional basics.

## Why
Applicants for citizenship must pass it, in Hungarian, in writing and orally. A stretch package because the cultural knowledge exam comes first and reaches more learners.

## Read first
- `docs/exams/citizenship.md`, the cultural exam track from E03

## Steps
1. Re-read the official sources and update `docs/exams/citizenship.md`.
2. Build a track in the pattern of E03: topics, readers, word lists, a question bank and mocks, all original and sourced. The textbook for this exam is a commercial book and must not be copied.
3. For the oral part, add exam-style scenarios to the conversation engine.

## Done when
- The track is live in the test stack with its sources, passing all content checks.

## Not in this package
Legal advice.

=== Z09
## Goal
An optional dark theme.

## Why
`DESIGN.md` calls it a future nicety. It was left out of the main update because supporting two themes would tax every package. Colours are already held in variables, which makes it a contained piece of work once everything else exists.

## Read first
- `DESIGN.md`, `app/src/app.css` (the colour variables), `app/tailwind.config.js`

## Steps
1. Define a dark set of the colour variables that keeps text contrast at 4.5 to 1 or better.
2. A three-way setting (light, dark, follow the device), stored on the device.
3. Go through every page type and fix anything that used a fixed colour.
4. Add a dark run of the accessibility test.

## Done when
- Every page type passes the accessibility test in both themes, with screenshots of ten representative pages in each.

## Not in this package
Changing the light theme.

=== Z10
## Goal
In a story, each word highlights as it is spoken.

## Why
It helps a beginner follow the audio. It was left out of the main update because sentence highlighting covers most of the benefit and needs no timing data.

## Read first
- `app/src/lib/read/StoryPlayer.svelte`, `app/scripts/generate-audio.mjs`
- ElevenLabs' timestamps endpoint documentation

## Steps
1. Find out whether the timestamps endpoint works with the model and voices in use for Hungarian, on five sentences. If it does not, try forced alignment on the workstation.
2. The pipeline adds 300 ms of silence at the start of each clip. Timings must be measured on, or shifted to match, the final file.
3. Store word timings beside each clip and highlight words in the reader. Test at both playback speeds.

## Done when
- Words highlight within 150 ms of being spoken on ten test sentences at both speeds, or the issue is closed with the reason it cannot be done reliably.

## Not in this package
Regenerating existing audio.

=== Z11
## Goal
Reviews can be done with no connection and are reconciled when it returns.

## Why
Reviews are the most habitual activity and the one most often attempted on a train. It is a stretch package because the schedule then exists in two places and conflicts must be resolved.

## Read first
- `app/src/service-worker.ts`, `app/src/lib/engine/scheduler.ts`, `app/src/lib/server/progress/schedule-review.ts`

## Steps
1. Design first, as a short document on this issue: which cards are downloaded, how the scheduler runs on the device (the library is the same in the browser), and the rule when the same card was reviewed on two devices (replay all events in time order on the server; the server's result wins).
2. Build it behind a switch, with tests that simulate two devices.

## Done when
- A test reviews the same card offline on two simulated devices and the final schedule equals replaying both events in order.

## Not in this package
Offline tutor, conversation or writing feedback.
